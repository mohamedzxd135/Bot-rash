// electron/main.cjs — desktop shell for Ashen Veil (Windows .exe / portable).
// ES modules + importmap require an http(s) origin, so we start a tiny local
// static server and load the game from http://127.0.0.1:<port>.
const { app, BrowserWindow } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".glb": "model/gltf-binary",
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      try {
        const url = new URL(req.url, "http://127.0.0.1");
        let pathname = decodeURIComponent(url.pathname);
        if (pathname === "/") pathname = "/index.html";
        const safe = path.normalize(pathname).replace(/^(\.\.[/\\])+/, "");
        const filePath = path.join(ROOT, safe);
        if (!filePath.startsWith(ROOT)) { res.writeHead(403).end("Forbidden"); return; }
        const data = fs.readFileSync(filePath);
        const type = MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
        res.writeHead(200, { "Content-Type": type });
        res.end(data);
      } catch (err) {
        const code = err && err.code === "ENOENT" ? 404 : 500;
        res.writeHead(code).end(code === 404 ? "Not Found" : "Server Error");
      }
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

let mainWindow = null;

async function createWindow() {
  const server = await startServer();
  const port = server.address().port;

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

  mainWindow.on("closed", () => { mainWindow = null; try { server.close(); } catch {} });
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});