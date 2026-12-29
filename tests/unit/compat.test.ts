import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  COMPAT, DOCUMENTED_TRACKS, FACTS, SOURCES, STRAIGHTS, aboveGrooveFloor, aboveTrackTop, type Quantity, type SourceId,
} from "../../shared/compat.ts";

const markdown = readFileSync(new URL("../../docs/research/brio-dimensions.md", import.meta.url), "utf8");
const research = JSON.parse(/```json\r?\n([\s\S]*?)```/.exec(markdown)![1]!) as Record<string, any>;
const at = (path: string): any => path.split(".").reduce<any>((node, key) => node?.[key], research);
const quantities = Object.entries(COMPAT) as [string, Quantity][];

/** Paths of every object in the block that carries a nominal value. */
function numericPaths(node: any, path = ""): string[] {
  if (node === null || typeof node !== "object" || Array.isArray(node)) return [];
  if ("nominal" in node) return [path];
  return Object.entries(node).flatMap(([k, v]) => numericPaths(v, path ? `${path}.${k}` : k));
}

describe("compat table against the research JSON", () => {
  it("covers every numeric quantity, and only existing ones", () => {
    const mapped = quantities.flatMap(([, q]) => q.research.map((r) => r.path));
    expect([...mapped].sort()).toEqual(numericPaths(research).sort());
  });

  it.each(quantities.filter(([, q]) => q.research.length > 0))("%s agrees", (_key, q) => {
    for (const ref of q.research) {
      const json = at(ref.path);
      const offset = ref.datum === "track-top" ? research.track.groove_depth.nominal : 0;
      expect(q.nominal).toBeCloseTo(json.nominal + offset, 9);
      expect(q.min).toBeCloseTo(json.min + offset, 9);
      expect(q.max).toBeCloseTo(json.max + offset, 9);
      expect(q.confidence).toBe(json.confidence);
      expect(q.derived ?? false).toBe(json.derived ?? false);
      // every *_z value in the research uses track top as zero and must be converted
      expect(ref.datum === "track-top").toBe(ref.path.includes("_z"));
    }
  });

  it("covers every non-numeric fact", () => {
    expect(STRAIGHTS.common).toEqual(research.track.straight_lengths.values);
    expect(STRAIGHTS.rare).toEqual(research.track.straight_lengths.rare);
    expect(FACTS.wheelFlange).toBe(research.wheel.flange.value);
    expect(FACTS.polarityFrontRearOpposite).toBe(research.coupler.polarity_front_rear_opposite.value);
    expect(FACTS.frontOutwardPole).toBe(research.coupler.front_outward_pole.value);
    expect(FACTS.fluxIndexLimitKG2mm2).toBe(research.safety.flux_index_limit_kG2mm2);
    const cyl = research.safety.small_parts_cylinder;
    expect(FACTS.smallPartsCylinder).toEqual({ diameter: cyl.diameter, depthMin: cyl.depth_min, depthMax: cyl.depth_max });
  });
});

describe("compat table quality", () => {
  it.each(quantities)("%s is ordered, documented and sourced", (key, q) => {
    expect(q.min).toBeLessThanOrEqual(q.nominal);
    expect(q.nominal).toBeLessThanOrEqual(q.max);
    expect(q.note.length).toBeGreaterThan(10);
    expect(q.sources.length).toBeGreaterThan(0);
    expect(key.endsWith("AboveGrooveFloor")).toBe(q.datum === "groove-floor");
  });

  it("only cites URLs that appear in the research", () => {
    for (const id of Object.keys(SOURCES) as SourceId[]) {
      const { url } = SOURCES[id];
      if (url) expect(markdown, id).toContain(url);
    }
  });

  it("converts datums explicitly", () => {
    expect(aboveGrooveFloor(10)).toBe(13);
    expect(aboveTrackTop(13)).toBe(10);
    expect(COMPAT.axleCentreAboveGrooveFloor.nominal).toBeCloseTo(COMPAT.wheelDiameter.nominal / 2, 9);
  });

  it("lists documented tracks inside the published groove ranges", () => {
    for (const t of DOCUMENTED_TRACKS) {
      expect(t.grooveWidth).toBeGreaterThanOrEqual(COMPAT.grooveWidth.min);
      expect(t.grooveSpacing).toBeGreaterThanOrEqual(COMPAT.grooveSpacing.min);
      expect(t.grooveSpacing).toBeLessThanOrEqual(COMPAT.grooveSpacing.max);
    }
  });
});
