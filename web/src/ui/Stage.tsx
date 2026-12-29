import { useEffect, useRef, useState } from "react";
import { CATALOG } from "../../../shared/catalog.ts";
import { measure } from "../../../shared/hints.ts";
import * as app from "../state/app.ts";
import { check, showNumber } from "../state/fit.ts";
import type { DrawStyle, SectionAxis, ShownVehicle } from "../view/input.ts";
import { MOODS, type MoodName } from "../view/moods.ts";
import type { ViewName } from "../view/rig.ts";
import { Viewer } from "../view/Viewer.ts";
import { goToParam } from "./Fit.tsx";
import { Icon } from "./icons.tsx";
import { cx } from "./words.ts";

export const calm = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const viewerRef: { current: Viewer | null } = { current: null };

/** Vehicles that have a model, each with the colours being edited. */
function shownVehicles(s: app.AppState): ShownVehicle[] {
  const { train, ids, selected } = s.history.present;
  const list = s.view.scope === "vehicle" ? [selected] : train.vehicles.map((_, i) => i);
  return list.flatMap((i) => {
    const { model } = app.buildOf(ids[i]!);
    return model ? [{ id: ids[i]!, model, spec: model.spec, colors: train.vehicles[i]!.colors }] : [];
  });
}

const VIEW_NAMES: [ViewName, string][] = [["iso", "Iso"], ["front", "Front"], ["side", "Side"], ["top", "Top"]];
const STYLES: [DrawStyle, string][] = [["shaded", "Shaded"], ["lines", "Lines"], ["hidden", "Hidden lines"]];

export function Stage({ onThumbs }: { onThumbs(thumbs: Record<string, string>): void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [named, setNamed] = useState<ViewName | null>(null);
  const s = app.useApp((x) => x);
  const { view } = s;
  const { train, ids, selected } = s.history.present;
  const technical = view.mode === "technical";
  const shown = shownVehicles(s);
  const spec = train.vehicles[selected]!;
  const relevant = view.scope === "vehicle" ? [selected] : ids.map((_, i) => i);
  const states = relevant.map((i) => app.buildOf(ids[i]!));
  const busy = states.filter((b) => b.busy).length;
  const error = states.find((b) => b.error)?.error ?? null;
  const impossible = check(spec).issues.length > 0;

  useEffect(() => {
    try {
      viewer.current = viewerRef.current = new Viewer(canvas.current!, overlay.current!, {
        onView: setNamed,
        onPickVehicle: (i) => app.selectVehicle(i),
        onPickParam: goToParam,
        bars: () => {
          const stage = canvas.current!.closest(".stage")!;
          const all = stage.getBoundingClientRect();
          const box = (name: string) => stage.querySelector(name)?.getBoundingClientRect();
          return { top: Math.max(...[".stage-top", ".stage-views"].map((n) => (box(n)?.bottom ?? all.top) - all.top)), bottom: Math.max(...[".stage-tools", ".title-block"].map((n) => all.bottom - (box(n)?.top ?? all.bottom))) };
        },
        onLost: () => setFailed("The graphics card stopped the 3D view. Reload the page to start it again. Your train is saved."),
      });
    } catch {
      setFailed("This browser cannot show 3D graphics. Turn on hardware acceleration, or use another browser. You can still change sizes and export.");
    }
    void document.fonts.load('600 15px "National Park Variable"').then(() => viewer.current?.refresh());
    return () => { viewer.current?.dispose(); viewer.current = viewerRef.current = null; };
  }, []);

  useEffect(() => {
    // The old picture stays until there is something new to show.
    if (shown.length === 0 && viewer.current?.input) return;
    viewer.current?.show({ ...view, vehicles: shown, selected: view.scope === "vehicle" ? 0 : selected, hidden: s.hidden, highlight: s.highlight, param: s.param });
  }, [s.history.present, s.models, view, s.hidden, s.highlight, s.param]);

  // Small pictures for the strip, one at a time while nothing else happens.
  const thumbs = useRef<Record<string, { key: string; url: string }>>({});
  useEffect(() => {
    if (s.live) return;
    const timer = setTimeout(() => {
      let changed = false;
      const next: typeof thumbs.current = {};
      for (const [i, id] of ids.entries()) {
        const { model } = app.buildOf(id);
        const old = thumbs.current[id];
        if (!model || !viewer.current?.input) { if (old) next[id] = old; continue; }
        const colors = train.vehicles[i]!.colors;
        const key = model.id + JSON.stringify(colors);
        if (old?.key === key) { next[id] = old; continue; }
        const same = Object.values({ ...thumbs.current, ...next }).find((t) => t.key === key);
        next[id] = same ?? { key, url: viewer.current.thumbnail({ id, model, spec: model.spec, colors }, 208, 116) };
        changed = true;
      }
      if (Object.keys(thumbs.current).some((id) => !next[id])) changed = true;
      thumbs.current = next;
      if (changed) onThumbs(Object.fromEntries(Object.entries(next).map(([id, t]) => [id, t.url])));
    }, 350);
    return () => clearTimeout(timer);
  }, [s.history.present, s.models, s.live]);

  const look = (name: ViewName) => viewer.current?.look(name, calm() ? 0 : 420);
  const box = shown[0]?.model.box;
  const range = (axis: SectionAxis): [number, number] => (box ? [Math.ceil(box.min[axis]) + 1, Math.floor(box.max[axis]) - 1] : [-40, 40]);
  const m = !impossible ? measure(spec) : null;

  return (
    <div className={cx("stage", technical ? "technical" : "realistic", view.mood)}>
      <div className="canvas-host">
        <canvas ref={canvas} tabIndex={0} role="img" aria-label={`3D picture of ${view.scope === "vehicle" ? spec.name : "the whole train"}. Arrow keys turn it, plus and minus zoom, 0 shows all of it.`} data-ready={shown.length > 0 && !busy} />
        <canvas ref={overlay} className="overlay" aria-hidden="true" />
      </div>

      <div className="stage-top">
        <div className="segments big" role="group" aria-label="Kind of picture">
          <button type="button" aria-pressed={!technical} onClick={() => app.setView({ mode: "realistic" })}>Realistic</button>
          <button type="button" aria-pressed={technical} onClick={() => app.setView({ mode: "technical" })}>Technical</button>
        </div>
        <div className="segments" role="group" aria-label="What to show">
          <button type="button" aria-pressed={view.scope === "vehicle"} onClick={() => app.setView({ scope: "vehicle" })}>This vehicle</button>
          <button type="button" aria-pressed={view.scope === "train"} onClick={() => app.setView({ scope: "train" })}>Whole train</button>
        </div>
        {view.scope === "train" && (
          <div className="segments" role="group" aria-label="Track">
            {([["straight", "Straight"], ["small", "Small curve"], ["large", "Large curve"]] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={view.shape === key} onClick={() => app.setView({ shape: key })}>{label}</button>)}
          </div>
        )}
      </div>

      <div className="stage-views" role="group" aria-label="Look from">
        {VIEW_NAMES.map(([key, label]) => <button key={key} type="button" aria-pressed={named === key} onClick={() => look(key)}>{label}</button>)}
        <button type="button" title="Show all of it" aria-label="Show all of it" onClick={() => viewer.current?.fit(calm() ? 0 : 300)}><Icon name="fit" size={16} /></button>
      </div>

      <div className="stage-tools">
        {technical ? (
          <>
            <div className="segments" role="group" aria-label="Drawing style">{STYLES.map(([key, label]) => <button key={key} type="button" aria-pressed={view.style === key} onClick={() => app.setView({ style: key })}>{label}</button>)}</div>
            <label className="check"><input type="checkbox" checked={view.dimensions} onChange={(e) => app.setView({ dimensions: e.target.checked })} />Dimensions</label>
            {view.scope === "vehicle" ? (
              <>
                <label className="check" title="Track cross-section, bridge and tunnel"><input type="checkbox" checked={view.clearance} onChange={(e) => app.setView({ clearance: e.target.checked })} />Track and tunnel</label>
                <label className="check"><input type="checkbox" checked={view.section !== null} onChange={(e) => app.setView({ section: e.target.checked ? { axis: "y", at: 0 } : null })} />Section</label>
                {view.section && (
                  <span className="section-tools">
                    <select aria-label="Cut direction" value={view.section.axis} onChange={(e) => { const axis = e.target.value as SectionAxis; app.setView({ section: { axis, at: axis === "z" ? 12 : 0 } }); }}>
                      <option value="y">Lengthwise</option><option value="x">Across</option><option value="z">Level</option>
                    </select>
                    <input type="range" aria-label="Cut position" min={range(view.section.axis)[0]} max={range(view.section.axis)[1]} step={0.5} value={view.section.at} onChange={(e) => app.setView({ section: { ...view.section!, at: Number(e.target.value) } })} />
                    <output>{showNumber(view.section.at)}</output>
                  </span>
                )}
                <label className="check explode">Explode<input type="range" min={0} max={1} step={0.02} value={view.explode} onChange={(e) => app.setView({ explode: Number(e.target.value) })} /></label>
              </>
            ) : <label className="check"><input type="checkbox" checked={view.track} onChange={(e) => app.setView({ track: e.target.checked })} />Track</label>}
          </>
        ) : (
          <>
            <div className="segments" role="group" aria-label="Light">{(Object.keys(MOODS) as MoodName[]).map((key) => <button key={key} type="button" title={MOODS[key].note} aria-pressed={view.mood === key} onClick={() => app.setView({ mood: key })}>{MOODS[key].label}</button>)}</div>
            <label className="check"><input type="checkbox" checked={view.track} onChange={(e) => app.setView({ track: e.target.checked })} />Track</label>
          </>
        )}
      </div>

      {technical && view.scope === "vehicle" && (
        <dl className="title-block">
          <div className="wide"><dt>Title</dt><dd>{spec.name}</dd></div>
          <div><dt>Type</dt><dd>{CATALOG[spec.archetype].label}</dd></div>
          <div><dt>Size</dt><dd>{m ? `${showNumber(m.totalLength)} × ${showNumber(spec.params.bodyWidth)} × ${showNumber(m.overallHeight)}` : "not possible"}</dd></div>
          <div><dt>Units</dt><dd>mm</dd></div>
          <div className="wide"><dt>Heights from</dt><dd>groove floor</dd></div>
        </dl>
      )}

      <div className="stage-status" aria-live="polite">
        {busy > 0 && shown.length > 0 && <span className="working"><i />Updating{busy > 1 ? ` ${busy} vehicles` : ""}</span>}
        {impossible && <button type="button" className="status-bad" onClick={() => app.set({ tab: "fit" })}><Icon name="bad" size={16} />Not possible like this. {shown.length > 0 && "You see the last good model."}</button>}
      </div>
      {shown.length === 0 && !failed && !error && (
        <div className="stage-empty"><span className="rail" aria-hidden="true"><i /></span><p>{impossible ? "There is no model yet, because these values cannot be built." : "Building the model. The first one takes a few seconds."}</p></div>
      )}
      {error && error.kind !== "offline" && !busy && (
        <div className="stage-error" role="alert"><h2>The model could not be built</h2><p>{error.message}</p>{error.issues.length > 0 && <ul>{error.issues.map((i) => <li key={i.path + i.message}>{i.message}</li>)}</ul>}<div><button type="button" className="button" onClick={app.retryBuilds}>Try again</button><button type="button" className="text-button" onClick={app.undo}>Undo the last change</button></div></div>
      )}
      {failed && <div className="stage-error" role="alert"><h2>No 3D view</h2><p>{failed}</p><button type="button" className="button" onClick={() => location.reload()}>Reload</button></div>}
    </div>
  );
}
