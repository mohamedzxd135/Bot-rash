// ui.js — HUD, boss bar, prompts, dialogue (typewriter), toasts, screens.
import { clamp } from "./utils.js";

const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.hud = $("hud");
    this.hpFill = $("hp-fill");
    this.stamFill = $("stamina-fill");
    this.fpFill = $("fp-fill");
    this.flaskCount = $("flask-count");
    this.soulsCount = $("souls-count");
    this.questText = $("quest-text");
    this.bossBar = $("boss-bar");
    this.bossFill = $("boss-fill");
    this.bossName = $("boss-name");
    this.prompt = $("prompt");
    this.promptText = $("prompt-text");
    this.lockMarker = $("lock-on-marker");
    this.dialogue = $("dialogue");
    this.dlgSpeaker = $("dlg-speaker");
    this.dlgText = $("dlg-text");
    this.toasts = $("toasts");
    this.title = $("title-screen");
    this.death = $("death-screen");
    this.victory = $("victory-screen");
    this.pause = $("pause-screen");
    this.help = $("help-screen");
    this.weaponName = $("weapon-name");

    // dialogue state
    this._queue = [];
    this._typing = false;
    this._full = "";
    this._shown = 0;
    this._typeAcc = 0;
    this._onClose = null;
  }

  showHUD(v) { this.hud.classList.toggle("hidden", !v); }
  setHP(v, max) { this.hpFill.style.transform = `scaleX(${clamp(v / max, 0, 1)})`; }
  setStamina(v, max) { this.stamFill.style.transform = `scaleX(${clamp(v / max, 0, 1)})`; }
  setFP(v, max) { this.fpFill.style.transform = `scaleX(${clamp(v / max, 0, 1)})`; }
  setFlasks(n) { this.flaskCount.textContent = n; }
  setSouls(n) { this.soulsCount.textContent = Math.floor(n).toLocaleString(); }
  setQuest(text) { this.questText.textContent = text; }

  setWeapon(id) {
    if (!this.weaponName) return;
    const names = { longsword: "Longsword", greatsword: "Greatsword", spear: "Spear", daggers: "Twin Daggers", staff: "Ember Staff" };
    this.weaponName.textContent = names[id] || id;
  }

  showBoss(name) { this.bossName.textContent = name; this.bossBar.classList.remove("hidden"); this.bossFill.style.transform = "scaleX(1)"; }
  hideBoss() { this.bossBar.classList.add("hidden"); }
  setBoss(frac) { this.bossFill.style.transform = `scaleX(${clamp(frac, 0, 1)})`; }

  showPrompt(text) { this.promptText.textContent = text; this.prompt.classList.remove("hidden"); }
  hidePrompt() { this.prompt.classList.add("hidden"); }

  updateLockMarker(x, y, visible) {
    if (!visible) { this.lockMarker.classList.add("hidden"); return; }
    this.lockMarker.classList.remove("hidden");
    this.lockMarker.style.left = x + "px";
    this.lockMarker.style.top = y + "px";
  }

  // ---- dialogue ----
  say(pages, onClose = null) {
    // pages: [{speaker, text}] or a single string
    if (typeof pages === "string") pages = [{ speaker: "", text: pages }];
    this._queue = pages.slice();
    this._onClose = onClose;
    this.dialogue.classList.remove("hidden");
    this._nextPage();
  }
  _nextPage() {
    if (this._queue.length === 0) {
      this.dialogue.classList.add("hidden");
      this._typing = false;
      const cb = this._onClose; this._onClose = null;
      if (cb) cb();
      return;
    }
    const p = this._queue.shift();
    this.dlgSpeaker.textContent = p.speaker || "";
    this.dlgSpeaker.style.display = p.speaker ? "block" : "none";
    this._full = p.text;
    this._shown = 0;
    this._typeAcc = 0;
    this._typing = true;
    this.dlgText.textContent = "";
  }
  advanceDialogue() {
    if (this.dialogue.classList.contains("hidden")) return;
    if (this._typing) { this._shown = this._full.length; this.dlgText.textContent = this._full; this._typing = false; return; }
    this._nextPage();
  }
  get dialogueOpen() { return !this.dialogue.classList.contains("hidden"); }

  update(dt) {
    if (this._typing) {
      this._typeAcc += dt;
      const cps = 55;
      while (this._typeAcc > 1 / cps && this._shown < this._full.length) {
        this._typeAcc -= 1 / cps;
        this._shown++;
      }
      this.dlgText.textContent = this._full.slice(0, this._shown);
      if (this._shown >= this._full.length) this._typing = false;
    }
  }

  toast(text, big = false) {
    const el = document.createElement("div");
    el.className = "toast" + (big ? " big" : "");
    el.textContent = text;
    this.toasts.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  showTitle(v) { this.title.classList.toggle("hidden", !v); }
  showDeath(v) { this.death.classList.toggle("hidden", !v); }
  showVictory(v) { this.victory.classList.toggle("hidden", !v); }
  showPause(v) { this.pause.classList.toggle("hidden", !v); }
  showHelp(v) { this.help.classList.toggle("hidden", !v); }

  buildControls(isTouch) {
    const grid = $("controls-grid");
    const rows = isTouch ? [
      ["Move", "Left stick"], ["Camera", "Drag right side"], ["Light attack", "🗡 button"],
      ["Heavy attack", "⚔ button"], ["Dodge roll", "⟳ button"], ["Block / Parry", "🛡 hold"],
      ["Lock-on", "◎ button"], ["Flask", "🜂 button"], ["Jump", "⤒ button"], ["Interact", "Tap prompt"],
    ] : [
      ["Move", "W A S D"], ["Camera", "Mouse"], ["Sprint", "Shift"], ["Dodge roll", "Space"],
      ["Jump", "V"], ["Light attack", "J / LMB"], ["Heavy attack", "K"], ["Block / Parry", "L / RMB"],
      ["Lock-on", "Q / MMB"], ["Flask", "R"], ["Interact", "E"], ["Pause", "Esc"],
      ["Switch weapon", "1–5 / T"],
    ];
    grid.innerHTML = rows.map(([a, k]) => `<div class="cg-row"><span class="cg-key">${k}</span><span>${a}</span></div>`).join("");
  }
}