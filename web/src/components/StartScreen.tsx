import { useMemo, useState } from "react";
import { an, bare, cleanName, count, folder, one, spread } from "../lib/layers";
import type { Tree } from "../lib/layers";
import { BLANK, changeYours, hasName, peek, presetPath, PRESETS, presetTree, yours } from "../lib/presets";
import type { Preset } from "../lib/presets";
import { FolderIcon, XIcon } from "./icons";

export interface SavedRow {
  id: string;
  name: string;
  /** "42 folders · Today" */
  info: string;
  removable: boolean;
}

interface StartScreenProps {
  saved: SavedRow[];
  onBegin: (tree: Tree, name: string, mode: "design" | "try") => void;
  onOpenSaved: (id: string) => void;
  onRemoveSaved: (id: string) => void;
  onOpenFile: () => void;
  /** Missing where the browser can't read folders. */
  onImportFolder?: () => void;
}

/** "What are you organizing?": starting points on the left, what you would start with on the right. */
export default function StartScreen({ saved, onBegin, onOpenSaved, onRemoveSaved, onOpenFile, onImportFolder }: StartScreenProps) {
  const [preset, setPreset] = useState<Preset>(PRESETS[0]);
  const [tree, setTree] = useState<Tree>(() => presetTree(PRESETS[0]));
  const [name, setName] = useState(PRESETS[0].name);
  const [draft, setDraft] = useState("");
  const blank = preset.id === "blank";
  const mine = useMemo(() => yours(tree), [tree]);
  const rows = useMemo(() => peek(tree), [tree]);
  const total = count(tree, spread(tree, tree.root));

  const pick = (p: Preset) => {
    setPreset(p);
    setTree(presetTree(p));
    setName(p.name);
    setDraft("");
  };
  const add = () => {
    const v = cleanName(draft);
    if (!v || !mine) return;
    if (!hasName(mine.items, v)) setTree(changeYours(tree, (items, L) => [...items, folder(v, [], L.id)]));
    setDraft("");
  };
  const begin = (mode: "design" | "try") => {
    // A name still being typed counts too.
    const v = cleanName(draft);
    const t = v && mine && !hasName(mine.items, v) ? changeYours(tree, (items, L) => [...items, folder(v, [], L.id)]) : tree;
    onBegin(t, name.trim() || preset.name, mode);
  };

  return (
    <main className="page start">
      <section className="start-pick" aria-label="Pick a starting point">
        <h1>What are you organizing?</h1>
        <div className="preset-grid">
          {[...PRESETS, BLANK].map((p) => (
            <button type="button" key={p.id} className="preset" aria-pressed={p === preset} onClick={() => pick(p)}>
              <b>{p.title}</b>
              <span>{p.about}</span>
              <small>{presetPath(p)}</small>
            </button>
          ))}
        </div>
        <div className="start-saved">
          <h2>Or open one you’ve made</h2>
          {saved.length > 0 && (
            <ul className="saved-list">
              {saved.map((v) => (
                <li key={v.id}>
                  <button type="button" className="saved-row" onClick={() => onOpenSaved(v.id)}>
                    <span className="folder-icon"><FolderIcon /></span>
                    <b>{v.name}</b>
                    <span>{v.info}</span>
                  </button>
                  {v.removable && (
                    <button type="button" className="x-btn" aria-label={`Remove ${v.name} from this list`} title="Remove from this list" onClick={() => onRemoveSaved(v.id)}>
                      <XIcon />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="button-row">
            <button type="button" className="btn2" onClick={onOpenFile}>Open a file</button>
            {onImportFolder && (
              <button type="button" className="btn2" onClick={onImportFolder} title="Reads the folder names only. Nothing in it is changed.">Copy a folder you have</button>
            )}
          </div>
        </div>
      </section>

      <section className="start-preview panel" aria-label="Your starting point">
        <label className="stack-label">
          Call it
          <input className="field2 big" value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} />
        </label>
        {mine && (
          <div className="stack">
            <h2>Your {mine.layer.name.toLowerCase()}</h2>
            <div className="tags">
              {mine.items.map((n) => (
                <span className="tag2 still" key={n.id}>
                  <span>{bare(n.name)}</span>
                  <button type="button" aria-label={`Remove ${bare(n.name)}`} disabled={mine.items.length < 2} onClick={() => setTree(changeYours(tree, (items) => items.filter((k) => k.id !== n.id)))}>
                    <XIcon size={11} />
                  </button>
                </span>
              ))}
              <input
                className="add-field"
                aria-label={`Add ${an(one(mine.layer.name))}`}
                placeholder={`Add ${an(one(mine.layer.name))}`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && add()}
                spellCheck={false}
              />
            </div>
          </div>
        )}
        <div className="stack tight">
          <div className="peek-head">
            <h2>What you’ll start with</h2>
            {!blank && <span>{total} folders</span>}
          </div>
          {blank ? (
            <p>One top folder and an empty first layer. A layer is anything you sort by, like clients, years or places.</p>
          ) : (
            <ul className="peek">
              {rows.map((r) => (
                <li key={r.id} style={{ "--depth": r.depth } as React.CSSProperties} className={r.depth ? "" : "top"}>
                  <span className="folder-icon"><FolderIcon /></span>
                  <b>{r.name}</b>
                  <span>{r.note}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="button-row">
          <button type="button" className="btn2 primary tall" onClick={() => begin("design")}>Start designing</button>
          {!blank && <button type="button" className="btn2 tall" onClick={() => begin("try")}>Try it first</button>}
        </div>
      </section>
    </main>
  );
}
