import { useEffect, useRef, useState } from "react";
import * as app from "../state/app.ts";
import * as doc from "../state/doc.ts";
import { outOfRange } from "../state/draft.ts";
import { check } from "../state/fit.ts";
import { Catalogue } from "./Catalogue.tsx";
import { Customiser } from "./Customiser.tsx";
import { ExportDialog, NewDialog, PictureDialog } from "./Dialogs.tsx";
import { FitPanel, Verdict } from "./Fit.tsx";
import { HOSTED } from "../api/client.ts";
import { Icon } from "./icons.tsx";
import { PartsPanel } from "./Parts.tsx";
import { Stage } from "./Stage.tsx";
import { Strip } from "./Strip.tsx";
import { cx } from "./words.ts";

function NoServer({ status, path }: { status: "offline" | "no-solidcraft"; path?: string | undefined }) {
  return (
    <main className="blocked">
      <div className="sheet" role="alert">
        {HOSTED ? (
          <>
            <h1>The server does not answer</h1>
            <p>It builds the models. After a quiet time it needs a few seconds to wake up. The app connects by itself.</p>
          </>
        ) : status === "offline" ? (
          <>
            <h1>The local server is not running</h1>
            <p>The app needs its server on this computer to build models.</p>
            <ol><li>Open a terminal in the track generator folder.</li><li>Run <code>npm start</code>.</li><li>Come back here. The app connects by itself.</li></ol>
          </>
        ) : (
          <>
            <h1>SolidCraft was not found</h1>
            <p>SolidCraft makes the models, so it must be installed on this computer.</p>
            <ol><li>Install SolidCraft from its own website, or repair the installation.</li><li>If it is in an unusual place, set <code>SOLIDCRAFT_CLI</code> to the full path of <code>solidcraft-cli</code>.</li><li>Stop the server and run <code>npm start</code> again.</li></ol>
            {path && <p className="quiet">{path}</p>}
          </>
        )}
        <button type="button" className="button primary" onClick={() => void app.connect()}>Check again</button>
        <p className="quiet">Your layout is saved in this browser.</p>
      </div>
    </main>
  );
}

const TABS = [["shape", "Customise"], ["fit", "Fit"], ["parts", "Parts"]] as const;

export function App() {
  const s = app.useApp((x) => x);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const { layout, ids, selected } = s.history.present;
  const { spec } = layout.pieces[selected]!;
  const id = ids[selected]!;
  const state = check(spec);
  const strays = layout.pieces.reduce((n, p) => n + outOfRange(p.spec).length, 0);
  const { status } = s.link;
  const lost = ids.some((v) => app.buildOf(v).error?.kind === "offline");

  useEffect(() => { void app.connect(); app.watchStorage(); }, []);
  // Ask again now and then while the server is away.
  useEffect(() => {
    if (lost && status === "ready") void app.connect();
    if (status === "ready") {
      if (lost) app.retryBuilds();
      return;
    }
    const timer = setInterval(() => void app.connect(), 2500);
    return () => clearInterval(timer);
  }, [status, lost]);

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      const typing = e.target instanceof HTMLInputElement && e.target.type === "text";
      const act = key === "z" && !typing ? (e.shiftKey ? app.redo : app.undo) : key === "y" && !typing ? app.redo : key === "s" ? app.saveFile : key === "o" ? () => picker.current?.click() : null;
      if (!act || app.getState().dialog) return;
      e.preventDefault();
      act();
    };
    const file = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    let depth = 0;
    const enter = (e: DragEvent) => { if (file(e)) { depth++; setDropping(true); } };
    const leave = (e: DragEvent) => { if (file(e) && --depth <= 0) { depth = 0; setDropping(false); } };
    const over = (e: DragEvent) => file(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!file(e)) return;
      e.preventDefault();
      depth = 0;
      setDropping(false);
      const first = e.dataTransfer!.files[0];
      if (first) void app.openFile(first);
    };
    const all = [["keydown", keys], ["dragenter", enter], ["dragleave", leave], ["dragover", over], ["drop", drop]] as [string, EventListener][];
    for (const [type, f] of all) window.addEventListener(type, f);
    return () => { for (const [type, f] of all) window.removeEventListener(type, f); };
  }, []);

  const anyModel = ids.some((v) => app.buildOf(v).model);
  if (status === "no-solidcraft" || (status === "offline" && !anyModel)) return <NoServer status={status} path={s.link.health?.message} />;

  const model = app.buildOf(id).model;
  return (
    <div className={cx("app", s.catalogOpen && "catalog-open")}>
      <header className="bar">
        <h1><svg viewBox="0 0 34 22" aria-hidden="true"><path d="M2 5h20v3.700h2.600a3.600 3.600 0 1 1 0 4.600H22V17H2z" /><path d="M2 7.800h20v1.700H2zM2 12.500h20v1.700H2z" className="accent" /></svg>Track Generator</h1>
        <button type="button" className="button catalogue-toggle" aria-expanded={s.catalogOpen} onClick={() => app.set({ catalogOpen: !s.catalogOpen })}><Icon name="pieces" />Pieces</button>
        <label className="layout-name"><span className="sr">Layout name</span><input type="text" value={layout.name} maxLength={60} onChange={(e) => app.change((d) => doc.renameLayout(d, e.target.value), "layout-name")} aria-invalid={layout.name.trim() === ""} /></label>
        <div role="group" aria-label="Steps">
          <button type="button" className="icon-button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={s.history.past.length === 0} onClick={app.undo}><Icon name="undo" /></button>
          <button type="button" className="icon-button" title="Redo (Ctrl+Y)" aria-label="Redo" disabled={s.history.future.length === 0} onClick={app.redo}><Icon name="redo" /></button>
        </div>
        <span className="grow" />
        <button type="button" className="button plain" aria-label="New" title="Start a new layout" onClick={() => app.set({ dialog: "new" })}><Icon name="file" /><span>New</span></button>
        <button type="button" className="button plain" aria-label="Open" title="Open a layout file (Ctrl+O)" onClick={() => picker.current?.click()}><Icon name="open" /><span>Open</span></button>
        <button type="button" className="button plain" aria-label="Save" title="Save a layout file (Ctrl+S)" onClick={app.saveFile}><Icon name="save" /><span>Save</span></button>
        <button type="button" className="button plain" aria-label="Picture" title="Save a picture" onClick={() => app.set({ dialog: "picture" })}><Icon name="picture" /><span>Picture</span></button>
        <button type="button" className="button primary" onClick={() => app.set({ dialog: "export" })}><Icon name="export" /><span>Export</span></button>
        <input ref={picker} type="file" accept=".json,application/json" hidden data-testid="file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void app.openFile(f); e.target.value = ""; }} />
      </header>

      <aside className="rack" aria-label="Pieces"><Catalogue onDone={() => app.set({ catalogOpen: false })} /></aside>
      {s.catalogOpen && <button type="button" className="scrim" aria-label="Close the list of pieces" onClick={() => app.set({ catalogOpen: false })} />}

      <main className="board">
        <div className="banners">
        {status === "offline" && <div className="banner" role="alert"><Icon name="warn" size={16} />{HOSTED ? "The server does not answer." : <>The local server stopped. Run <code>npm start</code>.</>} Changes appear when it is back.</div>}
        {s.conflict && (
          <div className="banner" role="alert"><Icon name="warn" size={16} /><span>This layout was changed in another tab. Nothing is saved here until you choose.</span>
            <button type="button" className="fix" onClick={() => app.settleConflict("other")}>Use the other tab's layout</button>
            <button type="button" className="fix" onClick={() => app.settleConflict("this")}>Keep this one</button>
          </div>
        )}
        {s.rescued && (
          <div className="banner" role="alert" data-testid="rescued"><Icon name="warn" size={16} />
            <span>{s.rescued.read ? "Your saved layout was made with another version of this app. It was opened with these changes, and the original is kept:" : "Your saved layout could not be read. It is kept in this browser as it is:"} {s.rescued.details.join(" ")}{s.rescued.unsafe && " The browser has no room for a copy, so nothing is saved until you download it."}</span>
            <button type="button" className="fix" onClick={app.downloadRescued}>Download the original</button>
            {!s.rescued.unsafe && <button type="button" className="fix" onClick={app.forgetRescued}>Delete the original</button>}
          </div>
        )}
        {strays > 0 && (
          <div className="banner" role="alert" data-testid="strays"><Icon name="warn" size={16} />
            <span>{strays === 1 ? "One value of this layout is" : `${strays} values of this layout are`} outside what can be built now. The layout is kept as it is until you decide.</span>
            <button type="button" className="fix" onClick={app.repairLayout}>{strays === 1 ? "Bring it into range" : "Bring them into range"}</button>
          </div>
        )}
        </div>
        <Stage onThumbs={setThumbs} />
        <Strip thumbs={thumbs} />
      </main>

      <aside className="panel" aria-label={`Settings of ${spec.name || "the piece"}`}>
        <Verdict check={state} {...(s.tab === "fit" ? {} : { onOpen: () => app.set({ tab: "fit" }) })} />
        <div className="tabs" role="tablist" onKeyDown={(e) => {
          const i = TABS.findIndex(([k]) => k === s.tab);
          const next = e.key === "ArrowRight" ? TABS[(i + 1) % 3]! : e.key === "ArrowLeft" ? TABS[(i + 2) % 3]! : null;
          if (!next) return;
          app.set({ tab: next[0] });
          document.getElementById(`tab-${next[0]}`)?.focus();
        }}>
          {TABS.map(([key, label]) => <button key={key} id={`tab-${key}`} type="button" role="tab" aria-selected={s.tab === key} aria-controls="tab-panel" tabIndex={s.tab === key ? 0 : -1} onClick={() => app.set({ tab: key })}>{label}</button>)}
        </div>
        <div id="tab-panel" className="tab-panel" role="tabpanel" aria-labelledby={`tab-${s.tab}`} key={`${id}:${s.tab}`}>
          {s.tab === "shape" && <Customiser spec={spec} id={id} check={state} />}
          {s.tab === "fit" && <FitPanel spec={spec} layout={layout} check={state} pictured={model !== null} />}
          {s.tab === "parts" && <PartsPanel model={model} colors={spec.colors} hidden={s.hidden} layout={layout} />}
        </div>
      </aside>

      {s.notice && (
        <div className={cx("notice", s.notice.kind)} role={s.notice.kind === "error" ? "alert" : "status"} key={s.notice.id}>
          <div><p>{s.notice.text}</p>{s.notice.details.length > 0 && <ul>{s.notice.details.map((d) => <li key={d}>{d}</li>)}</ul>}</div>
          {s.notice.undo && <button type="button" className="button" onClick={app.undoNotice}>Undo</button>}
          <button type="button" className="icon-button" aria-label="Close message" onClick={() => app.set({ notice: null })}><Icon name="close" /></button>
        </div>
      )}
      {dropping && <div className="drop"><p>Drop a layout file to open it</p></div>}
      {s.dialog === "export" && <ExportDialog />}
      {s.dialog === "picture" && <PictureDialog />}
      {s.dialog === "new" && <NewDialog />}
    </div>
  );
}
