import { useState } from "react";
import { ALL_PRESETS, CATALOG, FAMILIES, type ArchetypeId, type Family } from "../../../shared/catalog.ts";
import { MAX_PIECES } from "../../../shared/spec.ts";
import * as app from "../state/app.ts";
import * as doc from "../state/doc.ts";
import { Icon } from "./icons.tsx";
import { cx } from "./words.ts";

/** Drawn by the app itself with `npm run thumbs`, so that they look like the realistic view. */
const pictures = import.meta.glob<string>("../../thumbs/*.png", { eager: true, query: "?url", import: "default" });
const pictureOf = new Map(Object.entries(pictures).map(([path, url]) => [/([^/]+)\.\w+$/.exec(path)![1]!, url]));

/** Stands in for a missing picture. */
export function Glyph({ archetype, color }: { archetype: ArchetypeId; color: string }) {
  const { family } = CATALOG[archetype];
  return (
    <svg className="glyph" viewBox="0 0 96 56" aria-hidden="true">
      {family === "extra" ? <path d="M18 44 28 16h40l10 28z" fill={color} /> : <><path d="M8 20h70v18H8z" fill={color} /><path d="M77 26h6a5.500 5.500 0 1 1 0 6h-6z" fill={color} />{family === "junction" && <path d="M20 22C44 20 60 14 70 4l10 9C66 26 50 36 20 36z" fill={color} />}</>}
    </svg>
  );
}

export function PresetPicture({ id, archetype, color }: { id: string; archetype: ArchetypeId; color: string }) {
  const [broken, setBroken] = useState(false);
  const url = pictureOf.get(id);
  return url && !broken ? <img src={url} alt="" loading="lazy" draggable={false} onError={() => setBroken(true)} /> : <Glyph archetype={archetype} color={color} />;
}

type Filter = "all" | Family;

export function Catalogue({ onDone }: { onDone(): void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const { layout, selected } = app.useApp((s) => s.history.present);
  const full = layout.pieces.length >= MAX_PIECES;
  const types = Object.values(CATALOG).filter((a) => filter === "all" || a.family === filter);
  const now = layout.pieces[selected]!.spec;
  return (
    <div className="catalogue">
      <div className="catalogue-head">
        <h2>Pick a piece</h2>
        <div className="segments" role="group" aria-label="Show">
          {([["all", "All"], ...Object.entries(FAMILIES)] as [Filter, string][]).map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
        </div>
      </div>
      <div className="catalogue-list">
        {types.map((type) => (
          <section key={type.id} aria-label={type.label}>
            <h3>{type.label}</h3>
            <p>{type.description}</p>
            <ul>
              {ALL_PRESETS.filter((p) => p.archetype === type.id).map(({ preset }) => (
                <li key={preset.id} className={cx("card", now.archetype === type.id && now.name === preset.name && "on")}>
                  <button type="button" className="card-main" title={preset.description} aria-label={`${preset.name}: replace the selected piece`} data-preset={preset.id} onClick={() => { if (app.getState().target) app.addPiece(app.newPiece(preset.id)); else app.change((d) => doc.replacePiece(d, d.selected, app.newPiece(preset.id))); onDone(); }}>
                    <PresetPicture id={preset.id} archetype={type.id} color={Object.values(preset.colors)[0]!} />
                    <span>{preset.name}</span>
                  </button>
                  <button type="button" className="card-add" disabled={full} title={full ? `A layout holds at most ${MAX_PIECES} pieces` : "Add to the layout"} aria-label={`Add ${preset.name} to the layout`} data-add={preset.id} onClick={() => { app.addPiece(app.newPiece(preset.id)); onDone(); }}><Icon name="plus" size={16} /></button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="quiet catalogue-foot">Click a picture to swap the selected piece. Use + to join one to an open end, or click a ring in the picture first.</p>
    </div>
  );
}
