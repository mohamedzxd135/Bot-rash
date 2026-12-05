// scripts/inject-android.mjs — inject the offline native relay (Kotlin) into the
// generated Capacitor Android project so the APK can HOST a room by itself.
// Run after `npx cap add android`. Idempotent. Zero dependencies.
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PKG_PATH = "app/src/main/java/com/ashenveil/game";
const ANDROID = join(ROOT, "android");
const PKG_DIR = join(ANDROID, PKG_PATH);

if (!existsSync(ANDROID)) {
  console.error("android/ not found — run `npx cap add android` first");
  process.exit(1);
}
mkdirSync(PKG_DIR, { recursive: true });

// 1) copy Kotlin sources
for (const f of ["RelayServer.kt", "LocalRelayPlugin.kt"]) {
  copyFileSync(join(ROOT, "android-plugin", f), join(PKG_DIR, f));
  console.log("injected", f);
}

// 2) register the plugin in MainActivity
const mainKt = join(PKG_DIR, "MainActivity.kt");
if (existsSync(mainKt)) {
  let s = readFileSync(mainKt, "utf8");
  if (!s.includes("LocalRelayPlugin")) {
    if (s.includes("super.onCreate(savedInstanceState)")) {
      s = s.replace(/super\.onCreate\(savedInstanceState\)/, "registerPlugin(LocalRelayPlugin::class.java)\n    super.onCreate(savedInstanceState)");
    } else {
      // no onCreate override — add one
      s = s.replace(/class MainActivity[^\{]*\{/, (m) => m + "\n  override fun onCreate(savedInstanceState: Bundle?) {\n    registerPlugin(LocalRelayPlugin::class.java)\n    super.onCreate(savedInstanceState)\n  }");
    }
    writeFileSync(mainKt, s);
    console.log("patched MainActivity.kt");
  } else console.log("MainActivity already registers plugin");
} else {
  console.warn("MainActivity.kt not found — plugin may not register");
}

// 3) add Java-WebSocket dependency to app/build.gradle
const gradle = join(ANDROID, "app/build.gradle");
if (existsSync(gradle)) {
  let g = readFileSync(gradle, "utf8");
  if (!g.includes("Java-WebSocket")) {
    g = g.replace(/dependencies\s*\{/, "dependencies {\n    implementation 'org.java_websocket:Java-WebSocket:1.5.4'");
    writeFileSync(gradle, g);
    console.log("added Java-WebSocket dependency");
  } else console.log("gradle already has Java-WebSocket");
} else console.warn("app/build.gradle not found");

// 4) allow cleartext (ws://) to the local relay in AndroidManifest
const manifest = join(ANDROID, "app/src/main/AndroidManifest.xml");
if (existsSync(manifest)) {
  let m = readFileSync(manifest, "utf8");
  if (!m.includes("usesCleartextTraffic")) {
    m = m.replace(/<application\b/, '<application android:usesCleartextTraffic="true"');
    writeFileSync(manifest, m);
    console.log("enabled cleartext traffic");
  } else console.log("manifest already allows cleartext");
} else console.warn("AndroidManifest.xml not found");

console.log("android native relay injected");