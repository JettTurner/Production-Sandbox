import { useCallback, useEffect, useMemo, useState } from "react";
import ColumnResizer from "./ColumnResizer";
import type { SectionRef } from "./Designer";
import EditorPane from "./EditorPane";
import type { EditorView } from "./EditorPane";
import OutputPane from "./OutputPane";
import Sidebar from "./Sidebar";
import { CheckIcon, OutputIcon, TemplatesIcon, TreeIcon, WarningIcon } from "./icons";
import { normalizeSource } from "../hooks/useFhDocument";
import type { useFhDocument } from "../hooks/useFhDocument";
import { supportsFsAccess } from "../lib/folders";
import { uniqueTemplateName } from "../lib/kit";
import type { StarterBlock } from "../lib/kit";
import { keepLayers } from "../lib/layers";
import { countNodes, resolveTree } from "../lib/resolver";
import type { ResolveResult, TreeStats } from "../lib/resolver";
import { cleanTemplateName, countTemplateUses, removeTemplateRefs, renameTemplateInTree } from "../lib/treeEdit";
import { newId } from "../lib/types";
import type { FhDocument, FsNode } from "../lib/types";
import { planTree } from "../lib/validate";
import type { PlannedTree } from "../lib/validate";

const VIEW_KEY = "fh-view";
function storedView(): EditorView {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    if (v === "columns" || v === "list" || v === "blocks") return v;
  } catch {
    /* storage unavailable: use the default */
  }
  return "blocks";
}

const TEMPLATE_PALETTE = ["#bc8cff", "#f97583", "#79c0ff", "#56d4dd", "#d2a8ff", "#ffa657", "#7ee787", "#ff7b72"];

const SIDEBAR_MIN = 200;
const SIDEBAR_MAX = 420;
const OUTPUT_MIN = 300;
const OUTPUT_MAX = 640;

type MobileTab = "structure" | "templates" | "output";
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface BlocksEditorProps {
  fh: ReturnType<typeof useFhDocument>;
  docKey: number;
  resolved: ResolveResult;
  plan: PlannedTree;
  stats: TreeStats;
  blanks: string[];
  onCreate: (block: string | null) => void;
  onZip: () => void;
  onCopy: () => void;
  notify: (msg: string, type?: "success" | "error") => void;
}

/**
 * The Blocks editor (in the menu): the detailed view of a structure as reusable
 * blocks, in three layouts, plus the .fh text itself. Design covers everyday
 * work; this is for large structures and for editing the blocks directly.
 */
export default function BlocksEditor({ fh, docKey, resolved, plan, stats, blanks, onCreate, onZip, onCopy, notify }: BlocksEditorProps) {
  const { doc, source, applySource, commitDoc } = fh;
  // Folders renamed here keep their place in the layers Design shows.
  const byHand = useCallback((update: (d: FhDocument) => FhDocument) => commitDoc((d) => keepLayers(update(d), d)), [commitDoc]);
  const [section, setSection] = useState<SectionRef>({ kind: "root" });
  const [view, setViewState] = useState<EditorView>(storedView);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>("structure");
  const [sidebarW, setSidebarW] = useState(252);
  const [outputW, setOutputW] = useState(400);
  // Sections the user came through by opening a block from inside another one (the way back).
  const [origins, setOrigins] = useState<SectionRef[]>([]);
  useEffect(() => {
    setSection({ kind: "root" });
    setOrigins([]);
  }, [docKey]);
  const setView = useCallback((v: EditorView) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* not remembered, still works */
    }
  }, []);
  const notice = useCallback((msg: string) => notify(msg, "error"), [notify]);

  const uses = useMemo(() => countTemplateUses([doc.root, ...Object.values(doc.templates)]), [doc]);
  // What each block creates on its own (shown on bricks in the Blocks view).
  const blockSizes = useMemo(() => {
    const out: Record<string, number> = {};
    for (const name of doc.templateOrder) {
      out[name] = countNodes(planTree(resolveTree(doc.templates[name] ?? [], doc.templates).tree).tree).total;
    }
    return out;
  }, [doc.templateOrder, doc.templates]);
  // Display colors: templates without a color in the file get one from the
  // palette by position, so they can be told apart. Nothing is written back
  // until the user actually picks a color.
  const colors = useMemo(() => {
    const out: Record<string, string> = {};
    doc.templateOrder.forEach((name, i) => (out[name] = TEMPLATE_PALETTE[i % TEMPLATE_PALETTE.length]));
    return { ...out, ...doc.templateColors };
  }, [doc.templateOrder, doc.templateColors]);

  const parseErrors = fh.issues.filter((i) => i.severity === "error").length;
  const parseWarnings = fh.issues.length - parseErrors;
  const errorCount = parseErrors + resolved.errors.length + plan.errors;
  const warningCount = parseWarnings + plan.warnings + (plan.duplicates ? 1 : 0);

  // If the selected block disappears (delete, undo, new file), fall back to Root.
  useEffect(() => {
    if (section.kind === "template" && !doc.templates[section.name!]) {
      setSection({ kind: "root" });
      setOrigins([]);
    } else if (origins.some((o) => o.kind === "template" && !doc.templates[o.name!])) {
      setOrigins((prev) => prev.filter((o) => o.kind === "root" || !!doc.templates[o.name!]));
    }
  }, [section, origins, doc.templates]);

  // Picking a section from the sidebar starts a fresh path.
  const selectSection = useCallback((next: SectionRef) => {
    setSection(next);
    setOrigins([]);
    setSourceOpen(false);
    setMobileTab("structure");
  }, []);

  // Opening a block from inside another section remembers where you came from,
  // so the path bar always offers a way back.
  const openBlock = (name: string) => {
    if (section.kind === "template" && section.name === name) return;
    setOrigins((prev) => [...prev, section]);
    setSection({ kind: "template", name });
    setSourceOpen(false);
  };
  const backTo = (index: number) => {
    setSection(origins[index]);
    setOrigins(origins.slice(0, index));
  };

  const handleRootChange = useCallback((nodes: FsNode[]) => byHand((d) => ({ ...d, root: nodes })), [byHand]);

  const handleTemplateNodesChange = useCallback(
    (template: string, nodes: FsNode[]) => byHand((d) => ({ ...d, templates: { ...d.templates, [template]: nodes } })),
    [byHand],
  );

  const createTemplate = (raw: string, starter: FsNode[]): string | null => {
    const name = cleanTemplateName(raw);
    if (!name) return null;
    if (doc.templates[name]) {
      notify(`A block called "${name}" already exists.`, "error");
      return null;
    }
    byHand((d) => ({
      ...d,
      templates: { ...d.templates, [name]: starter },
      templateOrder: [...d.templateOrder, name],
      templateColors: { ...d.templateColors, [name]: TEMPLATE_PALETTE[d.templateOrder.length % TEMPLATE_PALETTE.length] },
      templateComments: d.templateOrder.length
        ? d.templateComments
        : { ...d.templateComments, [name]: ["#---Blocks---"] },
    }));
    return name;
  };

  const addTemplate = (raw: string) => {
    const name = createTemplate(raw, []);
    if (name) {
      selectSection({ kind: "template", name });
      notify(`Added the block "${name}".`);
    }
  };

  const addStarter = (starter: StarterBlock) => {
    const name = createTemplate(uniqueTemplateName(starter.name, doc.templates), starter.build());
    if (name) notify(`Added the ${starter.title} block as "${name}". Drag it onto a folder to use it.`);
  };

  // "New template…" from a row's Add menu: the menu inserts it right after.
  const createTemplateFromInsert = (raw: string) => {
    createTemplate(raw, [{ id: newId(), kind: "folder", name: "New Folder", forceFolder: true, children: [] }]);
  };

  const renameTemplate = (oldName: string, raw: string) => {
    const newName = cleanTemplateName(raw);
    if (!newName || newName === oldName) return;
    if (doc.templates[newName]) {
      notify(`A block called "${newName}" already exists.`, "error");
      return;
    }
    const swap = <T,>(rec: Record<string, T>): Record<string, T> =>
      Object.fromEntries(Object.entries(rec).map(([k, v]) => [k === oldName ? newName : k, v]));
    byHand((d) => ({
      ...d,
      root: renameTemplateInTree(d.root, oldName, newName),
      templates: Object.fromEntries(
        Object.entries(d.templates).map(([k, v]) => [k === oldName ? newName : k, renameTemplateInTree(v, oldName, newName)]),
      ),
      templateOrder: d.templateOrder.map((t) => (t === oldName ? newName : t)),
      templateColors: swap(d.templateColors),
      templateComments: swap(d.templateComments),
    }));
    if (section.kind === "template" && section.name === oldName) setSection({ kind: "template", name: newName });
    notify(`Renamed "${oldName}" to "${newName}".`);
  };

  const deleteTemplate = (name: string) => {
    const drop = <T,>(rec: Record<string, T>): Record<string, T> =>
      Object.fromEntries(Object.entries(rec).filter(([k]) => k !== name));
    byHand((d) => ({
      ...d,
      root: removeTemplateRefs(d.root, name),
      templates: Object.fromEntries(
        Object.entries(d.templates)
          .filter(([k]) => k !== name)
          .map(([k, v]) => [k, removeTemplateRefs(v, name)]),
      ),
      templateOrder: d.templateOrder.filter((t) => t !== name),
      templateColors: drop(d.templateColors),
      templateComments: drop(d.templateComments),
    }));
    notify(`Deleted the block "${name}" everywhere it was used. Undo brings it back.`);
  };

  const removeUnused = (names: string[]) => {
    const gone = new Set(names);
    const keep = <T,>(rec: Record<string, T>): Record<string, T> =>
      Object.fromEntries(Object.entries(rec).filter(([k]) => !gone.has(k)));
    byHand((d) => ({
      ...d,
      templates: keep(d.templates),
      templateOrder: d.templateOrder.filter((t) => !gone.has(t)),
      templateColors: keep(d.templateColors),
      templateComments: keep(d.templateComments),
    }));
    notify(`Removed ${names.length} unused ${names.length === 1 ? "block" : "blocks"}. Undo brings ${names.length === 1 ? "it" : "them"} back.`);
  };

  const setColor = (name: string, color: string) =>
    byHand((d) => ({ ...d, templateColors: { ...d.templateColors, [name]: color } }));

  const tabs: { id: MobileTab; label: string; icon: React.ReactNode }[] = [
    { id: "structure", label: "Structure", icon: <TreeIcon size={18} /> },
    { id: "templates", label: "Blocks", icon: <TemplatesIcon size={18} /> },
    { id: "output", label: "Output", icon: <OutputIcon size={18} /> },
  ];

  return (
    <div className="blocks-editor" data-tab={mobileTab}>
      <main className="workspace">
        <Sidebar
          className="pane-templates"
          style={{ flexBasis: sidebarW }}
          doc={doc}
          colors={colors}
          section={section}
          uses={uses}
          blockSizes={blockSizes}
          onSelect={selectSection}
          onAddTemplate={addTemplate}
          onAddStarter={addStarter}
          onRemoveUnused={removeUnused}
        />
        <ColumnResizer onResize={(dx) => setSidebarW((w) => clamp(w + dx, SIDEBAR_MIN, SIDEBAR_MAX))} />
        <EditorPane
          className="pane-structure"
          doc={doc}
          colors={colors}
          section={section}
          view={view}
          onViewChange={setView}
          sourceOpen={sourceOpen}
          onSourceOpenChange={setSourceOpen}
          blockSizes={blockSizes}
          docKey={docKey}
          onOpenBlock={openBlock}
          origins={origins}
          onBackTo={backTo}
          onCreateOne={onCreate}
          source={source}
          onSourceChange={(text) => applySource(normalizeSource(text))}
          issues={fh.issues}
          uses={uses}
          onRootChange={handleRootChange}
          onTemplateNodesChange={handleTemplateNodesChange}
          onCreateTemplate={createTemplateFromInsert}
          onRenameTemplate={renameTemplate}
          onDeleteTemplate={deleteTemplate}
          onSetColor={setColor}
          onNotice={notice}
        />
        <ColumnResizer onResize={(dx) => setOutputW((w) => clamp(w - dx, OUTPUT_MIN, OUTPUT_MAX))} />
        <OutputPane
          className="pane-output"
          style={{ flexBasis: outputW }}
          plan={plan}
          stats={stats}
          resolveErrors={resolved.errors}
          templateColors={colors}
          blanks={blanks}
          canCreateOnDisk={supportsFsAccess()}
          onCreate={() => onCreate(null)}
          onZip={onZip}
          onCopy={onCopy}
        />
      </main>

      <footer className="statusbar">
        <span className={`status ${errorCount ? "error" : warningCount ? "warning" : "ok"}`}>
          {errorCount || warningCount ? <WarningIcon size={12} /> : <CheckIcon size={12} />}
          {errorCount || warningCount
            ? `${errorCount} ${errorCount === 1 ? "error" : "errors"} · ${warningCount} ${warningCount === 1 ? "warning" : "warnings"}`
            : "No problems found"}
        </span>
        <span className="status-tip">Double-click to rename · Ctrl-click or Shift-click to select several · Del to delete · Drag a block onto a folder</span>
      </footer>

      <nav className="mobile-tabs" aria-label="Sections">
        {tabs.map((t) => (
          <button
            type="button"
            key={t.id}
            className={mobileTab === t.id ? "active" : ""}
            aria-current={mobileTab === t.id ? "page" : undefined}
            onClick={() => setMobileTab(t.id)}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
