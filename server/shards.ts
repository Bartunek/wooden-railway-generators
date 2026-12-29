/**
 * Splits the script of a vehicle into scripts that can run at the same time, each making some of the bodies. A parameter
 * or option that does not touch a group leaves its script, and so its finished result, as it was.
 */
import type { BuildPlan, Command, PartRole } from "../model/types.ts";

const GROUPS: PartRole[][] = [["chassis"], ["body"], ["detail", "cargo"], ["wheel", "axle", "magnet", "screw"]];

/** Every string in a value, at any depth. */
function* strings(value: unknown): Generator<string> {
  if (typeof value === "string") yield value;
  else if (typeof value === "object" && value !== null) for (const v of Object.values(value)) yield* strings(v);
}

/** Null when some command cannot be assigned with certainty: then the whole script must run in one piece. */
export function split(plan: BuildPlan): Command[][] | null {
  const parent = new Map<string, string>();
  const root = (name: string): string => {
    let at = name;
    while (parent.get(at) !== at) at = parent.get(at)!;
    return at;
  };
  const features: { command: Command; owner: string }[] = [];
  const parameters: Command[] = [];
  let sketch: string | null = null;
  for (const command of plan.commands) {
    const { command: id, params } = command;
    if (id === "parameters.add") {
      parameters.push(command);
      continue;
    }
    // Commands are tied together by the names of bodies, features and sketches they share. Drawing commands belong to the open sketch.
    const made = [params["name"], params["body_name"], ...[params["body_names"] ?? []].flat()].filter((v) => typeof v === "string");
    const { edges: _edges, name: _name, body_name: _body, body_names: _bodies, ...rest } = params;
    const used = [...strings(rest)].filter((v) => parent.has(v));
    const names = sketch ? [sketch, ...used] : [...made, ...used];
    if (id === "sketch.create") sketch = String(params["name"]);
    if (id === "sketch.finish") sketch = null;
    if (id.startsWith("solid.") && !made.length) return null;
    // Without named bodies such a feature changes whatever it touches.
    const operation = params["operation"];
    if (operation !== undefined && operation !== "new" && !params["targets"] && !params["target"]) return null;
    if (!names.length) return null;
    for (const name of names) if (!parent.has(name)) parent.set(name, name);
    for (const name of names) parent.set(root(name), root(names[0]!));
    features.push({ command, owner: names[0]! });
  }

  const group = new Map<string, number>();
  for (const part of plan.parts)
    for (const body of part.bodies) {
      if (!parent.has(body)) return null;
      const at = GROUPS.findIndex((roles) => roles.includes(part.role));
      group.set(root(body), Math.min(at, group.get(root(body)) ?? at));
    }
  const shards: Command[][] = GROUPS.map(() => []);
  for (const { command, owner } of features) {
    const at = group.get(root(owner));
    if (at === undefined) return null;
    shards[at]!.push(command);
  }
  return shards.filter((s) => s.length).map((commands) => [...needed(parameters, commands), ...commands]);
}

/** The parameters a script uses, directly or through other parameters. */
function needed(parameters: Command[], commands: Command[]): Command[] {
  const used = new Set<string>();
  const read = (value: unknown) => { for (const text of strings(value)) for (const [word] of text.matchAll(/[A-Za-z_]\w*/g)) used.add(word); };
  read(commands.map((c) => c.params));
  // A parameter can only use earlier ones.
  const kept = parameters.toReversed().filter(({ params }) => {
    if (!used.has(String(params["name"]))) return false;
    read(params["expression"]);
    return true;
  });
  return kept.toReversed();
}
