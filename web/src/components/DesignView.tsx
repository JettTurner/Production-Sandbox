import { useMemo, useRef, useState } from "react";
import type { Design } from "../hooks/useDesign";
import {
  addBelow, addInside, addItem, addLayer, addThing, addTop, canDiscover, canShift, discover, indent, moveLayer, outdent, remove, removeItem, removeLayer, removeThing, rename, renameLayer,
  renumber, separate, setFill, shift, toggleAsk, toggleNumbers, toggleSplit, twin, upOf,
} from "../lib/layerEdits";
import type { LayerEdit, Outcome } from "../lib/layerEdits";
import { an, asks, at, bare, count, fillers, insideOf, isArea, isYear, kidsOf, layerOf, one, read, shown, spread, times } from "../lib/layers";
import type { Node } from "../lib/layers";
import { useKeepFocus } from "../hooks/useKeepFocus";
import NameField from "./NameField";
import { FileIcon, FolderIcon, XIcon } from "./icons";

const Arrow = ({ d }: { d: string }) => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);
const UP = "M8 13V3M3.5 7.5 8 3l4.5 4.5";
const DOWN = "M8 3v10M3.5 8.5 8 13l4.5-4.5";

const listed = (names: string[]) => (names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]);

interface TagsProps {
  design: Design;
  nodes: Node[];
  add: string;
  addLabel: string;
  onAdd: (name: string) => Outcome;
  onRemove: (id: string) => void;
}

/** A row of folder names: click one to rename it, x to remove it, and a field to add the next. */
function Tags({ design, nodes, add, addLabel, onAdd, onRemove }: TagsProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const addRef = useRef<HTMLInputElement>(null);
  const submit = () => {
    if (!draft.trim()) return;
    const o = onAdd(draft);
    if (o.refused === undefined) setDraft("");
  };
  return (
    <div className="tags">
      {nodes.map((n) => {
        const label = n.insert ? `${n.share} block` : shown(n.name);
        return editing === n.id ? (
          <NameField
            key={n.id}
            className="tag-edit"
            aria-label={`New name for ${label}`}
            value={bare(n.name)}
            grab
            onType={(v) => (v.trim() ? design.byHand(rename(n.id, (/^\d\d_/.exec(n.name)?.[0] ?? "") + v.trim()), `name ${n.id}`) : undefined)}
            onDone={() => setEditing((x) => (x === n.id ? null : x))}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== "Escape") return;
              setEditing(null);
              addRef.current?.focus();
            }}
          />
        ) : (
          <span className="tag2" key={n.id}>
            <button
              type="button"
              title={n.insert ? "A block of folders that repeats. Edit it in the list." : "Rename"}
              disabled={n.insert}
              onClick={() => {
                design.show(n.id);
                setEditing(n.id);
              }}
            >
              {label}
            </button>
            <button type="button" className="tag-x" aria-label={`Remove ${label}`} onClick={() => onRemove(n.id)}>
              <XIcon size={11} />
            </button>
          </span>
        );
      })}
      <input
        ref={addRef}
        className="add-field"
        aria-label={addLabel}
        placeholder={add}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        onPaste={(e) => {
          // A pasted list is one folder per line.
          const lines = e.clipboardData.getData("text").split(/\r?\n/).map((v) => v.trim()).filter(Boolean);
          if (lines.length < 2) return;
          e.preventDefault();
          lines.forEach(onAdd);
        }}
        onBlur={submit}
        spellCheck={false}
      />
    </div>
  );
}

const Tick = ({ on, onChange, children }: { on: boolean; onChange: () => void; children: React.ReactNode }) => (
  <label className="tick">
    <input type="checkbox" checked={on} onChange={onChange} />
    {children}
  </label>
);

/** The left side: how the open top folder is sorted, one card per layer, and what goes inside. */
function LayersSide({ design }: { design: Design }) {
  const { model: t, area: a, state, onLayers, byHand, select } = design;
  const [grab, setGrab] = useState<string | null>(null);
  const grabbed = useRef(() => setGrab(null)).current;
  const m = useMemo(() => (a ? read(t, a, state.sel ?? []) : null), [t, a, state.sel]);
  const findable = useMemo(() => !!a && canDiscover(t, a.id), [t, a]);
  if (!a || !m)
    return (
      <section className="layers" aria-label="Layers">
        <h1>Design your folders</h1>
        <p>There’s no top folder to sort yet.</p>
        <button type="button" className="btn2 start-self" onClick={() => byHand(addTop)}>Add a top folder</button>
      </section>
    );
  const layers = a.layers!;
  const title = shown(a.name);
  const live = layers.filter((L) => m.items[L.id].length);
  const every = (i: number) => {
    const up = layers.slice(0, i).reverse().find((L) => m.items[L.id].length);
    return up ? `Inside every ${one(up.name)}` : `Inside ${title}`;
  };
  const kept: string[] = [];
  const seen = new Set<string>();
  const look = (l: Node[]) =>
    l.forEach((n) => {
      if (n.share && seen.has(n.share)) return;
      if (n.share) seen.add(n.share);
      if (n.own) kept.push(shown(n.name));
      else look(kidsOf(t, n));
    });
  look(kidsOf(t, a));
  const names = [...new Set(kept)];
  const filled = live.some((L) => L.id === a.fill);
  const run = (fn: LayerEdit, typing?: string) => onLayers(fn, typing);
  const newArea = () => {
    const o = byHand(addTop);
    if (o.sel) setGrab(o.sel[0]);
  };
  /** Move a layer, keeping the focus on the layer rather than on the place it was in. */
  const move = (e: React.MouseEvent, id: string, i: number, by: -1 | 1) => {
    const side = e.currentTarget.closest(".layers");
    if (run(moveLayer(id, by)).refused !== undefined) return;
    requestAnimationFrame(() => {
      const card = side?.querySelectorAll(".layer")[i + by];
      // At the end of the line the button is off: the name is next to it, and Enter does nothing there.
      (card?.querySelector<HTMLElement>(`[data-move="${by}"]:enabled`) ?? card?.querySelector<HTMLElement>(".field2"))?.focus({ preventScroll: true });
    });
  };
  const newLayer = () => {
    run(addLayer);
    setGrab(`${a.id}:${layers.length}`);
  };

  return (
    <section className="layers" aria-label="Layers">
      <h1>Design your folders</h1>
      <div className="pills" role="group" aria-label="Top folders">
        {t.root.filter(isArea).map((n) => (
          <button type="button" key={n.id} aria-pressed={n === a} onClick={() => select([n.id])}>{shown(n.name)}</button>
        ))}
        <button type="button" className="dashed" onClick={newArea}>Add</button>
      </div>
      <div className="area-name">
        <NameField key={a.id} className="field2 big" aria-label="Top folder name" value={a.name} grab={grab === a.id} onGrabbed={grabbed} onType={(v) => byHand(rename(a.id, v), `name ${a.id}`)} />
        <button type="button" className="x-btn" aria-label={`Remove ${title}`} title={`Remove ${title}`} disabled={spread(t, t.root).length < 2} onClick={() => byHand((x) => remove(x, [a.id]))}>
          <XIcon size={16} />
        </button>
      </div>
      {!layers.length && (
        <div className="stack">
          <p>
            {a.stale
              ? `${title} was changed outside Design in a way its layers can’t follow, so the layers are off. The folders are all still here.`
              : `${title} has no layers yet, just the folders below. Add a layer if you want to sort them by something, like years or places.`}
          </p>
          {findable && (
            <div className="note info">
              <span>Some of these folders already repeat. They can become layers without changing any folder.</span>
              <button type="button" className="btn2" onClick={() => byHand(discover(a.id))}>Find the layers</button>
            </div>
          )}
        </div>
      )}
      {names.length > 0 && (
        <p className="note info">
          {listed(names)} {names.length > 1 ? "have their" : "has its"} own folders, so changes here leave {names.length > 1 ? "them" : "it"} alone.
        </p>
      )}
      {layers.map((L, i) => {
        const up = upOf(m, layers, i);
        const who = L.name || "this layer";
        const add = `Add ${an(one(L.name))}`;
        return (
          <div className="layer" key={L.id}>
            <p className="where">{every(i)}</p>
            <div className="layer-card">
              <div className="layer-head">
                <NameField
                  className="field2"
                  aria-label="Layer name"
                  placeholder="Name this layer"
                  value={L.name}
                  grab={grab === L.id}
                  onGrabbed={grabbed}
                  onType={(v) => run(renameLayer(L.id, v), `layer ${L.id}`)}
                />
                <button type="button" className="x-btn" aria-label={`Move ${who} up`} title="Move this layer up" disabled={i === 0} data-move="-1" onClick={(e) => move(e, L.id, i, -1)}><Arrow d={UP} /></button>
                <button type="button" className="x-btn" aria-label={`Move ${who} down`} title="Move this layer down" disabled={i === layers.length - 1} data-move="1" onClick={(e) => move(e, L.id, i, 1)}><Arrow d={DOWN} /></button>
                <button type="button" className="x-btn" aria-label={`Remove the ${L.name || "unnamed"} layer`} title="Remove this layer" onClick={() => run(removeLayer(L.id))}><XIcon size={16} /></button>
              </div>
              {!L.ask && !L.by && (
                <Tags design={design} nodes={m.items[L.id]} add={add} addLabel={`Add to ${who}`} onAdd={(v) => run(addItem(L.id, v))} onRemove={(id) => run(removeItem(L.id, id))} />
              )}
              {L.by &&
                m.items[L.by].filter((p) => !p.own).map((p) => (
                  <div className="stack tight" key={p.id}>
                    <b className="part">{shown(p.name)}</b>
                    <Tags design={design} nodes={m.by[L.id][p.id] ?? []} add={add} addLabel={`Add to ${shown(p.name)}`} onAdd={(v) => run(addItem(L.id, v, p.id))} onRemove={(id) => run(removeItem(L.id, id, p.id))} />
                  </div>
                ))}
              <div className="ticks">
                {!L.ask && <Tick on={L.num} onChange={() => run(toggleNumbers(L.id))}>Number them</Tick>}
                <Tick on={L.ask} onChange={() => run(toggleAsk(L.id))}>I’ll name them later</Tick>
                {!L.ask && up && <Tick on={!!L.by} onChange={() => run(toggleSplit(L.id))}>Different for each {one(up.name)}</Tick>}
              </div>
            </div>
          </div>
        );
      })}
      <button type="button" className="btn2 start-self" onClick={newLayer}>Add a layer</button>
      <div className="inside-card">
        <h2>{every(layers.length)}</h2>
        {live.some((L) => !L.ask) && (
          <div className="pills" role="group" aria-label="Same or different">
            <button type="button" aria-pressed={!filled} onClick={() => run(setFill(null))}>All the same</button>
            {live.filter((L) => !L.ask && (L.id === a.fill || !isYear(m.items[L.id][0]))).map((L) => (
              <button type="button" key={L.id} aria-pressed={a.fill === L.id} onClick={() => run(setFill(L.id))}>Different for each {one(L.name)}</button>
            ))}
          </div>
        )}
        {filled ? (
          fillers(m, a).filter((n) => !n.own).map((n) => (
            <div className="stack tight" key={n.id}>
              <b className="part">{shown(n.name)}</b>
              <Tags design={design} nodes={m.things[n.id] ?? []} add="Add a folder" addLabel={`Add a folder inside ${shown(n.name)}`} onAdd={(v) => run(addThing(n.id, v))} onRemove={(id) => run(removeThing(n.id, id))} />
            </div>
          ))
        ) : (
          <Tags design={design} nodes={m.same} add="Add a folder" addLabel={`Add a folder ${every(layers.length).toLowerCase()}`} onAdd={(v) => run(addThing(null, v))} onRemove={(id) => run(removeThing(null, id))} />
        )}
      </div>
    </section>
  );
}

interface Row {
  n: Node;
  path: string[];
  key: string;
  beside: Node[];
}

/** Everything about the selected folder, while editing by hand. */
function HandPanel({ design, x, reach, onMade, onTry }: { design: Design; x: ReturnType<typeof at>; reach: number; onMade: (o: Outcome) => void; onTry: (path: string[]) => void }) {
  const { model: t, state, byHand } = design;
  const n = x?.node;
  const stuck = state.note ?? (n && state.stuck[n.id]) ?? "";
  const peers = n?.share ? x!.beside.filter((k) => k.share === n.share && k.id !== n.id) : [];
  const kids = n ? insideOf(t, n) : [];
  return (
    <aside className="hand panel" aria-label="Selected folder">
      {!n && !stuck && <p>Click any folder to rename it, add to it or remove it.</p>}
      {n && <h2>{shown(n.name)}</h2>}
      {stuck && <p role="status" className="note bad">{stuck}</p>}
      {n && (
        <>
          {asks(n.name) && <p>You type the real name when you make the folders.</p>}
          {reach > 1 && (
            <div className="note warn">
              <span>This {n.file ? "file" : "folder"} is in {reach} places. A change here changes them all.</span>
              <button type="button" onClick={() => byHand(separate(false))}>Change only this one</button>
            </div>
          )}
          {peers.length > 0 && kids.length > 0 && (
            <div className="note info">
              <span>It has the same folders inside as {listed(peers.map((k) => shown(k.name)))}.</span>
              <button type="button" onClick={() => byHand(separate(true))}>Let this one be different</button>
            </div>
          )}
          <div className="hand-buttons">
            {!n.file && <button type="button" className="btn2" onClick={() => onMade(byHand(addInside()))}>Add a folder inside</button>}
            <button type="button" className="btn2" onClick={() => onMade(byHand(addBelow))}>Add a folder below</button>
            {!n.file && <button type="button" className="btn2" onClick={() => onMade(byHand(addInside(true)))}>Add a file inside</button>}
            {kids.length > 0 && !isArea(n) && !asks(n.name) && <button type="button" className="btn2" onClick={() => onMade(byHand(twin))}>Make another just like it</button>}
            <div className="pair">
              <button type="button" className="btn2" disabled={!canShift(t, state.sel!, -1)} onClick={() => byHand(shift(-1))}>Move up</button>
              <button type="button" className="btn2" disabled={!canShift(t, state.sel!, 1)} onClick={() => byHand(shift(1))}>Move down</button>
            </div>
            {!n.file && <button type="button" className="btn2" onClick={() => onTry(state.sel!)}>Try it from here</button>}
            <button type="button" className="btn2 danger" onClick={() => byHand(remove)}>Remove</button>
          </div>
        </>
      )}
      {state.message && <p role="status" className="hand-says">{state.message}</p>}
      <p className="hint">While typing a name: <b>Enter</b> adds the next folder, <b>Tab</b> moves it inside the one above, <b>Shift+Tab</b> moves it back out.</p>
    </aside>
  );
}

interface DesignViewProps {
  design: Design;
  /** Things that would go wrong when the folders are made, worst first. */
  problems: { level: "error" | "warning"; text: string }[];
  onTry: (path: string[]) => void;
}

/** Design: the layers on the left, the folders they make on the right, editable from either side. */
export default function DesignView({ design, problems, onTry }: DesignViewProps) {
  const { model: t, state, byHand, select, toggle, set } = design;
  const { sel, open, manual } = state;
  const root = useRef<HTMLElement>(null);
  useKeepFocus(root, [".row2.picked .row-edit", ".row2.picked .row-name", ".folders-head .btn2"]);
  const [grab, setGrab] = useState(false);
  const grabbed = useRef(() => setGrab(false)).current;
  const [fresh, setFresh] = useState<string | null>(null);
  const x = useMemo(() => (sel ? at(t, sel) : null), [t, sel]);
  const selId = x?.node.id ?? null;
  const reach = useMemo(() => (selId ? times(t, t.root, selId) : 0), [t, selId]);
  const totals = useMemo(() => {
    const memo = new Map<string, number>();
    return (n: Node) => {
      const key = n.share ?? n.id;
      if (!memo.has(key)) memo.set(key, count(t, kidsOf(t, n)));
      return memo.get(key)!;
    };
  }, [t]);
  const holds = useMemo(() => {
    const memo = new Map<string, boolean>();
    return (n: Node): boolean => {
      const key = n.share ?? n.id;
      if (!memo.has(key)) memo.set(key, !!selId && times(t, kidsOf(t, n), selId) > 0);
      return memo.get(key)!;
    };
  }, [t, selId]);

  const rows: Row[] = [];
  const walk = (list: Node[], path: string[]) => {
    const beside = spread(t, list);
    beside.forEach((n) => {
      const here = [...path, n.id];
      const key = here.join("/");
      rows.push({ n, path: here, key, beside });
      if (open[key]) walk(kidsOf(t, n), here);
    });
  };
  walk(t.root, []);
  const selKey = sel?.join("/") ?? null;

  const startEdit = () => {
    set({ manual: true, message: "" });
    setGrab(true);
  };
  const stopEdit = () => {
    // A folder that was added and never named was a slip.
    const n = x?.node;
    if (n && n.id === fresh && /^New (folder|file)/.test(n.name) && !kidsOf(t, n).length) byHand(remove);
    setFresh(null);
    set({ manual: false, message: "", note: null });
  };
  const go = (path: string[]) => {
    select(path);
    if (manual) setGrab(true);
  };
  const made = (o: Outcome) => {
    if (o.refused !== undefined || !o.naming) return;
    if (o.sel) setFresh(o.sel[o.sel.length - 1]);
    setGrab(true);
  };

  return (
    <main ref={root} className={`page design ${manual ? "by-hand" : ""}`}>
      {!manual && <LayersSide design={design} />}
      <div className="design-right">
        <section className="folders panel" aria-label="Your folders">
          <div className="folders-head">
            <h2>Your folders</h2>
            <div className="button-row">
              <button type="button" className="link2" onClick={() => design.openAll(Object.values(open).every((v) => !v))}>
                {Object.values(open).every((v) => !v) ? "Open all" : "Close all"}
              </button>
              {manual ? (
                <button type="button" className="btn2 primary" onClick={stopEdit}>Back to layers</button>
              ) : (
                <button type="button" className="btn2" onClick={startEdit}>Edit by hand</button>
              )}
            </div>
          </div>
          {problems.length > 0 && (
            <ul className="problems" aria-label="Problems">
              {problems.slice(0, 4).map((p) => <li key={p.text} className={`note ${p.level === "error" ? "bad" : "warn"}`}>{p.text}</li>)}
              {problems.length > 4 && <li className="hint">…and {problems.length - 4} more</li>}
            </ul>
          )}
          {!manual && state.message && <p role="status" className="note info">{state.message}</p>}
          <div className="rows">
            {rows.map(({ n, path, key, beside }, i) => {
              const kids = kidsOf(t, n);
              const picked = key === selKey;
              const isOpen = !!open[key];
              const layer = layerOf(t.root.find((r) => r.id === path[0]) ?? null, n);
              const later = !!layer?.ask && asks(n.name); // typed without its braces
              const same = !!selId && n.id.split("~")[0] === selId.split("~")[0];
              const follows = !picked && reach > 1 && (same || (!isOpen && kids.length > 0 && holds(n)));
              const alike = n.share ? beside.filter((k) => k.share === n.share).length : 1;
              const note =
                picked && reach > 1 ? `in ${reach} places` : follows ? (same ? "changes too" : "changes in here too") : n.own ? "different" : asks(n.name) ? "you name it later" : kids.length ? (alike > 1 ? `${alike} alike` : `${totals(n).toLocaleString()} inside`) : "";
              const move = (to: Row | undefined, e: React.KeyboardEvent) => {
                if (!to) return;
                e.preventDefault();
                go(to.path);
              };
              return (
                <div key={key} className={`row2 ${picked ? "picked" : follows ? "follows" : ""} ${path.length === 1 ? "top" : ""}`} style={{ "--depth": path.length - 1 } as React.CSSProperties}>
                  {kids.length ? (
                    <button type="button" className={`twist ${isOpen ? "open" : ""}`} aria-label={`${isOpen ? "Close" : "Open"} ${shown(n.name)}`} aria-expanded={isOpen} onClick={() => toggle(path)}>
                      <Arrow d="M6 3.5 10.5 8 6 12.5" />
                    </button>
                  ) : (
                    <span className="twist" />
                  )}
                  <span className={n.file ? "file-icon" : "folder-icon"}>{n.file ? <FileIcon size={18} /> : <FolderIcon size={18} />}</span>
                  {picked && manual ? (
                    <NameField
                      key={n.id}
                      className="row-edit"
                      aria-label={n.file ? "File name" : "Folder name"}
                      value={later ? n.name.slice(1, -1) : n.name}
                      grab={grab}
                      onGrabbed={grabbed}
                      onType={(v) => {
                        if (fresh === n.id) setFresh(null);
                        return byHand(rename(n.id, later && v.trim() && !/[{}]/.test(v) ? `{${v.trim()}}` : v), `name ${n.id}`);
                      }}
                      onDone={() => layer?.num && byHand(renumber(n.id), `name ${n.id}`)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          made(byHand(addBelow));
                        } else if (e.key === "Tab" && !e.altKey && !e.ctrlKey) {
                          e.preventDefault();
                          made(byHand(e.shiftKey ? outdent : indent));
                        } else if (e.key === "Escape") {
                          e.stopPropagation();
                          select(null);
                        } else if (e.key === "ArrowDown") move(rows[i + 1], e);
                        else if (e.key === "ArrowUp") move(rows[i - 1], e);
                      }}
                    />
                  ) : (
                    <button type="button" className="row-name" aria-current={picked || undefined} onClick={() => go(path)} onDoubleClick={() => { select(path); startEdit(); }}>
                      {shown(n.name)}
                      {n.label && <small>{n.label}</small>}
                    </button>
                  )}
                  <span className="row-note">{note}</span>
                  {picked && !manual && <button type="button" className="row-go" onClick={startEdit}>Edit</button>}
                </div>
              );
            })}
          </div>
          {manual && <button type="button" className="btn2 add-top" onClick={() => made(byHand(addTop))}>Add a top folder</button>}
        </section>
        {manual && <HandPanel design={design} x={x} reach={reach} onMade={made} onTry={onTry} />}
      </div>
    </main>
  );
}
