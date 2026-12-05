// scripts/prepare-www.mjs — copy the game's static web assets into www/ so
// Capacitor can package them into an Android APK. Zero dependencies.
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const WWW = join(ROOT, "www");

const ITEMS = [
  "index.html",
  "manifest.json",
  "sw.js",
  "css",
  "js",
  "vendor",
  "icons",
];

if (existsSync(WWW)) rmSync(WWW, { recursive: true, force: true });
mkdirSync(WWW, { recursive: true });

for (const item of ITEMS) {
  const src = join(ROOT, item);
  if (!existsSync(src)) { console.warn("skip (missing):", item); continue; }
  cpSync(src, join(WWW, item), { recursive: true });
  console.log("copied:", item);
}

console.log("www/ prepared for Capacitor");