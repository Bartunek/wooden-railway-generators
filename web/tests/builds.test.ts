import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { specFromPreset, type TrainSpec } from "../../shared/spec.ts";
import { Builds, type Wanted } from "../src/api/builds.ts";
import { ApiError } from "../src/api/types.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const fern = specFromPreset("steam-fern");
const spec = (wheelbase: number): TrainSpec => ({ ...fern, params: { ...fern.params, wheelbase } });
const want = (wheelbase: number, more: Partial<Wanted> = {}): Wanted => ({ id: "a", spec: spec(wheelbase), live: false, valid: true, ...more });

function setup(keep = 24) {
  const calls: { wheelbase: number; signal: AbortSignal; done(): void; fail(e: Error): void }[] = [];
  const disposed: string[] = [];
  const builds = new Builds<string>({
    keep, onChange: () => undefined, dispose: (m) => disposed.push(m),
    build: (s, _detail, signal) => new Promise((resolve, reject) => {
      const { wheelbase } = s.params;
      calls.push({ wheelbase, signal, done: () => resolve(`m${wheelbase}`), fail: reject });
      signal.addEventListener("abort", () => reject(new DOMException("x", "AbortError")));
    }),
  });
  const finish = async (i: number) => { calls[i]!.done(); await vi.advanceTimersByTimeAsync(0); };
  return { builds, calls, disposed, finish };
}

describe("Builds", () => {
  it("builds the first model at once and keeps it while the next one is made", async () => {
    const { builds, calls, finish } = setup();
    builds.want([want(34)]);
    await vi.advanceTimersByTimeAsync(0);
    await finish(0);
    expect(builds.get("a")).toMatchObject({ model: "m34", busy: false });
    builds.want([want(36)]);
    expect(builds.get("a")).toMatchObject({ model: "m34", busy: true });
    await vi.advanceTimersByTimeAsync(200);
    await finish(1);
    expect(builds.get("a")).toMatchObject({ model: "m36", busy: false });
    expect(calls).toHaveLength(2);
  });
  it("gathers fast changes and asks only for the last", async () => {
    const { builds, calls, finish } = setup();
    builds.want([want(34)]);
    await vi.advanceTimersByTimeAsync(0);
    await finish(0);
    for (const w of [35, 36, 37]) { builds.want([want(w)]); await vi.advanceTimersByTimeAsync(20); }
    await vi.advanceTimersByTimeAsync(300);
    expect(calls.map((c) => c.wheelbase)).toEqual([34, 37]);
  });
  it("still shows something during a long drag", async () => {
    const { builds, calls, finish } = setup();
    builds.want([want(34)]);
    await vi.advanceTimersByTimeAsync(0);
    await finish(0);
    for (let i = 1; i <= 30; i++) { builds.want([want(34 + i / 10, { live: true })]); await vi.advanceTimersByTimeAsync(30); }
    expect(calls.length).toBeGreaterThan(2);
    expect(calls.length).toBeLessThan(8);
  });
  it("cancels the older request and ignores its answer", async () => {
    const { builds, calls, finish } = setup();
    builds.want([want(34)]);
    await vi.advanceTimersByTimeAsync(0);
    builds.want([want(40)]);
    await vi.advanceTimersByTimeAsync(300);
    expect(calls[0]!.signal.aborted).toBe(true);
    await finish(1);
    await finish(0);
    expect(builds.get("a").model).toBe("m40");
  });
  it("keeps the last good model when values are impossible or a build fails", async () => {
    const { builds, calls, finish } = setup();
    builds.want([want(34)]);
    await vi.advanceTimersByTimeAsync(0);
    await finish(0);
    builds.want([want(200, { valid: false })]);
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toHaveLength(1);
    expect(builds.get("a")).toMatchObject({ model: "m34", busy: false });
    builds.want([want(44)]);
    await vi.advanceTimersByTimeAsync(300);
    calls[1]!.fail(new ApiError("server", "failed", "No."));
    await vi.advanceTimersByTimeAsync(0);
    expect(builds.get("a")).toMatchObject({ model: "m34", busy: false, error: { message: "No." } });
    builds.retry([want(44)]);
    await vi.advanceTimersByTimeAsync(300);
    await finish(2);
    expect(builds.get("a")).toMatchObject({ model: "m44", error: null });
  });
  it("shares one request between equal vehicles until the last one leaves", async () => {
    const { builds, calls } = setup();
    builds.want([want(34), want(34, { id: "b" })]);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    builds.want([want(34)]);
    expect(calls[0]!.signal.aborted).toBe(false);
    builds.want([]);
    expect(calls[0]!.signal.aborted).toBe(true);
  });
  it("reuses finished models, and frees old ones that are not on screen", async () => {
    const { builds, calls, disposed, finish } = setup(1);
    for (const [i, w] of [34, 35, 36].entries()) { builds.want([want(w)]); await vi.advanceTimersByTimeAsync(300); await finish(i); }
    expect(disposed).toEqual(["m34"]);
    builds.want([want(35)]);
    expect(builds.get("a")).toMatchObject({ model: "m35", busy: false });
    expect(calls).toHaveLength(3);
  });
  it("always ends with the newest model, whatever the order of events", async () => {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let round = 0; round < 60; round++) {
      const builds = new Builds<string>({
        keep: 2, onChange: () => undefined, dispose: () => undefined,
        build: (s, detail, signal) => new Promise((resolve, reject) => {
          const timer = setTimeout(() => resolve(`${detail}${s.params.wheelbase}`), random() * 700);
          signal.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("x", "AbortError")); });
        }),
      });
      for (let i = 0; i < 25; i++) {
        builds.want([want(30 + Math.floor(random() * 4), { live: random() < 0.6, valid: random() < 0.85 }), want(30 + Math.floor(random() * 4), { id: "b" })]);
        await vi.advanceTimersByTimeAsync(random() * 250);
      }
      builds.want([want(33), want(32, { id: "b" })]);
      await vi.advanceTimersByTimeAsync(3000);
      expect(builds.get("a")).toMatchObject({ model: "fine33", busy: false, error: null });
      expect(builds.get("b")).toMatchObject({ model: "fine32", busy: false, error: null });
    }
  });
});
