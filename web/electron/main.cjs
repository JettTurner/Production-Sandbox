// Electron main process for Folder Hierarchy Studio.
//
// The renderer is the production Vite build (web/dist). It is served through a
// custom `app://` protocol instead of file:// so that runtime `fetch()` calls
// (e.g. the bundled /samples/*.fh files) work — Chromium blocks fetch() on
// file:// origins, but allows it on registered custom schemes.

const { app, BrowserWindow, protocol, net, shell } = require("electron");
const path = require("node:path");
const { existsSync } = require("node:fs");
const { pathToFileURL } = require("node:url");

const DIST_DIR = path.join(__dirname, "..", "dist");
const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;

// Matches .header in src/index.css (--header-h) and its palette variables
// (--bg-elev / --text) so the native window controls blend into the app's own
// header. These are the light theme; the page reports a change of theme through
// its theme-color tag, handled in createWindow.
const TITLEBAR_HEIGHT = 60;
const TITLEBAR_COLOR = "#ffffff";
const TITLEBAR_SYMBOL_COLOR = "#18202a";

protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

function createWindow() {
  const iconPath = path.join(DIST_DIR, "icon.png");
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: "Folder Hierarchy Studio",
    backgroundColor: "#eef2f6",
    autoHideMenuBar: true,
    // The app's own header becomes the title bar: it is a CSS drag region and
    // Windows draws min/max/close on top of it via the overlay below.
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: TITLEBAR_COLOR,
      symbolColor: TITLEBAR_SYMBOL_COLOR,
      height: TITLEBAR_HEIGHT,
    },
    ...(existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Repaint the window buttons when the app switches between light and dark.
  win.webContents.on("did-change-theme-color", (_event, color) => {
    if (!/^#[0-9a-f]{6}/i.test(color ?? "")) return;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    const dark = r * 0.3 + g * 0.6 + b * 0.1 < 128;
    win.setTitleBarOverlay?.({ color: color.slice(0, 7), symbolColor: dark ? "#eceae4" : TITLEBAR_SYMBOL_COLOR, height: TITLEBAR_HEIGHT });
  });

  // Open target=_blank links in the system browser instead of a new window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  if (DEV_SERVER_URL) {
    win.loadURL(DEV_SERVER_URL);
  } else {
    win.loadURL("app://bundle/index.html");
  }
}

app.whenReady().then(() => {
  // app://bundle/<path> -> <web/dist>/<path>
  protocol.handle("app", (request) => {
    const url = new URL(request.url);
    let pathname = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (pathname === "") pathname = "index.html";
    const filePath = path.normalize(path.join(DIST_DIR, pathname));
    if (path.relative(DIST_DIR, filePath).startsWith("..")) {
      return new Response("Forbidden", { status: 403 });
    }
    return net.fetch(pathToFileURL(filePath).toString());
  });

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
