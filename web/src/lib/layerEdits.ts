import {
  allNames, apart, askName, at, bare, build, cleanName, clone, different, fillers, findLayers, findPath, folder, insideOf, isArea, isYear, kidsOf, layerOf, merged,
  newArea, newLayer, nodesOn, number, one, read, rebuild, settleBy, shareKids, sharers, shown, spread, taken, tidy, unsplit, uses,
} from "./layers";
import type { Layer, Node, Parts, Tree } from "./layers";

/**
 * Every change Design can make, as plain functions on a tree (lib/layers.ts).
 *
 * `edit` runs one on a tree that belongs to the caller: it applies the change,
 * puts the layers back together and says what to select and what to tell the
 * person. A change that can't be made comes back as `refused`, with the reason.
 */

export interface Outcome {
  /** Why nothing was changed. */
  refused?: string;
  /** What the person should know about what just happened. */
  message?: string;
  /** Path of ids to select, or null for nothing. */
  sel?: string[] | null;
  /** Select this folder, wherever it ended up. */
  show?: string;
  /** Open one path down the layers, because their order changed. */
  shape?: boolean;
  /** Start typing in this folder's name. */
  naming?: boolean;
}
export type Edit = (t: Tree, sel: string[]) => Outcome | void;

/** Run an edit made by hand on the folders. */
export function edit(t: Tree, sel: string[], fn: Edit, hold = false): Outcome {
  const o = fn(t, sel) ?? {};
  if (o.refused) return o;
  rebuild(t, [...(o.sel ?? []), ...sel], hold);
  tidy(t);
  return { ...o, sel: settle(t, o, sel) };
}

export type LayerEdit = (m: Parts, a: Node, t: Tree) => Outcome | void;
const list = (names: string[]): string => names.map(shown).join(" and ");

/** Run a change to the layers of one area: take it apart, change the parts, put the folders back together. */
export function editLayers(t: Tree, sel: string[], areaId: string, fn: LayerEdit, hold = false): Outcome {
  const a = t.root.find((n) => n.id === areaId);
  if (!a?.layers) return { refused: "That folder isn’t there any more." };
  const was = different(t);
  const m = read(t, a, sel);
  const plain = !a.layers.length;
  const o = fn(m, a, t) ?? {};
  if (o.refused) return o;
  const joined = settleBy(a, m);
  if (plain && !a.layers.length) {
    // No layers: the folders are exactly the list that was read, which may be a block's own.
    if (a.share) t.defs[a.share] = m.same;
    else a.kids = m.same;
  } else build(t, a, m, hold);
  rebuild(t, sel, hold);
  tidy(t);
  const now = different(t);
  const lost = was.filter((n) => !now.includes(n));
  const kept = was.filter((n) => now.includes(n));
  const says = [o.message];
  if (joined.length) says.push(`${joined.join(" and ")} can’t differ there, so it’s the same everywhere now. Undo brings it back.`);
  if (lost.length && !hold) says.push(`${list(lost)} ${lost.length > 1 ? "match" : "matches"} the others again. Undo brings back what was different.`);
  else if (o.shape && kept.length) says.push(`${list(kept)} ${kept.length > 1 ? "keep their" : "keeps its"} own folders, because you made ${kept.length > 1 ? "them" : "it"} different.`);
  return { ...o, sel: settle(t, o, sel), message: says.filter(Boolean).join(" ") };
}

function settle(t: Tree, o: Outcome, before: string[]): string[] | null {
  if (o.show) {
    const p = findPath(t, o.show);
    if (p) return p;
  }
  const want = o.sel === undefined ? before : o.sel;
  if (!want?.length) return null;
  const on = nodesOn(t, want);
  if (on.length === want.length) return want;
  return findPath(t, want[want.length - 1]) ?? (on.length ? on.map((n) => n.id) : null);
}

// ---------- By hand ----------

const partOf = (a: Node | null, n: Node): string =>
  `It’s part of ${layerOf(a, n)?.name || "a layer"}, so it can’t move in or out on its own. Move the whole layer instead.`;

/** Rename one folder, in every place it stands for. Returns `refused` when the name can't be used. */
export const rename = (id: string, name: string): Edit => (t) => {
  const path = findPath(t, id);
  const x = path && at(t, path);
  if (!x) return { refused: "" };
  const v = cleanName(name);
  if (!v) return { refused: "A folder needs a name." };
  if (x.node.name === v) return { refused: "" };
  if (x.node.file && !v.includes(".")) return { refused: "A file needs an ending, like notes.txt." };
  if (taken(t, x.beside, v, x.node.id)) return { refused: `There’s already a folder called ${v} here.` };
  const L = layerOf(x.area, x.node);
  if (L?.ask && !/\{[^{}]+\}/.test(v)) return { refused: `You name this one later, so keep a part like ${askName(L.name)} in it. To name it now, turn that off in the ${L.name || "unnamed"} layer.` };
  // The other lists this layer's name has to stay clear of: a layer finds its folders by name.
  if (L && x.area && read(t, x.area).items[L.id].some((n) => n.id !== id && n.name.toLowerCase() === v.toLowerCase()) && !L.by) return { refused: `There’s already a folder called ${v} here.` };
  x.node.name = v;
  return { sel: path };
};

/** Put the numbers back in front after someone typed a new name. */
export const renumber = (id: string): Edit => (t) => {
  const path = findPath(t, id);
  const x = path && at(t, path);
  if (!x?.area || !layerOf(x.area, x.node)?.num) return { refused: "" };
  number(x.area, x.list);
};

const freeName = (t: Tree, l: Node[], name: string): string => {
  if (!taken(t, l, name)) return name;
  const dot = name.lastIndexOf(".");
  for (let i = 2; ; i++) {
    const next = dot > 0 ? `${name.slice(0, dot)}-${i}${name.slice(dot)}` : `${name}-${i}`;
    if (!taken(t, l, next)) return next;
  }
};

export const addTop: Edit = (t) => {
  const n = newArea(freeName(t, t.root, "New folder"));
  t.root.push(n);
  return { sel: [n.id], naming: true };
};

export const addInside = (file = false): Edit => (t, sel) => {
  const x = at(t, sel);
  if (!x) return { refused: "Pick a folder first." };
  if (x.node.file) return { refused: "A file can’t have anything inside it." };
  const n = folder(freeName(t, kidsOf(t, x.node), file ? "New file.txt" : "New folder"));
  if (file) n.file = true;
  kidsOf(t, x.node).push(n);
  return { sel: [...sel, n.id], naming: true };
};

export const addBelow: Edit = (t, sel) => {
  const x = at(t, sel);
  if (!x) return addTop(t, sel);
  if (isArea(x.node) || (sel.length === 1 && !x.area)) {
    const n = newArea(freeName(t, t.root, "New folder"));
    t.root.splice(t.root.indexOf(x.node) + 1 || t.root.length, 0, n);
    return { sel: [n.id], naming: true };
  }
  const L = layerOf(x.area, x.node);
  if (!L || L.ask) {
    const n = folder(freeName(t, x.beside, "New folder"));
    x.list.splice(x.index + 1, 0, n);
    return { sel: [...sel.slice(0, -1), n.id], naming: true };
  }
  const a = x.area!;
  // The others in the layer decide what it holds, unless each holds something of its own.
  const mate = L.id !== a.fill && !a.layers!.some((y) => y.by === L.id) ? (x.list.find((n) => n.role === L.id && !n.own) ?? x.node) : null;
  const years = x.list.filter((n) => /^\d{4}$/.test(n.name));
  const name = isYear(x.node) && years.length ? String(Math.max(...years.map((k) => +k.name)) + 1) : freeName(t, x.beside, `New ${one(L.name)}`);
  const n = folder(name, mate && !mate.share ? apart(t, mate.kids) : [], L.id);
  if (mate) n.share = mate.share;
  x.list.splice(x.index + 1, 0, n);
  number(a, x.list);
  const same = mate && kidsOf(t, mate).length ? "It has the same folders inside as the others. " : "";
  return { sel: [...sel.slice(0, -1), n.id], naming: true, message: `${same}It’s in ${L.name || "the layer"} too.` };
};

export const indent: Edit = (t, sel) => {
  const x = at(t, sel);
  if (!x) return { refused: "Pick a folder first." };
  if (x.node.layers?.length) return { refused: "It has its own layers, so it stays at the top." };
  if (layerOf(x.area, x.node)) return { refused: partOf(x.area, x.node) };
  const above = x.list[x.index - 1];
  if (!above || above.insert) return { refused: "There is no folder above it to move into." };
  if (above.file) return { refused: "The one above is a file, so nothing can go inside it." };
  if (above.share && uses(t, x.node, above.share)) return { refused: "It can’t go in there, because that folder already repeats it." };
  if (taken(t, kidsOf(t, above), x.node.name)) return { refused: `${shown(above.name)} already has a ${x.node.name} inside.` };
  x.list.splice(x.index, 1);
  x.node.role = null;
  delete x.node.layers;
  delete x.node.fill;
  kidsOf(t, above).push(x.node);
  return { sel: [...sel.slice(0, -1), above.id, x.node.id], naming: true };
};

export const outdent: Edit = (t, sel) => {
  const x = at(t, sel);
  if (!x) return { refused: "Pick a folder first." };
  if (sel.length < 2) return { refused: "It is already at the top." };
  if (layerOf(x.area, x.node)) return { refused: partOf(x.area, x.node) };
  const up = at(t, sel.slice(0, -1))!;
  if (taken(t, up.beside, x.node.name)) return { refused: `There’s already a ${x.node.name} out there.` };
  x.list.splice(x.index, 1);
  up.list.splice(up.index + 1, 0, x.node);
  if (sel.length === 2 && !x.node.file) {
    if (x.node.share) {
      x.node.kids = apart(t, kidsOf(t, x.node));
      x.node.share = null;
    }
    Object.assign(x.node, { role: null, layers: [], fill: null });
  }
  return { sel: [...sel.slice(0, -2), x.node.id], naming: true };
};

export const shift = (by: -1 | 1): Edit => (t, sel) => {
  const x = at(t, sel);
  const other = x?.list[x.index + by];
  if (!x || !other || (layerOf(x.area, other)?.id ?? null) !== (layerOf(x.area, x.node)?.id ?? null)) return { refused: "It can’t go any further that way." };
  [x.list[x.index], x.list[x.index + by]] = [other, x.node];
  if (x.area) number(x.area, x.list);
};
export const canShift = (t: Tree, sel: string[], by: -1 | 1): boolean => {
  const x = at(t, sel);
  const other = x?.list[x.index + by];
  return !!x && !!other && (layerOf(x.area, other)?.id ?? null) === (layerOf(x.area, x.node)?.id ?? null);
};

export const remove: Edit = (t, sel) => {
  const x = at(t, sel);
  if (!x) return { refused: "Pick a folder first." };
  const L = layerOf(x.area, x.node);
  if (L?.ask) return { refused: `Remove the ${L.name || "unnamed"} layer to take this out.` };
  if (L && (L.by ? read(t, x.area!).items[L.id] : x.list.filter((n) => n.role === L.id)).length < 2)
    return { refused: `It’s the last one in ${L.name || "its layer"}. Remove the layer to take it out.` };
  if (sel.length === 1 && spread(t, t.root).length < 2) return { refused: "You need at least one folder." };
  x.list.splice(x.index, 1);
  if (x.area) number(x.area, x.list);
  const next = x.list[x.index] ?? x.list[x.index - 1];
  return { sel: next && !next.insert ? [...sel.slice(0, -1), next.id] : sel.length > 1 ? sel.slice(0, -1) : null };
};

/** Make the selected folder (or, with `contents`, what is inside it) stop following the others. */
export const separate = (contents: boolean): Edit => (t, sel) => {
  const depth = contents ? sel.length : sel.length - 1;
  const a = t.root.find((n) => n.id === sel[0]) ?? null;
  const all = a?.layers?.length ? read(t, a).items : {};
  // Where each folder went. One inside a block inside a block is copied more than once.
  const moved: Record<string, string> = {};
  const now = (id: string): string => (moved[id] ? now(moved[id]) : id);
  const above: string[] = [];
  const out: string[] = [];
  let l = t.root;
  let owner: Node | null = null;
  for (let i = 0; i < sel.length; i++) {
    const id = now(sel[i]);
    // A block placed among other folders: write its folders out here first.
    for (;;) {
      const k = l.findIndex((n) => n.id === id);
      if (k >= 0) break;
      const spot = l.findIndex((n) => n.insert && spread(t, [n]).some((x) => x.id === id));
      if (spot < 0) return { refused: "That folder isn’t there any more." };
      const ids: Record<string, string> = {};
      const copy = apart(t, kidsOf(t, l[spot]), ids);
      l.splice(spot, 1, ...copy);
      Object.assign(moved, ids);
      if (ids[id]) {
        sel = [...sel.slice(0, i), ids[id], ...sel.slice(i + 1)];
        break;
      }
    }
    const here = now(sel[i]);
    const n: Node = l.find((x) => x.id === here || x.id === id)!;
    const L = layerOf(a, n);
    const peers = !!L && (L.by ? all[L.id] : l).some((k) => k.id !== n.id && k.role === n.role && !k.own);
    out.push(n.id);
    const own = () => {
      if (L && !L.ask && peers) {
        n.own = true;
        n.above = above.join("/");
      }
      owner ??= n;
    };
    if (i < depth && n.share) {
      n.kids = apart(t, kidsOf(t, n), moved);
      n.share = null;
      n.shareId = undefined;
      own();
    } else if (i < depth && L && L.id === a!.fill && !n.own && n.kids.some((k) => layerOf(a, k))) {
      n.kids = apart(t, n.kids, moved);
      own();
    }
    if (L) above.push(L.id);
    l = kidsOf(t, n);
  }
  const who = owner as Node | null;
  const named = who && layerOf(a, who) ? shown(who.name) : null;
  return { sel: out, message: named ? `${named} has its own folders now. Later changes to the others leave it alone.` : "This one is separate now. The others stay as they are." };
};

/** Another folder that keeps the same folders inside. */
export const twin: Edit = (t, sel) => {
  const x = at(t, sel);
  if (!x || isArea(x.node) || x.node.file) return { refused: "Pick a folder inside one of your top folders first." };
  const n = x.node;
  const L = layerOf(x.area, n);
  const deep = !!L && (L.id === x.area!.fill || x.area!.layers!.some((y) => y.by === L.id)) && !n.share && kidsOf(t, n).some((k) => layerOf(x.area, k));
  if (!n.share && !deep && !L) shareKids(t, n);
  const made = folder(freeName(t, x.beside, `${L?.num ? bare(n.name) : n.name}-2`), n.share ? [] : apart(t, n.kids), n.role);
  made.share = n.share;
  x.list.splice(x.index + 1, 0, made);
  if (x.area) number(x.area, x.list);
  return { sel: [...sel.slice(0, -1), made.id], naming: true, message: L && (deep || L.id === x.area!.fill) ? "It starts with the same folders inside." : "Both have the same folders inside. Change one and the other follows." };
};

// ---------- Layers ----------

const spot = (a: Node, id: string): number => a.layers!.findIndex((L) => L.id === id);
/** The nearest layer above that has folders, unless its folder is named later: what a layer can differ by. */
export const upOf = (m: Parts, layers: Layer[], i: number): Layer | null => {
  const u = layers.slice(0, i).reverse().find((x) => m.items[x.id].length);
  return u && !u.ask ? u : null;
};
/** Everything that goes inside the last layer, when it is the same (or about to be) for each. */
const flat = (m: Parts, a: Node): Node[] => (a.fill && m.items[a.fill].length ? merged(fillers(m, a).map((n) => m.things[n.id] ?? [])) : m.same);
const copies = (l: Node[]): Node[] => clone(l).map(function again(n: Node): Node {
  return { ...n, id: folder("").id, shareId: undefined, kids: n.kids.map(again) };
});

export const addLayer: LayerEdit = (m, a) => {
  const L = newLayer("");
  m.items[L.id] = [];
  a.layers!.push(L);
};

export const renameLayer = (id: string, name: string): LayerEdit => (m, a) => {
  const L = a.layers![spot(a, id)];
  L.name = name;
  if (L.ask) m.items[L.id].forEach((n) => (n.name = askName(name)));
};

export const moveLayer = (id: string, by: -1 | 1): LayerEdit => (m, a, t) => {
  const k = spot(a, id);
  if (!a.layers![k + by]) return { refused: "It can’t go any further that way." };
  const [L] = a.layers!.splice(k, 1);
  a.layers!.splice(k + by, 0, L);
  // Back under the layer it differed by: each gets its own again.
  a.layers!.forEach((x, i) => {
    if (x.was?.moved && !x.by && !x.ask && upOf(m, a.layers!, i)?.id === x.was.up && x.was.key === allNames(m.items[x.id])) toggleSplit(x.id)(m, a, t);
  });
  return { shape: true };
};

export const removeLayer = (id: string): LayerEdit => (m, a) => {
  const L = a.layers![spot(a, id)];
  const had = m.items[id].length;
  const beside = m.within[id] ?? [];
  if (a.fill === id) {
    m.same = flat(m, a);
    a.fill = null;
  }
  if (a.fill) fillers(m, a).forEach((n) => (m.things[n.id] = merged([m.things[n.id] ?? [], copies(beside)])));
  else m.same = merged([m.same, beside]);
  delete m.within[id];
  if (L.by) unsplit(m, L);
  a.layers!.splice(spot(a, id), 1);
  return { shape: true, message: had ? `${L.name || "That layer"} is gone. What was inside moved up a level.` : "" };
};

/** Add a folder to a layer; with `under`, only below that folder of the layer above. */
export const addItem = (id: string, name: string, under?: string): LayerEdit => (m, a, t) => {
  const v = cleanName(name);
  if (!v) return { refused: "" };
  const L = a.layers![spot(a, id)];
  const l = under ? (m.by[id][under] ??= []) : m.items[id];
  const k = spot(a, id);
  const up = a.layers!.slice(0, k).reverse().find((x) => m.items[x.id].length);
  const beside = under ? (m.extra[under] ?? []) : (m.within[up?.id ?? "top"] ?? []);
  if (taken(t, l, v) || taken(t, beside, v)) return { refused: `You already have ${v}${under ? " there" : ""}.` };
  const n = folder(v, [], L.id);
  l.push(n);
  return { show: n.id };
};
export const removeItem = (id: string, node: string, under?: string): LayerEdit => (m) => {
  if (under) m.by[id][under] = m.by[id][under].filter((n) => n.id !== node);
  else m.items[id] = m.items[id].filter((n) => n.id !== node);
};

export const toggleNumbers = (id: string): LayerEdit => (m, a) => {
  const L = a.layers![spot(a, id)];
  if (L.ask) return { refused: "You name these later, so there is nothing to number." };
  L.num = !L.num;
  if (!L.num) m.items[id].forEach((n) => (n.name = bare(n.name)));
};

export const toggleAsk = (id: string): LayerEdit => (m, a) => {
  const L = a.layers![spot(a, id)];
  if (L.by) unsplit(m, L);
  L.ask = !L.ask;
  if (L.ask) {
    if (a.fill === id) {
      m.same = flat(m, a);
      a.fill = null;
    }
    L.num = false;
    L.kept = m.items[id].map((n) => ({ ...n, kids: [], share: null, own: false }));
    m.items[id] = [folder(askName(L.name), [], id)];
  } else {
    m.items[id] = (L.kept ?? []).map((n) => ({ ...n, role: id }));
    // Nothing to go back to: keep one folder, so what is inside stays where it is.
    if (!m.items[id].length) m.items[id] = [folder(cleanName(cleanWord(L.name)), [], id)];
    L.kept = null;
  }
  return { shape: true };
};
const cleanWord = (layer: string): string => `${one(layer).replace(/^./, (c) => c.toUpperCase()).replace(/\s+/g, "-")}-1`;

/** Folders written out in full, for when the blocks they use may since hold something else. */
const loose = (t: Tree, l: Node[]): Node[] => spread(t, l).map((n) => ({ ...n, share: null, shareId: undefined, kids: loose(t, kidsOf(t, n)) }));

export const toggleSplit = (id: string): LayerEdit => (m, a) => {
  const L = a.layers![spot(a, id)];
  const up = upOf(m, a.layers!, spot(a, id));
  if (L.by) {
    const every = one(up?.name ?? "");
    const lists = clone(m.by[id]);
    const by = L.by;
    unsplit(m, L);
    L.was = { up: by, key: allNames(m.items[id]), lists };
    return { shape: true, message: `Every ${every} has all of them now. Undo brings back the difference.` };
  }
  if (L.ask) return { refused: "You name these later, so there is nothing to make different." };
  if (!up) return { refused: "There’s no layer above for it to differ by." };
  L.by = up.id;
  const beside = m.within[up.id] ?? [];
  const back = L.was && L.was.up === up.id && a.fill !== id && L.was.key === allNames(m.items[id]) ? L.was.lists : null;
  const alone = (n: Node): Node => {
    const k: Node = { ...n, id: folder("").id, kids: [], share: null, shareId: undefined, own: false };
    if (m.things[n.id]) m.things[k.id] = copies(m.things[n.id]);
    return k;
  };
  m.by[id] = {};
  m.items[up.id].forEach((p) => {
    m.extra[p.id] = copies(beside);
    const had = back && (back[p.id] ?? []).map((n) => n.name);
    m.by[id][p.id] = m.items[id].filter((n) => !had || had.includes(n.name)).map(alone);
  });
  return { shape: true, message: back ? `Each ${one(up.name)} has its own back.` : "They start out the same. Change any one of them." };
};

/** Choose which layer's folders each hold something different; null for the same everywhere. */
export const setFill = (id: string | null): LayerEdit => (m, a, t) => {
  if ((a.fill ?? null) === id) return { refused: "" };
  const all = flat(m, a);
  const had = !!a.fill && m.items[a.fill].length > 0;
  const back = id && !had && a.was && a.was.layer === id && a.was.same === allNames(all) ? a.was.things : null;
  if (had) a.was = { layer: a.fill!, same: allNames(all), things: Object.fromEntries(Object.entries(m.things).map(([k, l]) => [k, loose(t, l)])) };
  a.fill = id;
  if (id) fillers(m, a).forEach((n) => (m.things[n.id] = copies(back?.[n.id] ?? all)));
  else m.same = all;
  Object.values(m.items).flat().forEach((n) => (n.own = false));
  return {
    message: back
      ? "Each one has its own folders back."
      : had
        ? "Everything that was different is now in all of them. Remove what you don’t need, or press Undo."
        : "They start out the same. Change any one of them.",
  };
};

/** Add a folder inside the last layer, or inside one folder of the `fill` layer. */
export const addThing = (under: string | null, name: string): LayerEdit => (m, a, t) => {
  const v = cleanName(name);
  if (!v) return { refused: "" };
  const l = under ? (m.things[under] ??= []) : m.same;
  const last = [...a.layers!].reverse().find((L) => m.items[L.id].length);
  if (taken(t, l, v) || (!under && last && taken(t, m.within[last.id] ?? [], v))) return { refused: `“${v}” is already there.` };
  const n = folder(v);
  l.push(n);
  return { show: n.id, message: everywhere(m, t, under) };
};
export const removeThing = (under: string | null, node: string): LayerEdit => (m, _, t) => {
  const l = under ? m.things[under] : m.same;
  const k = l.findIndex((n) => n.id === node);
  if (k < 0) return { refused: "" };
  l.splice(k, 1);
  return { message: everywhere(m, t, under) };
};
const everywhere = (m: Parts, t: Tree, under: string | null): string => {
  const n = under ? Object.values(m.items).flat().find((x) => x.id === under) : null;
  const c = n?.share ? sharers(t, n.share) : 1;
  return c > 1 ? `Changed in all ${c} folders that repeat it.` : "";
};

/** Give an area with no layers the ones its folders already follow. */
export const discover = (areaId: string): Edit => (t) =>
  findLayers(t, areaId)
    ? { message: "These are the layers your folders already follow. Give them names that make sense to you.", shape: true, sel: [areaId] }
    : { refused: "Nothing in here repeats yet, so there are no layers to find. Add one to start sorting." };
/** Would `discover` find any? */
export const canDiscover = (t: Tree, areaId: string): boolean => {
  const a = t.root.find((n) => n.id === areaId);
  return !!a?.layers && !a.layers.length && insideOf(t, a).length > 1 && findLayers(clone(t), areaId);
};

// ---------- Taking a tick back ----------

/** What the layers looked like before a tick or a move, by name. It is about this visit, so it isn't in the file. */
export interface Memory {
  layers: Map<string, Pick<Layer, "kept" | "was">>;
  fills: Map<string, NonNullable<Node["was"]>>;
}
export const newMemory = (): Memory => ({ layers: new Map(), fills: new Map() });

/** Give a tree that was just read the memory of the one before it. */
export function recall(t: Tree, memory: Memory): void {
  for (const a of t.root) {
    const named = (name: string) => a.layers?.find((L) => L.name === name)?.id;
    a.layers?.forEach((L) => {
      const m = memory.layers.get(`${a.id}|${L.name}`);
      if (m?.kept) L.kept = m.kept;
      const up = m?.was && named(m.was.up);
      if (m?.was && up) L.was = { ...m.was, up };
    });
    const f = memory.fills.get(a.id);
    const layer = f && named(f.layer);
    if (f && layer) a.was = { ...f, layer };
  }
}
export function remember(t: Tree, memory: Memory): void {
  for (const a of t.root) {
    const name = (id: string) => a.layers?.find((L) => L.id === id)?.name ?? "";
    a.layers?.forEach((L) => memory.layers.set(`${a.id}|${L.name}`, { kept: L.kept, was: L.was ? { ...L.was, up: name(L.was.up) } : null }));
    if (a.was) memory.fills.set(a.id, { ...a.was, layer: name(a.was.layer) });
  }
}
