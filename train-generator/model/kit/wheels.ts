/** Wheels and axles. Wheels are flangeless discs that run in the grooves of the track. */
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder } from "../builder.ts";
import { AXLES, WHEELS } from "./names.ts";

export function wheelParams(b: Builder, spec: TrainSpec): void {
  b.derive("axleHeight", "wheelDiameter / 2", "Axle centre above the groove floor");
  b.derive("axleLength", "gauge + hubWidth", "From outer hub face to outer hub face");
  b.derive("axleBore", "axleDiameter + axleClearance", "Bore the axle turns in");
  b.derive("wheelBore", spec.options.assembly === "printed-axle" ? "axleDiameter + 2 * printClearance" : "axleDiameter",
    spec.options.assembly === "printed-axle" ? "Glue fit on the printed axle" : "Press fit on the axle: ream it if your printer makes holes too small");
  b.derive("wheelRim", "max(1.8 mm, wheelEdgeRadius + 0.6 mm)", "Thickness of the rim");
}

export function wheels(b: Builder, spec: TrainSpec): void {
  const bought = spec.options.assembly === "bought-wheels";
  const [wheel, ...others] = WHEELS;
  const [x, y, z] = ["wheelbase / 2", "gauge / 2", "axleHeight"];
  const disc = (width: string) => ({ base: [x, `${y} - (${width}) / 2`, z] as [string, string, string], axis: "Y" as const, h: width });

  b.cylinder("Tread", { body: wheel }, { ...disc("wheelWidth"), r: "wheelDiameter / 2" });
  b.round("Tread edges", wheel, "wheelEdgeRadius", [[x, `${y} - wheelWidth / 2`, "wheelDiameter"], [x, `${y} + wheelWidth / 2`, "wheelDiameter"]]);
  if (spec.options.wheelStyle === "spoked") {
    b.count("spokes", Number(spec.options.spokeCount), "Number of spokes, a whole number");
    b.derive("spokeWidth", "min(2.4 mm, 0.8 * pi * hubDiameter / spokes)", "Width of a spoke");
    b.derive("spokeDepth", "0.7 * wheelWidth", "Thickness of the spokes along the axle");
    b.cylinder("Wheel opening", { cut: wheel }, { ...disc("wheelWidth + 2 mm"), r: "wheelDiameter / 2 - wheelRim" });
    b.box("Spoke", { join: wheel }, [x, `${x} + wheelDiameter / 2 - wheelRim + 0.5 mm`], [`${y} - spokeDepth / 2`, `${y} + spokeDepth / 2`], [`${z} - spokeWidth / 2`, `${z} + spokeWidth / 2`]);
    b.repeatRound("Spokes", ["Spoke"], { origin: [x, y, z], dir: [0, 1, 0] }, "spokes");
  } else {
    b.derive("wheelDish", "0.2 * wheelWidth", "Depth of the hollow between rim and hub, on each side");
    const hollow = { r: "wheelDiameter / 2 - wheelRim", h: "wheelDish + 1 mm" };
    b.cylinder("Wheel hollow outside", { cut: wheel }, { ...hollow, base: [x, `${y} + wheelWidth / 2 - wheelDish`, z], axis: "Y" });
    b.cylinder("Wheel hollow inside", { cut: wheel }, { ...hollow, base: [x, `${y} - wheelWidth / 2 + wheelDish`, z], axis: "-Y" });
  }
  b.cylinder("Hub", { join: wheel }, { ...disc("hubWidth"), r: "hubDiameter / 2" });
  b.round("Hub edges", wheel, "min(0.4 mm, (hubDiameter - wheelBore) / 6, 0.6 * ((hubWidth - wheelWidth) / 2 + 0.15 * wheelWidth))", [[x, `${y} + hubWidth / 2`, `${z} + hubDiameter / 2`], [x, `${y} - hubWidth / 2`, `${z} + hubDiameter / 2`]]);
  b.cylinder("Wheel bore", { cut: wheel }, { ...disc("hubWidth + 2 mm"), r: "wheelBore / 2" });

  b.mirror("Right front wheel", [wheel], "XZ", [others[0]]);
  b.mirror("Rear wheels", [wheel, others[0]], "YZ", [others[1], others[2]]);
  const size = `${b.v("wheelDiameter")} mm wheels with a ${b.v("wheelWidth")} mm tread`;
  b.part(wheel, {
    label: "Wheel", slot: "wheels", role: "wheel", copies: others,
    ...(bought
      ? { purchase: `Bought wheel sets with axles: ${size}, ${b.v("axleDiameter")} mm axles, ${round(b.v("gauge"))} mm between the tread centres` }
      : {
          print: {
            at: [x, `${y} + hubWidth / 2`, `${z} + (hubDiameter + wheelBore) / 4`], down: "Y",
            supports: b.v("hubWidth - wheelWidth") > 0.1 ? "small" : "none",
            note: b.v("hubWidth - wheelWidth") > 0.1 ? "Lies on its hub; the rim floats just above the bed, so use supports or a raft there. Two halves glued together also work." : "Lies flat, no supports.",
          },
        }),
  });
  b.zone(wheel, "wheel-bore", [x, y, z], "Y", "wheelBore", "hubWidth");
  b.zone(wheel, "wheel-tread", [x, y, z], "Y", "wheelDiameter", "wheelWidth", "Must stay round, and no wider than this.");
}

export function axles(b: Builder, spec: TrainSpec): void {
  const printed = spec.options.assembly === "printed-axle";
  const [front, rear] = AXLES;
  b.cylinder("Axle", { body: front }, { base: ["wheelbase / 2", "-axleLength / 2", "axleHeight"], axis: "Y", r: "axleDiameter / 2", h: "axleLength" });
  if (printed) {
    b.derive("axleFlat", "0.12 * axleDiameter", "Depth of the flat that the printed axle lies on");
    b.box("Axle flat", { cut: front }, ["(wheelbase - axleDiameter) / 2 - 1 mm", "(wheelbase + axleDiameter) / 2 + 1 mm"], ["-axleLength / 2 - 1 mm", "axleLength / 2 + 1 mm"], ["axleHeight - axleDiameter / 2 - 1 mm", "axleHeight - axleDiameter / 2 + axleFlat"]);
  } else b.round("Axle ends", front, "0.3 mm", [["wheelbase / 2", "-axleLength / 2", "axleHeight + axleDiameter / 2"], ["wheelbase / 2", "axleLength / 2", "axleHeight + axleDiameter / 2"]]);
  b.mirror("Rear axle", [front], "YZ", [rear]);
  const rod = `Steel rod ${round(b.v("axleDiameter"))} mm, cut to ${round(b.v("axleLength"))} mm`;
  b.part(front, {
    label: "Axle", slot: "axles", role: "axle", copies: [rear],
    ...(printed
      ? { print: { at: ["wheelbase / 2", 0, "axleHeight - axleDiameter / 2 + axleFlat"], down: "-Z", note: "Print lying on its flat with 100 % infill, so the layers run along the axle. Glue the wheels on." } }
      : { purchase: spec.options.assembly === "steel-pin" ? rod : "Comes with the bought wheel sets" }),
  });
}

const round = (value: number): number => Math.round(value * 100) / 100;
