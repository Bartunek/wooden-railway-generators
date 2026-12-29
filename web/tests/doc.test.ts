import { describe, expect, it } from "vitest";
import { specFromPreset } from "../../shared/spec.ts";
import * as doc from "../src/state/doc.ts";

const names = (d: doc.Doc) => d.train.vehicles.map((v) => v.name);
const three = () => doc.docOf({ version: 1, name: "T", vehicles: ["steam-fern", "boxcar-orchard", "tanker-milk-run"].map(specFromPreset) }, 1);

describe("history", () => {
  it("undoes and redoes", () => {
    let h = doc.start(doc.firstDoc());
    const wheelbase = () => doc.current(h.present).params.wheelbase;
    const first = wheelbase();
    h = doc.edit(h, doc.setParam(h.present, 0, "wheelbase", 40));
    h = doc.edit(h, doc.setParam(h.present, 0, "wheelbase", 41));
    h = doc.undo(h);
    expect(wheelbase()).toBe(40);
    h = doc.undo(doc.undo(h));
    expect(wheelbase()).toBe(first);
    h = doc.redo(doc.redo(doc.redo(h)));
    expect(wheelbase()).toBe(41);
  });
  it("counts one drag as one step, and the next drag as another", () => {
    let h = doc.start(doc.firstDoc());
    for (const v of [35, 36, 37]) h = doc.edit(h, doc.setParam(h.present, 0, "wheelbase", v), "w");
    h = doc.settle(h);
    for (const v of [38, 39]) h = doc.edit(h, doc.setParam(h.present, 0, "wheelbase", v), "w");
    expect(h.past).toHaveLength(2);
    expect(doc.current(doc.undo(h).present).params.wheelbase).toBe(37);
  });
  it("drops the redo steps after a new edit, and does not record a selection", () => {
    let h = doc.start(three());
    h = doc.edit(h, doc.renameTrain(h.present, "A"));
    h = doc.select(doc.undo(h), 2);
    expect(h.past).toHaveLength(0);
    h = doc.edit(h, doc.renameTrain(h.present, "B"));
    expect(h.future).toHaveLength(0);
  });
});

describe("train", () => {
  it("moves vehicles and keeps the selected one selected", () => {
    const d = doc.moveVehicle(three(), 0, 2);
    expect(names(d)).toEqual(["Orchard", "Milk Run", "Fern"]);
    expect(doc.current(d).name).toBe("Orchard");
    expect(doc.moveVehicle(d, 0, -1)).toBe(d);
  });
  it("keeps ids in step with vehicles", () => {
    const d = three();
    const moved = doc.moveVehicle(d, 2, 0);
    expect(moved.ids).toEqual([d.ids[2], d.ids[0], d.ids[1]]);
    const copy = doc.duplicateVehicle(d, 1);
    expect(new Set(copy.ids).size).toBe(4);
    expect(copy.selected).toBe(2);
    expect(copy.train.vehicles[2]).toEqual(copy.train.vehicles[1]);
    expect(copy.train.vehicles[2]).not.toBe(copy.train.vehicles[1]);
  });
  it("never removes the last vehicle and never exceeds the limit", () => {
    let d = three();
    d = doc.removeVehicle(doc.removeVehicle(d, 0), 0);
    expect(names(d)).toEqual(["Milk Run"]);
    expect(doc.removeVehicle(d, 0)).toBe(d);
    for (let i = 0; i < 30; i++) d = doc.duplicateVehicle(d, 0);
    expect(d.train.vehicles).toHaveLength(20);
  });
  it("ignores names and colours in the shape", () => {
    const a = specFromPreset("steam-fern");
    expect(doc.shapeKey({ ...a, name: "x", colors: {} })).toBe(doc.shapeKey(a));
    expect(doc.shapeKey({ ...a, options: { ...a.options, domes: 0 } })).not.toBe(doc.shapeKey(a));
  });
});
