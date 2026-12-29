import { useState } from "react";
import { CATALOG, type Archetype, type OptionDef, type ParamDef } from "../../../shared/catalog.ts";
import type { TrainSpec } from "../../../shared/spec.ts";
import * as app from "../state/app.ts";
import * as doc from "../state/doc.ts";
import { severityOf, type Check } from "../state/fit.ts";
import { applyPalette, BARE_WOODS, looksLike, PAINTS, PALETTES } from "../state/palettes.ts";
import { Icon } from "./icons.tsx";
import { OptionRow, ParamRow } from "./Param.tsx";
import { cx } from "./words.ts";

const LAST = ["Running gear", "Coupler", "Making"];

/** Groups in catalog order, with the parts all vehicles share at the end. */
export function groupsOf(type: Archetype): { name: string; params: ParamDef[]; options: OptionDef[] }[] {
  const names = [...new Set([...type.params, ...type.options].map((d) => d.group))];
  const order = [...names.filter((n) => !LAST.includes(n)), ...LAST.filter((n) => names.includes(n))];
  return order.map((name) => ({ name, params: type.params.filter((p) => p.group === name), options: type.options.filter((o) => o.group === name) }));
}

function Paint({ spec }: { spec: TrainSpec }) {
  const [open, setOpen] = useState<string | null>(null);
  const type = CATALOG[spec.archetype];
  const slot = type.colors.find((c) => c.key === open);
  const put = (color: string, tag: string | null = null) => app.change((d) => doc.setColors(d, d.selected, { [open!]: color }), tag);
  const now = slot ? spec.colors[slot.key]!.toLowerCase() : "";
  return (
    <details className="group" open>
      <summary>Paint<Icon name="chevron" size={16} /></summary>
      <div className="palettes" role="group" aria-label="Colour sets">
        {PALETTES.map((p) => (
          <button key={p.id} type="button" className="palette" onClick={() => app.change((d) => doc.setColors(d, d.selected, applyPalette(spec.archetype, p, spec.colors)))}>
            <span className="stripes" aria-hidden="true">{p.colors.map((c, i) => <i key={i} style={{ background: c }} />)}</span>{p.name}
          </button>
        ))}
      </div>
      <div className="slots" role="group" aria-label="Colours of the parts">
        {type.colors.map((c) => (
          <button key={c.key} type="button" className={cx("slot", open === c.key && "on")} aria-expanded={open === c.key} onClick={() => setOpen(open === c.key ? null : c.key)}>
            <i style={{ background: spec.colors[c.key] }} aria-hidden="true" />{c.label}
          </button>
        ))}
      </div>
      {slot && (
        <div className="swatches" role="group" aria-label={`${slot.label} colour`}>
          {[...PAINTS, ...(slot.material === "painted" || slot.material === "wood" ? BARE_WOODS : [])].map((s) => (
            <button key={s.color} type="button" className={cx("swatch", now === s.color && "on", looksLike("painted", s.color) === "wood" && "wood")} style={{ background: s.color }} title={s.name} aria-label={s.name} aria-pressed={now === s.color} onClick={() => put(s.color)} />
          ))}
          <label className="own-colour">Own colour <input type="color" value={spec.colors[slot.key]} onChange={(e) => put(e.target.value, `color:${slot.key}`)} /></label>
        </div>
      )}
    </details>
  );
}

function Group({ group, spec, start, check }: { group: ReturnType<typeof groupsOf>[number]; spec: TrainSpec; start: TrainSpec; check: Check }) {
  const [more, setMore] = useState(false);
  // A folded setting that needs attention comes out by itself.
  const urgent = (key: string) => check.issues.some((i) => i.path.endsWith(`.${key}`)) || ["warn", "bad"].includes(severityOf(check, key) ?? "");
  const folded = [...group.params, ...group.options].filter((d) => d.advanced);
  const shows = (d: { key: string; advanced?: boolean }) => !d.advanced || more || urgent(d.key);
  return (
    <details className="group" open>
      <summary>{group.name}<Icon name="chevron" size={16} /></summary>
      {group.options.filter(shows).map((o) => <OptionRow key={o.key} def={o} spec={spec} issues={check.issues} />)}
      {group.params.filter(shows).map((p) => <ParamRow key={p.key} def={p} spec={spec} start={start.params[p.key]!} hints={check.hints} issues={check.issues} />)}
      {folded.length > 0 && <button type="button" className="text-button" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Hide" : "Show"} {folded.length} advanced {folded.length === 1 ? "setting" : "settings"}</button>}
    </details>
  );
}

export function Customiser({ spec, id, check }: { spec: TrainSpec; id: string; check: Check }) {
  const type = CATALOG[spec.archetype];
  return (
    <div className="customiser" key={id}>
      <label className="name-field">Name
        <input type="text" value={spec.name} maxLength={60} onChange={(e) => app.change((d) => doc.setVehicle(d, d.selected, (v) => ({ ...v, name: e.target.value })), "name")} aria-invalid={spec.name.trim() === ""} />
      </label>
      <Paint spec={spec} />
      {groupsOf(type).map((g) => <Group key={g.name} group={g} spec={spec} start={app.startOf(id)} check={check} />)}
      <p className="quiet">Sliders catch on standard values. Hold Alt to place them freely.</p>
    </div>
  );
}
