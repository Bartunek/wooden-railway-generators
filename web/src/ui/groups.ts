import type { Archetype, OptionDef, ParamDef } from "../../../shared/catalog.ts";

const LAST = ["Ends", "Joint", "Track section", "Making"];

/** Groups in catalog order, with what all pieces share at the end. */
export function groupsOf(type: Archetype): { name: string; params: ParamDef[]; options: OptionDef[] }[] {
  const names = [...new Set([...type.params, ...type.options].map((d) => d.group))];
  const order = [...names.filter((n) => !LAST.includes(n)), ...LAST.filter((n) => names.includes(n))];
  return order.map((name) => ({ name, params: type.params.filter((p) => p.group === name), options: type.options.filter((o) => o.group === name) }));
}
