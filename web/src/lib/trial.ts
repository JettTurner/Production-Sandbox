import { findBlanks } from "./blanks";
import { asks, bare, cap, count, insideOf, isYear, kidsOf, nodesOn, one, read, sharers, spread, times } from "./layers";
import type { Layer, Node, Tree } from "./layers";
import { wordsOf } from "./presets";
import type { Words } from "./presets";

/**
 * Try it: things that happen in the life of one job, asked with the person's
 * own words, and what their answers say about the folders.
 *
 * The app never invents a right answer. It can tell when a structure works
 * against the person (nothing keeps two rounds apart, a change would hit
 * everyone, they turned back on the way); otherwise it takes their word.
 */

export type Kind = "file" | "next" | "changes" | "latest" | "look" | "different" | "over";
export interface Moment {
  id: string;
  kind: Kind;
  title: string;
  ask: string;
  detail: string;
  /** What gets put in the folder, shown there afterwards. */
  file?: string;
  yes: string;
  no: string;
  /** For "next": who picks it up. */
  who?: string;
}
export interface Answer {
  at: string[];
  yes: boolean;
  bad: boolean;
  text: string;
}

/** What Try it needs to know: which part is the work, who it is for, and which steps it goes through. */
export interface Job {
  words: Words;
  who: Layer | null;
  items: string[];
  ordered: boolean;
  stepName: string;
  steps: { name: string; things: string[] }[];
}

/** How a folder is called while trying things out: names filled in later get an example. */
export const sample = (name: string): string => (asks(name) ? "Spring-Campaign" : name || "No name yet");

export function jobOf(t: Tree): Job {
  const words = wordsOf(t.kind);
  const a = t.root.filter((n) => n.layers).sort((x, y) => y.layers!.length - x.layers!.length)[0];
  if (!a?.layers?.length) return { words, who: null, steps: [], items: [], ordered: false, stepName: "folder" };
  const m = read(t, a);
  const live = a.layers.filter((L) => m.items[L.id].length);
  const several = (L: Layer) => m.items[L.id].length > 1;
  const S = live.find((L) => L.id === a.fill && several(L)) ?? live.find((L) => L.num && several(L));
  const W = live.find((L) => L !== S && !L.ask && L.name && !isYear(m.items[L.id][0])) ?? live.find((L) => L.ask) ?? null;
  return {
    words,
    who: W,
    items: W ? m.items[W.id].map((n) => n.name) : [],
    ordered: !!S?.num,
    stepName: S ? one(S.name) : "folder",
    steps: S ? m.items[S.id].map((n) => ({ name: bare(n.name), things: spread(t, m.things[n.id] ?? []).map((k) => k.name) })) : [],
  };
}

export function moments(job: Job, own: Moment[] = []): Moment[] {
  const word = job.words.job ?? "job";
  const w = { paper: "signed contract", paperCap: "Signed contract", piece: "poster", cap: "Poster", startTitle: `The ${word} starts`, ...job.words };
  const b = job.steps[job.steps.length - 1];
  const a = job.steps[job.steps.length - 2];
  const who = job.who?.name ? one(job.who.name) : null;
  const first = job.items[1] ?? job.items[0];
  const people = /department|team|crew|person|people/.test(job.stepName);
  const recent = a?.things.filter((x) => !/^old/i.test(x)) ?? [];
  const piece = recent.length ? recent[recent.length - 1].toLowerCase().replace(/[-_]+/g, " ").trim() : "work";
  const client = !!who && /client|customer/.test(who);
  const out: Moment[] = [
    { id: "start", kind: "file", title: w.startTitle, ask: "Where does this file go?", detail: `The ${w.paper} just came in.`, file: w.paperCap, yes: "Put it in", no: "There’s no place for it" },
  ];
  if (a && b && job.ordered)
    out.push(
      people
        ? { id: "next", kind: "next", title: `${b.name} takes over`, ask: "Who gets it next?", detail: `${a.name} is done and ${b.name} needs the ${piece}. Where do they pick it up?`, yes: "They’d look in", no: "They wouldn’t know", who: b.name }
        : { id: "next", kind: "next", title: `${b.name} is next`, ask: "Where does it go next?", detail: `You’ve finished ${a.name} and it’s time for ${b.name}. Which folder do you go to?`, yes: "I’d go to", no: "I’m not sure", who: "someone new" },
    );
  if (!w.home)
    out.push(
      { id: "changes", kind: "changes", title: client ? `The ${who} asks for changes` : "Someone asks for changes", ask: `What happens when ${client ? `a ${who}` : "someone"} asks for changes?`, detail: `You made round 2 of the ${w.piece}. Where does it go, so round 1 stays safe?`, file: `${w.cap}, round 2`, yes: "Put it in", no: "There’s no place for it" },
      { id: "latest", kind: "latest", title: "Three versions exist", ask: "Which one is the latest?", detail: `Someone needs the approved ${w.piece}. Where is it?`, yes: "It’s in", no: "I can’t tell" },
    );
  out.push({ id: "look", kind: "look", title: "Someone new joins", ask: "Where would you look for it?", detail: `They’ve never seen these folders and need the ${w.paper}. Better still, hand this one to somebody.`, yes: "I’d look in", no: "I’d have to ask" });
  if (who && job.who && !job.who.ask && first)
    out.push({
      id: "different", kind: "different", title: "This one’s different", ask: `What if this ${who} is different?`,
      detail: job.steps.length > 1 ? `${first} skips ${job.steps[1].name} and needs an extra ${job.stepName}. Which folder do you change?` : `${first} needs a folder the others don’t. Which folder do you change?`,
      yes: "Change", no: "It would break",
    });
  if (!w.home && !w.noOver)
    out.push({ id: "over", kind: "over", title: `The ${word}${word === "job" ? " is over" : " is done"}`, ask: "What happens when it’s over?", detail: `The ${word} is finished. Which folder do you move to the archive?`, yes: "Move", no: "It’s too spread out" });
  return [...out, ...own];
}

export const ownMoment = (id: string, text: string): Moment => ({
  id, kind: "file", title: text, ask: "Where would this go?", detail: "Click through to the folder you’d use.", file: text, yes: "Put it in", no: "There’s no place for it",
});

const says = (re: RegExp, names: string[]): boolean => names.some((n) => re.test(n));
/** Names that keep one round of work apart from the next, and names that mark the good one. */
const ROUNDS = /round|version|change|revision|review|draft|feedback|previous|superseded|\bold\b|(^|[^a-z])[vr]\d/i;
const APPROVED = /final|approved|current|latest|deliver|master|release|publish/i;
const NO: Record<Kind, string> = {
  file: "It has no place yet.",
  changes: "Round 2 has no place yet.",
  next: "The handoff needs a clear spot.",
  latest: "Nothing marks the approved one.",
  look: "The names don’t lead there.",
  different: "They all have to be the same right now.",
  over: "There’s no single folder to move.",
};
const spaced = (names: string[]): string[] => names.map((n) => n.replace(/[_-]+/g, " "));
const filledIn = (n: Node): boolean => findBlanks([{ id: "", kind: "folder", name: n.name, children: [] }]).length > 0;

/** What an answer says about the folders. */
export function judge(t: Tree, title: string, m: Moment, at: string[], yes: boolean, backs: number, put: Answer | undefined): Answer {
  const on = nodesOn(t, at);
  const n = on[on.length - 1] as Node | undefined;
  const name = n ? sample(n.name) : title;
  const names = on.map((x) => x.name);
  const kids = n ? insideOf(t, n) : spread(t, t.root);
  const has = (x: Node): boolean => filledIn(x) || insideOf(t, x).some(has);
  let bad = false;
  let text = "It has a place.";
  if (!yes) return { at, yes, bad: true, text: NO[m.kind] };
  if (!n && (m.kind === "file" || m.kind === "next" || m.kind === "changes")) return { at, yes, bad: true, text: "At the top it’s loose, beside your main folders. Open the folder it belongs in." };
  if (m.kind === "changes") {
    bad = !says(ROUNDS, spaced([...names, ...kids.map((k) => k.name)]));
    text = bad ? `${name} has nothing to keep rounds apart, so round 2 lands on top of round 1.` : "Round 1 stays safe.";
  } else if (m.kind === "latest") {
    bad = !says(APPROVED, names);
    text = bad ? "Nothing in the names says this is the approved one." : "The name tells you.";
  } else if (m.kind === "look") {
    const placed = !!put?.yes;
    bad = !placed || put!.at.join() !== at.join();
    const where = placed ? nodesOn(t, put!.at).map((x) => sample(x.name)).join(" › ") || title : "";
    text = !placed ? "That file hasn’t been given a place yet." : bad ? `It’s really in ${where}.` : "That’s where you put it.";
  } else if (m.kind === "different") {
    const W = jobOf(t).who;
    const above = (x: Node): boolean => insideOf(t, x).some((k) => k.role === W?.id || above(k));
    const wide = !n || above(n);
    bad = wide || times(t, t.root, n.id) > 1 || (!!n.share && sharers(t, n.share) > 1);
    text = wide ? `That changes every ${one(W?.name ?? "")}, not just this one.` : bad ? "Others share these folders and would change too. Make this one separate first." : "Only this one changes.";
  } else if (m.kind === "over") {
    const spots = spread(t, t.root).filter(has).length;
    if (!spots) {
      bad = !n;
      text = bad ? "That moves everything." : "One move and it’s done.";
    } else if (n && filledIn(n)) {
      bad = spots > 1;
      text = bad ? `It’s under ${spots} top folders, so that’s ${spots} moves.` : "One move and all of it goes.";
    } else {
      bad = true;
      text = !n || has(n) ? "That moves more than this one." : "That’s only part of it.";
    }
  } else if (m.kind === "next") text = `If ${m.who} would guess that too, it works.`;
  if (!bad && backs) {
    bad = true;
    text = `You turned back ${backs} ${backs > 1 ? "times" : "time"} before you found it.`;
  }
  return { at, yes, bad, text };
}

/** The same name in two places, which leaves people guessing. The most confusing one first. */
export function twoPlaces(t: Tree): { name: string; first: string[]; second: string[] } | null {
  const seen = new Map<string, Map<string, string[]>>();
  let found: { name: string; first: string[]; second: string[] } | null = null;
  const scan = (l: Node[], path: string[]): void =>
    spread(t, l).forEach((n) => {
      if (found) return;
      const p = [...path, n.id];
      const kids = kidsOf(t, n);
      const key = bare(n.name).toLowerCase().replace(/^_+/, "");
      // Repeats of one shared folder are the point of a structure, not a clash.
      if (!kids.length && !n.file && !filledIn(n)) {
        const id = `${n.id.split("~")[0]}`;
        const spots = seen.get(key) ?? new Map<string, string[]>();
        seen.set(key, spots);
        if (!spots.has(id)) {
          const parent = nodesOn(t, path).pop()?.name.toLowerCase();
          const [other] = spots.values();
          // The same folder made separate for one client sits in a parent of the same name.
          if (other && nodesOn(t, other.slice(0, -1)).pop()?.name.toLowerCase() !== parent) found = { name: n.name, first: other, second: p };
          spots.set(id, p);
        }
      }
      scan(kids, p);
    });
  scan(t.root, []);
  return found;
}

/** What it looks like with 50 of whoever the work is for. */
export function crowd(t: Tree, who: Layer | null): { at: string[]; now: number; total: number } | null {
  if (!who || who.ask) return null;
  let where: string[] | null = null;
  let now = 0;
  let extra = 0;
  const grow = (l: Node[], path: string[]): void => {
    const c = l.filter((n) => n.role === who.id);
    if (c.length) {
      if (!where) {
        where = path;
        now = c.length;
      }
      extra += Math.max(0, 50 - c.length) * (1 + count(t, kidsOf(t, c.find((k) => !k.own) ?? c[0])));
    }
    l.forEach((n) => n.role !== who.id && grow(insideOf(t, n), [...path, n.id]));
  };
  grow(spread(t, t.root), []);
  return where && now < 50 ? { at: where, now, total: count(t, t.root) + extra } : null;
}
export const crowdName = (who: Layer, i: number): string => `${cap(one(who.name)).replace(/\s+/g, "-")}-${i}`;
