import { useMemo, useRef, useState } from "react";
import type { Design } from "../hooks/useDesign";
import { useKeepFocus } from "../hooks/useKeepFocus";
import { insideOf, nodesOn, spread } from "../lib/layers";
import type { Node } from "../lib/layers";
import { crowd, crowdName, jobOf, judge, moments, ownMoment, sample, twoPlaces } from "../lib/trial";
import { newId } from "../lib/types";
import { FileIcon, FolderIcon } from "./icons";

const VIEW_KEY = "fh-try-view";
const storedView = (): "icons" | "list" => {
  try {
    return localStorage.getItem(VIEW_KEY) === "icons" ? "icons" : "list";
  } catch {
    return "list";
  }
};

interface TryViewProps {
  design: Design;
  /** Name of the structure: the top of the path. */
  title: string;
  /** Go to Design with this folder selected, and say why. */
  onFix: (path: string[], note: string | null) => void;
}

/** Try it: walk through the folders as if they were real, one everyday question at a time. */
export default function TryView({ design, title, onFix }: TryViewProps) {
  const { model: t, state, set } = design;
  // An answer about a folder that has since been removed no longer counts.
  const results = useMemo(() => Object.fromEntries(Object.entries(state.results).filter(([, x]) => nodesOn(t, x.at).length === x.at.length)), [state.results, t]);
  const root = useRef<HTMLElement>(null);
  const browser = useRef<HTMLElement>(null);
  useKeepFocus(root, [".moment-open .btn2", ".answer .btn2"]);
  const [view, setViewState] = useState(storedView);
  const [ownText, setOwnText] = useState("");
  const [crowded, setCrowded] = useState(false);
  // One of the made-up 50 that was opened: where, and what it is called.
  const [fake, setFake] = useState<{ key: string; name: string } | null>(null);
  const job = useMemo(() => jobOf(t), [t]);
  const all = useMemo(() => moments(job, state.own), [job, state.own]);
  const clash = useMemo(() => twoPlaces(t), [t]);
  const fifty = useMemo(() => crowd(t, job.who), [t, job.who]);
  const setView = (v: "icons" | "list") => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* not remembered, still works */
    }
  };

  const on = nodesOn(t, state.cwd);
  const cwd = on.map((n) => n.id);
  const key = cwd.join("/");
  const now = all.find((m) => m.id === state.active) ?? all[0];
  const got = results[now.id];
  const spot = all.indexOf(now);
  const next = all.slice(spot + 1).find((m) => !results[m.id]) ?? all.find((m) => !results[m.id] && m !== now);
  const called = (i: number) => (fake && cwd.slice(0, i + 1).join("/") === fake.key ? fake.name : sample(on[i].name));
  const name = on.length ? called(on.length - 1) : title;
  const here = on.length ? insideOf(t, on[on.length - 1]) : spread(t, t.root);
  const head = job.words.head ?? `One ${job.words.job ?? "job"}, start to finish`;

  /** Going back up before answering means the last folder misled someone. */
  const walk = (path: string[]) => {
    if (fake && !path.join("/").startsWith(fake.key)) setFake(null);
    set((x) => {
      const misled = path.length < cwd.length && !results[now.id] && now.kind !== "different" && now.kind !== "over";
      if (!misled) return { cwd: path };
      return { cwd: path, backs: x.backs + 1, stuck: { ...x.stuck, [cwd[path.length]]: `You turned back here during “${now.title}”. Maybe the name is unclear, or a folder is missing.` } };
    });
  };
  const start = (id: string) => {
    setCrowded(false);
    setFake(null);
    set({ active: id, backs: 0, cwd: results[id] ? nodesOn(t, results[id].at).map((n) => n.id) : [] });
  };
  const again = (id: string) => {
    setFake(null);
    set((x) => ({ results: Object.fromEntries(Object.entries(x.results).filter(([k]) => k !== id)), active: id, backs: 0, cwd: [] }));
  };
  const answer = (yes: boolean) => set((x) => ({ results: { ...x.results, [now.id]: judge(t, title, now, cwd, yes, x.backs, x.results.start) } }));
  const addOwn = () => {
    const v = ownText.trim();
    if (!v) return;
    const id = newId();
    set((x) => ({ own: [...x.own, ownMoment(id, v)], active: id, backs: 0, cwd: [] }));
    setOwnText("");
  };

  const inside = (n: Node) => {
    if (n.file) return "";
    const k = insideOf(t, n).length;
    return k ? `${k} ${k > 1 ? "items" : "item"}` : "Empty";
  };
  interface Item {
    key: string;
    name: string;
    file: boolean;
    inside: string;
    open?: () => void;
  }
  const items: Item[] = here.map((n) => ({
    key: n.id,
    name: sample(n.name),
    file: !!n.file,
    inside: inside(n),
    open: n.file ? undefined : () => walk([...cwd, n.id]),
  }));
  const group = job.who ? here.filter((n) => n.role === job.who!.id) : [];
  if (crowded && group.length && job.who) {
    const like = group.find((n) => !n.own) ?? group[0];
    const made = Array.from({ length: Math.max(0, 50 - group.length) }, (_, i): Item => {
      const label = crowdName(job.who!, group.length + i + 1);
      const path = [...cwd, like.id];
      return {
        key: `crowd ${i}`,
        name: label,
        file: false,
        inside: inside(like),
        open: () => {
          walk(path);
          setFake({ key: path.join("/"), name: label });
        },
      };
    });
    items.splice(here.indexOf(group[group.length - 1]) + 1, 0, ...made);
  }
  all.forEach((m) => {
    const x = results[m.id];
    if (m.file && x?.yes && x.at.join("/") === key) items.push({ key: `filed ${m.id}`, name: m.file, file: true, inside: "" });
  });
  const parentName = (path: string[]) => {
    const q = nodesOn(t, path.slice(0, -1));
    return q.length ? sample(q[q.length - 1].name) : title;
  };

  // Beside the questions, or on a narrow screen under the open folder.
  const verdict = got && (
    <>
      <p role="status" className={`note ${got.bad ? "bad" : "good"}`}>{got.text}</p>
      <div className="button-row">
        {got.bad && <button type="button" className="btn2 primary" onClick={() => onFix(got.at, `“${now.title}”: ${got.text}`)}>Fix it in Design</button>}
        {next && <button type="button" className="btn2" onClick={() => start(next.id)}>What’s next?</button>}
        <button type="button" className="btn2" onClick={() => again(now.id)}>Try again</button>
      </div>
    </>
  );

  return (
    <main ref={root} className="page try">
      <aside className="try-side" aria-label={head}>
        <h1>{head}</h1>
        <div className="moments">
          {all.map((m) => {
            const x = results[m.id];
            const status = x ? (x.bad ? "bad" : "good") : "";
            if (m !== now)
              return (
                <button type="button" className="moment" key={m.id} onClick={() => start(m.id)}>
                  <span className={`dot2 ${status}`} aria-hidden="true" />
                  <b>{m.title}</b>
                  {x && <small className={status}>{x.bad ? "needs a look" : "works"}</small>}
                </button>
              );
            return (
              <div className="moment-open" key={m.id}>
                <span>{m.title}</span>
                <h2>{m.ask}</h2>
                <p>{m.detail}</p>
                {verdict}
              </div>
            );
          })}
        </div>
        <input
          className="add-field tall"
          aria-label="Something that happens to you"
          placeholder="Something that happens to you, press Enter"
          value={ownText}
          onChange={(e) => setOwnText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addOwn()}
        />
        <div className="auto-checks">
          <h2>Checked for you</h2>
          {clash ? (
            <div className="auto-check">
              <span>
                <b>Could this go in two places?</b>
                <span>“{clash.name}” is in both {parentName(clash.first)} and {parentName(clash.second)}.</span>
              </span>
              <button type="button" className="btn2" onClick={() => onFix(clash.second, `“${clash.name}” is also in ${parentName(clash.first)}. A different name here would make it clear which is which.`)}>Rename one</button>
            </div>
          ) : (
            <div className="auto-check">
              <span>
                <b>Could this go in two places?</b>
                <span>No. Every folder you’d put things in has a name of its own.</span>
              </span>
            </div>
          )}
          {fifty && job.who && (
            <div className="auto-check">
              <span>
                <b>What about 50 {job.who.name.toLowerCase()}?</b>
                <span>{fifty.total.toLocaleString()} folders, and a list of 50 to scroll.</span>
              </span>
              <button
                type="button"
                className="btn2"
                onClick={() => {
                  setCrowded(!crowded);
                  setFake(null);
                  set({ cwd: fifty.at });
                  browser.current?.scrollIntoView({ block: "nearest" });
                }}
              >
                {crowded ? `Show just ${fifty.now}` : "Show me"}
              </button>
            </div>
          )}
        </div>
      </aside>

      <section ref={browser} className="browser panel" aria-label="Open folder">
        <div className="browser-bar">
          <button type="button" className="btn2" disabled={!cwd.length} onClick={() => walk(cwd.slice(0, -1))}>Back</button>
          <nav aria-label="Where you are">
            <button type="button" className={cwd.length ? "" : "now"} onClick={() => walk([])}>{title}</button>
            {on.map((n, i) => (
              <span key={n.id}>
                <span aria-hidden="true">›</span>
                <button type="button" className={i === on.length - 1 ? "now" : ""} onClick={() => walk(cwd.slice(0, i + 1))}>{called(i)}</button>
              </span>
            ))}
          </nav>
          <div className="switch2" role="group" aria-label="View">
            <button type="button" aria-pressed={view === "icons"} onClick={() => setView("icons")}>Icons</button>
            <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
          </div>
          <button type="button" className="btn2" onClick={() => onFix(cwd, null)}>Change this in Design</button>
        </div>
        <div className={`files ${view}`}>
          {view === "list" && (
            <div className="files-head" aria-hidden="true">
              <span>Name</span>
              <span>Type</span>
              <span>Inside</span>
            </div>
          )}
          {items.map((x) => {
            const body = (
              <>
                <span className={x.file ? "file-icon" : "folder-icon"}>{x.file ? <FileIcon size={view === "list" ? 20 : 54} /> : <FolderIcon size={view === "list" ? 20 : 64} />}</span>
                <b>{x.name}</b>
                {view === "list" && <span className="cell">{x.file ? "File" : "Folder"}</span>}
                {view === "list" && <span className="cell">{x.inside}</span>}
              </>
            );
            return x.open ? (
              <button type="button" className="file-item" key={x.key} onClick={x.open}>{body}</button>
            ) : (
              <div className="file-item" key={x.key}>{body}</div>
            );
          })}
          {!items.length && <p className="files-empty">Nothing in here yet.</p>}
        </div>
        {got ? (
          <div className="answer said">{verdict}</div>
        ) : (
          <div className="answer">
            <div className="beside">
              <b>{now.ask}</b>
              <span>{now.detail}</span>
            </div>
            <button type="button" className="btn2 primary tall" onClick={() => answer(true)}>{now.yes} {on.length ? name : "the top level"}</button>
            <button type="button" className="btn2 tall" onClick={() => answer(false)}>{now.no}</button>
          </div>
        )}
      </section>
    </main>
  );
}
