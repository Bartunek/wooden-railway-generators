import { useEffect, useRef, useState } from "react";
import { CATALOG } from "../../../shared/catalog.ts";
import { measure } from "../../../shared/hints.ts";
import * as app from "../state/app.ts";
import { showNumber, showSize, check } from "../state/fit.ts";
import type { DrawStyle, SectionAxis, ShownPiece } from "../view/input.ts";
import { MOODS, type MoodName } from "../view/moods.ts";
import type { ViewName } from "../view/rig.ts";
import { Viewer } from "../view/Viewer.ts";
import { goToParam } from "./Fit.tsx";
import { Icon } from "./icons.tsx";
import { cx } from "./words.ts";

export const calm = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const viewerRef: { current: Viewer | null } = { current: null };

/** Pieces that have a model, each with the colours being edited. */
function shownPieces(s: app.AppState): ShownPiece[] {
  const { layout, ids, selected } = s.history.present;
  const list = s.view.scope === "piece" ? [selected] : layout.pieces.map((_, i) => i);
  return list.flatMap((i) => {
    const { model } = app.buildOf(ids[i]!);
    return model ? [{ id: ids[i]!, index: i, model, spec: model.spec, colors: layout.pieces[i]!.spec.colors }] : [];
  });
}

/** Whole seconds since something began. */
function useSeconds(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    setSeconds(0);
    if (!running) return;
    const start = performance.now();
    const timer = setInterval(() => setSeconds(Math.floor((performance.now() - start) / 1000)), 500);
    return () => clearInterval(timer);
  }, [running]);
  return seconds;
}

const VIEW_NAMES: [ViewName, string][] = [["iso", "Iso"], ["front", "Front"], ["side", "Side"], ["top", "Top"]];
const STYLES: [DrawStyle, string][] = [["shaded", "Shaded"], ["lines", "Lines"], ["hidden", "Hidden lines"]];

export function Stage({ onThumbs }: { onThumbs(thumbs: Record<string, string>): void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  /** Counts up to put a new canvas and a new 3D view in place. */
  const [life, setLife] = useState(0);
  const lostAt = useRef(0);
  const [named, setNamed] = useState<ViewName | null>(null);
  const s = app.useApp((x) => x);
  const { view } = s;
  const { layout, ids, selected } = s.history.present;
  const technical = view.mode === "technical";
  const shown = shownPieces(s);
  const { spec } = layout.pieces[selected]!;
  const relevant = view.scope === "piece" ? [selected] : ids.map((_, i) => i);
  const states = relevant.map((i) => app.buildOf(ids[i]!));
  const busy = states.filter((b) => b.busy).length;
  const error = states.find((b) => b.error)?.error ?? null;
  const impossible = check(spec).issues.length > 0;

  useEffect(() => {
    try {
      viewer.current = viewerRef.current = new Viewer(canvas.current!, overlay.current!, {
        onView: setNamed,
        onPickPiece: (i) => app.selectPiece(i),
        onPickParam: goToParam,
        onPickEnd: ({ piece, end }) => {
          const { history, target } = app.getState();
          const id = history.present.ids[piece]!;
          app.set({ target: target?.id === id && target.end === end ? null : { id, end } });
        },
        bars: () => {
          const all = canvas.current!.getBoundingClientRect();
          const boxes = (names: string[]) => names.flatMap((n) => canvas.current!.closest(".stage")!.querySelector(n)?.getBoundingClientRect() ?? []).filter((r) => r.bottom > all.top && r.top < all.bottom);
          return { top: Math.max(0, ...boxes([".stage-top", ".stage-views"]).map((r) => r.bottom - all.top)), bottom: Math.max(0, ...boxes([".stage-tools", ".title-block"]).map((r) => all.bottom - r.top)) };
        },
        onLost: () => {
          // Once is an accident and mends itself. Twice in a row would go on for ever.
          const again = performance.now() - lostAt.current < 20_000 && lostAt.current > 0;
          lostAt.current = performance.now();
          if (again) setFailed("The graphics card stopped the 3D view twice. Close other programs that use it, then start the view again. Your layout is saved.");
          else {
            setLife((n) => n + 1);
            app.notify("info", "The graphics card stopped the 3D view. It was started again.");
          }
        },
      });
    } catch {
      setFailed("This browser cannot show 3D graphics. Turn on hardware acceleration, or use another browser. You can still change sizes and export.");
    }
    void document.fonts.load('600 15px "National Park Variable"').then(() => viewer.current?.refresh());
    return () => { viewer.current?.dispose(); viewer.current = viewerRef.current = null; };
  }, [life]);

  useEffect(() => {
    // The old picture stays until there is something new to show.
    if (shown.length === 0 && viewer.current?.input) return;
    viewer.current?.show({ ...view, pieces: shown, layout, selected, target: s.target && ids.includes(s.target.id) ? { piece: ids.indexOf(s.target.id), end: s.target.end } : null, hidden: s.hidden, highlight: s.highlight, param: s.param });
  }, [s.history.present, s.models, view, s.hidden, s.highlight, s.param, s.target, life]);

  // Small pictures for the strip, one at a time while nothing else happens.
  const thumbs = useRef<Record<string, { key: string; url: string }>>({});
  useEffect(() => {
    if (s.live) return;
    const timer = setTimeout(() => {
      let changed = false;
      const next: typeof thumbs.current = {};
      for (const [i, id] of ids.entries()) {
        const { model } = app.buildOf(id);
        const old = thumbs.current[id];
        if (!model || !viewer.current?.input) { if (old) next[id] = old; continue; }
        const { colors } = layout.pieces[i]!.spec;
        const key = model.id + JSON.stringify(colors);
        if (old?.key === key) { next[id] = old; continue; }
        const same = Object.values({ ...thumbs.current, ...next }).find((t) => t.key === key);
        next[id] = same ?? { key, url: viewer.current.thumbnail({ id, index: i, model, spec: model.spec, colors }, 208, 116) };
        changed = true;
      }
      if (Object.keys(thumbs.current).some((id) => !next[id])) changed = true;
      thumbs.current = next;
      if (changed) onThumbs(Object.fromEntries(Object.entries(next).map(([id, t]) => [id, t.url])));
    }, 350);
    return () => clearTimeout(timer);
  }, [s.history.present, s.models, s.live]);

  const look = (name: ViewName) => viewer.current?.look(name, calm() ? 0 : 420);
  const box = shown[0]?.model.box;
  const middleOf = (axis: SectionAxis) => (box ? Math.round(axis === "z" && box.max.z < 20 ? box.max.z - 1.5 : (box.min[axis] + box.max[axis]) / 2) : 0);
  const range = (axis: SectionAxis): [number, number] => (box ? [Math.ceil(box.min[axis]) + 1, Math.floor(box.max[axis]) - 1] : [-40, 40]);
  // The drawing and its title block always speak of the same model, also while a new one is being built.
  const drawn = shown[0]?.spec ?? null;
  const m = drawn ? measure(drawn) : null;
  const seconds = useSeconds(busy > 0);

  return (
    <div className={cx("stage", technical ? "technical" : "realistic", view.mood)}>
      <div className="canvas-host" key={life}>
        <canvas ref={canvas} tabIndex={0} role="img" aria-label={`3D picture of ${view.scope === "piece" ? spec.name : "the whole layout"}. Arrow keys turn it, plus and minus zoom, 0 shows all of it.`} data-ready={shown.length > 0 && !busy} />
        <canvas ref={overlay} className="overlay" aria-hidden="true" />
      </div>

      <div className="stage-top">
        <div className="segments big" role="group" aria-label="Kind of picture">
          <button type="button" aria-pressed={!technical} onClick={() => app.setView({ mode: "realistic" })}>Realistic</button>
          <button type="button" aria-pressed={technical} onClick={() => app.setView({ mode: "technical" })}>Technical</button>
        </div>
        <div className="segments" role="group" aria-label="What to show">
          <button type="button" aria-pressed={view.scope === "piece"} onClick={() => app.setView({ scope: "piece" })}>This piece</button>
          <button type="button" aria-pressed={view.scope === "layout"} onClick={() => app.setView({ scope: "layout" })}>Whole layout</button>
        </div>
      </div>

      <div className="stage-views" role="group" aria-label="Look from">
        {VIEW_NAMES.map(([key, label]) => <button key={key} type="button" aria-pressed={named === key} onClick={() => look(key)}>{label}</button>)}
        <button type="button" title="Show all of it" aria-label="Show all of it" onClick={() => viewer.current?.fit(calm() ? 0 : 300)}><Icon name="fit" size={16} /></button>
      </div>

      <div className="stage-tools">
        {technical ? (
          <>
            <div className="segments" role="group" aria-label="Drawing style">{STYLES.map(([key, label]) => <button key={key} type="button" aria-pressed={view.style === key} onClick={() => app.setView({ style: key })}>{label}</button>)}</div>
            <label className="check"><input type="checkbox" checked={view.dimensions} onChange={(e) => app.setView({ dimensions: e.target.checked })} />Dimensions</label>
            {view.scope === "piece" ? (
              <>
                <label className="check" title="The space bought trains need over the track"><input type="checkbox" checked={view.clearance} onChange={(e) => app.setView({ clearance: e.target.checked })} />Space for trains</label>
                <label className="check"><input type="checkbox" checked={view.section !== null} onChange={(e) => app.setView({ section: e.target.checked ? { axis: "z", at: middleOf("z") } : null })} />Section</label>
                {view.section && (
                  <span className="section-tools">
                    <select aria-label="Cut direction" value={view.section.axis} onChange={(e) => { const axis = e.target.value as SectionAxis; app.setView({ section: { axis, at: middleOf(axis) } }); }}>
                      <option value="y">Lengthwise</option><option value="x">Across</option><option value="z">Level</option>
                    </select>
                    <input type="range" aria-label="Cut position" min={range(view.section.axis)[0]} max={range(view.section.axis)[1]} step={0.5} value={view.section.at} onChange={(e) => app.setView({ section: { ...view.section!, at: Number(e.target.value) } })} />
                    <output>{showNumber(view.section.at)}</output>
                  </span>
                )}
                {spec.archetype === "buffer" || spec.archetype === "roadcrossing" ? <label className="check explode">Explode<input type="range" min={0} max={1} step={0.02} value={view.explode} onChange={(e) => app.setView({ explode: Number(e.target.value) })} /></label> : null}
              </>
            ) : null}
            <label className="check" title="Bought track at the open ends"><input type="checkbox" checked={view.neighbours} onChange={(e) => app.setView({ neighbours: e.target.checked })} />Bought track</label>
          </>
        ) : (
          <>
            <div className="segments" role="group" aria-label="Light">{(Object.keys(MOODS) as MoodName[]).map((key) => <button key={key} type="button" title={MOODS[key].note} aria-pressed={view.mood === key} onClick={() => app.setView({ mood: key })}>{MOODS[key].label}</button>)}</div>
            <label className="check" title="Bought track at the open ends"><input type="checkbox" checked={view.neighbours} onChange={(e) => app.setView({ neighbours: e.target.checked })} />Bought track</label>
            <label className="check" title="A toy train, for scale"><input type="checkbox" checked={view.train} onChange={(e) => app.setView({ train: e.target.checked })} />Train</label>
          </>
        )}
      </div>

      {technical && view.scope === "piece" && (
        <dl className="title-block">
          <div className="wide"><dt>Title</dt><dd>{spec.name || "No name"}</dd></div>
          <div><dt>Type</dt><dd>{CATALOG[(drawn ?? spec).archetype].label}</dd></div>
          <div><dt>Size</dt><dd>{m && drawn ? m.size.map(showSize).join(" × ") : "no model yet"}</dd></div>
          <div><dt>Units</dt><dd>mm</dd></div>
          <div className="wide"><dt>Heights from</dt><dd>the table</dd></div>
        </dl>
      )}

      <div className="stage-status" aria-live="polite">
        {busy > 0 && shown.length > 0 && <span className="working"><i />Updating{busy > 1 ? ` ${busy} pieces` : ""}{seconds > 2 ? `, ${seconds} s` : ""}</span>}
        {s.target && <span className="working pick"><Icon name="plus" size={14} />Pick a piece from the list: it goes to the red ring.</span>}
        {impossible && <button type="button" className="status-bad" onClick={() => app.set({ tab: "fit" })}><Icon name="bad" size={16} />Not possible like this. {shown.length > 0 && "You see the last good model."}</button>}
      </div>
      {shown.length === 0 && !failed && !error && (
        <div className="stage-empty">{!impossible && <span className="rail" aria-hidden="true"><i /></span>}<p>{impossible ? "There is no model yet, because these values cannot be built." : "Building the model."}</p>{!impossible && seconds > 2 && <p><strong>{seconds} s</strong> {seconds < 15 ? "The first model usually takes about two seconds. It takes longer while the computer is busy." : "Still working. On a very busy computer this can take a minute or more."}</p>}</div>
      )}
      {error && error.kind !== "offline" && !busy && (
        <div className="stage-error" role="alert"><h2>The model could not be built</h2><p>{error.message}</p>{error.issues.length > 0 && <ul>{error.issues.map((i) => <li key={i.path + i.message}>{i.message}</li>)}</ul>}<div><button type="button" className="button" onClick={app.retryBuilds}>Try again</button><button type="button" className="text-button" onClick={app.undo}>Undo the last change</button></div></div>
      )}
      {failed && <div className="stage-error" role="alert"><h2>No 3D view</h2><p>{failed}</p><div><button type="button" className="button" onClick={() => { setFailed(null); setLife((n) => n + 1); }}>Start the 3D view again</button><button type="button" className="text-button" onClick={() => location.reload()}>Reload the page</button></div></div>}
    </div>
  );
}
