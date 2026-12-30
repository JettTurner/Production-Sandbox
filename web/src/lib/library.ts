import type { FsNode } from "./types";
import { countNodes, resolveDoc } from "./resolver";
import { parseFh } from "./parser";
import { planTree } from "./validate";

/**
 * Every structure someone has worked on, for "Or open one you've made" on the
 * start screen. Kept in IndexedDB on this computer, next to the .fh files
 * people save themselves: with a file handle, a structure opens from its file.
 *
 * Like lib/session.ts this is best-effort. `keepStructure` says whether it
 * worked, so the app knows if leaving a structure would lose anything.
 */
export interface Kept {
  id: string;
  name: string;
  source: string;
  fileName: string | null;
  handle: FileSystemFileHandle | null;
  /** Changed since it was last saved to a file (or never saved to one). */
  unsaved: boolean;
  folders: number;
  at: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("fh-library", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("structures", { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction("structures", mode);
      const req = fn(t.objectStore("structures"));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export async function listKept(): Promise<Kept[]> {
  try {
    return (await run<Kept[]>("readonly", (s) => s.getAll())).sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

export async function keepStructure(k: Omit<Kept, "at" | "folders">): Promise<boolean> {
  const entry: Kept = { ...k, folders: folderCount(k.source), at: Date.now() };
  try {
    await run("readwrite", (s) => s.put(entry));
    return true;
  } catch {
    try {
      // Some browsers can't store file handles. The text matters more.
      await run("readwrite", (s) => s.put({ ...entry, handle: null }));
      return true;
    } catch {
      return false;
    }
  }
}

export async function forgetStructure(id: string): Promise<void> {
  try {
    await run("readwrite", (s) => s.delete(id));
  } catch {
    /* ignore */
  }
}

export function folderCount(source: string): number {
  const { doc } = parseFh(source);
  const tree: FsNode[] = doc ? planTree(resolveDoc(doc).tree).tree : [];
  return countNodes(tree).folders;
}

/** The kept structure that was opened from this file, if there is one. */
export async function findByHandle(list: Kept[], handle: FileSystemFileHandle): Promise<Kept | null> {
  for (const k of list) {
    try {
      if (k.handle && (await k.handle.isSameEntry?.(handle))) return k;
    } catch {
      /* a handle that no longer works can't be the same file */
    }
  }
  return null;
}

/** "Today", "Yesterday", "12 Nov". */
export function when(at: number, now = new Date()): string {
  const d = new Date(at);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}
