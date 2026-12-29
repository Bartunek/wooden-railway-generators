import { useEffect, useRef, useState, type ReactNode } from "react";
import { safeFileName } from "../../../shared/spec.ts";
import { download, getExports, postExport } from "../api/client.ts";
import { ApiError, type ExportOption, type ExportTarget } from "../api/types.ts";
import * as app from "../state/app.ts";
import * as doc from "../state/doc.ts";
import { check, readNumber } from "../state/fit.ts";
import { Icon } from "./icons.tsx";
import { viewerRef } from "./Stage.tsx";
import { magnetIsGuess, trainVerdict } from "./Fit.tsx";
import { cx, VERDICT } from "./words.ts";

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    ref.current!.showModal();
    return () => back?.focus();
  }, []);
  return (
    <dialog ref={ref} className={cx("modal", wide && "wide")} aria-labelledby="modal-title" onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => e.target === ref.current && onClose()}>
      <div className="modal-inner">
        <header><h2 id="modal-title">{title}</h2><button type="button" className="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>
        {children}
      </div>
    </dialog>
  );
}
const close = () => app.set({ dialog: null });

const CATEGORIES: { key: ExportTarget["category"]; title: string; text: string }[] = [
  { key: "print", title: "3D printing", text: "For your slicer" },
  { key: "cnc", title: "CNC, laser and lathe", text: "To cut or turn" },
  { key: "blender", title: "Blender", text: "For freer shapes" },
  { key: "cad", title: "CAD", text: "To keep designing" },
];
/** STEP is for CAD and also the file for 3D milling, so it is offered in both places. */
type Entry = ExportTarget & { id: string };
export const entriesOf = (targets: ExportTarget[]): Entry[] => targets.flatMap((t) => [
  { ...t, id: t.target },
  ...(t.target === "step" ? [{ ...t, id: "step-milling", category: "cnc" as const, label: "3D milling (STEP)", description: "Exact solid shapes for the CAM program of a milling machine." }] : []),
]);
const valuesOf = (o: ExportOption) => (o.values ?? []).map((v) => (typeof v === "string" ? { value: v, label: v } : v));

function OptionField({ option, value, onChange }: { option: ExportOption; value: unknown; onChange(value: unknown): void }) {
  const [text, setText] = useState<string | null>(null);
  const number = text === null ? Number(value) : readNumber(text);
  const wrong = option.type === "number" && (number === null || (option.min !== undefined && number < option.min) || (option.max !== undefined && number > option.max));
  if (option.type === "boolean")
    return <label className="field row"><input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} /><span>{option.label}{option.help && <small>{option.help}</small>}</span></label>;
  return (
    <label className="field"><span>{option.label}</span>
      {option.type === "enum" ? <select value={String(value)} onChange={(e) => onChange(e.target.value)}>{valuesOf(option).map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}</select>
        : <input type="text" inputMode="decimal" value={text ?? String(value)} aria-invalid={wrong} onChange={(e) => { setText(e.target.value); onChange(readNumber(e.target.value) ?? Number.NaN); }} />}
      {wrong && <small className="error-text">Between {option.min} and {option.max}</small>}
      {option.help && <small>{option.help}</small>}
    </label>
  );
}

export function ExportDialog() {
  const { train, selected } = app.useApp((s) => s.history.present);
  const list = app.useApp((s) => s.exports);
  const targets = list && entriesOf(list);
  const [target, setTarget] = useState<string>("");
  const [options, setOptions] = useState<Record<string, Record<string, unknown>>>({});
  const [whole, setWhole] = useState(train.vehicles.length > 1);
  const [job, setJob] = useState<AbortController | null>(null);
  const [failure, setFailure] = useState<{ text: string; details: string[] } | null>(null);
  const [done, setDone] = useState<{ name: string; size: number; warnings: string[] } | null>(null);
  const [seconds, setSeconds] = useState(0);
  const spec = train.vehicles[selected]!;
  const load = () => { setFailure(null); getExports().then((exports) => app.set({ exports }), (e: Error) => setFailure({ text: e.message, details: [] })); };
  useEffect(() => { if (!targets) load(); }, []);
  useEffect(() => () => job?.abort(), [job]);
  useEffect(() => {
    if (!job) return;
    setSeconds(0);
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [job]);
  const now = targets?.find((t) => t.id === target) ?? targets?.find((t) => t.category === "print") ?? targets?.[0];
  const set = now ? { ...Object.fromEntries(now.options.map((o) => [o.key, o.default])), ...options[now.target] } : {};
  const scope = whole ? train.vehicles : [spec];
  const issues = [
    ...scope.flatMap((v) => check(v).issues.map((i) => `${v.name || "A vehicle"}: ${i.message}`)),
    ...(scope.some((v) => check(v).unnamed) ? [scope.length > 1 ? "A vehicle has no name. Give it one first." : "This vehicle has no name. Give it one first."] : []),
    ...(whole && train.name.trim() === "" ? ["The train has no name. Give it one first."] : []),
  ];
  const verdict = whole ? trainVerdict(train) : check(spec).verdict;
  const wrong = now?.options.some((o) => o.type === "number" && (!Number.isFinite(set[o.key]) || (o.min !== undefined && Number(set[o.key]) < o.min) || (o.max !== undefined && Number(set[o.key]) > o.max)));
  const reset = () => { setDone(null); setFailure(null); };

  const run = async () => {
    if (!now) return;
    reset();
    const controller = new AbortController();
    setJob(controller);
    try {
      const file = await postExport(whole ? { consist: train } : { spec }, now.target, set, controller.signal);
      download(file.blob, file.name);
      setDone({ name: file.name, size: file.blob.size, warnings: file.warnings });
    } catch (e) {
      if (controller.signal.aborted) return;
      setFailure({ text: e instanceof Error ? e.message : "The export failed.", details: e instanceof ApiError ? e.issues.map((i) => i.message) : [] });
    } finally {
      setJob(null);
    }
  };

  return (
    <Modal title="Export" onClose={close} wide>
      {!targets ? <div className="modal-body">{failure ? <div className="note bad" role="alert"><Icon name="bad" /><p>{failure.text}</p><button type="button" className="fix" onClick={load}>Try again</button></div> : <p className="quiet">Loading the list of formats.</p>}</div> : (
        <div className="export">
          <div className="export-list" role="radiogroup" aria-label="Format">
            {CATEGORIES.map((c) => {
              const list = targets.filter((t) => t.category === c.key);
              return list.length > 0 && (
                <section key={c.key}>
                  <h3>{c.title}<small>{c.text}</small></h3>
                  {list.map((t) => (
                    <label key={t.id} className={cx("format", now?.id === t.id && "on")}>
                      <input type="radio" name="format" checked={now?.id === t.id} disabled={job !== null} onChange={() => { setTarget(t.id); reset(); }} />
                      <span>{t.label}</span><code>.{t.extension.replace(/^\./, "")}</code>
                    </label>
                  ))}
                </section>
              );
            })}
          </div>
          {now && (
            <div className="export-detail">
              <h3>{now.label}</h3>
              <p>{now.description}</p>
              {train.vehicles.length > 1 && (
                <fieldset disabled={job !== null}>
                  <legend>What to export</legend>
                  <label className="field row"><input type="radio" name="scope" checked={whole} onChange={() => { setWhole(true); reset(); }} /><span>The whole train<small>{train.vehicles.length} vehicles in one zip. Equal ones are exported once.</small></span></label>
                  <label className="field row"><input type="radio" name="scope" checked={!whole} onChange={() => { setWhole(false); reset(); }} /><span>Only {spec.name || "this vehicle"}</span></label>
                </fieldset>
              )}
              {now.options.length > 0 && <fieldset disabled={job !== null} key={now.target}><legend>Settings</legend><div className="fields">{now.options.map((o) => <OptionField key={o.key} option={o} value={set[o.key]} onChange={(v) => { reset(); setOptions({ ...options, [now.target]: { ...options[now.target], [o.key]: v } }); }} />)}</div></fieldset>}
              {issues.length > 0 ? <div className="note bad" role="alert"><Icon name="bad" size={16} /><p>This cannot be exported yet. {issues[0]}</p></div>
                : verdict !== "fits" && <div className="note warn"><Icon name="warn" size={16} /><p>{VERDICT[verdict].word}: some sizes may not suit bought parts. You can export anyway.</p><button type="button" className="fix" onClick={() => app.set({ dialog: null, tab: "fit" })}>See why</button></div>}
              {scope.some(magnetIsGuess) && <div className="note near"><Icon name="ruler" size={16} /><p>Have you measured the magnet height on a bought wagon? It is the least certain size.</p><button type="button" className="fix" onClick={() => app.set({ dialog: null, tab: "fit" })}>How to</button></div>}
              <div aria-live="polite">
                {done && <div className="note match" data-testid="export-done"><Icon name="ok" size={16} /><p>Saved <strong>{done.name}</strong> ({done.size > 1e6 ? `${(done.size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(done.size / 1e3))} kB`}) to your downloads.</p></div>}
                {done?.warnings.map((w) => <div key={w} className="note warn"><Icon name="warn" size={16} /><p>{w}</p></div>)}
                {failure && <div className="note bad" role="alert"><Icon name="bad" size={16} /><div><p>{failure.text}</p>{failure.details.length > 0 && <ul>{failure.details.map((d) => <li key={d}>{d}</li>)}</ul>}</div></div>}
              </div>
              <footer>
                {job ? <><span className="working"><i />Making the files{seconds > 2 ? `, ${seconds} s` : ""}</span><button type="button" className="button" onClick={() => { job.abort(); setJob(null); }}>Stop</button></>
                  : <button type="button" className="button primary" disabled={issues.length > 0 || wrong} onClick={() => void run()}><Icon name="export" />{done ? "Export again" : "Export"}</button>}
              </footer>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

const SIZES = [{ label: "As on screen", w: 0, h: 0 }, { label: "Full HD, 1920 × 1080", w: 1920, h: 1080 }, { label: "4K, 3840 × 2160", w: 3840, h: 2160 }, { label: "Square, 2048 × 2048", w: 2048, h: 2048 }, { label: "Own size", w: -1, h: -1 }];

export function PictureDialog() {
  const mode = app.useApp((s) => s.view.mode);
  const name = app.useApp((s) => s.history.present.train.name);
  const [size, setSize] = useState(1);
  const [own, setOwn] = useState(["1600", "900"]);
  const [transparent, setTransparent] = useState(false);
  const [traced, setTraced] = useState(false);
  const [samples, setSamples] = useState(300);
  const [job, setJob] = useState<AbortController | null>(null);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const enough = useRef(false);
  const viewer = viewerRef.current;
  useEffect(() => () => job?.abort(), [job]);
  const chosen = SIZES[size]!;
  const screen = viewer?.renderer.domElement;
  const [w, h] = chosen.w === 0 ? [screen?.width ?? 1280, screen?.height ?? 720] : chosen.w < 0 ? own.map((t) => readNumber(t) ?? 0) as [number, number] : [chosen.w, chosen.h];
  // Larger ones can bring the graphics card down.
  const pixels = w * h;
  const fine = pixels <= 34e6 && Number.isInteger(w) && Number.isInteger(h) && w >= 64 && h >= 64 && w <= 8192 && h <= 8192;
  const slow = traced && mode === "realistic";

  const run = async () => {
    const controller = new AbortController();
    setJob(controller);
    setMessage(null);
    setProgress(0);
    enough.current = false;
    try {
      const options = { width: w, height: h, transparent };
      const blob = slow
        ? await (await import("../view/pathtrace.ts")).tracePicture(viewer!, { ...options, samples }, host.current!, (n) => setProgress(n / samples), controller.signal, () => enough.current)
        : await viewer!.picture(options, setProgress, controller.signal);
      const file = `${safeFileName(name)}-${mode}.png`;
      download(blob, file);
      setMessage({ ok: true, text: `Saved ${file}, ${w} × ${h}.` });
    } catch (e) {
      if (!controller.signal.aborted) setMessage({ ok: false, text: e instanceof Error ? e.message : "The picture could not be made." });
    } finally {
      setJob(null);
    }
  };
  return (
    <Modal title="Save a picture" onClose={close}>
      <div className="modal-body">
        <p>The picture shows the {mode} view as you have turned it.</p>
        <fieldset disabled={job !== null}>
          <label className="field"><span>Size</span><select value={size} onChange={(e) => setSize(Number(e.target.value))}>{SIZES.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}</select></label>
          {chosen.w < 0 && <div className="own-size">{["Width", "Height"].map((label, i) => <label key={label} className="field"><span>{label}</span><input type="text" inputMode="numeric" value={own[i]} onChange={(e) => setOwn(own.map((t, k) => (k === i ? e.target.value : t)))} /></label>)}</div>}
          {!fine && <p className="error-text" role="alert">Use whole numbers from 64 to 8192, and at most 34 million pixels, such as 7680 × 4320.</p>}
          <label className="field row"><input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} /><span>Transparent background{mode === "realistic" && <small>Leaves out the table and its shadow.</small>}</span></label>
          {mode === "realistic" && <label className="field row"><input type="checkbox" checked={traced} onChange={(e) => setTraced(e.target.checked)} /><span>Path traced<small>Follows the light more exactly. Takes from seconds to minutes.</small></span></label>}
          {slow && <label className="field"><span>Quality</span><select value={samples} onChange={(e) => setSamples(Number(e.target.value))}><option value={80}>Quick, 80 passes</option><option value={300}>Good, 300 passes</option><option value={1000}>Best, 1000 passes</option></select></label>}
        </fieldset>
        <div ref={host} className="trace-host" />
        {job && (slow && progress === 0 ? <p className="quiet" role="status">Preparing the light. The first picture needs up to a minute for this.</p> : <progress value={progress} max={1} aria-label="Progress" />)}
        {message && <div className={cx("note", message.ok ? "match" : "bad")} role="status" data-testid="picture-done"><Icon name={message.ok ? "ok" : "bad"} size={16} /><p>{message.text}</p></div>}
        <footer>
          {job ? <>{slow && <button type="button" className="button" onClick={() => { enough.current = true; }}>Good enough, save now</button>}<button type="button" className="button" onClick={() => job.abort()}>Cancel</button></>
            : <button type="button" className="button primary" disabled={!fine || !viewer} onClick={() => void run()}><Icon name="picture" />Save PNG</button>}
        </footer>
      </div>
    </Modal>
  );
}

export function NewDialog() {
  return (
    <Modal title="Start a new train?" onClose={close}>
      <div className="modal-body">
        <p>This clears the present train. Save it first if you want to keep a file. You can also undo this step.</p>
        <footer><button type="button" className="button" onClick={app.saveFile}>Save a file</button><button type="button" className="button primary" onClick={() => { app.change(() => doc.firstDoc()); app.setView({ scope: "vehicle" }); close(); }}>Start new</button></footer>
      </div>
    </Modal>
  );
}
