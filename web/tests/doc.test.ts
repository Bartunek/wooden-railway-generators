import { describe, expect, it } from "vitest";
import { placeLayout } from "../../shared/layout.ts";
import { MAX_PIECES, specFromPreset, validateLayout } from "../../shared/spec.ts";
import * as doc from "../src/state/doc.ts";

const sound = (d: doc.Doc): doc.Doc => {
  const checked = validateLayout(d.layout);
  if (!checked.ok) throw new Error(checked.errors.map((e) => `${e.path}: ${e.message}`).join("; "));
  expect(d.ids).toHaveLength(d.layout.pieces.length);
  expect(new Set(d.ids).size).toBe(d.ids.length);
  return d;
};
const one = (preset: string) => doc.docOf({ version: 1, name: "T", pieces: [{ spec: specFromPreset(preset), at: null }] });
const add = (d: doc.Doc, preset: string, wanted: Parameters<typeof doc.nextPlace>[2] = null) => { const s = specFromPreset(preset); return sound(doc.addPiece(d, s, doc.nextPlace(d, s, wanted))); };
const names = (d: doc.Doc) => d.layout.pieces.map((p) => p.spec.name);

describe("history", () => {
  it("counts one drag as one step, undoes and redoes", () => {
    let h = doc.start(one("curve-large"));
    const radius = () => doc.current(h.present).params["radius"];
    for (const v of [210, 211, 212]) h = doc.edit(h, doc.setParam(h.present, 0, "radius", v), "r");
    h = doc.settle(h);
    for (const v of [213, 214]) h = doc.edit(h, doc.setParam(h.present, 0, "radius", v), "r");
    expect(h.past).toHaveLength(2);
    h = doc.undo(h);
    expect(radius()).toBe(212);
    h = doc.undo(h);
    expect(radius()).toBe(202);
    h = doc.redo(doc.redo(h));
    expect(radius()).toBe(214);
  });
});

describe("laying track", () => {
  it("eight clicks on the large curve make a circle", () => {
    let d = one("curve-large");
    for (let i = 0; i < 7; i++) d = add(d, "curve-large");
    expect(placeLayout(d.layout).loops).toHaveLength(1);
    expect(placeLayout(d.layout).loops[0]!.miss).toBeLessThan(1e-6);
  });
  it("puts a peg into the socket that was clicked, and stands a support under a raised joint", () => {
    let d = one("switch-large");
    d = add(d, "straight-long", { id: d.ids[0]!, end: "A" });
    expect(d.layout.pieces[1]!.at).toEqual({ piece: 0, end: "A", own: "B" });
    d = add(d, "ramp-slim", { id: d.ids[0]!, end: "C" });
    d = add(d, "straight-long");
    d = add(d, "support-level");
    expect(d.layout.pieces[4]!.at).toEqual({ under: { piece: 2, end: "B" } });
    d = add(d, "plug-standard");
    expect(d.layout.pieces[5]!.at).toBeNull();
  });
  it("turns a piece round", () => {
    let d = add(one("straight-long"), "wye-small");
    const first = d.layout.pieces[1]!.at;
    d = sound(doc.turnPiece(d, 1));
    expect(d.layout.pieces[1]!.at).not.toEqual(first);
    d = sound(doc.turnPiece(doc.turnPiece(d, 1), 1));
    expect(d.layout.pieces[1]!.at).toEqual(first);
    expect(doc.canTurn(d, 0)).toBe(false);
  });
  it("closes the gap when a piece is removed, and puts it back", () => {
    let d = one("straight-long");
    for (const p of ["curve-large", "straight-short", "curve-small"]) d = add(d, p);
    const without = sound(doc.removePiece(d, 1));
    expect(names(without)).toEqual(["Long straight", "Short straight", "Small curve"]);
    expect(without.layout.pieces[1]!.at).toEqual({ piece: 0, end: "B", own: "A" });
    const back = sound(doc.restorePiece(without, d, d.ids[1]!));
    expect(back.layout).toEqual(d.layout);
  });
  it("removing the first piece leaves the others joined to each other", () => {
    let d = one("straight-long");
    for (const p of ["curve-large", "straight-short"]) d = add(d, p);
    const rest = sound(doc.removePiece(d, 0));
    expect(rest.layout.pieces.map((p) => p.at)).toEqual([null, { piece: 0, end: "B", own: "A" }]);
  });
  it("never removes the last piece and never exceeds the limit", () => {
    let d = one("straight-mini");
    expect(doc.removePiece(d, 0)).toBe(d);
    for (let i = 0; i < MAX_PIECES + 5; i++) d = doc.addPiece(d, specFromPreset("straight-mini"), null);
    expect(d.layout.pieces).toHaveLength(MAX_PIECES);
  });
  it("lets go of what cannot stay joined when a piece changes", () => {
    let d = one("switch-large");
    d = add(d, "curve-small", { id: d.ids[0]!, end: "C" });
    // A straight has no end C.
    const swapped = sound(doc.replacePiece(d, 0, specFromPreset("straight-long")));
    expect(swapped.layout.pieces[1]!.at).toBeNull();
    let w = one("wye-three");
    w = add(w, "curve-small", { id: w.ids[0]!, end: "D" });
    expect(sound(doc.setOption(w, 0, "middle", false)).layout.pieces[1]!.at).toBeNull();
  });
  it("joins a loose piece with its followers to a later one, and never to its own followers", () => {
    let d = one("straight-long");
    d = add(d, "curve-large");
    const lost = doc.addPiece(d, specFromPreset("straight-short"), null);
    const joined = sound(doc.joinPiece(lost, 0, { piece: 2, end: "B" }));
    expect(joined.layout.pieces.filter((p) => p.at === null)).toHaveLength(1);
    expect(names(joined)[0]).toBe("Short straight");
    expect(doc.joinPiece(d, 0, { piece: 1, end: "B" })).toBe(d);
  });
  it("stays sound through a thousand random edits", () => {
    let s = 5;
    const random = (n: number) => (s = (s * 48271) % 2147483647) % n;
    const presets = ["straight-long", "curve-small", "switch-small", "wye-three", "crossing-slant", "ramp-slim", "support-level", "buffer-red", "plug-standard", "double-short"];
    let d = one("switch-large");
    for (let i = 0; i < 1000; i++) {
      const at = random(d.layout.pieces.length);
      const before = d;
      switch (random(6)) {
        case 0: case 1: d = add(d, presets[random(presets.length)]!); break;
        case 2: d = doc.removePiece(d, at); break;
        case 3: d = doc.replacePiece(d, at, specFromPreset(presets[random(presets.length)]!)); break;
        case 4: d = doc.turnPiece(d, at); break;
        case 5: { const open = placeLayout(d.layout).open; const e = open[random(Math.max(1, open.length))]; if (e) d = doc.joinPiece(d, at, e); break; }
      }
      sound(d);
      if (random(9) === 0 && before.layout.pieces.length > 1) sound(doc.restorePiece(doc.removePiece(before, at), before, before.ids[at]!));
      if (d.layout.pieces.length > 18) d = one("switch-large");
    }
  });
  it("ignores names and colours in the shape", () => {
    const a = specFromPreset("switch-large");
    expect(doc.shapeKey({ ...a, name: "x", colors: {} })).toBe(doc.shapeKey(a));
    expect(doc.shapeKey({ ...a, options: { ...a.options, hand: "right" } })).not.toBe(doc.shapeKey(a));
  });
});
