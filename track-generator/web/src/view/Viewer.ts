/** Owns the canvas: camera, pointer and keyboard input, the two scenes, and pictures. No React. */
import * as THREE from "three";
import type { Vec3 } from "../../../model/types.ts";
import { COMPAT } from "../../../shared/compat.ts";
import { footprint, type EndRef } from "../../../shared/layout.ts";
import { layoutDims, pieceDims } from "./dims.ts";
import { drawCallouts, drawDims, drawNote, drawRing, INK, spreadBadges, type Frame, type Label } from "./drawDims.ts";
import type { ViewInput } from "./input.ts";
import { ORIGIN, placeAll, placeOne, type Placement } from "./layout.ts";
import { lineFrame } from "./lines.ts";
import { FOV, namedView, orientation, projected, Rig, VIEWS, type CameraPose, type Margin, type ViewName } from "./rig.ts";
import { Accumulator, RealisticScene } from "./realistic.ts";
import { TechnicalScene } from "./technical.ts";

export interface ViewerEvents {
  onView(view: ViewName | null): void;
  onPickPiece(index: number): void;
  onPickParam(key: string): void;
  onPickEnd(end: EndRef): void;
  onLost(): void;
  /** CSS pixels at the top and the bottom that buttons cover. */
  bars(): { top: number; bottom: number };
}
export interface PictureOptions {
  width: number;
  height: number;
  transparent: boolean;
}

/** Pictures to average for a resting view. */
const SAMPLES = 160;
const toWorld = (p: Vec3): THREE.Vector3 => new THREE.Vector3(p[0], p[2], -p[1]);

export class Viewer {
  readonly rig = new Rig();
  readonly renderer: THREE.WebGLRenderer;
  readonly technical = new TechnicalScene();
  readonly realistic: RealisticScene;
  readonly #canvas: HTMLCanvasElement;
  readonly #overlay: HTMLCanvasElement;
  readonly #events: ViewerEvents;
  readonly #average = new Accumulator();
  readonly #abort = new AbortController();
  readonly #watch: ResizeObserver;
  input: ViewInput | null = null;
  layout: Placement = { poses: [], neighbours: [], rings: [] };
  #labels: Label[] = [];
  /** Open ends as they stand on the screen. */
  #rings: { x: number; y: number; end: EndRef }[] = [];
  #width = 1;
  #height = 1;
  #dirty = true;
  #busy = false;
  #loop = 0;
  #framed = "";
  /** The user has not turned or moved the picture since it was last fitted. */
  #auto = true;
  #around = "";
  #view: ViewName | null | undefined = undefined;

  constructor(canvas: HTMLCanvasElement, overlay: HTMLCanvasElement, events: ViewerEvents) {
    this.#canvas = canvas;
    this.#overlay = overlay;
    this.#events = events;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: true, powerPreference: "high-performance" });
    this.renderer.localClippingEnabled = true;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.autoClear = true;
    this.realistic = new RealisticScene(this.renderer);
    this.#watch = new ResizeObserver(() => this.#resize());
    this.#watch.observe(canvas.parentElement!);
    this.#listen();
    this.#resize();
    this.#loop = requestAnimationFrame(this.#tick);
  }

  dispose(): void {
    cancelAnimationFrame(this.#loop);
    this.#abort.abort();
    this.#watch.disconnect();
    this.#average.dispose();
    this.#thumbs?.average.dispose();
    this.#thumbs?.target.dispose();
    this.renderer.dispose();
    // Browsers allow only a few 3D views, and free them late.
    this.renderer.forceContextLoss();
  }

  get aspect(): number {
    return this.#width / this.#height;
  }

  // -------------------------------------------------------------- what to show

  show(input: ViewInput): void {
    const before = this.input;
    const boxBefore = this.box();
    const whole = boxBefore !== null && this.#isWhole(boxBefore, 2);
    this.input = input;
    this.layout = input.scope === "piece" ? placeOne(input.pieces[0]?.spec, input.neighbours) : this.#onlyShown(input);
    this.technical.update(input, this.layout, this.renderer.getPixelRatio());
    this.realistic.update(input, this.layout);
    const box = this.box();
    this.rig.reach = 300 + (box ? box.getSize(new THREE.Vector3()).length() : 0);
    if (!box) return;
    // Start with a good view, and fit again when something quite different is shown.
    const what = `${input.scope}:${input.scope === "layout" ? input.layout.pieces.length : input.pieces[0]?.id}`;
    const sameThing = this.#framed === what;
    if (!sameThing) {
      const first = this.#framed === "";
      this.#framed = what;
      this.fit(first ? 0 : 450, first ? { azimuth: 150, elevation: 38 } : undefined);
    }
    const around = JSON.stringify([input.dimensions, input.clearance, input.explode > 0, input.neighbours, input.train]);
    const aroundChanged = this.#around !== around && this.#around !== "";
    this.#around = around;
    if (sameThing && before && boxBefore) {
      // Changing the kind of picture keeps the camera, unless something would be cut off or be tiny.
      const switched = before.mode !== input.mode;
      const changed = switched || !boxBefore.equals(box);
      // A drawing that was framed for the picture needs more room, for its dimensions: nothing may lie under the buttons.
      const cut = (whole || (switched && this.#auto)) && !this.#isWhole(box, switched ? 2 : 14);
      const tiny = this.#auto && this.#frame(box, this.rig.goal).height < 0.62 * this.rig.goal.height;
      if ((aroundChanged && this.#auto && !switched) || (changed && (cut || tiny))) this.fit(250);
    }
    this.refresh();
  }

  /** Everything in the picture, in world space. */
  box(): THREE.Box3 | null {
    const input = this.input;
    if (!input || input.pieces.length === 0) return null;
    const box = new THREE.Box3();
    for (const [i, v] of input.pieces.entries()) {
      const { x, y, z: up, angle } = this.layout.poses[i]!;
      const b = v.model.box;
      for (const px of [b.min.x, b.max.x]) for (const py of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z])
        box.expandByPoint(toWorld([x + px * Math.cos(angle) - py * Math.sin(angle), y + px * Math.sin(angle) + py * Math.cos(angle), up + z]));
    }
    // The rings at the open ends must stay within reach.
    for (const { pose } of this.layout.rings) box.expandByPoint(toWorld([pose.x + 24 * Math.cos(pose.angle), pose.y + 24 * Math.sin(pose.angle), pose.z]));
    if (input.clearance && input.mode === "technical" && input.scope === "piece") {
      box.expandByPoint(new THREE.Vector3(box.min.x - 6, box.max.y + 44, box.min.z - 9)).expandByPoint(new THREE.Vector3(box.max.x + 6, 0, box.max.z + 9));
    }
    if (input.explode > 0 && input.scope === "piece" && input.mode === "technical") box.expandByVector(new THREE.Vector3(30, 38, 22).multiplyScalar(input.explode));
    return box;
  }

  fit(ms: number, view: { azimuth: number; elevation: number } = this.rig.goal): void {
    const box = this.box();
    if (!box) return;
    this.rig.go(this.#frame(box, view), ms);
    this.#auto = true;
    this.refresh();
  }

  #frame(box: THREE.Box3, view: { azimuth: number; elevation: number }): CameraPose {
    return this.rig.frame(box, view, this.#width, this.#height, this.#margin(namedView(view)), this.input!.mode === "realistic");
  }

  /** Is the box, with room for its dimensions, inside the picture where the camera is or will be? */
  #isWhole(box: THREE.Box3, slack: number): boolean {
    const { goal } = this.rig;
    const seen = projected(box, goal, this.#width, this.#height, this.input!.mode === "realistic");
    const m = this.#margin(namedView(goal));
    return seen.left >= m.left - slack && seen.top >= m.top - slack && seen.right <= this.#width - m.right + slack && seen.bottom <= this.#height - m.bottom + slack;
  }

  /** Room for the buttons on the picture, and for dimensions around the drawing. */
  #margin(view: ViewName | null): Margin {
    const input = this.input!;
    const bars = this.#events.bars();
    const m = { top: bars.top + 24, bottom: bars.bottom + 24, left: 48, right: 48 };
    if (input.mode === "realistic") return { ...m, top: bars.top + 10, bottom: bars.bottom + 10 };
    if (input.scope === "layout") return { ...m, top: m.top + 22, bottom: m.bottom + (input.dimensions ? 24 : 0) };
    if (input.dimensions && input.explode === 0) {
      // Seen from above, the rows of dimensions stand over the piece; otherwise under it.
      if (view === "top") m.top += 48;
      else m.bottom += view === "side" ? 74 : view === "front" ? 48 : 22;
      if (view === "front") m.top += 26;
      m.left += 34;
      m.right += 34;
    }
    if (input.clearance && view === "front") m.right += 96;
    return m;
  }

  look(view: ViewName, ms: number): void {
    this.fit(ms, VIEWS[view]);
  }

  refresh(): void {
    this.#dirty = true;
  }

  // -------------------------------------------------------------- drawing

  #resize(): void {
    const parent = this.#canvas.parentElement!;
    const [w, h] = [Math.max(1, parent.clientWidth), Math.max(1, parent.clientHeight)];
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const other = w !== this.#width || h !== this.#height;
    this.#width = w;
    this.#height = h;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.#overlay.width = w * ratio;
    this.#overlay.height = h * ratio;
    if (this.input) this.show(this.input);
    if (other && this.#auto) this.fit(0);
    this.refresh();
  }

  readonly #tick = (now: number): void => {
    this.#loop = requestAnimationFrame(this.#tick);
    if (this.#busy || !this.input || document.hidden) return;
    if (this.rig.moving) {
      this.rig.tick(now);
      this.#dirty = true;
    }
    const view = namedView(this.rig.pose);
    if (view !== this.#view && !this.rig.moving) this.#events.onView((this.#view = view));
    if (this.input.mode === "technical") {
      if (!this.#dirty) return;
      this.#dirty = false;
      this.#drawTechnical(this.#width, this.#height, this.renderer.getPixelRatio(), this.#overlay.getContext("2d")!, false);
      return;
    }
    if (this.#dirty) {
      this.#dirty = false;
      this.#average.count = 0;
      const ctx = this.#overlay.getContext("2d")!;
      const ratio = this.renderer.getPixelRatio();
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, this.#width, this.#height);
      this.#labels = [];
      this.rig.apply(this.aspect);
      this.rig.perspective.clearViewOffset();
      this.#drawRings(ctx, (p) => {
        const v = toWorld(p).project(this.rig.perspective);
        return { x: ((v.x + 1) / 2) * this.#width, y: ((1 - v.y) / 2) * this.#height };
      });
    }
    if (this.#average.count >= SAMPLES) return;
    const start = performance.now();
    this.rig.apply(this.aspect);
    this.#average.size(this.#canvas.width, this.#canvas.height);
    do this.#average.add(this.renderer, this.realistic, this.rig.perspective, this.#distance(), false);
    while (this.#average.count > 1 && this.#average.count < SAMPLES && performance.now() - start < 5);
    this.#average.show(this.renderer, this.input.mood);
  };

  #distance(): number {
    return this.rig.pose.height / 2 / Math.tan((FOV * Math.PI) / 360);
  }

  #drawTechnical(width: number, height: number, ratio: number, ctx: CanvasRenderingContext2D, transparent: boolean): void {
    const input = this.input!;
    this.rig.apply(width / height);
    lineFrame.size.value.set(width * ratio, height * ratio);
    // Lines get finer when a whole layout is small in the picture.
    lineFrame.ratio = ratio * Math.max(0.5, Math.min(1, height / this.rig.pose.height / 3.4));
    lineFrame.scale.value = (height * ratio) / this.rig.pose.height;
    this.technical.weigh();
    this.technical.aim(input, new THREE.Vector3(0, 0, 1).applyQuaternion(orientation(this.rig.pose)));
    const background = this.technical.scene.background;
    if (transparent) this.technical.scene.background = null;
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(0, 0);
    this.renderer.render(this.technical.scene, this.rig.ortho);
    this.technical.scene.background = background;

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const bars = this.#events.bars();
    // A saved picture has no buttons on it.
    const covered = ctx === this.#overlay.getContext("2d") ? bars : { top: 0, bottom: 0 };
    const frame: Frame = {
      width, height, free: { left: 12, top: covered.top + 4, right: width - 12, bottom: height - covered.bottom - 4 },
      project: (p) => {
        const v = toWorld(p).project(this.rig.ortho);
        return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height };
      },
    };
    const view = namedView(this.rig.pose);
    const single = input.scope === "piece";
    this.#labels = [];
    if (single && input.clearance && (view === "front" || view === "side") && input.pieces[0]) this.#notes(ctx, frame, view);
    if (input.dimensions && !(single && input.explode > 0) && input.pieces.length > 0) {
      if (single) {
        const { dims, callouts } = pieceDims(input.pieces[0]!.spec, view, this.rig.pose.azimuth);
        this.#labels = drawDims(ctx, dims, frame, input.param);
        this.#labels.push(...drawCallouts(ctx, callouts, frame, input.param, this.#labels));
      } else {
        const shown = input.pieces.map((v) => input.layout.pieces[v.index]!);
        this.#labels = drawDims(ctx, layoutDims(footprint(this.layout.poses, shown), view), frame, null);
      }
    }
    if (!single) this.#numbers(ctx, frame);
    // A saved drawing has no buttons.
    if (ctx === this.#overlay.getContext("2d")) this.#drawRings(ctx, (p) => frame.project(p));
  }

  /** What the clearance lines mean. */
  #notes(ctx: CanvasRenderingContext2D, frame: Frame, view: "front" | "side"): void {
    const box = this.input!.pieces[0]!.model.box;
    const top = this.input!.pieces[0]!.spec.params["trackHeight"] ?? 0;
    const safe = COMPAT.topAboveGrooveFloor.nominal - COMPAT.grooveDepth.nominal;
    const half = COMPAT.tunnelArchRadius.nominal;
    const at = view === "front" ? frame.project([0, half, top + safe]) : frame.project([Math.max(0, box.min.x), 0, top + safe]);
    drawNote(ctx, `${safe} for bought trains`, at.x + 8, at.y, "#2f6b46");
    if (view === "front") drawNote(ctx, `${half} each side, one published tunnel`, at.x + 8, at.y + 17, "#2f6b46");
  }

  /** Rings on the open ends of the layout. */
  #drawRings(ctx: CanvasRenderingContext2D, project: (p: Vec3) => { x: number; y: number }): void {
    const input = this.input!;
    this.#rings = [];
    if (input.scope !== "layout") return;
    for (const { pose, piece, end } of this.layout.rings) {
      const height = input.layout.pieces[piece]!.spec.params["trackHeight"] ?? 0;
      const out = 13;
      const p = project([pose.x + out * Math.cos(pose.angle), pose.y + out * Math.sin(pose.angle), pose.z + height]);
      const active = input.target?.piece === piece && input.target.end === end;
      drawRing(ctx, p.x, p.y, active);
      this.#rings.push({ ...p, end: { piece, end } });
    }
  }

  /** Pieces whose first model is still being built have no place in the picture yet. */
  #onlyShown(input: ViewInput): Placement {
    const all = placeAll(input.layout, input.neighbours);
    return { ...all, poses: input.pieces.map((v) => all.poses[v.index]!) };
  }

  /** Numbers over the pieces of a layout, the same as in the strip below. */
  #numbers(ctx: CanvasRenderingContext2D, frame: Frame): void {
    const input = this.input!;
    const at = spreadBadges(input.pieces.map((v, i) => {
      const { x, y, z, angle } = this.layout.poses[i]!;
      const [mx, my] = [(v.model.box.min.x + v.model.box.max.x) / 2, (v.model.box.min.y + v.model.box.max.y) / 2];
      const p = frame.project([x + mx * Math.cos(angle) - my * Math.sin(angle), y + mx * Math.sin(angle) + my * Math.cos(angle), z + v.model.box.max.z]);
      return { x: p.x, y: p.y };
    }));
    for (const [i, p] of at.entries()) {
      const on = input.pieces[i]!.index === input.selected;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 10.5, 0, 2 * Math.PI);
      ctx.fillStyle = on ? INK.text : INK.paper;
      ctx.fill();
      ctx.strokeStyle = INK.text;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = on ? INK.paper : INK.text;
      ctx.font = '600 13px "National Park Variable", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(input.pieces[i]!.index + 1), p.x, p.y + 1);
    }
  }

  // -------------------------------------------------------------- pictures

  /** Draws the present view at any size. Works in the visible canvas, which is put back afterwards. */
  async picture({ width, height, transparent }: PictureOptions, onProgress: (done: number) => void, signal: AbortSignal, samples = SAMPLES): Promise<Blob> {
    this.#busy = true;
    const out = document.createElement("canvas");
    out.width = width;
    out.height = height;
    const ctx = out.getContext("2d")!;
    try {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(width, height, false);
      if (this.input!.mode === "technical") {
        // Lines and numbers keep their size relative to the picture on screen.
        const ratio = height / this.#height;
        const over = document.createElement("canvas");
        over.width = width;
        over.height = height;
        this.technical.update(this.input!, this.layout, ratio);
        this.#drawTechnical(width / ratio, height / ratio, ratio, over.getContext("2d")!, transparent);
        ctx.drawImage(this.#canvas, 0, 0);
        ctx.drawImage(over, 0, 0);
      } else {
        this.rig.apply(width / height);
        this.#average.size(width, height);
        this.#average.count = 0;
        while (this.#average.count < samples) {
          for (let i = 0; i < 4 && this.#average.count < samples; i++) this.#average.add(this.renderer, this.realistic, this.rig.perspective, this.#distance(), transparent);
          onProgress(this.#average.count / samples);
          await new Promise((resolve) => setTimeout(resolve));
          signal.throwIfAborted();
        }
        this.#average.show(this.renderer, this.input!.mood);
        ctx.drawImage(this.#canvas, 0, 0);
      }
      return await new Promise<Blob>((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error("The picture is too large for this computer."))), "image/png"));
    } finally {
      this.#busy = false;
      this.#resize();
    }
  }

  #thumbs: { scene: RealisticScene; average: Accumulator; target: THREE.WebGLRenderTarget } | null = null;

  /** A small picture of one piece on a clear background, as a data URL. */
  thumbnail(piece: ViewInput["pieces"][number], width: number, height: number): string {
    this.#thumbs ??= { scene: new RealisticScene(this.renderer, this.realistic), average: new Accumulator(), target: new THREE.WebGLRenderTarget(width, height) };
    const { scene, average, target } = this.#thumbs;
    target.setSize(width, height);
    scene.update({ ...this.input!, mode: "realistic", scope: "piece", pieces: [piece], hidden: new Set(), neighbours: false, train: false, mood: "studio" }, { poses: [ORIGIN], neighbours: [], rings: [] });
    const rig = new Rig();
    const { min, max } = piece.model.box;
    rig.go(rig.frame(new THREE.Box3().setFromPoints([toWorld(min.toArray()), toWorld(max.toArray())]), { azimuth: 152, elevation: 46 }, width, height, { top: 7, bottom: 7, left: 7, right: 7 }), 0);
    rig.apply(width / height);
    average.size(width, height);
    average.count = 0;
    while (average.count < 14) average.add(this.renderer, scene, rig.perspective, 1000, true);
    average.show(this.renderer, "studio", target);
    const pixels = new Uint8Array(width * height * 4);
    this.renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    this.renderer.setRenderTarget(null);
    const out = document.createElement("canvas");
    out.width = width;
    out.height = height;
    const ctx = out.getContext("2d")!;
    const image = ctx.createImageData(width, height);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const [from, to] = [((height - 1 - y) * width + x) * 4, (y * width + x) * 4];
        const a = pixels[from + 3]!;
        for (let k = 0; k < 3; k++) image.data[to + k] = a ? (pixels[from + k]! * 255) / a : 0;
        image.data[to + 3] = a;
      }
    ctx.putImageData(image, 0, 0);
    return out.toDataURL();
  }

  // -------------------------------------------------------------- input

  #listen(): void {
    const c = this.#canvas;
    const on = <K extends keyof HTMLElementEventMap>(type: K, f: (e: HTMLElementEventMap[K]) => void, passive = true) => c.addEventListener(type, f, { signal: this.#abort.signal, passive });
    const points = new Map<number, { x: number; y: number }>();
    let moved = 0;
    let pan = false;
    on("pointerdown", (e) => {
      c.setPointerCapture(e.pointerId);
      points.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      moved = 0;
      pan = e.button !== 0 || e.shiftKey;
    });
    on("pointermove", (e) => {
      const before = points.get(e.pointerId);
      if (!before) {
        c.style.cursor = this.#labelAt(e.offsetX, e.offsetY) || this.#ringAt(e.offsetX, e.offsetY) ? "pointer" : "";
        return;
      }
      const [dx, dy] = [e.offsetX - before.x, e.offsetY - before.y];
      if (points.size === 2) {
        const other = [...points].find(([id]) => id !== e.pointerId)![1];
        const distance = (p: { x: number; y: number }) => Math.hypot(p.x - other.x, p.y - other.y) || 1;
        this.rig.zoom(distance(before) / distance({ x: e.offsetX, y: e.offsetY }));
        this.rig.pan(dx / 2, dy / 2, this.#height);
      } else if (pan) this.rig.pan(dx, dy, this.#height);
      else if ((moved += Math.abs(dx) + Math.abs(dy)) > 3) this.rig.orbit(dx, dy);
      points.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (moved > 3 || pan) this.#auto = false;
      this.refresh();
    });
    const up = (e: PointerEvent) => {
      if (points.delete(e.pointerId) && e.type === "pointerup" && moved <= 3 && !pan) this.#click(e.offsetX, e.offsetY);
    };
    on("pointerup", up);
    on("pointercancel", up);
    on("contextmenu", (e) => e.preventDefault(), false);
    on("wheel", (e) => {
      e.preventDefault();
      const size = e.deltaMode === 1 ? 24 : 1;
      this.rig.zoom(Math.exp(Math.max(-120, Math.min(120, e.deltaY * size)) * 0.0016), e.offsetX / this.#height - this.aspect / 2, 0.5 - e.offsetY / this.#height);
      this.#auto = false;
      this.refresh();
    }, false);
    on("dblclick", () => this.fit(300));
    on("keydown", (e) => {
      const step = 5 / 0.35;
      const act: Record<string, () => void> = {
        ArrowLeft: () => (e.shiftKey ? this.rig.pan(30, 0, this.#height) : this.rig.orbit(step, 0)),
        ArrowRight: () => (e.shiftKey ? this.rig.pan(-30, 0, this.#height) : this.rig.orbit(-step, 0)),
        ArrowUp: () => (e.shiftKey ? this.rig.pan(0, 30, this.#height) : this.rig.orbit(0, step)),
        ArrowDown: () => (e.shiftKey ? this.rig.pan(0, -30, this.#height) : this.rig.orbit(0, -step)),
        "+": () => this.rig.zoom(0.85), "=": () => this.rig.zoom(0.85), "-": () => this.rig.zoom(1.18), "0": () => this.fit(0),
      };
      if (e.ctrlKey || e.metaKey || e.altKey || !act[e.key]) return;
      e.preventDefault();
      this.#auto = false;
      act[e.key]!();
      this.refresh();
    }, false);
    c.addEventListener("webglcontextlost", (e) => { e.preventDefault(); if (!this.#abort.signal.aborted) this.#events.onLost(); }, { signal: this.#abort.signal });
  }

  #labelAt(x: number, y: number): Label | undefined {
    return this.#labels.find((l) => l.param !== null && x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h);
  }

  #ringAt(x: number, y: number) {
    return this.#rings.find((r) => Math.hypot(r.x - x, r.y - y) <= 13);
  }

  #click(x: number, y: number): void {
    const label = this.#labelAt(x, y);
    if (label) return this.#events.onPickParam(label.param!);
    const ring = this.#ringAt(x, y);
    if (ring) return this.#events.onPickEnd(ring.end);
    if (this.input?.scope !== "layout") return;
    this.rig.apply(this.aspect);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((x / this.#width) * 2 - 1, 1 - (y / this.#height) * 2), this.input.mode === "technical" ? this.rig.ortho : this.rig.perspective);
    let best = Infinity;
    let hit = -1;
    for (const [i, v] of this.input.pieces.entries()) {
      const { x: px, y: py, z: pz, angle } = this.layout.poses[i]!;
      const local = ray.ray.clone().applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2).multiply(new THREE.Matrix4().makeTranslation(px, py, pz)).multiply(new THREE.Matrix4().makeRotationZ(angle)).invert());
      const p = local.intersectBox(v.model.box, new THREE.Vector3());
      const d = p ? p.distanceTo(local.origin) : Infinity;
      if (d < best) [best, hit] = [d, v.index];
    }
    if (hit >= 0) this.#events.onPickPiece(hit);
  }
}

