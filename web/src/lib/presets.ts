import { bare, build, folder, isYear, kidsOf, newArea, newLayer, read, shown, spread } from "./layers";
import type { Layer, Node, Parts, Tree } from "./layers";

/** The words Try it uses for this kind of work. Anything left out gets a general word (lib/trial.ts). */
export interface Words {
  job?: string;
  paper?: string;
  paperCap?: string;
  piece?: string;
  cap?: string;
  startTitle?: string;
  head?: string;
  /** No rounds of changes, versions or end to ask about. */
  home?: boolean;
  /** The work never ends, so nothing moves to an archive. */
  noOver?: boolean;
}

interface PresetLayer {
  name: string;
  /** The folders; one list per folder of the layer above when `by` is set. */
  items: string[] | string[][];
  num?: boolean;
  ask?: boolean;
  by?: boolean;
}
interface PresetArea {
  name: string;
  layers?: PresetLayer[];
  /** What goes inside the last layer, the same in each. */
  same?: string[];
  /** Or something different for each folder of the last layer. */
  each?: string[][];
}
export interface Preset {
  id: string;
  title: string;
  about: string;
  /** Shown on the card instead of the layer names. */
  path?: string;
  /** Suggested name for the structure. */
  name: string;
  words: Words;
  areas: PresetArea[];
}

const thisYear = new Date().getFullYear();
const YEARS: PresetLayer = { name: "Years", items: [String(thisYear), String(thisYear + 1)] };

/** The starting points on the start screen, in this order. */
export const PRESETS: Preset[] = [
  {
    id: "studio",
    title: "Creative studio",
    about: "Several departments work on each job.",
    name: "My studio",
    words: {},
    areas: [
      {
        name: "Jobs",
        layers: [
          { name: "Clients", items: ["Client-A", "Client-B", "Client-C"] },
          YEARS,
          { name: "Projects", items: ["{Project}"], ask: true },
          { name: "Departments", items: ["Planning", "Photo", "Design", "Motion"], num: true },
        ],
        each: [["Brief", "Schedule", "Contract"], ["RAW", "Selects"], ["Working", "Old-Rounds", "Final-Art"], ["Edits", "Old-Cuts", "Final-Cut"]],
      },
      { name: "Library", same: ["Fonts", "Logos", "Stock-Photos", "Music"] },
      { name: "Templates", same: ["Proposals", "Presentations"] },
      { name: "Admin", layers: [YEARS], same: ["Invoices", "Expenses", "Taxes"] },
      { name: "Archive" },
    ],
  },
  {
    id: "video",
    title: "Video production",
    about: "Each production goes from plan to delivery.",
    name: "My productions",
    words: { job: "production", piece: "final cut", cap: "Final cut" },
    areas: [
      {
        name: "Productions",
        layers: [
          { name: "Clients", items: ["Client-A", "Client-B"] },
          { name: "Productions", items: ["{Production}"], ask: true },
          { name: "Steps", items: ["Plan", "Footage", "Audio", "Edit", "Delivery"], num: true },
        ],
        each: [["Script", "Schedule", "Contract"], ["A-Cam", "B-Cam", "Drone"], ["Voice", "Mix"], ["Current", "Old"], ["Final", "Social-Cuts"]],
      },
      { name: "Library", same: ["Music", "Sound-Effects", "B-Roll", "Logos"] },
      { name: "Business", layers: [YEARS], same: ["Invoices", "Expenses", "Insurance"] },
      { name: "Archive" },
    ],
  },
  {
    id: "photo",
    title: "Photo shoots",
    about: "One folder per shoot, from RAW to delivered.",
    name: "My photography",
    words: { job: "shoot", piece: "edited photo", cap: "Edited photo" },
    areas: [
      {
        name: "Shoots",
        layers: [
          YEARS,
          { name: "Shoots", items: ["{Shoot}"], ask: true },
          { name: "Steps", items: ["Paperwork", "RAW", "Selects", "Edits", "Delivered"], num: true },
        ],
        each: [["Contract", "Shot-List"], [], [], ["Current", "Old"], ["Web", "Print"]],
      },
      { name: "Portfolio", same: ["Website", "Social"] },
      { name: "Presets" },
      { name: "Business", layers: [YEARS], same: ["Invoices", "Receipts", "Insurance"] },
    ],
  },
  {
    id: "freelance",
    title: "Freelance client work",
    about: "Just you, with a few clients at a time.",
    name: "My client work",
    words: {},
    areas: [
      {
        name: "Clients",
        layers: [
          { name: "Clients", items: ["Client-A", "Client-B"] },
          { name: "Projects", items: ["{Project}"], ask: true },
          { name: "Stages", items: ["Brief", "Working", "Review", "Final"], num: true },
        ],
        each: [["Contract", "Notes", "Reference"], ["Current", "Old"], ["Sent", "Feedback"], []],
      },
      { name: "Business", layers: [YEARS], same: ["Invoices", "Expenses", "Taxes"] },
      { name: "Templates", same: ["Proposals", "Agreements"] },
      { name: "Archive" },
    ],
  },
  {
    id: "company",
    title: "National or international company",
    about: "Offices in several countries, states or regions.",
    name: "Our company",
    words: { noOver: true, paper: "office lease", paperCap: "Office lease", piece: "price list", cap: "Price list", startTitle: "A lease is signed", head: "A week across the company" },
    areas: [
      {
        name: "Offices",
        layers: [
          { name: "Countries", items: ["United-States", "Canada", "Germany", "Singapore"] },
          { name: "Regions", items: [["California", "New-York", "Texas"], ["Ontario", "Quebec"], ["Bavaria", "Berlin"], []], by: true },
          { name: "Departments", items: ["Sales", "Marketing", "Operations", "HR"] },
        ],
        each: [["Quotes", "Customers", "Current-Prices", "Old-Prices"], ["Campaigns", "Events"], ["Leases", "Vendors"], ["Hiring", "Policies"]],
      },
      { name: "Head-Office", layers: [YEARS], same: ["Finance", "Legal", "Board"] },
      { name: "Brand", same: ["Logos", "Fonts", "Templates"] },
      { name: "Archive" },
    ],
  },
  {
    id: "books",
    title: "Books or courses",
    about: "A few big pieces, each with the same parts.",
    name: "My books",
    words: { job: "book", piece: "cover", cap: "Cover" },
    areas: [
      {
        name: "Books",
        layers: [
          { name: "Books", items: ["Book-1", "Book-2", "Book-3"] },
          { name: "Parts", items: ["Manuscript", "Cover", "Interior", "Launch"], num: true },
        ],
        each: [["Drafts", "Edits", "Final-Text"], ["Source", "Old-Covers", "Final-Cover"], ["Print", "Ebook"], ["Blurb", "Reviews", "Ads"]],
      },
      { name: "Series-Bible", same: ["Outline", "Style-Guide", "Research"] },
      { name: "Business", same: ["Contracts", "Royalties", "ISBNs"] },
    ],
  },
  {
    id: "home",
    title: "Personal files",
    about: "Bills, taxes, cars and records for a household.",
    path: "Taxes, medical, cars, house",
    name: "My files",
    words: { home: true, job: "paper", paper: "car insurance bill", paperCap: "Car insurance bill", startTitle: "Mail arrives", head: "A week of paperwork" },
    areas: [
      { name: "Taxes", layers: [YEARS], same: ["Filed", "Receipts"] },
      { name: "Medical", layers: [{ name: "People", items: ["Person-A", "Person-B"] }], same: ["Records", "Doctor-Bills"] },
      { name: "Vehicles", layers: [{ name: "Cars", items: ["Car-1", "Car-2"] }], same: ["Title", "Car-Insurance", "Service"] },
      { name: "House", same: ["Lease-or-Mortgage", "Home-Insurance", "Repairs", "Utilities", "Manuals"] },
      { name: "Money", same: ["Banking", "Retirement"] },
      { name: "Family", same: ["IDs", "School", "Pets"] },
    ],
  },
];

export const BLANK: Preset = {
  id: "blank",
  title: "Blank",
  about: "Name your own layers from the start.",
  path: "",
  name: "My folders",
  words: {},
  areas: [{ name: "My work", layers: [{ name: "", items: [] }] }],
};

export const wordsOf = (kind: string | null): Words => PRESETS.find((p) => p.id === kind)?.words ?? {};
export const presetPath = (p: Preset): string => p.path ?? (p.areas[0].layers ?? []).map((l) => l.name).join(" › ");

export function presetTree(p: Preset): Tree {
  const t: Tree = { root: [], defs: {}, kind: p.id === "blank" ? null : p.id };
  for (const x of p.areas) {
    const m: Parts = { items: {}, within: {}, things: {}, same: (x.same ?? []).map((n) => folder(n)), by: {}, extra: {} };
    const layers: Layer[] = [];
    (x.layers ?? []).forEach((l, k) => {
      const L = newLayer(l.name, { num: !!l.num, ask: !!l.ask });
      if (l.by) {
        const up = layers[k - 1];
        L.by = up.id;
        m.by[L.id] = {};
        m.items[up.id].forEach((n, i) => (m.by[L.id][n.id] = (l.items as string[][])[i].map((name) => folder(name, [], L.id))));
        m.items[L.id] = Object.values(m.by[L.id]).flat();
      } else m.items[L.id] = (l.items as string[]).map((name) => folder(name, [], L.id));
      layers.push(L);
    });
    const a = newArea(x.name, layers);
    if (x.each) {
      a.fill = layers[layers.length - 1].id;
      m.items[a.fill].forEach((n, i) => (m.things[n.id] = x.each![i].map((name) => folder(name))));
    }
    t.root.push(a);
    if (layers.length) build(t, a, m);
    else a.kids = m.same;
  }
  return t;
}

/** The part worth making your own first: your clients, books, people. Numbered steps only if there is nothing else. */
export function yours(t: Tree): { area: Node; layer: Layer; items: Node[] } | null {
  for (const num of [false, true]) {
    for (const a of t.root) {
      if (!a.layers) continue;
      const m = read(t, a);
      const L = a.layers.find((x) => !x.ask && !x.by && x.num === num && m.items[x.id].length > 0 && !isYear(m.items[x.id][0]));
      if (L) return { area: a, layer: L, items: m.items[L.id] };
    }
  }
  return null;
}

export interface PeekRow {
  id: string;
  name: string;
  depth: number;
  note: string;
}
/** A short look at a tree: one path down the main area, and the rest summed up. */
export function peek(t: Tree): PeekRow[] {
  const rows: PeekRow[] = [];
  const names = (l: Node[]) => l.map((n) => shown(n.name)).join(", ");
  t.root.forEach((a, i) => {
    rows.push({ id: a.id, name: shown(a.name), depth: 0, note: i ? names(spread(t, kidsOf(t, a))) : "" });
    if (i || !a.layers) return;
    const m = read(t, a);
    const live = a.layers.filter((L) => m.items[L.id].length);
    if (!live.length) spread(t, kidsOf(t, a)).forEach((n) => rows.push({ id: n.id, name: shown(n.name), depth: 1, note: "" }));
    let up: Node | null = null;
    live.forEach((L, k) => {
      const l: Node[] = L.by && up ? (m.by[L.id][up.id] ?? []) : m.items[L.id];
      if (!l.length) return;
      up = l[0];
      if (k === live.length - 1) l.forEach((n) => rows.push({ id: n.id, name: shown(n.name), depth: k + 1, note: names(spread(t, kidsOf(t, n))) }));
      else {
        const more = l.length > 3 ? `and ${l.length - 1} more` : l.length > 1 ? `and ${names(l.slice(1))}` : "";
        rows.push({ id: l[0].id, name: shown(l[0].name), depth: k + 1, note: L.ask ? "you name it later" : more });
      }
    });
  });
  return rows;
}

/** Add or remove one of "your" folders on the start screen. */
export function changeYours(t: Tree, change: (items: Node[], layer: Layer) => Node[]): Tree {
  const next = JSON.parse(JSON.stringify(t)) as Tree;
  const mine = yours(next);
  if (!mine) return t;
  const m = read(next, mine.area);
  m.items[mine.layer.id] = change(m.items[mine.layer.id], mine.layer);
  build(next, mine.area, m);
  return next;
}
export const hasName = (items: Node[], name: string): boolean => items.some((n) => bare(n.name).toLowerCase() === name.toLowerCase());
