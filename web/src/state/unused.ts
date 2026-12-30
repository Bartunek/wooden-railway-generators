/** Settings that do nothing with the present choices, and why. Pure. */
import { COUPLER_PARAMS } from "../../../shared/hints.ts";
import type { PieceSpec } from "../../../shared/spec.ts";

export function whyUnused(spec: PieceSpec, key: string): string | null {
  const o = spec.options;
  if (COUPLER_PARAMS.has(key) && o.coupler === "none") return "Not used without a coupler.";
  switch (key) {
    case "spokeCount": return o.wheelStyle === "spoked" ? null : "Only spoked wheels have spokes.";
    case "chimneyFlareAngle": return o["chimneyStyle"] === "flared" ? null : "Only a flared chimney uses this.";
    case "domeDiameter": case "domeHeight": return o["domes"] === 0 ? "There are no domes." : null;
    case "exhaustHeight": case "exhaustDiameter": return o["exhaust"] === false ? "There is no exhaust." : null;
    case "fanHeight": return o["roofFans"] === 0 ? "There are no roof fans." : null;
    case "pantographHeight": return o["pantographs"] === 0 ? "There is no pantograph." : o["pantographState"] === "folded" ? "A folded pantograph lies flat." : null;
    case "pantographWidth": case "pantographState": return o["pantographs"] === 0 ? "There is no pantograph." : null;
    case "lanternHeight": return o["lantern"] === false ? "There is no roof lantern." : null;
    case "pickupHeight": return o["pickup"] === "none" ? "There is no current pickup." : null;
    case "clerestoryHeight": return o["clerestory"] === false ? "There is no raised roof." : null;
    case "roofWalkHeight": return o["roofWalk"] === false ? "There is no roof walk." : null;
    case "stakeDiameter": return o["stakesPerSide"] === 0 ? "There are no stakes." : null;
    case "ribDepth": return o["ribs"] === 0 ? "There are no ribs." : null;
    case "doorWidth": return o["doors"] === false ? "There are no doors." : null;
    // A flat wagon only reaches this height with its stakes.
    case "height": return spec.archetype === "flat" && o["stakesPerSide"] === 0 ? "Without stakes, only the deck and the load decide the height." : null;
    case "loadAngle": return o["load"] === "none" ? "There is no load." : o["load"] === "wood" ? "Only a heap of coal has slopes." : null;
    case "loadHeight": case "loadLength": return o["load"] === "none" ? "There is no load." : null;
    default: return null;
  }
}
