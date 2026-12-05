// platform.js — runtime detection + native host bridge.
// On the web / Electron the game is served by relay.js (Node/Electron main), so
// hosting already works. On Android (Capacitor) there is no Node, so a tiny
// native WebSocket relay (LocalRelay plugin, Kotlin) hosts the room instead.
// Everything is local/offline — no external process or network needed.

export function isCapacitor() {
  try {
    return typeof window !== "undefined" &&
      !!window.Capacitor &&
      typeof window.Capacitor.isNativePlatform === "function" &&
      window.Capacitor.isNativePlatform();
  } catch { return false; }
}

let _relay = null;
function relay() {
  if (_relay) return _relay;
  const Cap = window.Capacitor;
  _relay = Cap.registerPlugin("LocalRelay");
  return _relay;
}

// Start the native relay server (Android). Returns { port, ips } or null.
export async function nativeStartHost(port = 5173) {
  if (!isCapacitor()) return null;
  try { return await relay().startHost({ port }); } catch { return null; }
}

export async function nativeStopHost() {
  if (!isCapacitor()) return;
  try { await relay().stopHost(); } catch { /* ignore */ }
}

export async function nativeIPs() {
  if (!isCapacitor()) return [];
  try { const r = await relay().getIPs(); return (r && r.ips) || []; } catch { return []; }
}