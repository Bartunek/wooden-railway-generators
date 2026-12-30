/** Flat wagon: a boarded deck with stakes, loaded with planks, crates or pipes. */
import { DECK_BOARDS } from "../../shared/catalog.ts";
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder, Expr3, Span } from "../builder.ts";
import { roundedBox } from "../kit/bodywork.ts";
import { stack } from "../kit/cargo.ts";
import { declareChassis } from "../kit/chassis.ts";
import { dowelJoint } from "../kit/hardware.ts";
import { CHASSIS } from "../kit/names.ts";

const [DECK, PLANKS] = ["Deck", "Planks"];

export function flat(b: Builder, spec: TrainSpec): void {
  const o = spec.options;
  const stakes = Number(o["stakesPerSide"]);
  b.derive("deckBoards", `${DECK_BOARDS} mm`, "Thickness of the deck boards");
  b.derive("boardsTop", "deckHeight + deckBoards", "Top of the deck boards");
  roundedBox(b, DECK, ["-bodyLength / 2", "bodyLength / 2"], ["-bodyWidth / 2", "bodyWidth / 2"], ["deckHeight", "boardsTop"], "Z", "cornerRadius");
  const rim: Expr3[] = b.v("cornerRadius") >= 0.1 ? [["bodyLength / 2", 0, "boardsTop"]] : [["bodyLength / 2", 0, "boardsTop"], ["-bodyLength / 2", 0, "boardsTop"], [0, "bodyWidth / 2", "boardsTop"], [0, "-bodyWidth / 2", "boardsTop"]];
  b.round("Deck boards edge", DECK, "min(edgeRadius, 0.9 mm)", rim);
  if (o["plankGrooves"]) {
    b.count("deckGrooves", "max(1, floor((bodyLength - 2 * cornerRadius) / 7 mm))", "Grooves between the deck boards, a whole number");
    b.derive("deckGroovePitch", "(bodyLength - 2 * cornerRadius) / (deckGrooves + 1)", "Width of a deck board");
    const x = "cornerRadius - bodyLength / 2 + deckGroovePitch";
    b.box("Deck groove", { cut: DECK }, [`${x} - 0.35 mm`, `${x} + 0.35 mm`], ["-bodyWidth", "bodyWidth"], ["boardsTop - 0.5 mm", "boardsTop + 1 mm"]);
    b.repeat("Deck grooves", ["Deck groove"], [1, 0, 0], "deckGrooves", "deckGroovePitch");
  }

  for (const [end, sign] of [["front", ""], ["rear", "-"]] as const) dowelJoint(b, `Deck ${end}`, CHASSIS, DECK, [`${sign}bodyLength / 4`, 0, "deckHeight"], "1 mm");

  if (stakes > 0) {
    b.derive("stakeSide", "bodyWidth / 2 - stakeDiameter / 2 - 1.2 mm - printClearance", "Distance of the stakes from the middle");
    b.derive("stakeSpan", `bodyLength - 2 * max(0.5 * stakeDiameter + 1.4 mm + printClearance, 0.35 * cornerRadius + 0.5 * stakeDiameter + 1.2 mm + printClearance, cornerRadius)${stakes < 3 ? " - 0.24 * bodyLength" : ""}`, "From the first to the last stake");
    b.derive("stakePitch", stakes > 1 ? `stakeSpan / ${stakes - 1}` : "0 mm", "Distance between stakes");
    const names: string[] = [];
    for (let i = 0; i < stakes; i++)
      for (const [side, sign] of [["left", ""], ["right", "-1 * "]] as const) {
        const at = [`(${i - (stakes - 1) / 2}) * stakePitch`, `${sign}stakeSide`] as const;
        const name = `Stake ${side} ${i + 1}`;
        b.cylinder(`${name} hole`, { cut: DECK }, { base: [...at, "deckHeight - 1 mm"], axis: "Z", r: "stakeDiameter / 2 + printClearance", h: "deckBoards + 2 mm" });
        b.cylinder(name, { body: name }, { base: [...at, "deckHeight"], axis: "Z", r: "stakeDiameter / 2", h: "height - deckHeight" });
        b.round(`${name} top`, name, "min(1.2 mm, 0.35 * stakeDiameter)", [[`${at[0]} + stakeDiameter / 2`, at[1], "height"]]);
        names.push(name);
      }
    b.part(names[0]!, { label: "Stake", slot: "stakes", role: "detail", copies: names.slice(1), print: { at: [`${-(stakes - 1) / 2} * stakePitch`, "stakeSide", "deckHeight"], down: "-Z", note: "Print upright, or cut from round rod. Glue into the deck." } });
  }

  const load = o["load"];
  if (load !== "none") {
    b.derive("loadWidth", stakes > 0 ? "bodyWidth - 2 * stakeDiameter - 3 mm - 2 * printClearance" : "bodyWidth - 5 mm", "Width of the load");
    b.derive("loadTop", "boardsTop + loadHeight", "Top of the load");
    if (load === "planks") planks(b);
    else if (load === "crates") crates(b);
    else pipes(b);
  }
  b.part(DECK, { slot: "deck", role: "body", print: { at: [0, "0.3 * chassisWidth", "deckHeight"], down: "-Z", note: "Lies flat, no supports. Glue it onto the chassis." } });
  declareChassis(b, spec);
}

/** A stack of boards in one piece: grooves show the layers and the boards beside each other. */
function planks(b: Builder): void {
  const [x, y] = ["loadLength / 2", "loadWidth / 2"];
  b.box(PLANKS, { body: PLANKS }, [`-${x}`, x], [`-${y}`, y], ["boardsTop", "loadTop"]);
  b.count("plankLayers", "max(1, floor(loadHeight / 3.4 mm))", "Layers of planks, a whole number");
  b.derive("plankLayer", "loadHeight / plankLayers", "Thickness of a plank");
  b.count("planksAcross", "max(2, floor(loadWidth / 7.5 mm))", "Planks side by side, a whole number");
  b.derive("plankWidth", "loadWidth / planksAcross", "Width of a plank");
  const gap = (name: string, xs: Span, ys: Span, z: Span) => b.box(name, { cut: PLANKS }, xs, ys, z);
  if (b.v("plankLayers") > 1) {
    const z: Span = ["boardsTop + plankLayer - 0.4 mm", "boardsTop + plankLayer + 0.4 mm"];
    gap("Layer gap left", ["-bodyLength", "bodyLength"], [`${y} - 0.9 mm`, "bodyWidth"], z);
    gap("Layer gap right", ["-bodyLength", "bodyLength"], ["-bodyWidth", `0.9 mm - ${y}`], z);
    gap("Layer gap front", [`${x} - 0.9 mm`, "bodyLength"], ["-bodyWidth", "bodyWidth"], z);
    gap("Layer gap rear", ["-bodyLength", `0.9 mm - ${x}`], ["-bodyWidth", "bodyWidth"], z);
    b.repeat("Layer gaps", ["Layer gap left", "Layer gap right", "Layer gap front", "Layer gap rear"], [0, 0, 1], "plankLayers - 1", "plankLayer");
  }
  // Upright gaps: across the top, and down both ends
  const beside: Span = [`plankWidth - ${y} - 0.4 mm`, `plankWidth - ${y} + 0.4 mm`];
  gap("Plank gap top", ["-bodyLength", "bodyLength"], beside, ["loadTop - 0.9 mm", "loadTop + 1 mm"]);
  gap("Plank gap front", [`${x} - 0.9 mm`, "bodyLength"], beside, ["boardsTop - 1 mm", "loadTop + 1 mm"]);
  gap("Plank gap rear", ["-bodyLength", `0.9 mm - ${x}`], beside, ["boardsTop - 1 mm", "loadTop + 1 mm"]);
  b.repeat("Plank gaps", ["Plank gap top", "Plank gap front", "Plank gap rear"], [0, 1, 0], "planksAcross - 1", "plankWidth");
  b.part(PLANKS, { slot: "load", role: "cargo", print: { at: [0, 0, "boardsTop"], down: "-Z", note: "Lies flat, no supports." } });
}

/** A row of crates, tall and low in turn, with framed sides. */
function crates(b: Builder): void {
  const count = Math.max(1, Math.min(5, Math.round(b.v("loadLength") / Math.max(12, Math.min(b.v("loadWidth"), 1.1 * b.v("loadHeight"))))));
  b.derive("cratePitch", `(loadLength + 1 mm) / ${count}`, "Distance between crates");
  b.derive("crateLength", "cratePitch - 1 mm", "Length of a crate");
  const size = { tall: ["loadTop", "loadWidth / 2"], low: ["boardsTop + 0.72 * loadHeight", "0.43 * loadWidth"] } as const;
  const names = { tall: [] as string[], low: [] as string[] };
  const at = (i: number) => `(${i - (count - 1) / 2}) * cratePitch`;
  for (let i = 0; i < count; i++) {
    const kind = i % 2 === 0 ? "tall" : "low";
    const name = `Crate ${i + 1}`;
    const first = names[kind][0];
    if (first) b.copy(`${name} placed`, first, name, [`${2 * names[kind].length} * cratePitch`, "0 mm", "0 mm"]);
    else {
      const [top, half] = size[kind];
      const [x0, x1] = [`${at(i)} - crateLength / 2`, `${at(i)} + crateLength / 2`];
      b.box(name, { body: name }, [x0, x1], [`-(${half})`, half], ["boardsTop", top]);
      b.derive(`${kind}Frame`, `min(2 mm, 0.16 * min(crateLength, 2 * ${half}, ${top} - boardsTop))`, `Width of the frame around the sides of a ${kind} crate`);
      const f = `${kind}Frame`;
      const depth = `min(0.7 mm, 0.5 * ${f})`;
      const [x, y, z]: [Span, Span, Span] = [[`${x0} + ${f}`, `${x1} - ${f}`], [`${f} - (${half})`, `${half} - ${f}`], [`boardsTop + ${f}`, `${top} - ${f}`]];
      b.box(`${name} side left`, { cut: name }, x, [`${half} - ${depth}`, "bodyWidth"], z);
      b.box(`${name} side right`, { cut: name }, x, ["-bodyWidth", `${depth} - (${half})`], z);
      b.box(`${name} front`, { cut: name }, [`${x1} - ${depth}`, `${x1} + 1 mm`], y, z);
      b.box(`${name} rear`, { cut: name }, [`${x0} - 1 mm`, `${x0} + ${depth}`], y, z);
      b.box(`${name} lid`, { cut: name }, x, y, [`${top} - ${depth}`, `${top} + 1 mm`]);
      // A slanting brace in each long side
      const w = `0.5 * ${f}`;
      const [low, high] = z;
      b.prism(`${name} brace`, { join: name }, {
        plane: "XZ", span: [`0.3 mm - (${half})`, `${half} - 0.3 mm`],
        points: [[`${x[0]} - ${w}`, `${low} - ${w}`], [`${x[0]} + ${w}`, `${low} - ${w}`], [`${x[1]} + ${w}`, `${high} + ${w}`], [`${x[1]} - ${w}`, `${high} + ${w}`]],
      });
    }
    names[kind].push(name);
  }
  for (const [kind, label] of [["tall", "Tall crate"], ["low", "Low crate"]] as const) {
    const [first, ...copies] = names[kind];
    if (first) b.part(first, { label, slot: "load", role: "cargo", copies, print: { at: [at(kind === "tall" ? 0 : 1), 0, "boardsTop"], down: "-Z", note: "Stands on its flat underside, no supports." } });
  }
}

/** Pipes stacked in rows. As few rows as fit the width, but no pipe thicker than 10 mm if that can be helped. */
function pipes(b: Builder): void {
  const [height, width] = [b.v("loadHeight"), b.v("loadWidth")];
  const plan = (rows: number) => {
    const diameter = height / (1 + ((rows - 1) * Math.sqrt(3)) / 2);
    return { rows, diameter, bottom: Math.min(6, Math.floor(width / diameter + 1e-9)) };
  };
  const plans = [1, 2, 3, 4].map(plan).filter((p) => p.bottom >= p.rows);
  const { rows, bottom } = plans.find((p) => p.diameter <= 10) ?? plans.at(-1)!;
  b.derive("pipeDiameter", `loadHeight / (1 + ${rows - 1} * sqrt(3) / 2)`, "Outside diameter of a pipe");
  const names = stack(b, "Pipe", {
    bottom, rows, diameter: "pipeDiameter", length: "loadLength", z: "boardsTop",
    finish: (first, { y, z }) => b.cylinder("Pipe bore", { cut: first }, { base: ["-bodyLength", y, z], axis: "X", r: "0.5 * pipeDiameter - max(0.6 mm, 0.14 * pipeDiameter)", h: "2 * bodyLength" }),
  });
  const y = `(${-(bottom - 1) / 2}) * pipeDiameter`;
  b.part(names[0]!, { label: "Pipe", slot: "load", role: "cargo", copies: names.slice(1), print: { at: ["-loadLength / 2", `${y} + 0.5 * pipeDiameter - 0.5 * max(0.6 mm, 0.14 * pipeDiameter)`, "boardsTop + pipeDiameter / 2"], down: "-X", note: "Stands on its end, no supports, or use bought tube. Glue the pipes together." } });
}
