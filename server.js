// server.js — zero-dependency static file server + WebSocket LAN multiplayer
// with named ROOMS (join codes). Run with `npm run dev` / `npm start`.
// Friends on the same hotspot / Wi-Fi open http://<host-ip>:5173 and join the
// same room code to see and fight alongside each other.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import os from "node:os";

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 5173;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".mp3": "audio/mpeg", ".wav": "audio/wav",
};

// ----------------------------- WebSocket relay -----------------------------
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const clients = new Set();          // { socket, id, name, state, alive, room }
const rooms = new Map();            // roomName -> Set(client)
let nextId = 1;

function wsSend(socket, obj) {
  if (!socket || socket.destroyed) return;
  const data = Buffer.from(JSON.stringify(obj));
  const len = data.length;
  let header;
  if (len < 126) { header = Buffer.from([0x81, len]); }
  else if (len < 65536) { header = Buffer.alloc(4); header[0] = 0x81; header[1] = 126; header.writeUInt16BE(len, 2); }
  else { header = Buffer.alloc(10); header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2); }
  try { socket.write(Buffer.concat([header, data])); } catch { /* ignore */ }
}
function roomMembers(room) {
  const set = rooms.get(room);
  if (!set) return [];
  return [...set].filter((c) => c.alive);
}
function playerList(room) {
  return roomMembers(room).map((c) => ({ id: c.id, name: c.name, state: c.state }));
}
function broadcast(obj, exceptId = null, room = null) {
  const targets = room ? roomMembers(room) : [...clients];
  const str = JSON.stringify(obj);
  for (const c of targets) {
    if (!c.alive || c.id === exceptId) continue;
    wsSend(c.socket, JSON.parse(str));
  }
}
function roomSummary() {
  const out = [];
  for (const [name, set] of rooms) {
    const n = [...set].filter((c) => c.alive).length;
    if (n > 0) out.push({ name, count: n });
  }
  return out;
}

function handleUpgrade(req, socket) {
  const key = req.headers["sec-websocket-key"];
  if (!key) { socket.destroy(); return; }
  const accept = createHash("sha1").update(key + WS_GUID).digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
    "Upgrade: websocket\r\nConnection: Upgrade\r\n" +
    "Sec-WebSocket-Accept: " + accept + "\r\n\r\n"
  );
  const client = { socket, id: nextId++, name: "Ashbearer", state: null, alive: true, room: null };
  clients.add(client);

  const leave = () => {
    client.alive = false;
    clients.delete(client);
    if (client.room) {
      const set = rooms.get(client.room);
      if (set) { set.delete(client); if (set.size === 0) rooms.delete(client.room); }
      broadcast({ t: "leave", id: client.id }, null, client.room);
    }
  };
  socket.on("close", leave);
  socket.on("error", leave);

  let buf = Buffer.alloc(0);
  socket.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0], b1 = buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); offset = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); offset = 10; }
      let mask;
      if (masked) { if (buf.length < offset + 4) return; mask = buf.slice(offset, offset + 4); offset += 4; }
      if (buf.length < offset + len) return;
      let payload = buf.slice(offset, offset + len);
      if (masked) { const m = mask; payload = Buffer.from(payload.map((v, i) => v ^ m[i % 4])); }
      buf = buf.slice(offset + len);
      if (opcode === 0x8) { try { socket.end(); } catch {} return; }
      if (opcode === 0x9) { wsSend(socket, { t: "ping" }); continue; }
      if (opcode === 0xA) continue;
      if (opcode === 0x1) {
        let msg;
        try { msg = JSON.parse(payload.toString("utf8")); } catch { continue; }
        if (msg.t === "join") {
          // (re)join a room
          if (client.room) {
            const prev = rooms.get(client.room);
            if (prev) { prev.delete(client); if (prev.size === 0) rooms.delete(client.room); }
          }
          client.name = String(msg.name || "Ashbearer").slice(0, 16) || "Ashbearer";
          client.room = String(msg.room || "main").trim().slice(0, 24) || "main";
          let set = rooms.get(client.room);
          if (!set) { set = new Set(); rooms.set(client.room, set); }
          set.add(client);
          wsSend(socket, { t: "welcome", id: client.id, room: client.room, players: playerList(client.room) });
          broadcast({ t: "join", id: client.id, name: client.name }, client.id, client.room);
        } else if (msg.t === "state") {
          client.state = msg;
          broadcast({ t: "state", id: client.id, p: msg.p, ry: msg.ry, anim: msg.anim, hp: msg.hp }, client.id, client.room);
        } else if (msg.t === "edmg") {
          broadcast({ t: "edmg", eid: msg.eid, dmg: msg.dmg, crit: msg.crit, from: client.id }, client.id, client.room);
        } else if (msg.t === "ping") {
          wsSend(socket, { t: "pong" });
        }
      }
    }
  });
}

// ------------------------------- HTTP server -------------------------------
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    let pathname = decodeURIComponent(url.pathname);
    // Host/join helper: JSON with the machine's LAN addresses + active rooms.
    if (pathname === "/info") {
      const body = JSON.stringify({ port: PORT, ips: lanIPs(), rooms: roomSummary() });
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache" });
      res.end(body); return;
    }
    if (pathname === "/") pathname = "/index.html";
    const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
    const filePath = join(ROOT, safe);
    if (!filePath.startsWith(ROOT)) { res.writeHead(403).end("Forbidden"); return; }
    const data = await readFile(filePath);
    const type = MIME[extname(filePath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
    res.end(data);
  } catch (err) {
    const code = err && err.code === "ENOENT" ? 404 : 500;
    res.writeHead(code).end(code === 404 ? "Not Found" : "Server Error");
  }
});
server.on("upgrade", handleUpgrade);

function lanIPs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) if (ni.family === "IPv4" && !ni.internal) out.push(ni.address);
  }
  return out;
}

server.listen(PORT, () => {
  console.log(`\n  Ashen Veil — Oath of the Fallen`);
  console.log(`  Local:   http://localhost:${PORT}`);
  const ips = lanIPs();
  if (ips.length) console.log(`  LAN:     http://${ips[0]}:${PORT}   (share this with friends on the same hotspot)`);
  console.log(`  Multiplayer relay ready on port ${PORT} (WebSocket, rooms enabled)\n`);
});