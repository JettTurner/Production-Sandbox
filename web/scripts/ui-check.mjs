/**
 * Browser checks for Folder Hierarchy Studio. Run with: npm run test:ui
 *
 * Builds are served by Vite's preview server and driven in a real browser that
 * is already installed (Edge on Windows, Chrome elsewhere); nothing is
 * downloaded. Set FH_BROWSER=chrome|msedge to choose, FH_HEADED=1 to watch.
 *
 * File pickers cannot be automated, so an in-memory folder stands in for the
 * real one (see FAKE_FS). Everything else is the real app.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { preview } from "vite";
import { chromium } from "playwright-core";

const PORT = 4199;
const URL = `http://localhost:${PORT}/`;
const channel = process.env.FH_BROWSER ?? (process.platform === "win32" ? "msedge" : "chrome");

let failures = 0;
function check(cond, label) {
  if (cond) console.log(`  ok   ${label}`);
  else {
    failures++;
    console.log(`  FAIL ${label}`);
  }
}

// An in-memory stand-in for showDirectoryPicker (create + import).
const FAKE_FS = `(() => {
  class MemDir {
    constructor(name) { this.kind = "directory"; this.name = name; this.dirs = new Map(); this.files = new Map(); }
    async getDirectoryHandle(n, o) {
      if (this.files.has(n)) throw Object.assign(new Error("mismatch"), { name: "TypeMismatchError" });
      let d = this.dirs.get(n);
      if (!d) { if (!(o && o.create)) throw Object.assign(new Error("nf"), { name: "NotFoundError" }); d = new MemDir(n); this.dirs.set(n, d); }
      return d;
    }
    async getFileHandle(n, o) {
      if (this.dirs.has(n)) throw Object.assign(new Error("mismatch"), { name: "TypeMismatchError" });
      if (!this.files.has(n)) { if (!(o && o.create)) throw Object.assign(new Error("nf"), { name: "NotFoundError" }); this.files.set(n, ""); }
      return { kind: "file", name: n };
    }
    async *entries() { for (const [n, d] of this.dirs) yield [n, d]; for (const n of this.files.keys()) yield [n, { kind: "file", name: n }]; }
    count() { let n = 0; for (const d of this.dirs.values()) n += 1 + d.count(); return n; }
    names() { return [...this.dirs.keys()]; }
  }
  const dest = new MemDir("Design");
  const existing = new MemDir("OldStudio");
  (async () => {
    const a = await existing.getDirectoryHandle("Clients", { create: true });
    await a.getDirectoryHandle("Acme", { create: true });
    await existing.getDirectoryHandle("Admin", { create: true });
    await existing.getDirectoryHandle(".git", { create: true });
  })();
  window.__dest = dest;
  window.showDirectoryPicker = async (o) => (o && o.id === "fh-import" ? existing : dest);
})();`;

const server = await preview({ preview: { port: PORT, strictPort: true, open: false }, logLevel: "silent" });
const browser = await chromium.launch({ channel, headless: !process.env.FH_HEADED });
const pageErrors = [];

async function open(opts = {}) {
  const context = await browser.newContext({ viewport: { width: opts.width ?? 1440, height: opts.height ?? 900 } });
  await context.addInitScript(FAKE_FS);
  const page = await context.newPage();
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  page.on("dialog", (d) => d.accept());
  await page.goto(URL);
  await page.waitForTimeout(800);
  return page;
}
const menu = async (page, label) => {
  await page.click('[aria-label="More actions"]');
  await page.click(`.more-item:has-text("${label}")`);
  await page.waitForTimeout(500);
};
// Files and examples open in Design; most checks below are about the Blocks editor.
const sample = async (page, label) => {
  await menu(page, label);
  await menu(page, "Blocks editor");
};
// The big real-world structures the checks lean on are test fixtures, not
// bundled examples; they are opened the way a user opens a file.
const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const fixture = async (page, file) => {
  await page.setInputFiles('input[type="file"][accept*=".fh"]', join(fixturesDir, file));
  await page.waitForTimeout(500);
  await menu(page, "Blocks editor");
};
const view = async (page, name) => {
  await page.click(`.segmented button:has-text("${name}")`);
  await page.waitForTimeout(200);
};
const sourceText = async (page) => {
  await page.click(".source-toggle");
  await page.waitForTimeout(150);
  const text = await page.innerText(".code-editable");
  await page.click(".source-toggle");
  return text;
};
const card = (name) => `.card:has(> .card-head .card-title:text-is("${name}"))`;
const drag = async (page, from, to, fx = 0.5, fy = 0.5) => {
  const s = await page.locator(from).first().boundingBox();
  const t = await page.locator(to).first().boundingBox();
  await page.mouse.move(s.x + 12, s.y + 12);
  await page.mouse.down();
  await page.mouse.move(s.x + 30, s.y + 30, { steps: 4 });
  await page.mouse.move(t.x + t.width * fx, t.y + t.height * fy, { steps: 12 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(300);
};

try {
  console.log(`\n== ui checks (${channel}) ==`);
  const page = await open();

  // ---- loading and the three views ----
  await fixture(page, "vizlab.fh");
  check((await page.innerText(".stats div:nth-child(1) dd")) === "974", "the VizLab fixture resolves to 974 folders");
  check((await page.innerText(".statusbar .status")).includes("No problems"), "no problems reported");
  await view(page, "Blocks");
  check((await page.locator(".board > .card:not(.add-card)").count()) === 8, "Blocks: starts inside the single top folder (8 cards)");
  check((await page.locator(`${card("07_Admin")} .subcard`).count()) === 1, "Blocks: a folder with contents nests as a box inside its card");
  check((await page.locator(`${card("04_Library")} .brick`).count()) === 1, "Blocks: only real blocks are drawn as bricks");
  await view(page, "Columns");
  for (const n of ["VIZLAB", "01_VL", "_2025", "TESTPROJECTSVL25"]) await page.click(`.col-row:has-text("${n}") .name`);
  check((await page.locator(".column").count()) === 5 && (await page.locator(".column.in-block").count()) === 1, "Columns: selecting opens the next level; a block's contents are boxed");
  await view(page, "List");
  check((await page.locator(".editor .tree-row").count()) === 45, "List: the whole section as one list (45 rows)");

  // ---- editing keeps comments, dotted folders stay folders ----
  await page.click('.tree-row:has-text("_Plugins") .name');
  await page.keyboard.press("F2");
  await page.keyboard.type("v1.2");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  let text = await sourceText(page);
  check(text.includes("v1.2/"), "renaming a folder to a dotted name keeps it a folder (v1.2/)");
  check(text.includes("#--- Asset Library ---"), "comments survive an edit made in a view");
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(200);
  check((await page.locator('.tree-row:has-text("_Plugins")').count()) === 1, "undo restores the name");

  // ---- validation blocks unsafe output ----
  await page.click('.tree-row:has-text("_Programs") .name');
  await page.keyboard.press("F2");
  await page.keyboard.type("a:b");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  check((await page.locator(".output .check.error").count()) === 1 && (await page.isDisabled(".output-actions .btn.primary")), "an illegal name is flagged and Create is disabled");
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(200);

  // ---- Blocks: drag a block in, rearrange, keyboard ----
  await view(page, "Blocks");
  await drag(page, '.side-item:has-text("HDRI_LIB")', card("05_Tools"));
  check((await page.locator(`${card("05_Tools")} .brick`).count()) === 1, "Blocks: a block dragged from the sidebar lands in the card");
  await drag(page, `${card("05_Tools")} .card-item:has-text("_Plugins")`, card("06_Templates"), 0.5, 0.15);
  check((await page.locator(`${card("06_Templates")} .card-item:has-text("_Plugins")`).count()) === 1, "Blocks: dragging a folder onto another card moves it inside");
  await page.focus(`${card("06_Templates")} > .card-head .card-title`);
  await page.keyboard.press("Alt+ArrowLeft");
  await page.waitForTimeout(200);
  const order = (await page.locator(".board > .card > .card-head .card-title").allInnerTexts()).map((t) => t.trim());
  check(order.indexOf("06_Templates") < order.indexOf("05_Tools"), "Blocks: Alt+arrow reorders cards");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  check((await page.innerText(".crumbs")).includes("06_Templates"), "Blocks: Enter goes into a folder");
  await page.keyboard.press("Backspace");
  await page.waitForTimeout(200);
  check(!(await page.innerText(".crumbs")).includes("06_Templates"), "Blocks: Backspace goes back up");

  // ---- a path back out of a block ----
  await page.dblclick(`${card("04_Library")} .brick`);
  await page.waitForTimeout(300);
  check((await page.innerText(".editor-title")).trim() === "MAINLIBRARY" && (await page.locator(".crumb-origin").count()) === 1, "opening a block shows where you came from");
  await page.click(".crumb-origin button");
  await page.waitForTimeout(300);
  check((await page.innerText(".editor-title")).trim() === "Root", "the path leads back out of the block");

  // ---- Find ----
  await page.keyboard.press("Control+f");
  await page.keyboard.type("receipts");
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  check((await page.evaluate(() => document.activeElement?.textContent ?? "")).includes("_Receipts"), "Find jumps to the match");

  // ---- the session survives a reload ----
  await page.waitForTimeout(600);
  await page.reload();
  await page.waitForTimeout(900);
  check((await page.inputValue(".doc-name")) === "PBK Vizlab Structure" && (await page.innerText(".file-name")).includes("changed"), "reload restores the document, still marked changed");
  check((await page.innerText(".segmented button.active")).trim() === "Blocks", "reload remembers the view");

  // ---- tidy-up ----
  await fixture(page, "office-directory.fh");
  check((await page.innerText(".side-hint.tidy")).includes("3 blocks"), "unused blocks are pointed out");
  await page.click(".side-hint.tidy .link-btn");
  await page.waitForTimeout(300);
  check((await page.innerText(".sidebar")).toUpperCase().includes("BLOCKS · 3"), "unused blocks can be removed in one click");

  // ---- examples ----
  await sample(page, "Book series");
  check((await page.inputValue(".doc-name")) === "Book Series" && (await page.innerText(".statusbar .status")).includes("No problems"), "an example opens from the menu with no problems");

  // ---- starter blocks ----
  check((await page.locator(".starter").count()) === 5, "the sidebar shows the first starter blocks");
  await page.click('.side-hint .link-btn:has-text("Show all")');
  check((await page.locator(".starter").count()) >= 10, "Show all lists every starter block");
  await page.click('.starter:has-text("Months") .btn');
  await page.waitForTimeout(300);
  check((await page.locator('.side-item:has-text("MONTHS")').count()) === 1, "a starter block is added as a block");

  // ---- fill-in names; create one block with a dry run ----
  await sample(page, "Client work");
  await page.click('.side-item:has-text("PROJECT")');
  await page.click('.editor-head button:has-text("Create one")');
  await page.fill("#wrap-name", "{yymmdd}_{Client}_{Project}");
  await page.waitForTimeout(300);
  check((await page.locator(".blank-row").count()) === 2 && (await page.isDisabled(".dialog-foot .btn.primary")), "Create one: blanks must be filled in first");
  await page.fill('.blank-row input[aria-label="Client"]', "Acme");
  await page.fill('.blank-row input[aria-label="Project"]', "Tower");
  await page.click('button:has-text("Choose")');
  await page.waitForTimeout(900);
  check((await page.innerText(".plan-stats .accent b")) === "5", "dry run: 5 new folders, nothing written yet");
  check((await page.evaluate(() => window.__dest.count())) === 0, "the dry run created nothing");
  await page.click(".dialog-foot .btn.primary");
  await page.waitForTimeout(700);
  const made = await page.evaluate(() => window.__dest.names());
  check(made.length === 1 && /^\d{6}_Acme_Tower$/.test(made[0]), `created with the names filled in (${made[0]})`);
  check((await page.innerText(".dialog-status")).startsWith("Done"), "create reports what it did");
  await page.click('.dialog-foot button:has-text("Close")');

  // ---- import an existing folder ----
  await page.click('[aria-label="More actions"]');
  await page.click('.more-item:has-text("Copy a folder you have")');
  await page.waitForTimeout(600);
  await menu(page, "Blocks editor");
  check((await page.inputValue(".doc-name")) === "OldStudio" && (await page.innerText(".stats div:nth-child(1) dd")) === "4", "import reads a folder's layout (hidden folders skipped)");

  // ---- theme and what's new ----
  const themed = () => page.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor].join(" "));
  check((await themed()) === "light rgb(238, 242, 246)", "the app starts in the light theme");
  await menu(page, "Dark theme");
  check((await themed()).startsWith("dark rgb(") && !(await themed()).includes("238"), "the dark theme repaints the app");
  await menu(page, "Light theme");
  await page.click('[aria-label="More actions"]');
  await page.click('.more-item:has-text("What’s new")');
  check((await page.locator(".whatsnew section").count()) >= 1, "What's new shows the changelog");
  await page.keyboard.press("Escape");

  // ---- several things at once ----
  {
    const multi = await open();
    await fixture(multi, "vizlab.fh");
    const row = (n) => `.editor .tree-row:has(.name:text-is("${n}"))`;
    const undo = async () => { await multi.keyboard.press("Control+z"); await multi.waitForTimeout(200); };
    await view(multi, "List");
    await multi.click(`${row("_AI")} .name`);
    await multi.click(`${row("_Twinmotion")} .name`, { modifiers: ["Shift"] });
    check((await multi.locator(".editor .tree-row.selected, .editor .tree-row.also-selected").count()) === 3, "List: Shift-click selects a range");
    await multi.keyboard.press("Delete");
    await multi.waitForTimeout(200);
    let src = await sourceText(multi);
    check(!/^\s*(_AI|_Blender|_Twinmotion)$/m.test(src) && /^\s*_D5$/m.test(src), "List: Del deletes everything selected");
    await undo();
    await multi.click(`${row("_AI")} .name`);
    await multi.click(`${row("_D5")} .name`, { modifiers: ["Control"] });
    check((await multi.locator(".editor .tree-row.selected, .editor .tree-row.also-selected").count()) === 2, "List: Ctrl-click adds to the selection");
    await drag(multi, `${row("_D5")} .drag`, row("_Programs"));
    src = await sourceText(multi);
    check(/_Programs\n\s+_AI\n\s+_D5\n/.test(src), "List: dragging one of the selection moves all of it, in order");
    await undo();
    await multi.click(`${row("_AI")} .name`);
    await multi.keyboard.press("Shift+ArrowDown");
    await multi.keyboard.press("Shift+ArrowDown");
    check((await multi.locator(".editor .tree-row.selected, .editor .tree-row.also-selected").count()) === 3, "List: Shift+arrows extend the selection");
    await multi.keyboard.press("Escape");
    check((await multi.locator(".editor .tree-row.also-selected").count()) === 0, "List: Esc goes back to one");

    await view(multi, "Columns");
    const crow = (n) => `.col-row:has(.name:text-is("${n}"))`;
    await multi.click(`${crow("VIZLAB")} .name`);
    await multi.click(`${crow("06_Templates")} .name`);
    await multi.click(`${crow("_AI")} .name`);
    await multi.click(`${crow("_Twinmotion")} .name`, { modifiers: ["Shift"] });
    await multi.click(`${crow("_Blender")} .name`, { modifiers: ["Control"] });
    check((await multi.locator(".col-row.also-selected").count()) === 1 && (await multi.locator(".column").count()) >= 3, "Columns: Shift-click a range, Ctrl-click takes one out");
    await drag(multi, crow("_AI"), crow("05_Tools"));
    src = await sourceText(multi);
    check(/_Plugins\n\s+_AI\n\s+_Twinmotion\n/.test(src) && /06_Templates\n\s+_Blender\n/.test(src), "Columns: the selection is dragged into a folder together");
    await undo();

    await view(multi, "Blocks");
    const item = (n) => `.card-item:has(.name-btn:text-is("${n}"))`;
    await multi.click(item("_AI"), { modifiers: ["Control"], position: { x: 6, y: 6 } });
    await multi.click(`${item("_D5")} .name-btn`, { modifiers: ["Control"] });
    check((await multi.locator(".is-selected").count()) === 2 && (await multi.locator(".board > .card:not(.add-card)").count()) === 8, "Blocks: Ctrl-click selects instead of going into the folder");
    await drag(multi, item("_D5"), `${card("05_Tools")} > .card-head`);
    src = await sourceText(multi);
    check(/_Plugins\n\s+_AI\n\s+_D5\n/.test(src), "Blocks: the selection is dragged into another card together");
    await undo();
    await multi.click(`${item("_AI")} .name-btn`, { modifiers: ["Control"] });
    await multi.click(`${item("_Sketchup")} .name-btn`, { modifiers: ["Shift"] });
    check((await multi.locator(".is-selected").count()) === 5, "Blocks: Shift-click selects a range");
    await multi.keyboard.press("Delete");
    await multi.waitForTimeout(200);
    src = await sourceText(multi);
    check(/06_Templates\n\s+07_Admin/.test(src), "Blocks: Del deletes everything selected");
    await multi.context().close();
  }

  // ---- start screen ----
  {
    const p = await open();
    const press = (name, exact = true) => p.getByRole("button", { name, exact }).first().click();
    const wait = (ms = 200) => p.waitForTimeout(ms);
    const makes = async () => (await p.innerText(".header .make")).replace(/\D/g, "");
    const row = (name) => p.locator(".row-name", { hasText: name }).first();
    check((await p.innerText("h1")) === "What are you organizing?" && (await p.locator(".preset").count()) === 8, "a first run starts on the start screen with 8 starting points");
    await p.getByLabel("Add a client").fill("Acme");
    await p.keyboard.press("Enter");
    const shown = (await p.innerText(".peek-head span")).replace(/\D/g, "");
    await press("Start designing");
    await wait(400);
    check((await makes()) === shown, `it opens with as many folders as the preview showed (${shown})`);

    // ---- Design: the layers ----
    const add = p.getByLabel("Add to Clients");
    await add.fill("Bolt");
    await p.keyboard.press("Enter");
    await wait();
    check((await makes()) === "194" && (await row("Bolt").count()) === 1, "Design: a client added to the layer is in the list with everything in it");
    await p.keyboard.press("Control+z");
    await wait();
    check((await makes()) === shown && (await p.locator(".row-name", { hasText: "01_Planning" }).count()) === 1, "Undo takes it back from the empty field, and the list stays open where it was");
    await p.keyboard.press("Control+y");
    await wait();
    check((await makes()) === "194", "Redo brings it back");
    await press("Bolt");
    await p.keyboard.press("Control+a");
    await p.keyboard.type("Acme");
    check((await p.innerText(".folders .note.info")).includes("already"), "a name that is taken is refused");
    await p.keyboard.press("Enter");
    await wait();
    check((await p.locator(".tag2", { hasText: "Bolt" }).count()) === 1 && (await p.locator(".tag2", { hasText: /^Acm$/ }).count()) === 0, "and the old name comes back");
    await p.getByLabel("Move Years up").click();
    await wait();
    check((await p.locator(".layers .where").allInnerTexts())[1] === "Inside every year", "moving a layer sorts everything again");
    await p.locator(".layers h1").click();
    await p.keyboard.press("Control+z");
    await wait();

    // ---- Edit by hand ----
    await press("Edit by hand");
    await row("02_Photo").click();
    await press("Change only this one");
    await wait();
    check((await p.innerText(".hand-says")).length > 0 && (await p.locator(".hand .note.warn").count()) === 0, "Edit by hand: Change only this one makes it separate");
    await row("Library").click();
    await wait();
    await p.keyboard.press("Enter");
    await wait();
    await p.keyboard.type("Brand");
    await p.keyboard.press("Tab");
    await wait();
    check((await p.locator(".row2.picked").evaluate((e) => e.style.getPropertyValue("--depth"))) === "1" && (await p.locator(".row-edit:focus").inputValue()) === "Brand", "typing: Enter adds a folder, Tab moves it inside, and the keyboard stays in the name");
    await press("Try it from here");
    await wait(300);

    // ---- Try it ----
    check((await p.innerText(".browser-bar nav .now")) === "Brand", "Try it opens on the folder that was being edited");
    await p.locator(".answer .primary").click();
    check((await p.innerText(".moment-open .note")).length > 0, "Try it: an answer gets a verdict");
    check((await p.locator(".file-item", { hasText: "Signed contract" }).count()) === 1, "and the file is in the folder");
    await press("What’s next?");
    await press("Icons");
    check((await p.locator(".files.icons").count()) === 1 && (await p.locator(".moment small").first().innerText()) === "works", "the next question opens, and folders can be shown as icons");

    // ---- everything is kept ----
    await press("Design");
    await press("Back to layers");
    await press("Jobs");
    await add.fill("Last");
    await p.keyboard.press("Enter");
    await p.reload();
    await p.waitForTimeout(900);
    check((await p.locator(".tag2", { hasText: "Last" }).count()) === 1, "a change made right before a reload is still there");
    await p.waitForTimeout(700);
    await press("Start", false);
    await p.waitForTimeout(500);
    await p.locator(".preset", { hasText: "Personal files" }).click();
    await press("Start designing");
    await p.waitForTimeout(800);
    await press("Start", false);
    await p.waitForTimeout(500);
    check((await p.locator(".saved-row").count()) === 2, "both structures are on the start screen");
    await p.locator(".saved-row", { hasText: "My studio" }).click();
    await p.waitForTimeout(500);
    check((await p.locator(".tag2", { hasText: "Last" }).count()) === 1, "and open the way they were left");

    // ---- an older file ----
    await menu(p, "Creative studio");
    const before = await makes();
    await press("Find the layers");
    await wait(400);
    check((await p.locator(".layer").count()) >= 4 && (await makes()) === before, `layers are found in an older file without changing a folder (${before})`);

    // ---- make ----
    await p.click(".header .make");
    await p.click('button:has-text("Choose")');
    for (const f of await p.locator(".blank-row input").all()) await f.fill("X");
    await p.waitForTimeout(900);
    await p.click(".dialog-foot .btn.primary");
    await p.waitForTimeout(1200);
    check((await p.evaluate(() => window.__dest.count())) === Number(before), "Make makes exactly the folders the button promised");
    await p.context().close();
  }

  // ---- phone layout ----
  const phone = await open({ width: 390, height: 844 });
  const fits = () => phone.evaluate(() => [...document.querySelectorAll("html, .page")].every((e) => e.scrollWidth <= e.clientWidth));
  let fit = await fits();
  await phone.click('button:has-text("Start designing")');
  await phone.waitForTimeout(300);
  fit = (await fits()) && fit;
  await phone.click('button:has-text("Edit by hand")');
  await phone.waitForTimeout(300);
  fit = (await fits()) && fit;
  await phone.click('.mode-switch button:has-text("Try it")');
  await phone.waitForTimeout(300);
  await phone.click('.file-item:has-text("Library")');
  await phone.click(".answer .primary");
  await phone.waitForTimeout(200);
  fit = (await fits()) && fit;
  check(fit, "phone: the start screen, Design and Try it fit the width");
  check(await phone.locator(".answer.said .note").isVisible(), "phone: the verdict shows under the folder that was picked");
  await menu(phone, "Blocks editor");
  check((await phone.locator(".mobile-tabs button").count()) === 3 && !(await phone.isVisible(".sidebar")), "phone: one pane at a time behind bottom tabs");
  await phone.click('.mobile-tabs button:has-text("Output")');
  check(await phone.isVisible(".output"), "phone: the Output tab shows the output");
  await phone.context().close();

  check(pageErrors.length === 0, `no page errors${pageErrors.length ? `: ${pageErrors[0]}` : ""}`);
} catch (err) {
  failures++;
  console.log(`  FAIL the run stopped early: ${err.message.split("\n").slice(0, 4).join(" ")}`);
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}

console.log(`\n${failures === 0 ? "ALL UI CHECKS PASSED" : `${failures} UI CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
