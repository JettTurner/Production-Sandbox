import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import BlocksEditor from "./components/BlocksEditor";
import CreateDialog from "./components/CreateDialog";
import DesignView from "./components/DesignView";
import StartScreen from "./components/StartScreen";
import type { SavedRow } from "./components/StartScreen";
import TryView from "./components/TryView";
import WhatsNewDialog from "./components/WhatsNewDialog";
import { BrandMarkIcon, DotsIcon, FolderIcon, RedoIcon, UndoIcon } from "./components/icons";
import { useDesign } from "./hooks/useDesign";
import { useFhDocument } from "./hooks/useFhDocument";
import { findBlanks } from "./lib/blanks";
import { copyText, downloadBlob, downloadText, pickAndOpenFile, pickAndSaveFile, supportsFilePickers, writeToHandle, zipTree } from "./lib/export";
import { readFolder, supportsFsAccess } from "./lib/folders";
import { treeText } from "./lib/layers";
import type { Tree } from "./lib/layers";
import { findByHandle, forgetStructure, keepStructure, listKept, when } from "./lib/library";
import type { Kept } from "./lib/library";
import { countNodes, resolveDoc, treeToText } from "./lib/resolver";
import { fetchSample, SAMPLES } from "./lib/samples";
import { serializeFh } from "./lib/serializer";
import { forgetFile, hasAccess, listRecent, loadSession, rememberFile, saveSession } from "./lib/session";
import type { Mode, RecentFile } from "./lib/session";
import { emptyDocument, newId } from "./lib/types";
import { planTree } from "./lib/validate";

interface Toast {
  id: number;
  type: "success" | "error";
  msg: string;
}

type Theme = "dark" | "light";
// Light is how the app is designed, so it is what everyone starts with; the menu switches.
const THEME_KEY = "fh-look";
function storedTheme(): Theme {
  try {
    return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

let toastSeq = 0;
const EMPTY = "@version 1.0\n@name My folders\n\n@root\n";
const folders = (n: number) => `${n.toLocaleString()} ${n === 1 ? "folder" : "folders"}`;

export default function App() {
  // What was open last time, read once.
  const [session] = useState(loadSession);
  const fh = useFhDocument(session?.source ?? EMPTY, session?.unsaved);
  const { doc, source, dirty, commitDoc, load } = fh;

  const [mode, setMode] = useState<Mode>(session ? session.mode : "start");
  const [fileName, setFileName] = useState<string | null>(session?.fileName ?? null);
  const [fileHandle, setFileHandle] = useState<FileSystemFileHandle | null>(null);
  // Which entry of the "one you've made" list is open, and that list.
  const [keptId, setKeptId] = useState<string | null>(session?.keptId ?? null);
  const [kept, setKept] = useState<Kept[]>([]);
  const [recent, setRecent] = useState<RecentFile[]>([]);
  // Bumped whenever a different document is loaded, so views reset their place in it.
  const [docKey, setDocKey] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  // The block the Create dialog starts on ("Create one…"), or null for the whole structure.
  const [createBlock, setCreateBlock] = useState<string | null>(null);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(storedTheme);
  const [moreOpen, setMoreOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const design = useDesign(doc, source, docKey, commitDoc);
  const undo = () => design.step(fh.undo);
  const redo = () => design.step(fh.redo);
  const steps = useRef({ undo, redo });
  steps.current = { undo, redo };

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    // The desktop app colors its window buttons to match (electron/main.cjs).
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(document.documentElement).getPropertyValue("--bg-elev").trim());
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* not remembered, still works */
    }
  }, [theme]);

  const notify = useCallback((msg: string, type: Toast["type"] = "success") => {
    const id = ++toastSeq;
    setToasts((prev) => [...prev, { id, type, msg }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);

  // Every screen starts at its top.
  const pageRef = useRef<HTMLDivElement>(null);
  const goTo = useCallback((m: Mode) => {
    setMode(m);
    setMoreOpen(false);
  }, []);
  useEffect(() => {
    const page = pageRef.current?.querySelector<HTMLElement>("main.page");
    page?.scrollTo(0, 0);
    // The button that led here may be gone: keep the keyboard on this screen.
    if (page && document.activeElement === document.body) {
      page.tabIndex = -1;
      page.focus({ preventScroll: true });
    }
  }, [mode, docKey]);

  // ---------------- Derived output ----------------
  const resolved = useMemo(() => resolveDoc(doc), [doc]);
  const plan = useMemo(() => planTree(resolved.tree), [resolved.tree]);
  const stats = useMemo(() => countNodes(plan.tree), [plan.tree]);
  const blanks = useMemo(() => findBlanks(plan.tree), [plan.tree]);
  const blocked = resolved.errors.length > 0 || plan.errors > 0;
  const problems = useMemo(() => {
    const out: { level: "error" | "warning"; text: string }[] = plan.issues.map((i) => ({ level: i.severity, text: `${i.message}.` }));
    if (plan.duplicates) out.push({ level: "warning", text: `The same name is in one folder more than once (${plan.duplicateExamples.slice(0, 2).join(", ")}). They become one folder.` });
    fh.issues.forEach((i) => out.push({ level: i.severity, text: `${i.line ? `Line ${i.line} of the file: ` : ""}${i.message}` }));
    return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "error" ? -1 : 1));
  }, [plan, fh.issues]);

  // ---------------- Keeping what people make ----------------
  // Everything someone works on is kept in this browser as they go, so leaving a
  // structure, or closing the window, never loses work. Examples are kept once changed.
  const current = useRef({ source, name: doc.name, fileName, fileHandle, dirty, keptId });
  current.current = { source, name: doc.name, fileName, fileHandle, dirty, keptId };
  const keptOk = useRef(true);
  const refresh = useCallback(() => void listKept().then(setKept), []);
  const keepNow = useCallback(async (): Promise<boolean> => {
    const c = current.current;
    if (!c.keptId && !c.dirty) return true;
    const id = c.keptId ?? newId();
    if (!c.keptId) {
      current.current = { ...c, keptId: id };
      setKeptId(id);
    }
    keptOk.current = await keepStructure({ id, name: c.name, source: c.source, fileName: c.fileName, handle: c.fileHandle, unsaved: c.dirty });
    return keptOk.current;
  }, []);
  const isOpen = mode !== "start";
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => void keepNow(), 500);
    return () => clearTimeout(timer);
  }, [source, fileName, fileHandle, dirty, isOpen, keepNow]);
  useEffect(() => {
    if (mode === "start") refresh();
  }, [mode, refresh]);

  /** Before something else is opened: keep this one, and only ask when that failed. */
  const leave = useCallback(async () => {
    if (await keepNow()) return true;
    return !current.current.dirty || window.confirm("Your last changes can’t be kept in this browser. Leave them behind and continue?");
  }, [keepNow]);

  // Remember what is open, and on which screen, for the next launch.
  useEffect(() => {
    const timer = setTimeout(() => saveSession({ source, fileName, unsaved: dirty, mode, keptId }), 400);
    return () => clearTimeout(timer);
  }, [source, fileName, dirty, mode, keptId]);
  // Closing or reloading doesn't wait for the timers above.
  const leaving = useRef({ source, fileName, unsaved: dirty, mode, keptId });
  leaving.current = { source, fileName, unsaved: dirty, mode, keptId };
  useEffect(() => {
    const onHide = () => {
      // A name that can't be used, still in its field, gives way to the one before it.
      flushSync(() => (document.activeElement as HTMLElement | null)?.blur());
      saveSession(leaving.current);
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []);

  // Warn before leaving the page only when the work could not be kept.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (keptOk.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // ---------------- Opening ----------------
  const openText = useCallback(
    (text: string, o: { name?: string | null; handle?: FileSystemFileHandle | null; unsaved?: boolean; keptId?: string | null; mode?: Mode } = {}) => {
      load(text, o.unsaved);
      setFileName(o.name ?? null);
      setFileHandle(o.handle ?? null);
      setKeptId(o.keptId ?? null);
      setNameDraft(null);
      setDocKey((k) => k + 1);
      goTo(o.mode ?? "design");
    },
    [goTo, load],
  );

  const remember = useCallback((handle: FileSystemFileHandle) => {
    rememberFile(handle).then(listRecent).then(setRecent);
  }, []);

  /** Open a file from the computer. A file opened before keeps its place in the list. */
  const openOpened = useCallback(
    async (text: string, name: string, handle: FileSystemFileHandle | null) => {
      const known = handle ? await findByHandle(await listKept(), handle) : null;
      openText(text, { name, handle, keptId: known?.id ?? newId() });
      if (handle) remember(handle);
    },
    [openText, remember],
  );

  const openFile = useCallback(async () => {
    setMoreOpen(false);
    if (!supportsFilePickers()) {
      fileRef.current?.click();
      return;
    }
    try {
      const opened = await pickAndOpenFile();
      if (opened && (await leave())) await openOpened(opened.text, opened.name, opened.handle);
    } catch (err) {
      notify(`Could not open the file: ${(err as Error).message}`, "error");
    }
  }, [leave, notify, openOpened]);

  const openFromInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file && (await leave())) await openOpened(await file.text(), file.name, null);
  };

  /** One from the list. When it has a file with nothing newer here, the file is what counts. */
  const openKept = async (k: Kept) => {
    if (k.id === keptId) {
      goTo("design");
      return;
    }
    const access = k.handle ? await hasAccess(k.handle, true) : false;
    let text = k.source;
    if (access && !k.unsaved) {
      try {
        text = await (await k.handle!.getFile()).text();
      } catch {
        notify(`${k.fileName ?? "The file"} isn’t where it was, so this is the copy kept here.`, "error");
      }
    }
    if (!(await leave())) return;
    openText(text, { name: k.fileName, handle: access ? k.handle : null, unsaved: k.unsaved, keptId: k.id });
  };
  // Reopen a remembered file. The browser may ask for permission again (it needs this click to do so).
  const openRecent = async (r: RecentFile) => {
    try {
      if (!(await hasAccess(r.handle, true))) {
        notify(`No permission to open ${r.name}. Use “Open a file” to pick it again.`, "error");
        return;
      }
      const file = await r.handle.getFile();
      if (await leave()) await openOpened(await file.text(), file.name, r.handle);
    } catch (err) {
      notify(`Could not open ${r.name}: ${(err as Error).message}`, "error");
    }
  };

  // Files opened before the list existed are still offered, unless they are in it already.
  const [older, setOlder] = useState<RecentFile[]>([]);
  useEffect(() => {
    let cancelled = false;
    Promise.all(recent.map(async (r) => ((await findByHandle(kept, r.handle)) ? null : r))).then((l) => {
      if (!cancelled) setOlder(l.filter((r): r is RecentFile => !!r));
    });
    return () => {
      cancelled = true;
    };
  }, [kept, recent]);
  const saved: SavedRow[] = [
    ...kept.map((k) => ({ id: k.id, name: k.name, info: `${folders(k.folders)} · ${when(k.at)}`, removable: true })),
    ...older.map((r) => ({ id: `file:${r.name}`, name: r.name, info: when(r.at), removable: true })),
  ];
  const openSaved = (id: string) => {
    const k = kept.find((x) => x.id === id);
    if (k) return void openKept(k);
    const r = older.find((x) => `file:${x.name}` === id);
    if (r) void openRecent(r);
  };
  const removeSaved = async (id: string) => {
    const k = kept.find((x) => x.id === id);
    if (!k) {
      await forgetFile(id.slice(5));
      setRecent(await listRecent());
      return;
    }
    const safe = k.fileName && !k.unsaved;
    if (!window.confirm(safe ? `Remove “${k.name}” from this list? The file ${k.fileName} stays where it is.` : `Remove “${k.name}”? It was never saved to a file, or has changed since, so this can’t be undone.`)) return;
    await forgetStructure(id);
    if (id === keptId) {
      load(EMPTY);
      setKeptId(null);
      setFileName(null);
      setFileHandle(null);
      setDocKey((x) => x + 1);
    }
    refresh();
  };

  const begin = async (tree: Tree, name: string, to: "design" | "try") => {
    if (!(await leave())) return;
    const text = treeText(tree, name);
    // The same start as one that was never changed is that one, not a second copy of it.
    const same = (await listKept()).find((k) => !k.fileName && k.source === text);
    openText(text, { unsaved: true, keptId: same?.id ?? newId(), mode: to });
  };

  // Read a real folder from this computer into a new structure (folder names only).
  const importFolder = async () => {
    setMoreOpen(false);
    try {
      const dir = await window.showDirectoryPicker!({ id: "fh-import", mode: "read" });
      const res = await readFolder(dir, { includeFiles: false });
      if (!(await leave())) return;
      const d = emptyDocument();
      d.name = dir.name;
      d.root = [{ id: newId(), kind: "folder", name: dir.name, forceFolder: true, children: res.nodes }];
      openText(serializeFh(d), { unsaved: true, keptId: newId() });
      notify(
        res.truncated
          ? `Copied the first ${res.folders.toLocaleString()} folders from "${dir.name}" (it has more).`
          : `Copied ${folders(res.folders)} from "${dir.name}". Files were left out.`,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") notify(`Could not read that folder: ${(err as Error).message}`, "error");
    }
  };

  const loadSample = async (value: string) => {
    setMoreOpen(false);
    try {
      const text = await fetchSample(value);
      // Examples are starting points, not files to overwrite: no handle is kept.
      if (await leave()) openText(text, { name: `${value}.fh` });
    } catch (err) {
      notify(`Could not open the example: ${(err as Error).message}`, "error");
    }
  };

  // On launch, re-attach the open file so Save keeps writing to it, if the browser still allows it without asking.
  useEffect(() => {
    let cancelled = false;
    Promise.all([listRecent(), listKept()]).then(async ([files, all]) => {
      if (cancelled) return;
      setRecent(files);
      setKept(all);
      if (!session) return;
      const handle = all.find((k) => k.id === session.keptId)?.handle ?? files.find((r) => r.name === session.fileName)?.handle;
      if (handle && (await hasAccess(handle, false)) && !cancelled) setFileHandle((h) => h ?? handle);
    });
    return () => {
      cancelled = true;
    };
  }, [session]);

  // ---------------- Saving and making ----------------
  const suggestedName = fileName ?? `${doc.name}.fh`;

  const saveAs = useCallback(async () => {
    setMoreOpen(false);
    const name = suggestedName.replace(/\.(pbkstruct|txt)$/i, ".fh");
    try {
      if (supportsFilePickers()) {
        const handle = await pickAndSaveFile(source, name);
        if (!handle) return;
        remember(handle);
        setFileHandle(handle);
        setFileName(handle.name);
        notify(`Saved ${handle.name}.`);
      } else {
        downloadText(source, name);
        notify(`Downloaded ${name}.`);
      }
      setKeptId((id) => id ?? newId());
      fh.markSaved();
    } catch (err) {
      notify(`Save failed: ${(err as Error).message}`, "error");
    }
  }, [fh, notify, remember, source, suggestedName]);

  // Ctrl+S writes straight back to the opened file; it only prompts the first time.
  const save = useCallback(async () => {
    if (!fileHandle) return saveAs();
    try {
      await writeToHandle(fileHandle, source);
      fh.markSaved();
      notify(`Saved ${fileHandle.name}.`);
    } catch (err) {
      notify(`Save failed: ${(err as Error).message}`, "error");
    }
  }, [fh, fileHandle, notify, saveAs, source]);

  const copyStructure = async () => {
    setMoreOpen(false);
    const ok = await copyText(treeToText(plan.tree).join("\n"));
    notify(ok ? "Structure copied to the clipboard." : "Copy failed. Try again.", ok ? "success" : "error");
  };

  const downloadZip = async () => {
    setMoreOpen(false);
    if (blocked) return;
    const blob = await zipTree(plan.tree);
    downloadBlob(blob, suggestedName.replace(/\.[^.]+$/, "") + ".zip");
    notify("Zip downloaded.");
  };

  const canCreate = supportsFsAccess();
  const make = () => {
    if (!canCreate) return void downloadZip();
    setCreateBlock(null);
    setCreateOpen(true);
  };

  const commitName = () => {
    if (nameDraft === null) return;
    const name = nameDraft.trim() || "Untitled Structure";
    setNameDraft(null);
    if (name !== doc.name) commitDoc((d) => ({ ...d, name }));
  };

  const fix = (path: string[], note: string | null) => {
    if (path.length) design.select(path);
    design.set((x) => ({ manual: true, note, open: path.length ? { ...x.open, [path.join("/")]: true } : x.open }));
    goTo("design");
  };

  // ---------------- Global drag & drop + shortcuts ----------------
  useEffect(() => {
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const onOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const onDrop = async (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const item = e.dataTransfer?.items?.[0];
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      // Grab the handle synchronously (it is only readable during the event).
      const handlePromise = item?.getAsFileSystemHandle?.();
      let handle: FileSystemFileHandle | null = null;
      try {
        const h = await handlePromise;
        if (h && h.kind === "file") handle = h;
      } catch {
        /* no handle: the file still opens, Save will ask where to write */
      }
      if (await leave()) await openOpened(await file.text(), file.name, handle);
    };
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        !!target &&
        (target.tagName === "TEXTAREA" ||
          // Undo belongs to the app, except for words typed into a field that aren't in the document yet.
          (target instanceof HTMLInputElement && !["checkbox", "radio"].includes(target.type) && !!target.value && target.dataset.live === undefined));
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (!mod) return;
      if (key === "o") {
        e.preventDefault();
        openFile();
        return;
      }
      // On the start screen the open structure is out of sight, so nothing may change it.
      if (mode === "start" || createOpen) return;
      if (key === "s") {
        e.preventDefault();
        if (e.shiftKey) saveAs();
        else save();
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        if (!inField) {
          e.preventDefault();
          steps.current.redo();
        }
      } else if (key === "z") {
        if (!inField) {
          e.preventDefault();
          steps.current.undo();
        }
      }
    };
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("keydown", onKey);
    };
  }, [createOpen, leave, mode, openFile, openOpened, save, saveAs]);

  // Close the More menu when clicking outside it or pressing Escape.
  useEffect(() => {
    if (!moreOpen) return;
    const onClick = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMoreOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);

  const item = (label: React.ReactNode, onClick: () => void, o: { hint?: string; title?: string; disabled?: boolean; key?: string } = {}) => (
    <button type="button" role="menuitem" className="more-item" key={o.key} title={o.title} disabled={o.disabled} onClick={onClick}>
      {label}
      {o.hint && <kbd>{o.hint}</kbd>}
    </button>
  );
  const canMake = !blocked && plan.tree.length > 0;
  const looped = resolved.errors.length > 0;

  return (
    <div className="app" ref={pageRef}>
      <header className={`header ${isOpen ? "" : "on-start"}`}>
        {!isOpen ? (
          <div className="brand">
            <span className="logo"><BrandMarkIcon /></span>
            <span>Folder Hierarchy Studio</span>
          </div>
        ) : (
          <div className="doc-id">
            <button type="button" className="btn home" onClick={() => void leave().then((ok) => ok && goTo("start"))} title="Starting points, and the structures you’ve made">
              <span className="folder-icon"><FolderIcon size={16} /></span>
              <span>Start</span>
            </button>
            <input
              className="text-input doc-name"
              aria-label="Name of this structure"
              value={nameDraft ?? doc.name}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") setNameDraft(null);
              }}
              spellCheck={false}
            />
            <span className="file-name" title={fileHandle ? "Save writes back to this file" : "Kept in this app. Save makes a file of it."}>
              {fileName ? `${fileName}${dirty ? ", changed" : ""}` : "not in a file yet"}
            </span>
          </div>
        )}
        {isOpen && (
          <div className="mode-switch" role="group" aria-label="Design or try">
            <button type="button" aria-pressed={mode === "design"} onClick={() => goTo("design")}>Design</button>
            <button type="button" aria-pressed={mode === "try"} onClick={() => goTo("try")}>Try it</button>
          </div>
        )}
        <div className="toolbar">
          {isOpen && (
            <>
              <button type="button" className="btn icon" onClick={undo} disabled={!fh.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"><UndoIcon /></button>
              <button type="button" className="btn icon wide-only" onClick={redo} disabled={!fh.canRedo} title="Redo (Ctrl+Y)" aria-label="Redo"><RedoIcon /></button>
              <button type="button" className="btn wide-only" onClick={save} title={fileHandle ? `Save to ${fileHandle.name} (Ctrl+S)` : "Save to a file (Ctrl+S)"}>Save</button>
              <button type="button" className="btn primary make" onClick={make} disabled={!canMake} title={canMake ? (canCreate ? "Choose where, and check before anything is made" : "Download them as a .zip") : "Fix the problems shown in Design first"}>
                {canCreate ? "Make" : "Download"} {folders(stats.folders)}
              </button>
            </>
          )}
          <div className="more-menu" ref={moreRef}>
            <button type="button" className="btn icon" onClick={() => setMoreOpen((v) => !v)} title="More" aria-label="More actions" aria-haspopup="menu" aria-expanded={moreOpen}>
              <DotsIcon />
            </button>
            {moreOpen && (
              <div className="more-dropdown" role="menu">
                {isOpen && item("Save", () => { setMoreOpen(false); void save(); }, { hint: "Ctrl+S" })}
                {isOpen && item("Save as…", saveAs, { hint: "Ctrl+Shift+S" })}
                {item("Open a file…", openFile, { hint: "Ctrl+O" })}
                {canCreate && item("Copy a folder you have…", importFolder)}
                {isOpen && (
                  <>
                    <div className="more-sep" />
                    <button type="button" role="menuitem" className="more-item narrow-only" disabled={!canMake} onClick={() => { setMoreOpen(false); make(); }}>
                      {canCreate ? "Make" : "Download"} {folders(stats.folders)}
                    </button>
                    <button type="button" role="menuitem" className="more-item narrow-only" disabled={!fh.canRedo} onClick={() => { setMoreOpen(false); redo(); }}>Redo</button>
                    {canCreate && item("Download .zip", downloadZip, { disabled: !canMake })}
                    {item("Copy as text", copyStructure)}
                    {mode === "blocks" ? item("Back to Design", () => goTo("design")) : item("Blocks editor", () => goTo("blocks"), { title: "Every block, three ways to look at them, and the .fh text itself" })}
                  </>
                )}
                <div className="more-sep" />
                <div className="more-label">Examples</div>
                {SAMPLES.map((x) => item(x.label, () => void loadSample(x.value), { title: x.blurb, key: x.value }))}
                <div className="more-sep" />
                {item(theme === "dark" ? "Light theme" : "Dark theme", () => { setMoreOpen(false); setTheme(theme === "dark" ? "light" : "dark"); })}
                {item("What’s new", () => { setMoreOpen(false); setWhatsNewOpen(true); }, { hint: `v${__APP_VERSION__}` })}
              </div>
            )}
          </div>
          <input ref={fileRef} type="file" accept=".fh,.pbkstruct,.txt,text/plain" hidden onChange={openFromInput} />
        </div>
      </header>

      {mode === "start" && (
        <StartScreen saved={saved} onBegin={(t, n, m) => void begin(t, n, m)} onOpenSaved={openSaved} onRemoveSaved={(id) => void removeSaved(id)} onOpenFile={openFile} onImportFolder={canCreate ? importFolder : undefined} />
      )}
      {(mode === "design" || mode === "try") && looped && (
        <main className="page">
          <section className="panel looped">
            <h1>Something in this file needs fixing first</h1>
            <ul>{resolved.errors.slice(0, 5).map((e) => <li key={e} className="note bad">{e}</li>)}</ul>
            <p>The Blocks editor shows every block, so you can take out the one that causes it.</p>
            <button type="button" className="btn2 primary" onClick={() => goTo("blocks")}>Open the Blocks editor</button>
          </section>
        </main>
      )}
      {mode === "design" && !looped && (
        <DesignView
          design={design}
          problems={problems}
          onTry={(path) => {
            design.set({ cwd: path });
            goTo("try");
          }}
        />
      )}
      {mode === "try" && !looped && <TryView design={design} title={doc.name} onFix={fix} />}
      {mode === "blocks" && (
        <BlocksEditor
          fh={fh}
          docKey={docKey}
          resolved={resolved}
          plan={plan}
          stats={stats}
          blanks={blanks}
          onCreate={(block) => {
            setCreateBlock(block);
            setCreateOpen(true);
          }}
          onZip={downloadZip}
          onCopy={copyStructure}
          notify={notify}
        />
      )}

      {whatsNewOpen && <WhatsNewDialog onClose={() => setWhatsNewOpen(false)} />}
      {createOpen && <CreateDialog doc={doc} initialTemplate={createBlock} onClose={() => {
        setCreateOpen(false);
        pageRef.current?.querySelector<HTMLElement>(".make")?.focus();
      }} />}

      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`}>
            <span className="dot" />
            {t.msg}
          </div>
        ))}
      </div>
    </div>
  );
}
