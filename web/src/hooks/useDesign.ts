import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { edit, editLayers, newMemory, recall, remember } from "../lib/layerEdits";
import type { Edit, LayerEdit, Outcome } from "../lib/layerEdits";
import { findPath, insideOf, isArea, kidsOf, layerOf, nodesOn, read, spread, toDoc, toModel } from "../lib/layers";
import type { Node, Tree } from "../lib/layers";
import type { Answer, Moment } from "../lib/trial";
import type { FhDocument } from "../lib/types";

/**
 * State shared by Design and Try it, and the one way either of them changes the
 * document: read it into a tree, run an edit from lib/layerEdits.ts, write it
 * back through `commitDoc`. So Undo, Save and the .fh text all keep working.
 */

interface State {
  /** Path of ids to the selected folder. */
  sel: string[] | null;
  /** The top folder whose layers are shown when nothing in it is selected. */
  last: string | null;
  open: Record<string, boolean>;
  message: string;
  /** Why someone was sent here from Try it. */
  note: string | null;
  manual: boolean;
  /** Folders people turned back in while trying, with what happened. */
  stuck: Record<string, string>;
  // Try it
  cwd: string[];
  active: string;
  results: Record<string, Answer>;
  backs: number;
  own: Moment[];
}

/** Open on something worth looking at: a folder in the middle of the main area. */
function firstLook(t: Tree): string[] | null {
  const a = t.root.find(isArea);
  if (!a) return null;
  const m = read(t, a);
  const L = [...(a.layers ?? [])].reverse().find((x) => m.items[x.id].length);
  const l = L ? m.items[L.id] : [];
  return (l.length ? findPath(t, l[Math.min(2, l.length - 1)].id) : null) ?? [a.id];
}
const opened = (open: Record<string, boolean>, path: string[]): Record<string, boolean> => {
  const o = { ...open };
  path.slice(0, -1).forEach((_, i) => (o[path.slice(0, i + 1).join("/")] = true));
  return o;
};
const blank = (t: Tree): State => {
  const sel = firstLook(t);
  return { sel, last: sel?.[0] ?? null, open: sel ? { ...opened({}, sel), [sel.join("/")]: true } : {}, message: "", note: null, manual: false, stuck: {}, cwd: [], active: "start", results: {}, backs: 0, own: [] };
};

/** What was selected and open, by name: folders get new ids when Undo brings them back. */
interface Place {
  sel: string[] | null;
  open: string[][];
}
const namesOf = (t: Tree, ids: string[]): string[] | null => {
  const on = nodesOn(t, ids);
  return on.length === ids.length ? on.map((n) => n.name) : null;
};
const idsOf = (t: Tree, names: string[], partly = false): string[] | null => {
  const ids: string[] = [];
  let list = spread(t, t.root);
  for (const name of names) {
    const n = list.find((x) => x.name === name);
    if (!n) return partly && ids.length ? ids : null;
    ids.push(n.id);
    list = insideOf(t, n);
  }
  return ids;
};
const placeOf = (t: Tree, x: State): Place => ({
  sel: x.sel && namesOf(t, x.sel),
  open: Object.keys(x.open).flatMap((k) => (x.open[k] ? [namesOf(t, k.split("/"))] : [])).filter((p): p is string[] => !!p),
});

export function useDesign(doc: FhDocument, source: string, docKey: number, commitDoc: (update: (d: FhDocument) => FhDocument | null, typing?: string) => void) {
  const model = useMemo(() => toModel(doc), [doc]);
  const [s, setS] = useState<State>(() => blank(model));
  const [forKey, setForKey] = useState(docKey);
  const live = useRef(s);
  // A different document: start over, before anything is drawn with the old places in it.
  let state = s;
  if (forKey !== docKey) {
    state = blank(model);
    setForKey(docKey);
    setS(state);
  }
  live.current = state;
  const set = useCallback((patch: Partial<State> | ((x: State) => Partial<State>)) => setS((x) => ({ ...x, ...(typeof patch === "function" ? patch(x) : patch) })), []);

  const memory = useRef(newMemory());
  const places = useRef(new Map<string, Place>());
  useEffect(() => {
    places.current.clear();
    memory.current = newMemory();
  }, [docKey]);

  /** Run a change. Returns what came of it; `refused` means nothing changed. */
  const change = (run: (t: Tree, sel: string[]) => Outcome, typing?: string): Outcome => {
    let o: Outcome = { refused: "" };
    const place = placeOf(model, live.current);
    commitDoc((d) => {
      const t = toModel(d);
      recall(t, memory.current);
      o = run(t, live.current.sel ?? []);
      if (o.refused !== undefined) return null;
      remember(t, memory.current);
      places.current.set(source, place);
      const next = toDoc(t, d);
      // Layers get their ids from their place, so look the tree up again the way it will be read.
      const after = toModel(next);
      if (o.sel) {
        const on = nodesOn(after, o.sel);
        o.sel = on.length === o.sel.length ? o.sel : on.length ? on.map((n) => n.id) : null;
      }
      const sel = o.sel ?? null;
      let open = live.current.open;
      if (o.shape) {
        const a = after.root.find((n) => n.id === (sel?.[0] ?? live.current.last)) ?? null;
        const path = a ? [a.id] : [];
        for (let n: Node | undefined = a ?? undefined; n; ) {
          n = kidsOf(after, n).find((k) => layerOf(a, k));
          if (n) path.push(n.id);
        }
        open = opened(open, path);
      }
      set({ sel, last: sel?.[0] ?? live.current.last, open: sel ? opened(open, sel) : open, note: null });
      return next;
    }, typing);
    if (o.refused === undefined || o.refused) set({ message: o.refused ?? o.message ?? "" });
    return o;
  };
  /** Undo or redo, showing the folders the way they were shown then. */
  const step = (run: () => { doc: FhDocument; source: string } | null) => {
    const here = placeOf(model, live.current);
    const to = run();
    if (!to) return;
    places.current.set(source, here);
    const t = toModel(to.doc);
    const p = places.current.get(to.source) ?? here;
    const sel = p.sel && idsOf(t, p.sel, true);
    const open: Record<string, boolean> = {};
    p.open.forEach((names) => {
      const ids = idsOf(t, names);
      if (ids) open[ids.join("/")] = true;
    });
    set((x) => ({ sel, last: sel?.[0] ?? x.last, open: sel ? opened(open, sel) : open, message: "", note: null }));
  };
  const byHand = (fn: Edit, typing?: string): Outcome => change((t, sel) => edit(t, sel, fn, !!typing), typing);

  const area = model.root.find((n) => isArea(n) && n.id === state.sel?.[0]) ?? model.root.find((n) => isArea(n) && n.id === state.last) ?? model.root.find(isArea) ?? null;
  const onLayers = (fn: LayerEdit, typing?: string): Outcome => (area ? change((t, sel) => editLayers(t, sel, area.id, fn, !!typing), typing) : { refused: "" });

  const select = (path: string[] | null) => set((x) => ({ sel: path, last: path?.[0] ?? x.last, message: "", note: null, open: path ? opened(x.open, path) : x.open }));
  const show = (id: string) => {
    const p = findPath(model, id);
    if (p) select(p);
  };
  const toggle = (path: string[]) =>
    set((x) => {
      const key = path.join("/");
      const shut = !!x.open[key];
      return { open: { ...x.open, [key]: !shut }, sel: shut && x.sel?.join("/").startsWith(`${key}/`) ? path : x.sel };
    });
  /** Open or close everything (as far as it stays readable). */
  const openAll = (all: boolean) =>
    set((x) => {
      if (!all) return { open: {}, sel: x.sel?.slice(0, 1) ?? null };
      const open: Record<string, boolean> = {};
      let n = 0;
      let level = spread(model, model.root).map((r) => ({ r, path: [r.id] }));
      while (level.length && n < 400) {
        const next: typeof level = [];
        for (const { r, path } of level) {
          const kids = insideOf(model, r);
          if (!kids.length) continue;
          open[path.join("/")] = true;
          n += kids.length;
          if (n >= 400) break;
          next.push(...kids.map((k) => ({ r: k, path: [...path, k.id] })));
        }
        level = next;
      }
      return { open };
    });
  return { state, model, area, set, step, byHand, onLayers, select, show, toggle, openAll };
}
export type Design = ReturnType<typeof useDesign>;
