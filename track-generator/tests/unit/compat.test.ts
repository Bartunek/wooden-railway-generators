import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COMPAT, DOCUMENTED_JOINTS, SMALL_PARTS_CYLINDER, SOURCES, STRAIGHTS, type Quantity, type SourceId } from "../../shared/compat.ts";

const read = (name: string) => readFileSync(new URL(`../../docs/research/${name}`, import.meta.url), "utf8");
const [trains, track] = [read("brio-dimensions.md"), read("track-dimensions.md")];
const research = JSON.parse(/```json\r?\n([\s\S]*?)```/.exec(trains)![1]!) as Record<string, any>;
const at = (path: string): any => path.split(".").reduce<any>((node, key) => node?.[key], research);
const quantities = Object.entries(COMPAT) as [string, Quantity][];

describe("compat table against the research", () => {
  it.each(quantities.filter(([, q]) => q.research.length > 0))("%s agrees with the JSON block", (_key, q) => {
    for (const ref of q.research) {
      const json = at(ref.path);
      const offset = ref.datum === "track-top" ? research["track"].groove_depth.nominal : 0;
      expect(q.nominal).toBeCloseTo(json.nominal + offset, 9);
      expect(q.min).toBeCloseTo(json.min + offset, 9);
      expect(q.max).toBeCloseTo(json.max + offset, 9);
      expect(q.confidence).toBe(json.confidence);
    }
  });
  it("covers every size of the track in the research", () => {
    const mapped = quantities.flatMap(([, q]) => q.research.map((r) => r.path));
    for (const [key, value] of Object.entries(research["track"])) if ("nominal" in (value as object)) expect(mapped).toContain(`track.${key}`);
    expect(STRAIGHTS.common).toEqual(research["track"].straight_lengths.values);
    const c = research["safety"].small_parts_cylinder;
    expect(SMALL_PARTS_CYLINDER).toEqual({ diameter: c.diameter, depthMin: c.depth_min, depthMax: c.depth_max });
  });
  it("only cites addresses that appear in the research", () => {
    for (const id of Object.keys(SOURCES) as SourceId[]) if (SOURCES[id].url) expect(trains + track, id).toContain(SOURCES[id].url!.replace("/blob/HEAD/src/train_tracks_generator.scad", ""));
  });
  it("lists the published joints as the research has them", () => {
    for (const j of DOCUMENTED_JOINTS) for (const v of [...Object.values(j.peg ?? {}), ...Object.values(j.socket ?? {})]) if (v !== 12.6) expect(track, `${j.label}: ${v}`).toContain(String(v));
  });
});
