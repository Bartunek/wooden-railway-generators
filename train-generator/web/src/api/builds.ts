/**
 * Keeps one model per vehicle up to date. Changes are gathered for a moment, only the newest request of a vehicle
 * counts, and the last good model stays until its successor is ready. No DOM, no three.js.
 */
import type { TrainSpec } from "../../../shared/spec.ts";
import { shapeKey } from "../state/doc.ts";
import { ApiError, type Detail } from "./types.ts";

export interface Wanted {
  id: string;
  spec: TrainSpec;
  /** The value is still being dragged. */
  live: boolean;
  /** False while the values are impossible: keep what is there. */
  valid: boolean;
}

export interface VehicleState<M> {
  /** The model to show, maybe an older one. */
  model: M | null;
  /** The spec that model was built from. */
  spec: TrainSpec | null;
  busy: boolean;
  error: ApiError | null;
}

interface Slot<M> extends VehicleState<M> {
  key: string | null;
  asked: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  running: AbortController | null;
}

export interface BuildsOptions<M> {
  build(spec: TrainSpec, detail: Detail, signal: AbortSignal): Promise<M>;
  dispose(model: M): void;
  onChange(): void;
  pause?: number;
  maxPause?: number;
  /** Models kept for going back to, beyond those on screen. */
  keep?: number;
}

const message = (error: unknown): ApiError => (error instanceof ApiError ? error : new ApiError("server", "failed", error instanceof Error ? error.message : "The model could not be read."));

export class Builds<M> {
  readonly #o: Required<BuildsOptions<M>>;
  readonly #slots = new Map<string, Slot<M>>();
  /** Oldest first. */
  readonly #cache = new Map<string, M>();
  readonly #shared = new Map<string, { promise: Promise<M>; controller: AbortController; users: number }>();

  constructor(options: BuildsOptions<M>) {
    this.#o = { pause: 110, maxPause: 400, keep: 24, ...options };
  }

  want(list: Wanted[]): void {
    let changed = false;
    const ids = new Set(list.map((w) => w.id));
    for (const [id, slot] of this.#slots)
      if (!ids.has(id)) {
        this.#stop(slot);
        this.#slots.delete(id);
        changed = true;
      }
    for (const w of list) changed = this.#wantOne(w) || changed;
    this.#trim();
    if (changed) this.#o.onChange();
  }

  get(id: string): VehicleState<M> {
    return this.#slots.get(id) ?? { model: null, spec: null, busy: false, error: null };
  }

  /** Tries failed builds again. */
  retry(list: Wanted[]): void {
    for (const slot of this.#slots.values()) if (slot.error) slot.key = null;
    this.want(list);
  }

  #wantOne({ id, spec, live, valid }: Wanted): boolean {
    let slot = this.#slots.get(id);
    const isNew = !slot;
    if (!slot) this.#slots.set(id, (slot = { key: null, asked: 0, timer: undefined, running: null, model: null, spec: null, busy: false, error: null }));
    if (!valid) {
      const wasBusy = slot.busy;
      this.#stop(slot);
      slot.key = null;
      return isNew || wasBusy;
    }
    const detail: Detail = live ? "draft" : "fine";
    const shape = shapeKey(spec);
    const key = `${detail}:${shape}`;
    if (slot.key === key || (live && slot.key === `fine:${shape}`)) return isNew;
    slot.key = key;
    const ready = this.#cache.get(`fine:${shape}`) ?? this.#cache.get(key);
    if (ready !== undefined) {
      this.#stop(slot);
      Object.assign(slot, { model: ready, spec, busy: false, error: null });
      return true;
    }
    clearTimeout(slot.timer);
    const now = Date.now();
    if (!slot.busy || slot.timer === undefined) slot.asked = now;
    slot.busy = true;
    slot.error = null;
    const wait = slot.model === null || !live ? (slot.model === null ? 0 : this.#o.pause) : Math.max(0, Math.min(this.#o.pause, slot.asked + this.#o.maxPause - now));
    slot.timer = setTimeout(() => {
      slot.timer = undefined;
      void this.#run(slot, spec, detail, key);
    }, wait);
    return true;
  }

  async #run(slot: Slot<M>, spec: TrainSpec, detail: Detail, key: string): Promise<void> {
    slot.running?.abort();
    const mine = (slot.running = new AbortController());
    try {
      const model = await this.#fetch(key, spec, detail, mine.signal);
      if (mine.signal.aborted) return;
      Object.assign(slot, { model, spec, error: null });
      // Something newer may already be waiting for its turn.
      slot.busy = slot.timer !== undefined;
    } catch (error) {
      if (mine.signal.aborted) return;
      slot.error = message(error);
      slot.busy = slot.timer !== undefined;
    }
    slot.running = null;
    this.#trim();
    this.#o.onChange();
  }

  /** Equal vehicles share one request, which is cancelled when nobody waits for it any more. */
  async #fetch(key: string, spec: TrainSpec, detail: Detail, signal: AbortSignal): Promise<M> {
    let shared = this.#shared.get(key);
    if (!shared) {
      const controller = new AbortController();
      const promise = this.#o.build(spec, detail, controller.signal).then((model) => {
        if (controller.signal.aborted) {
          this.#o.dispose(model);
          throw new DOMException("Cancelled", "AbortError");
        }
        this.#cache.set(key, model);
        return model;
      });
      shared = { promise, controller, users: 0 };
      this.#shared.set(key, shared);
      const forget = () => { if (this.#shared.get(key)?.promise === promise) this.#shared.delete(key); };
      promise.then(forget, forget);
    }
    const job = shared;
    job.users++;
    signal.addEventListener("abort", () => {
      if (--job.users > 0) return;
      job.controller.abort();
      if (this.#shared.get(key) === job) this.#shared.delete(key);
    }, { once: true });
    return job.promise;
  }

  #stop(slot: Slot<M>): void {
    clearTimeout(slot.timer);
    slot.timer = undefined;
    slot.running?.abort();
    slot.running = null;
    slot.busy = false;
  }

  #trim(): void {
    const shown = new Set([...this.#slots.values()].map((s) => s.model));
    let extra = [...this.#cache.values()].filter((m) => !shown.has(m)).length - this.#o.keep;
    for (const [key, model] of this.#cache) {
      if (extra <= 0) return;
      if (shown.has(model)) continue;
      this.#cache.delete(key);
      this.#o.dispose(model);
      extra--;
    }
  }
}
