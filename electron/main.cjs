// electron/main.cjs — desktop shell for Ashen Veil (Windows .exe / portable).
// ES modules + importmap require an http(s) origin, so we start the embedded
// game server (relay.js: static files + /info + WebSocket rooms relay) on a
// local port and load the game from it. The EXE therefore HOSTS multiplayer by
// itself — no external terminal / file needed. 100% offline.
const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ROOT = path.join(__dirname, "..");
let mainWindow = null;

async function createWindow() {
  // Load the shared ESM server core (same code the Node server uses).
  const relayUrl = pathToFileURL(path.join(ROOT, "relay.js")).href;
  const { createGameServer } = await import(relayUrl);
  const { port } = await createGameServer({ root: ROOT, port: 0 });

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 900,
    minHeight: 560,
    backgroundColor: "#0a0a0c",
    title: "Ashen Veil — Oath of the Fallen",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadURL(`http://127.0.0.1:${port}/`);

  mainWindow.on("closed", () => { mainWindow = null; });
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});