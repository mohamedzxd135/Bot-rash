// server.js — zero-dependency static file server + WebSocket LAN multiplayer.
// Run with `npm run dev` / `npm start`. Serves the game and a tiny relay (rooms)
// so devices on the same hotspot / Wi-Fi can play together. The game is 100%
// offline (no external requests). The exact same core is embedded in the EXE
// and APK so those can host on their own with no external process.
import { createGameServer, lanIPs } from "./relay.js";

const PORT = Number(process.env.PORT) || 5173;

createGameServer({ root: new URL(".", import.meta.url).pathname, port: PORT }).then(({ port }) => {
  console.log(`\n  Ashen Veil — Oath of the Fallen`);
  console.log(`  Local:   http://localhost:${port}`);
  const ips = lanIPs();
  if (ips.length) console.log(`  LAN:     http://${ips[0]}:${port}   (share this with friends on the same hotspot)`);
  console.log(`  Multiplayer relay ready on port ${port} (WebSocket, rooms enabled)\n`);
});