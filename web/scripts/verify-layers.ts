/**
 * Checks for Design and Try it (lib/layers.ts, layerEdits.ts, presets.ts,
 * trial.ts). Run by verify.ts.
 *
 * Besides the named cases it makes thousands of random edits and checks after
 * each one what must always hold: the file says what the screen says, reading
 * it back gives the same folders and the same layers, and nothing that was
 * added goes missing.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { reconcileIds } from "../src/lib/ids";
import * as E from "../src/lib/layerEdits";
import * as L from "../src/lib/layers";
import { parseFh } from "../src/lib/parser";
import { BLANK, peek, PRESETS, presetTree, yours } from "../src/lib/presets";
import { resolveDoc } from "../src/lib/resolver";
import { serializeFh } from "../src/lib/serializer";
import { crowd, jobOf, judge, moments, twoPlaces } from "../src/lib/trial";
import type { FhDocument, FsNode } from "../src/lib/types";
import { planTree } from "../src/lib/validate";

type Check = (cond: boolean, label: string) => void;

/** Every path the document makes. */
const made = (d: FhDocument): string => {
  const out: string[] = [];
  const walk = (l: FsNode[], p: string) => l.forEach((n) => (out.push(`${p}/${n.name}`), walk(n.children, `${p}/${n.name}`)));
  walk(planTree(resolveDoc(d).tree).tree, "");
  return out.sort().join("\n");
};
const paths = (t: L.Tree): string => {
  const out = new Set<string>();
  const walk = (l: L.Node[], p: string) => L.spread(t, l).forEach((n) => (out.add(`${p}/${n.name}`), walk(L.kidsOf(t, n), `${p}/${n.name}`)));
  walk(t.root, "");
  return [...out].sort().join("\n");
};
const shape = (t: L.Tree) => JSON.stringify(t.root.map((a) => [a.name, (a.layers ?? []).map((x) => [x.name.trim(), x.num, x.ask, !!x.by, x.id === a.fill])]));
const preset = (id: string) => parseFh(L.treeText(presetTree([...PRESETS, BLANK].find((p) => p.id === id)!), id)).doc!;
const idOf = (t: L.Tree, ...names: string[]): string[] => {
  const path: string[] = [];
  let l = t.root;
  for (const name of names) {
    const n = L.spread(t, l).find((x) => x.name === name);
    if (!n) throw new Error(`no ${names.join("/")}`);
    path.push(n.id);
    l = L.kidsOf(t, n);
  }
  return path;
};
/** Edit, write, read back: what the app does. */
const step = (d: FhDocument, run: (t: L.Tree) => E.Outcome, memory = E.newMemory()): { doc: FhDocument; t: L.Tree; o: E.Outcome } => {
  const t = L.toModel(d);
  E.recall(t, memory);
  const o = run(t);
  if (o.refused !== undefined) return { doc: d, t: L.toModel(d), o };
  E.remember(t, memory);
  const next = L.toDoc(t, d);
  const doc = reconcileIds(parseFh(serializeFh(next)).doc!, next);
  return { doc, t: L.toModel(doc), o };
};
const onArea = (name: string, fn: (a: L.Node, m: L.Parts) => E.LayerEdit) => (t: L.Tree): E.Outcome => {
  const a = t.root.find((n) => n.name === name)!;
  return E.editLayers(t, [], a.id, fn(a, L.read(t, a)));
};

export function verifyLayers(check: Check): void {
  console.log("\n== layers ==");
  const dir = (d: string): [string, string][] => readdirSync(join(process.cwd(), d)).filter((f) => f.endsWith(".fh")).map((f) => [f, readFileSync(join(process.cwd(), d, f), "utf-8")]);
  const files = [...dir("public/samples"), ...dir("scripts/fixtures")];

  // ---- files made before layers existed ----
  for (const [name, text] of files) {
    const doc = parseFh(text).doc!;
    const back = L.toDoc(L.toModel(doc), doc);
    check(serializeFh(back) === serializeFh(doc), `${name}: opening it in Design changes nothing`);
    const t = L.toModel(doc);
    const a = t.root.find(L.isArea)!;
    const { doc: next, o } = step(doc, (x) => E.edit(x, [], E.addInside()) && E.edit(x, [a.id], E.addInside()));
    const added = made(next).split("\n").filter((p) => !made(doc).split("\n").includes(p));
    check(o.refused === undefined && made(doc).split("\n").every((p) => made(next).split("\n").includes(p)) && added.length >= 1, `${name}: adding a folder keeps every other one`);
  }

  // ---- presets ----
  for (const p of [...PRESETS, BLANK]) {
    const text = L.treeText(presetTree(p), p.name);
    const { doc, issues } = parseFh(text);
    const plan = planTree(resolveDoc(doc!).tree);
    const t = L.toModel(doc!);
    check(issues.length === 0 && plan.issues.length === 0 && plan.duplicates === 0, `${p.title}: a clean file`);
    check(shape(t) === shape(presetTree(p)) && !t.root.some((a) => a.stale), `${p.title}: its layers survive saving`);
    check(peek(t).length > 0 && (p.id === "blank" || !!yours(t)), `${p.title}: has something to show and to fill in`);
  }
  {
    const doc = preset("company");
    check(/\/Offices\/Canada\/Ontario\/Sales\/Quotes/.test(made(doc)) && /\/Offices\/Singapore\/Sales\/Quotes/.test(made(doc)) && !/\/Offices\/Canada\/Texas/.test(made(doc)), "company: each country has its own regions, or none");
    const layer = (a: L.Node, name: string) => a.layers!.find((x) => x.name === name)!.id;
    const memory = E.newMemory();
    const there = step(doc, onArea("Offices", (a) => E.moveLayer(layer(a, "Departments"), -1)), memory);
    const back = step(there.doc, onArea("Offices", (a) => E.moveLayer(layer(a, "Departments"), 1)), memory);
    check(made(there.doc) !== made(doc) && made(back.doc) === made(doc), "company: moving a layer away and back gives each country its own regions again");
    const same = step(back.doc, onArea("Offices", (a) => E.toggleSplit(layer(a, "Regions"))), memory);
    const again = step(same.doc, onArea("Offices", (a) => E.toggleSplit(layer(a, "Regions"))), memory);
    check(made(same.doc) !== made(doc) && made(again.doc) === made(doc), "company: so does taking the tick off and putting it back");
  }

  // ---- changes to the layers ----
  {
    const doc = preset("studio");
    const more = step(doc, onArea("Jobs", (a) => E.addItem(a.layers![0].id, "Acme")));
    check(/\/Jobs\/Acme\/\d{4}\/\{Project\}\/03_Design\/Final-Art/.test(made(more.doc)), "a new client gets everything the others have");
    const again = step(more.doc, onArea("Jobs", (a) => E.addItem(a.layers![0].id, "acme")));
    check(!!again.o.refused, "the same name twice is refused");
    const up = step(doc, onArea("Jobs", (a) => E.moveLayer(a.layers![1].id, -1)));
    check(/\/Jobs\/\d{4}\/Client-A\/\{Project\}\/01_Planning\/Brief/.test(made(up.doc)), "moving a layer sorts everything again");
    const down = step(up.doc, onArea("Jobs", (a) => E.moveLayer(a.layers![0].id, 1)));
    check(made(down.doc) === made(doc), "moving it back gives the same folders");
    const gone = step(doc, onArea("Jobs", (a) => E.removeLayer(a.layers![1].id)));
    check(/\/Jobs\/Client-A\/\{Project\}\/01_Planning/.test(made(gone.doc)) && !/Jobs\/.*\d{4}\//.test(made(gone.doc)), "removing a layer moves what was inside up");
    const added = step(doc, onArea("Library", () => E.addLayer));
    check(made(added.doc) === made(doc) && added.t.root.find((n) => n.name === "Library")!.layers!.length === 1, "a layer with no folders yet is remembered");
    const named = step(doc, onArea("Jobs", (a) => E.renameLayer(a.layers![2].id, "Campaigns")));
    check(/\{Campaign\}/.test(made(named.doc)) && !/\{Project\}/.test(made(named.doc)), "a layer named later asks for its own word");
    const split = step(doc, onArea("Jobs", (a) => E.toggleSplit(a.layers![1].id)));
    check(made(split.doc) === made(doc), "letting a layer differ starts out the same");
  }

  // ---- by hand, and different ----
  {
    const doc = preset("studio");
    const year = String(new Date().getFullYear());
    for (const names of [[year], [year, "{Project}"], [year, "{Project}", "03_Design"], [year, "{Project}", "03_Design", "Working"]].map((l) => ["Jobs", "Client-A", ...l])) {
      const t = L.toModel(doc);
      const o = E.edit(t, idOf(t, ...names), E.separate(false));
      check(o.refused === undefined && L.times(t, t.root, o.sel![o.sel!.length - 1]) === 1, `"Change only this one" on ${names.slice(1).join("/")} leaves it in one place`);
    }
    const sep = step(doc, (t) => E.edit(t, idOf(t, "Jobs", "Client-B"), E.separate(true)));
    check(made(sep.doc) === made(doc) && /Client-B/.test(sep.o.message ?? ""), "making one different changes no folders");
    const inB = step(sep.doc, (t) => E.edit(t, idOf(t, "Jobs", "Client-B"), E.addInside()));
    check((made(inB.doc).match(/New folder/g) ?? []).length === 1, "a change in it stays there");
    const others = step(inB.doc, onArea("Jobs", (a, m) => E.addThing(m.items[a.fill!][0].id, "Notes")));
    const notes = made(others.doc).split("\n").filter((p) => /Notes$/.test(p));
    check(notes.length > 0 && notes.every((p) => !p.includes("Client-B")), "changes to the others leave it alone");
    check(L.toModel(others.doc).root[0].kids.some((n) => n.name === "Client-B" && !!n.own), "it is still marked as different after saving");
    const everywhere = step(doc, (t) => E.edit(t, idOf(t, "Jobs", "Client-A"), E.addInside()));
    check((made(everywhere.doc).match(/New folder$/gm) ?? []).length === 3, "without that, a folder added to one client is added to all");
    const last = step(preset("video"), (t) => E.edit(t, idOf(t, "Productions", "Client-A", "{Production}"), E.remove));
    check(!!last.o.refused, "the only folder of a layer can't be removed by accident");
  }
  {
    // Renaming in the Blocks editor or the text must not break the layers.
    const doc = preset("studio");
    const renamed = L.keepLayers({ ...doc, root: doc.root.map((a) => (a.name === "Jobs" ? { ...a, children: a.children.map((n) => (n.name === "Client-A" ? { ...n, name: "Acme" } : n)) } : a)) }, doc);
    const t = L.toModel(parseFh(serializeFh(renamed)).doc!);
    const jobs = t.root[0];
    check(L.read(t, jobs).items[jobs.layers![0].id].some((n) => n.name === "Acme"), "a folder renamed in the Blocks editor stays in its layer");
    const source = serializeFh(doc).replace("\n\tClient-C\n\t\t@insert EACH-CLIENT", "\n\tClient-C\n\t\tJust-this");
    const hand = parseFh(source).doc!;
    const kept = step(hand, onArea("Jobs", (a) => E.addItem(a.layers![0].id, "Acme")));
    check(/Client-C\/Just-this/.test(made(kept.doc)), "a folder changed in the text keeps what was written");
  }

  // ---- finding layers in older files ----
  {
    const doc = parseFh(files.find(([n]) => n === "studio.fh")![1]).doc!;
    const found = step(doc, (t) => E.edit(t, [], E.discover(t.root[0].id)));
    const a = found.t.root[0];
    check(made(found.doc) === made(doc) && a.layers!.length >= 4, `layers found in an older file, with the same folders (${a.layers!.map((x) => x.name || "?").join(", ")})`);
  }

  // ---- Try it ----
  {
    const t = L.toModel(preset("studio"));
    const job = jobOf(t);
    const all = moments(job);
    check(all.map((m) => m.kind).join() === "file,next,changes,latest,look,different,over", "Try it asks all seven questions of a studio");
    check(all[1].title === "Motion takes over" && all[5].ask === "What if this client is different?", "in the person's own words");
    const ask = (kind: string, at: string[], yes = true, backs = 0) => judge(t, "S", all.find((m) => m.kind === kind)!, at, yes, backs, undefined);
    const year = String(new Date().getFullYear());
    const design = idOf(t, "Jobs", "Client-A", year, "{Project}", "03_Design");
    check(!ask("changes", design).bad && ask("changes", idOf(t, "Jobs", "Client-A", year, "{Project}", "01_Planning", "Brief")).bad, "round 2 needs somewhere that keeps rounds apart");
    check(!ask("latest", [...design, L.kidsOf(t, L.nodesOn(t, design).pop()!).find((n) => n.name === "Final-Art")!.id]).bad, "a name that says final counts as the latest");
    check(!ask("over", design.slice(0, 4)).bad && ask("over", design).bad && ask("over", design.slice(0, 1)).bad, "when it's over: the job's own folder, not more or less");
    check(ask("different", design).bad, "a change that hits every client is pointed out");
    check(ask("file", design, true, 2).bad && ask("file", design, false).bad && !ask("file", design).bad, "turning back, or finding no place, is a problem");
    check((crowd(t, job.who)?.now ?? 0) === 3, "50 clients is worked out from the real ones");
    check(!jobOf(L.toModel(preset("home"))).words.job || moments(jobOf(L.toModel(preset("home")))).every((m) => m.kind !== "over"), "a household isn't asked about jobs ending");
    check(twoPlaces(L.toModel(parseFh("@root\nA\n\tPhotos\nB\n\tPhotos\n").doc!))?.name === "Photos", "the same name in two places is found");
  }

  // ---- thousands of random edits ----
  let seed = 20261230;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T,>(l: T[]): T => l[Math.floor(rnd() * l.length)];
  const sources = [...PRESETS, BLANK].map((p): [string, string] => [p.id, L.treeText(presetTree(p), p.name)]).concat(files);
  let edits = 0;
  let wrong = "";
  for (let run = 0; run < 260 && !wrong; run++) {
    const [name, text] = sources[run % sources.length];
    let doc = parseFh(text).doc!;
    const log: string[] = [];
    const memory = E.newMemory();
    for (let i = 0; i < 12 && !wrong; i++) {
      const t = L.toModel(doc);
      E.recall(t, memory);
      const all: string[][] = [];
      const walk = (l: L.Node[], p: string[]) => all.length < 2500 && L.spread(t, l).forEach((n) => (all.push([...p, n.id]), walk(L.kidsOf(t, n), [...p, n.id])));
      walk(t.root, []);
      const sel = pick(all);
      const node = L.nodesOn(t, sel).pop()!;
      const a = pick(t.root.filter(L.isArea));
      const fresh = `X${edits}`;
      const before = paths(t);
      const has = (x: L.Tree) => paths(x).includes(fresh);
      const same = (x: L.Tree) => paths(x) === before;
      let o: E.Outcome;
      let holds: (x: L.Tree) => boolean = () => true;
      let what: string;
      if (!a || rnd() < 0.5) {
        const [n, fn, h] = pick<[string, E.Edit, ((x: L.Tree) => boolean)?]>([
          ["rename", E.rename(node.id, node.file ? `${fresh}.txt` : fresh), has],
          ["inside", E.addInside()], ["below", E.addBelow], ["file", E.addInside(true)], ["indent", E.indent], ["outdent", E.outdent],
          ["up", E.shift(-1)], ["down", E.shift(1)], ["remove", E.remove, (x) => paths(x).length < before.length || !same(x)],
          ["different", E.separate(true), same], ["only this", E.separate(false), same], ["twin", E.twin], ["discover", E.discover(sel[0]), same],
        ]);
        what = `${n} ${L.nodesOn(t, sel).map((x) => x.name).join("/")}`;
        o = E.edit(t, sel, fn);
        holds = h ?? holds;
      } else {
        const m = L.read(t, a);
        const layer = pick(a.layers!);
        const f = a.fill ? pick(L.fillers(m, a).filter((n) => !n.own)) : null;
        const options: [string, E.LayerEdit, ((x: L.Tree) => boolean)?][] = [["add layer", E.addLayer, same]];
        if (!a.fill || f) options.push(["add thing", E.addThing(f?.id ?? null, fresh), has]);
        if (layer) {
          const under = layer.by ? pick(m.items[layer.by].filter((n) => !n.own)) : null;
          options.push(["name layer", E.renameLayer(layer.id, pick(["Teams", "People", ""])), (x) => layer.ask || same(x)], ["layer up", E.moveLayer(layer.id, -1)], ["layer down", E.moveLayer(layer.id, 1)], ["remove layer", E.removeLayer(layer.id)]);
          options.push(["number", E.toggleNumbers(layer.id)], ["later", E.toggleAsk(layer.id)], ["split", E.toggleSplit(layer.id)], ["fill", E.setFill(layer.ask ? null : layer.id)]);
          if (!layer.ask && (!layer.by || under)) options.push(["add item", E.addItem(layer.id, fresh, under?.id), has]);
          if (!layer.ask && !layer.by && m.items[layer.id].length) options.push(["remove item", E.removeItem(layer.id, pick(m.items[layer.id]).id)]);
        }
        const [n, fn, h] = pick(options);
        what = `${n} ${a.name}: ${a.layers!.map((x) => x.name).join(", ")}`;
        o = E.editLayers(t, sel, a.id, fn);
        holds = h ?? holds;
      }
      edits++;
      if (o.refused !== undefined) {
        if (/any more/.test(o.refused)) wrong = "a folder on the screen was not found";
        else if (!same(t)) wrong = "a refused change changed something";
      } else {
        E.remember(t, memory);
        const next = L.toDoc(t, doc);
        const { doc: read, issues } = parseFh(serializeFh(next));
        const back = L.toModel(read!);
        if (!holds(t)) wrong = "it did not do what it says";
        else if (issues.length) wrong = `the file has a problem: ${issues[0].message}`;
        else if (paths(back) !== paths(t)) wrong = "the file has other folders than the screen";
        else if (shape(back) !== shape(t)) wrong = "the layers changed when read back";
        doc = reconcileIds(read!, next);
      }
      log.push(what);
      if (wrong) wrong = `${wrong} (${name}: ${log.join(" > ")})`;
    }
  }
  check(!wrong, `${edits.toLocaleString("en-US")} random edits: the file always matches the screen${wrong ? `. ${wrong}` : ""}`);
}
