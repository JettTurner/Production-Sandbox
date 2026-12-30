import { dateBlanks } from "./blanks";
import { serializeFh } from "./serializer";
import { emptyDocument, isFileNode, newId } from "./types";
import type { FhDocument, FsNode } from "./types";

/**
 * Layers: the model behind Design and Try it.
 *
 * A top folder ("area") can be sorted by layers: Clients, then Years, then
 * Departments. A layer is a name plus its folders; each layer goes inside the
 * one above it, and the same folders repeat in every one.
 *
 * The .fh text stays the single source of truth. `toModel` reads the document
 * into a tree that is easy to edit, `toDoc` writes it back, and nothing else
 * is stored: which folder belongs to which layer is worked out from the
 * folders themselves plus one readable comment per layer above the top folder:
 *
 *   #: sorted by Clients = Client-A | Client-B
 *   #: then by Departments (numbered, own folders in each) = 01_Plan | 02_Design
 *   Jobs
 *
 * Files without those comments work too: they simply have no layers yet.
 * Repeated folders are ordinary blocks (@template / @insert), so every version
 * of the app can open the result.
 */

export interface Node {
  id: string;
  /** Empty for a block placed among other folders (`insert`). */
  name: string;
  kids: Node[];
  /** The block this folder's contents come from, instead of `kids`. */
  share: string | null;
  /** Id of the @insert line behind `share`, so it stays the same line. */
  shareId?: string;
  /** A block placed next to other folders: see through it to what it holds. */
  insert?: boolean;
  file?: boolean;
  /** Id of the layer this folder belongs to. */
  role: string | null;
  /** Made different by hand: changes to the others leave it alone... */
  own?: boolean;
  /** ...for as long as the layers above it stay the same. */
  above?: string;
  label?: string;
  comments?: string[];
  /** Lines written under an @insert. Never created, but kept in the file. */
  dead?: FsNode[];
  /** Top folders only. */
  layers?: Layer[];
  /** The layer whose folders each hold something different, if any. */
  fill?: string | null;
  /** What an earlier "different for each" looked like, to be able to go back. */
  was?: { layer: string; same: string; things: Record<string, Node[]> } | null;
  /** The folders no longer matched the layers written in the file. */
  stale?: boolean;
}

export interface Layer {
  id: string;
  name: string;
  /** 01_, 02_, ... in front of every name. */
  num: boolean;
  /** One folder whose name is filled in when the folders are made. */
  ask: boolean;
  /** Set when the folders differ by the layer above (each country has its own regions): that layer's id. */
  by: string | null;
  /** The folders from before "I'll name them later" was ticked. */
  kept?: Node[] | null;
  /** The lists from before the layer became the same everywhere; `moved` when that came from moving a layer. */
  was?: { up: string; key: string; lists: Record<string, Node[]>; moved?: boolean } | null;
}

export interface Tree {
  root: Node[];
  defs: Record<string, Node[]>;
  /** Id of the starting point it was made from (lib/presets.ts). */
  kind: string | null;
}

/** One area taken apart: the folders of every layer, and what goes inside. */
export interface Parts {
  items: Record<string, Node[]>;
  /** Folders that sit next to a layer's own, by the layer they are inside of ("top" for the first). */
  within: Record<string, Node[]>;
  /** With `fill`: what each of that layer's folders holds. */
  things: Record<string, Node[]>;
  /** Without `fill`: what goes inside the last layer. */
  same: Node[];
  /** For layers that differ by the one above: their folders per folder above. */
  by: Record<string, Record<string, Node[]>>;
  /** ...and the other folders next to them. */
  extra: Record<string, Node[]>;
}

// ---------- Names ----------

const BAD = /[<>:"/\\|?*\u0000-\u001f]/g;
/** What someone typed, as a name a folder can have. Empty when nothing usable is left. */
export const cleanName = (v: string): string => v.replace(BAD, "-").trim().replace(/^[#@\s]+/, "").replace(/[. ]+$/, "");
export const bare = (name: string): string => name.replace(/^\d\d_/, "");
const two = (i: number): string => String(i + 1).padStart(2, "0") + "_";
const DATES = new Set(Object.keys(dateBlanks()));
/** True for a whole name that is filled in later, like {Project}. Dates fill themselves in. */
export const asks = (name: string): boolean => /^\{[^{}]+\}$/.test(name) && !DATES.has(name.slice(1, -1).trim().toLowerCase());
export const shown = (name: string): string => (asks(name) ? (/\b(name|title|number|code)}$/i.test(name) ? name.slice(1, -1) : `${name.slice(1, -1)} name`) : name || "No name yet");
export const isYear = (n: Node): boolean => /^_?\d{4}$/.test(n.name);
export const cap = (v: string): string => v.charAt(0).toUpperCase() + v.slice(1);
export const an = (v: string): string => (/^[aeiou]/i.test(v) ? "an " : "a ") + v;
/** One of them: "Clients" -> "client". */
export function one(name: string): string {
  const v = name.trim().toLowerCase();
  if (!v) return "folder";
  if (v === "people") return "person";
  if (/(^|\s)series$/.test(v)) return v;
  if (/ies$/.test(v)) return v.slice(0, -3) + "y";
  if (/(ss|sh|ch|x)es$/.test(v)) return v.slice(0, -2);
  return /[^s]s$/.test(v) ? v.slice(0, -1) : v;
}
/** The fill-in name for a "named later" layer. */
export const askName = (layer: string): string => {
  const word = cap(one(layer)).replace(/[^A-Za-z0-9 _-]/g, "").replace(/^[^A-Za-z]+/, "").slice(0, 30).trim();
  const name = `{${word || "Name"}}`;
  return asks(name) ? name : `{${word} name}`;
};
const cleanLayerName = (v: string): string => v.replace(/[\r\n|=()]+/g, "-");
const slug = (v: string): string => v.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").toUpperCase();

// ---------- Walking the tree ----------

export const folder = (name: string, kids: Node[] = [], role: string | null = null): Node => ({ id: newId(), name, kids, share: null, role });
export const newArea = (name: string, layers: Layer[] = []): Node => ({ ...folder(name), layers, fill: null });
export const newLayer = (name: string, o: Partial<Layer> = {}): Layer => ({ id: newId(), name, num: false, ask: false, by: null, ...o });
export const isArea = (n: Node): boolean => !!n.layers;

/** The list a folder's contents are kept in. Change it and every place that repeats it follows. */
export const kidsOf = (t: Tree, n: Node): Node[] => (n.share ? (t.defs[n.share] ?? []) : n.kids);
/** The folders in a list as they will land on disk: blocks placed among them are opened up. */
export const spread = (t: Tree, list: Node[]): Node[] => (list.some((n) => n.insert) ? list.flatMap((n) => (n.insert ? spread(t, kidsOf(t, n)) : [n])) : list);
export const insideOf = (t: Tree, n: Node): Node[] => spread(t, kidsOf(t, n));
export const count = (t: Tree, list: Node[]): number => spread(t, list).reduce((a, n) => a + 1 + count(t, kidsOf(t, n)), 0);
const baseId = (id: string): string => id.split("~")[0];
/** In how many places a folder shows up. */
export const times = (t: Tree, list: Node[], id: string): number =>
  spread(t, list).reduce((a, n) => a + (baseId(n.id) === baseId(id) ? 1 : 0) + times(t, kidsOf(t, n), id), 0);
export const everyNode = (t: Tree, fn: (n: Node) => void): void => {
  const walk = (l: Node[]) => l.forEach((n) => (fn(n), walk(n.kids)));
  walk(t.root);
  Object.values(t.defs).forEach(walk);
};
export const sharers = (t: Tree, key: string): number => {
  let c = 0;
  everyNode(t, (n) => void (n.share === key && c++));
  return c;
};
export const allNames = (l: Node[]): string => l.map((n) => n.name || n.share).join("/");
export const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const fresh = (l: Node[]): Node[] => l.map((n) => ({ ...n, id: newId(), shareId: undefined, kids: fresh(n.kids) }));
/** The folders along a path of ids, as far as it still exists. */
export function nodesOn(t: Tree, path: string[]): Node[] {
  const out: Node[] = [];
  let l = t.root;
  for (const id of path) {
    const n = spread(t, l).find((x) => x.id === id);
    if (!n) break;
    out.push(n);
    l = kidsOf(t, n);
  }
  return out;
}
export function findPath(t: Tree, id: string, list: Node[] = t.root, path: string[] = []): string[] | null {
  for (const n of spread(t, list)) {
    const p = [...path, n.id];
    if (n.id === id) return p;
    const hit = findPath(t, id, kidsOf(t, n), p);
    if (hit) return hit;
  }
  return null;
}
export interface Spot {
  /** The list that really holds the folder (a block's own list, when it came from one). */
  list: Node[];
  index: number;
  node: Node;
  /** Everything beside it, itself included. */
  beside: Node[];
  area: Node | null;
}
export function at(t: Tree, path: string[]): Spot | null {
  let list = t.root;
  let hit: Spot | null = null;
  const seek = (l: Node[], id: string): { list: Node[]; index: number } | null => {
    const index = l.findIndex((n) => n.id === id && !n.insert);
    if (index >= 0) return { list: l, index };
    for (const n of l) {
      const found = n.insert ? seek(kidsOf(t, n), id) : null;
      if (found) return found;
    }
    return null;
  };
  for (const id of path) {
    const found = seek(list, id);
    if (!found) return null;
    const node = found.list[found.index];
    hit = { ...found, node, beside: spread(t, list), area: hit ? hit.area : node.layers ? node : null };
    list = kidsOf(t, node);
  }
  return hit;
}
export const layerOf = (a: Node | null, n: Node): Layer | null => a?.layers?.find((L) => L.id === n.role) ?? null;
/** True when a folder repeats a block, itself or anywhere inside. */
export const uses = (t: Tree, n: Node, key: string): boolean => n.share === key || kidsOf(t, n).some((k) => uses(t, k, key));
/** Another folder with this name in the list? Windows ignores capitals. */
export const taken = (t: Tree, list: Node[], name: string, except?: string): boolean =>
  spread(t, list).some((n) => n.id !== except && (n.name.toLowerCase() === name.toLowerCase() || (!!n.role && bare(n.name).toLowerCase() === bare(name).toLowerCase())));
const textOf = (t: Tree, list: Node[]): string =>
  spread(t, list)
    .map((n) => `${n.name.toLowerCase()}${n.file ? "" : "/"}(${textOf(t, kidsOf(t, n))})`)
    .sort()
    .join();

/** A copy that shares nothing with the folders it came from, but still repeats inside itself. */
export function apart(t: Tree, list: Node[], ids: Record<string, string> = {}, map: Record<string, string> = {}): Node[] {
  const copy = (l: Node[]): Node[] =>
    l.map((n) => {
      const id = newId();
      ids[n.id] = id;
      let share = n.share;
      if (share) {
        if (!map[share]) {
          const key = unusedName(t, "SET", Object.values(map));
          map[share] = key;
          t.defs[key] = [];
          t.defs[key] = copy(t.defs[share] ?? []);
        }
        share = map[share];
      }
      return { ...n, id, shareId: undefined, share, kids: copy(n.kids) };
    });
  return copy(list);
}
const unusedName = (t: Tree, base: string, also: string[] = []): string => {
  let name = base === "SET" ? "SET-1" : base;
  for (let i = 2; t.defs[name] || also.includes(name); i++) name = `${base}-${i}`;
  return name;
};
/** Put a folder's contents in a block, so another folder can repeat them. */
export function shareKids(t: Tree, n: Node): string {
  if (n.share) return n.share;
  const key = unusedName(t, "SET");
  t.defs[key] = n.kids;
  n.kids = [];
  n.share = key;
  return key;
}
/** Drop the blocks this module made that nothing uses any more. Blocks people made themselves stay. */
export function tidy(t: Tree): void {
  const used = new Set<string>();
  const walk = (l: Node[]): void =>
    l.forEach((n) => {
      if (n.share && !used.has(n.share)) {
        used.add(n.share);
        walk(t.defs[n.share] ?? []);
      }
      walk(n.kids);
    });
  walk(t.root);
  Object.entries(t.defs).forEach(([k, l]) => !/^(EACH|SET)-/.test(k) && walk(l));
  for (const k of Object.keys(t.defs)) if (/^(EACH|SET)-/.test(k) && !used.has(k)) delete t.defs[k];
}

// ---------- Layers <-> folders ----------

export const number = (a: Node, list: Node[]): void =>
  (a.layers ?? []).forEach((L) => {
    if (L.num) list.filter((n) => n.role === L.id).forEach((n, i) => (n.name = two(i) + bare(n.name)));
  });
export function merged(lists: Node[][]): Node[] {
  const seen = new Set<string>();
  return lists.flat().filter((n) => {
    const k = n.insert ? `|${n.share}` : n.name.toLowerCase();
    return !seen.has(k) && !!seen.add(k);
  });
}

/** Read the layers of an area from its folders. `near` is the path being worked on, when different spots could answer. */
export function read(t: Tree, a: Node, near: string[] = []): Parts {
  const m: Parts = { items: {}, within: {}, things: {}, same: [], by: {}, extra: {} };
  const layers = a.layers ?? [];
  // How far down a folder follows the layers: some countries have regions, some don't.
  const depth = (n: Node): number => {
    const l = kidsOf(t, n).filter((x) => layerOf(a, x));
    return l.length ? 1 + Math.max(...l.map(depth)) : 0;
  };
  const holds = (l: Node[], n: Node) => l.some((x) => (n.insert ? x.share === n.share : x.name.toLowerCase() === n.name.toLowerCase()));
  const step = (list: Node[], from: number, keep: boolean): Node[] => {
    const without: Node[] = [];
    const alone = new Set<Node>();
    let l = list;
    let parent = "top";
    let front: Node[] = [];
    for (let k = from; k < layers.length; k++) {
      const L = layers[k];
      const split = !!L.by && L.by === parent;
      const hit = split ? front.flatMap((p) => kidsOf(t, p).filter((n) => n.role === L.id)) : l.filter((n) => n.role === L.id);
      // What sits in a folder that was made different speaks for that folder only.
      if (split) front.forEach((p) => (p.own || alone.has(p)) && kidsOf(t, p).forEach((n) => alone.add(n)));
      const free = hit.filter((n) => !n.own && !alone.has(n));
      if (!hit.length) continue;
      if (keep) {
        m.items[L.id] = hit;
        if (split) {
          m.by[L.id] = {};
          front.forEach((p) => {
            const kids = kidsOf(t, p);
            const mine = kids.filter((n) => n.role === L.id);
            m.by[L.id][p.id] = mine;
            if (mine.length) m.extra[p.id] = kids.filter((n) => n.role !== L.id);
            else if (!p.own) without.push(p);
          });
        } else m.within[parent] = l.filter((n) => n.role !== L.id);
        if (a.fill === L.id) hit.forEach((n) => (m.things[n.id] = step(kidsOf(t, n), k + 1, false)));
      }
      const best = [...(free.length ? free : hit)].sort((x, y) => depth(y) - depth(x));
      l = kidsOf(t, free.find((n) => near.includes(n.id)) ?? best[0]);
      // A country without regions goes straight on to what comes after them. What else is in there is its own.
      const usual = l.filter((n) => !layerOf(a, n));
      without.splice(0).forEach((p) => {
        const kids = kidsOf(t, p);
        const deeper = kids.some((n) => layerOf(a, n));
        if (a.fill === L.id && keep) m.things[p.id] = step(kids, k + 1, false);
        const extra = a.fill === L.id && !deeper ? [] : kids.filter((n) => !layerOf(a, n) && !holds(usual, n));
        if (extra.length) m.extra[p.id] = extra;
        if (near.includes(p.id) && deeper) l = [...kids.filter((n) => layerOf(a, n)), ...usual];
      });
      parent = L.id;
      front = hit;
    }
    return l;
  };
  const end = step(kidsOf(t, a), 0, true);
  layers.forEach((L) => {
    m.items[L.id] ??= [];
    if (L.by) m.by[L.id] ??= {};
  });
  if (!a.fill || !m.items[a.fill]?.length) m.same = end;
  return m;
}

/** The folders that each hold something of their own: those of the `fill` layer, and any folder above that has none of them. */
export function fillers(m: Parts, a: Node): Node[] {
  const L = a.layers?.find((x) => x.id === a.fill);
  if (!L) return [];
  const without = L.by ? (m.items[L.by] ?? []).filter((n) => !n.own && !(m.by[L.id]?.[n.id] ?? []).length) : [];
  return [...m.items[L.id], ...without];
}

/** A layer can only differ by the one right above it. If that changes, it goes back to being the same everywhere. */
export function settleBy(a: Node, m: Parts): string[] {
  const joined: string[] = [];
  const layers = a.layers ?? [];
  layers.forEach((L, i) => {
    if (!L.by) return;
    const up = layers.slice(0, i).reverse().find((x) => m.items[x.id].length);
    if (up && up.id === L.by && !up.ask) {
      m.items[L.id] = m.items[up.id].flatMap((p) => m.by[L.id]?.[p.id] ?? []);
      return;
    }
    if (m.items[L.id].length) joined.push(L.name || "That layer");
    const by = L.by;
    const lists = clone(m.by[L.id] ?? {});
    unsplit(m, L);
    L.was = { up: by, key: allNames(m.items[L.id]), lists, moved: true };
  });
  return joined;
}
/** Make a layer the same everywhere again: every folder has all of them. */
export function unsplit(m: Parts, L: Layer): void {
  if (!L.by) return;
  m.items[L.id] = merged(Object.values(m.by[L.id] ?? {}));
  m.within[L.by] = merged([m.within[L.by] ?? [], ...Object.values(m.extra)]);
  m.extra = {};
  delete m.by[L.id];
  L.by = null;
}

/** Put an area's folders back together from its parts. `hold` leaves the numbers alone while someone is typing. */
export function build(t: Tree, a: Node, m: Parts, hold = false): void {
  const layers = a.layers ?? [];
  const made: Record<string, Node[]> = {};
  const names: Record<string, string> = {};
  // A block keeps its name from one edit to the next, whoever named it.
  const blockName = (key: string, L: Layer, items: Node[], inside: Node | null): string => {
    if (names[key]) return names[key];
    const old = inside ? findRole(inside, L.id) : items.filter((n) => !n.own);
    const had = old.find((n) => n.share && t.defs[n.share] && !made[n.share])?.share;
    const base = `EACH-${slug(one(L.name)) || "FOLDER"}`;
    let name = had ?? base;
    for (let i = 2; !had && (t.defs[name] || made[name]); i++) name = `${base}-${i}`;
    made[name] = [];
    return (names[key] = name);
  };
  const findRole = (n: Node, role: string): Node[] => {
    const kids = kidsOf(t, n).filter((k) => layerOf(a, k));
    const hit = kids.filter((k) => k.role === role && !k.own);
    return hit.length || !kids.length ? hit : findRole(kids.find((k) => !k.own) ?? kids[0], role);
  };
  interface Where {
    key: string;
    parent: string;
    above: string;
    /** The folder of the `fill` layer we are inside of. */
    inFill: Node | null;
    /** Set where folders are written out again beside the shared ones, to tell their ids apart. */
    tag: string;
    /** The folder right above, when this layer may differ by it. */
    node: Node | null;
    /** Inside a layer that is written out once per folder, so its contents need a block to stay the same. */
    many: boolean;
  }
  const join = (tag: string, id: string) => (tag ? `${tag}-${baseId(id)}` : baseId(id));
  const named = (id: string, tag: string) => (tag ? `${baseId(id)}~${tag}` : baseId(id));
  const marked = (l: Node[], tag: string): Node[] => l.map((n) => ({ ...n, id: named(n.id, tag), kids: marked(n.kids, tag) }));
  const chain = (i: number, things: Node[], w: Where): Node[] => {
    const more = (w.node ? m.extra[w.node.id] ?? (Object.keys(m.extra).length ? [] : m.within[w.parent]) : m.within[w.parent]) ?? [];
    const some = (L: Layer) => (L.by ? !!w.node && (m.by[L.id]?.[w.node.id] ?? []).length > 0 : m.items[L.id].length > 0);
    let k = i;
    while (k < layers.length && !some(layers[k])) k++;
    if (k >= layers.length) return marked([...things, ...more], w.tag);
    const L = layers[k];
    const deeper = w.above ? `${w.above}/${L.id}` : L.id;
    const later = layers.slice(k + 1).filter((x) => m.items[x.id].length);
    const last = !later.length && !(m.within[L.id] ?? []).length;
    const next = later[0]?.by === L.id ? later[0] : null;
    const isFill = a.fill === L.id;
    const mine = L.by ? m.by[L.id][w.node!.id] : m.items[L.id];
    const stays = (n: Node) => !!n.own && !w.inFill && n.above === w.above;
    let items: Node[];
    if (isFill || next) {
      items = mine.map((n) => {
        const t2 = isFill ? (m.things[n.id] ?? []) : things;
        const key = isFill ? w.key + n.id : w.key;
        const deep: Where = { key, parent: L.id, above: deeper, inFill: isFill ? n : w.inFill, tag: isFill ? join(w.tag, n.id) : w.tag, node: next ? n : null, many: w.many || (!isFill && mine.length > 1) };
        if (stays(n)) return n;
        if (isFill && last && n.share && kidsOf(t, n) === t2) return { ...n, own: false };
        if (next && !(m.by[next.id][n.id] ?? []).length) {
          const name = blockName(key + next.id, next, [n], null);
          const extra = m.extra[n.id] ?? [];
          const mine2 = a.fill === next.id ? (m.things[n.id] ?? []) : t2;
          const inner = (tag: string) => chain(layers.indexOf(next) + 1, mine2, { ...deep, tag: join(w.tag, tag), parent: next.id, node: null });
          if (extra.length || a.fill === next.id) return { ...n, own: false, share: null, kids: [...inner(n.id), ...extra] };
          made[name] = inner("without");
          return { ...n, own: false, share: made[name].length ? name : null, kids: [] };
        }
        return { ...n, own: false, share: null, kids: chain(k + 1, t2, deep) };
      });
    } else {
      const alone = mine.length < 2 && !w.many;
      const deep: Where = { key: w.key, parent: L.id, above: deeper, inFill: w.inFill, tag: w.tag, node: null, many: false };
      let share: string | null = null;
      let kids: Node[] = [];
      if (alone) kids = chain(k + 1, things, deep);
      else {
        const name = blockName(w.key + L.id, L, mine, w.inFill);
        made[name] = chain(k + 1, things, deep);
        share = made[name].length ? name : null;
      }
      items = mine.map((n) => (stays(n) ? n : { ...n, own: false, share, kids }));
    }
    items = items.map((n) => (stays(n) ? { ...n } : { ...n, id: named(n.id, w.tag) }));
    if (!hold) number(a, items);
    return [...items, ...marked(more, w.tag)];
  };
  const kids = chain(0, m.same, { key: "", parent: "top", above: "", inFill: null, tag: "", node: null, many: false });
  Object.assign(t.defs, clone(made));
  a.kids = clone(kids);
  a.share = null;
}

/** Rebuild every area that has layers, after folders were changed by hand. */
export function rebuild(t: Tree, near: string[] = [], hold = false): void {
  t.root.forEach((a) => a.layers?.length && build(t, a, read(t, a, near), hold));
}

/** What someone just made different by hand, by name. */
export function different(t: Tree): string[] {
  const out: string[] = [];
  everyNode(t, (n) => void (n.own && !out.includes(n.name) && out.push(n.name)));
  return out;
}

/**
 * Work out layers for an area that has none, from what repeats: folders whose
 * contents are the same are one layer, and so on inside them. Returns false,
 * changing nothing, when nothing repeats.
 */
export function findLayers(t: Tree, id: string): boolean {
  const trial = clone(t);
  const a = trial.root.find((n) => n.id === id);
  if (!a?.layers || a.layers.length) return false;
  const before = textOf(trial, trial.root);
  a.kids = clone(kidsOf(trial, a));
  a.share = null;
  // Blocks used outside this area must not change with it.
  const inside = new Set<string>();
  const reach = (l: Node[], to: Set<string>): void => l.forEach((n) => {
    if (n.share && !to.has(n.share)) {
      to.add(n.share);
      reach(trial.defs[n.share] ?? [], to);
    }
    reach(n.kids, to);
  });
  reach(a.kids, inside);
  const outside = new Set<string>();
  reach(trial.root.filter((n) => n !== a), outside);
  if ([...inside].some((k) => outside.has(k))) a.kids = apart(trial, a.kids);
  const m: Parts = { items: {}, within: {}, things: {}, same: [], by: {}, extra: {} };
  let list = a.kids;
  let parent = "top";
  let from = "";
  for (let i = 0; i < 8; i++) {
    const groups = new Map<string, Node[]>();
    for (const n of list) {
      if (n.insert || n.file) continue;
      const inner = textOf(trial, kidsOf(trial, n));
      const key = inner || (isYear(n) ? "years" : asks(n.name) ? "later" : "");
      if (key) groups.set(key, [...(groups.get(key) ?? []), n]);
    }
    const group = [...groups.values()].sort((x, y) => y.length - x.length)[0];
    if (!group || (group.length < 2 && !asks(group[0].name))) break;
    const later = group.length === 1;
    const L = newLayer(later ? cap(group[0].name.slice(1, -1).trim()) + "s" : group.every(isYear) ? "Years" : from, {
      ask: later,
      num: !later && group.every((n, k) => n.name === two(k) + bare(n.name)),
    });
    a.layers.push(L);
    m.items[L.id] = group.map((n) => ({ ...n, role: L.id }));
    m.within[parent] = list.filter((n) => !group.includes(n));
    const block = group[0].share;
    from = block && !/^(EACH|SET)-/.test(block) && /s$/i.test(block) ? cap(block.toLowerCase().replace(/[_-]+/g, " ")) : "";
    list = kidsOf(trial, group[0]);
    parent = L.id;
  }
  if (!a.layers.length) return false;
  m.same = list;
  build(trial, a, m);
  if (textOf(trial, trial.root) !== before) return false;
  tidy(trial);
  t.root = trial.root;
  t.defs = trial.defs;
  return true;
}

// ---------- .fh document <-> tree ----------

const LINE = /^#: (?:sorted|then) by ?(.*?) ?=(?: (.*))?$/;
const OPTIONS: Record<string, "num" | "ask" | "fill" | "by"> = {
  numbered: "num",
  "named later": "ask",
  "own folders in each": "fill",
  "different in each": "by",
};
const DIFFERENT = "#: different";
const KIND = /^#: kind (\S+)$/;

interface WrittenLayer {
  name: string;
  options: Set<string>;
  names: string[];
}
function parseLine(line: string): WrittenLayer | null {
  const hit = LINE.exec(line);
  if (!hit) return null;
  const tail = /^(.*?) ?\(([^()]*)\)$/.exec(hit[1]);
  const listed = tail ? tail[2].split(",").map((o) => o.trim()) : [];
  const known = !!tail && listed.every((o) => OPTIONS[o]);
  return {
    name: known ? tail![1] : hit[1],
    options: new Set(known ? listed.map((o) => OPTIONS[o]) : []),
    names: (hit[2] ?? "").split("|").map((n) => n.trim()).filter(Boolean),
  };
}
const hasLayers = (n: FsNode): boolean => !!n.comments?.some((c) => LINE.test(c));

const toNode = (n: FsNode): Node => {
  const plain = n.comments?.filter((c) => c !== DIFFERENT && !LINE.test(c));
  const out: Node = { id: n.id, name: n.kind === "insert" ? "" : n.name, kids: [], share: null, role: null };
  if (plain?.length) out.comments = plain;
  if (n.kind === "insert") {
    out.insert = true;
    out.share = n.name;
    if (n.children.length) out.dead = n.children;
    return out;
  }
  if (n.label) out.label = n.label;
  if (isFileNode(n)) out.file = true;
  if (n.comments?.includes(DIFFERENT)) out.own = true;
  const only = n.children.length === 1 ? n.children[0] : null;
  if (only && only.kind === "insert" && !only.comments?.length && !only.children.length) {
    out.share = only.name;
    out.shareId = only.id;
  } else out.kids = n.children.map(toNode);
  return out;
};

/** The document as a tree to edit. The document itself is never changed. */
export function toModel(doc: FhDocument, asWritten = false): Tree {
  const t: Tree = { root: doc.root.map(toNode), defs: {}, kind: null };
  for (const name of doc.templateOrder) t.defs[name] = (doc.templates[name] ?? []).map(toNode);
  t.kind = (doc.headerComments ?? []).map((c) => KIND.exec(c)?.[1]).find(Boolean) ?? null;
  doc.root.forEach((n, i) => {
    const a = t.root[i];
    if (a.insert || a.file) return;
    a.layers = [];
    a.fill = null;
    if (hasLayers(n)) readRoles(t, a, n.comments!.map(parseLine).filter((x): x is WrittenLayer => !!x), asWritten);
  });
  everyNode(t, (n) => void (n.own && !n.above && !n.role && (n.own = false)));
  return t;
}

/** Which folder belongs to which layer, from the names written above the area. */
function readRoles(t: Tree, a: Node, lines: WrittenLayer[], asWritten: boolean): void {
  const layers: Layer[] = lines.map((x, i) => ({ id: `${a.id}:${i}`, name: x.name, num: x.options.has("num"), ask: x.options.has("ask"), by: null }));
  lines.forEach((x, i) => {
    if (x.options.has("by")) for (let k = i - 1; k >= 0 && !layers[i].by; k--) if (lines[k].names.length) layers[i].by = layers[k].id;
  });
  a.layers = layers;
  const fill = lines.findIndex((x) => x.options.has("fill"));
  a.fill = fill < 0 ? null : layers[fill].id;
  const names = lines.map((x) => new Set(x.names.map((n) => n.toLowerCase())));
  const seen = new Set<string>();
  const walk = (n: Node, from: number, above: string): void => {
    const key = `${n.share}|${from}`;
    if (n.share && seen.has(key)) return;
    if (n.share) seen.add(key);
    const list = kidsOf(t, n).filter((k) => !k.insert && !k.file);
    const k = names.findIndex((s, i) => i >= from && list.some((x) => s.has(x.name.toLowerCase())));
    if (k < 0) return;
    const L = layers[k];
    const mine = list.filter((x) => names[k].has(x.name.toLowerCase()));
    mine.forEach((x) => (x.role = L.id));
    // Folders of one layer hold the same things. One that doesn't was made different, here or by hand in the file.
    if (mine.length > 1 && a.fill !== L.id && layers[k + 1]?.by !== L.id) {
      const like = (x: Node) => x.share ?? textOf(t, x.kids);
      const rest = mine.filter((x) => !x.own).map(like);
      const usual = [...rest].sort((x, y) => rest.filter((v) => v === y).length - rest.filter((v) => v === x).length)[0];
      mine.forEach((x) => usual !== undefined && like(x) !== usual && (x.own = true));
    }
    mine.forEach((x) => {
      if (x.own) x.above = above;
      walk(x, k + 1, above ? `${above}/${L.id}` : L.id);
    });
  };
  walk(a, 0, "");
  // If putting the layers back together would not give these very folders, the file
  // was changed by hand in a way the layers can't follow. The folders win.
  const trial = clone(t);
  const b = trial.root.find((n) => n.id === a.id)!;
  build(trial, b, read(trial, b), true);
  if (textOf(trial, [b]) !== textOf(t, [a])) {
    everyNode(t, (n) => {
      if (layerOf(a, n)) {
        n.role = null;
        n.own = false;
      }
    });
    a.layers = [];
    a.fill = null;
    a.stale = true;
  } else if (!asWritten) {
    // Keep the rebuilt copy: in it, folders that stand for the same thing have ids that say so.
    a.kids = b.kids;
    a.share = null;
    t.defs = trial.defs;
    tidy(t);
  }
}

function layerLines(t: Tree, a: Node): string[] {
  const layers = a.layers ?? [];
  if (!layers.length) return [];
  const m = read(t, a);
  return layers.map((L, i) => {
    const options = [L.num && "numbered", L.ask && "named later", a.fill === L.id && "own folders in each", L.by && "different in each"].filter(Boolean);
    const names = [...new Set(m.items[L.id].map((n) => n.name))].join(" | ");
    return `#: ${i ? "then" : "sorted"} by ${cleanLayerName(L.name).trim()}${options.length ? ` (${options.join(", ")})` : ""} =${names ? ` ${names}` : ""}`.replace("by  ", "by ");
  });
}

/** Write the tree back into (a copy of) the document it came from. Names, colors and comments stay. */
export function toDoc(t: Tree, doc: FhDocument = emptyDocument()): FhDocument {
  const seen = new Set<string>();
  const from = (n: Node, notes: string[] = []): FsNode => {
    // Ids must be unique for the other editors, which find a folder by its id.
    const id = seen.has(n.id) ? newId() : n.id;
    seen.add(id);
    const comments = [...(n.comments ?? []), ...notes, ...(n.own ? [DIFFERENT] : [])];
    if (n.insert) return { id, kind: "insert", name: n.share!, children: n.dead ?? [], ...(comments.length ? { comments } : {}) };
    const children: FsNode[] = n.share ? [{ id: n.shareId ?? newId(), kind: "insert", name: n.share, children: [] }] : n.kids.map((k) => from(k));
    return { id, kind: "folder", name: n.name, children, ...(n.label ? { label: n.label } : {}), ...(n.file ? {} : { forceFolder: true }), ...(comments.length ? { comments } : {}) };
  };
  const root = t.root.map((n) => from(n, layerLines(t, n)));
  const order = [...doc.templateOrder.filter((k) => t.defs[k]), ...Object.keys(t.defs).filter((k) => !doc.templates[k])];
  const only = <T,>(rec: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(rec).filter(([k]) => k === "@root" || t.defs[k]));
  const header = (doc.headerComments ?? []).filter((c) => !KIND.test(c));
  return {
    ...doc,
    root,
    templates: Object.fromEntries(order.map((k) => [k, t.defs[k].map((n) => from(n))])),
    templateOrder: order,
    templateColors: only(doc.templateColors),
    templateComments: only(doc.templateComments),
    headerComments: t.kind ? [...header, `#: kind ${t.kind}`] : header,
  };
}

/**
 * After an edit made outside Design (the Blocks editor), keep the names written
 * for the layers in step with folders that were renamed.
 */
export function keepLayers(next: FhDocument, prev: FhDocument): FhDocument {
  if (!next.root.some(hasLayers) || !prev.root.some(hasLayers)) return next;
  const old = toModel(prev, true);
  const was = new Map<string, Node>();
  everyNode(old, (n) => void (n.role && was.set(n.id, n)));
  const renames = new Map<string, [string, string][]>();
  const walk = (l: FsNode[]): void =>
    l.forEach((n) => {
      const before = was.get(n.id);
      if (before && before.name !== n.name) renames.set(before.role!, [...(renames.get(before.role!) ?? []), [before.name, n.name]]);
      walk(n.children);
    });
  walk(next.root);
  Object.values(next.templates).forEach(walk);
  if (!renames.size) return next;
  const root = next.root.map((n) => {
    if (!hasLayers(n)) return n;
    let i = -1;
    const comments = n.comments!.map((c) => {
      if (!LINE.test(c)) return c;
      i++;
      const swaps = renames.get(`${n.id}:${i}`);
      if (!swaps) return c;
      const cut = c.indexOf("=") + 1;
      const names = c.slice(cut).split("|").map((x) => x.trim());
      return `${c.slice(0, cut)} ${names.map((x) => swaps.find(([a]) => a === x)?.[1] ?? x).join(" | ")}`;
    });
    return { ...n, comments };
  });
  return { ...next, root };
}

/** The .fh text of a tree that is not in a document yet. */
export function treeText(t: Tree, name: string): string {
  return serializeFh({ ...toDoc(t), name });
}
