// main.js — bootstrap, camera rig, projectiles, game states, main loop,
// LAN multiplayer glue and multi-boss orchestration.
import * as THREE from "three";
import { clamp, damp, dampAngle, rand } from "./utils.js";
import { Effects } from "./effects.js";
import { AudioEngine } from "./audio.js";
import { World, WORLD } from "./world.js";
import { Player } from "./player.js";
import { createEnemy } from "./enemy.js";
import { Input } from "./input.js";
import { UI } from "./ui.js";
import { Story } from "./story.js";
import { NetClient } from "./net.js";
import { buildFirstPersonArms } from "./rig.js";
import { isCapacitor, nativeStartHost, nativeIPs } from "./platform.js";

const IS_TOUCH = ("ontouchstart" in window) || navigator.maxTouchPoints > 0 ||
  (window.matchMedia && window.matchMedia("(pointer: coarse)").matches);

class Game {
  constructor() {
    this.canvas = document.getElementById("game");
    const LOWFX = location.hash.includes("lowfx");
    this.LOWFX = LOWFX;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !LOWFX, powerPreference: "high-performance" });
    // Start conservative; the adaptive quality manager raises resolution when
    // the GPU can afford it. Mobile starts at 1.0, desktop at 1.5.
    this.maxPixelRatio = LOWFX ? 0.5 : (IS_TOUCH ? 1.0 : 1.5);
    this.renderer.setPixelRatio(this.maxPixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = !LOWFX;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.45;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 3000);

    this.effects = new Effects(this.scene);
    this.effects.setCamera(this.camera, this.renderer);
    this.audio = new AudioEngine();
    this.world = new World(this.scene, this.effects, this.audio, { lowFx: LOWFX });
    this.player = new Player(this.scene, this.world, this.effects, this.audio);

    // A single warm point light that follows the player, giving local
    // definition everywhere without a swarm of costly point lights.
    this.playerLight = new THREE.PointLight(0xffb27a, 6.0, 22, 2);
    this.playerLight.castShadow = false;
    this.scene.add(this.playerLight);

    // first-person mode + camera-attached view model
    this.fpMode = false;
    this.scene.add(this.camera);
    this.viewModel = buildFirstPersonArms(this.player.weaponId);
    this.viewModel.position.set(0.28, -0.32, -0.55);
    this.viewModel.visible = false;
    this.camera.add(this.viewModel);
    this._fpToggle = false;
    this.ui = new UI();
    this.input = new Input(this.canvas);
    this.net = new NetClient(this.scene);

    this.enemies = [];
    this.bosses = [];
    this.projectiles = [];
    this.time = 0;
    this.state = "title";
    this.respawnPoint = new THREE.Vector3(0, 0, 6);
    this.bossActive = false;
    this.boss = null;
    this.deathTimer = 0;
    this._interactQueued = false;
    this._netAcc = 0;

    // adaptive quality
    this._fpsAcc = 0; this._fpsFrames = 0; this._fps = 60; this._qualityT = 0;
    this._qualityLevel = 0; // 0 high, 1 med, 2 low
    this._pixelRatio = this.maxPixelRatio;

    this.camYaw = Math.PI; this.camYawT = Math.PI;
    this.camPitch = 0.42; this.camPitchT = 0.42;
    this.camDist = 6.5;
    this._look = { x: 0, y: 0 };
    this._camPos = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._proj = new THREE.Vector3();

    this.story = new Story(this);

    this._spawnInitial();
    this._bindUI();
    this.ui.buildControls(IS_TOUCH);
    if (IS_TOUCH) document.getElementById("mobile").classList.remove("hidden");

    window.addEventListener("resize", () => this._onResize());
    this._onResize();

    this._last = performance.now();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  _spawnInitial() {
    for (const sp of this.world.spawnPoints) {
      const e = createEnemy(this.scene, this.world, sp.type, sp.pos, sp.zone);
      this.enemies.push(e);
      if (e.isBoss) this.bosses.push(e);
      if (sp.type === "boss") this.boss = e;
    }
  }

  _bindUI() {
    // Pre-fill room/host from a shared link like ?room=EMBER&host=192.168.1.5:5173
    try {
      const q = new URLSearchParams(location.search);
      const rq = q.get("room"), hq = q.get("host");
      if (rq) { const el = document.getElementById("net-room"); if (el) el.value = rq; }
      if (hq) { const el = document.getElementById("net-host"); if (el) el.value = hq; }
    } catch { /* ignore */ }
    const startAudio = () => { this.audio.init(); this.audio.resume(); };
    const readNet = () => ({
      name: (document.getElementById("net-name").value || "Ashbearer").trim().slice(0, 16) || "Ashbearer",
      room: (document.getElementById("net-room").value || "").trim().slice(0, 24),
      host: (document.getElementById("net-host").value || "").trim(),
    });
    const doConnect = async (asHost) => {
      const { name, room, host } = readNet();
      let code = room;
      if (asHost && !code) {
        code = Math.random().toString(36).slice(2, 8).toUpperCase();
        const el = document.getElementById("net-room"); if (el) el.value = code;
      }
      if (asHost || !this.net.connected) {
        let connectHost = host;
        // On Android (APK) there is no Node relay — start the native one and
        // connect the WebView to it over localhost.
        if (asHost && isCapacitor()) {
          const r = await nativeStartHost(5173);
          if (r && r.port) { connectHost = `127.0.0.1:${r.port}`; this._hostIPs = r.ips || []; }
        }
        this.net.connect({ name, room: code || "main", host: connectHost });
        if (asHost) { await this._fetchInfo(); this._showShare(code || "main"); }
      }
    };
    document.getElementById("btn-start").addEventListener("click", () => {
      startAudio();
      const { room, host } = readNet();
      if (room || host) doConnect(false); // auto-join if a room/host was entered
      this.ui.showTitle(false);
      this.ui.showHUD(true);
      this.state = "playing";
      this.ui.setQuest("Seek the Ember Seals (0/3)");
      this.ui.setWeapon(this.player.weaponId);
      this.ui.toast("Bear the last flame", true);
      if (!IS_TOUCH) this.canvas.requestPointerLock?.();
    });
    const hostBtn = document.getElementById("btn-host");
    if (hostBtn) hostBtn.addEventListener("click", () => { startAudio(); doConnect(true); });
    const connBtn = document.getElementById("btn-connect");
    if (connBtn) connBtn.addEventListener("click", () => { startAudio(); doConnect(false); });
    document.getElementById("btn-help").addEventListener("click", () => this.ui.showHelp(true));
    document.getElementById("btn-help-close").addEventListener("click", () => { this.ui.showHelp(false); if (this.state === "paused") this.ui.showPause(true); });
    document.getElementById("btn-pause-help").addEventListener("click", () => { this.ui.showPause(false); this.ui.showHelp(true); });
    document.getElementById("btn-resume").addEventListener("click", () => this._resume());
    document.getElementById("btn-continue").addEventListener("click", () => {
      this.ui.showVictory(false); this.state = "playing"; this.ui.showHUD(true);
      if (IS_TOUCH) document.getElementById("mobile").classList.remove("hidden");
    });
    const respawn = () => { if (this.state === "dead") this._doRespawn(); };
    window.addEventListener("keydown", respawn);
    this.canvas.addEventListener("mousedown", respawn);
    const promptEl = document.getElementById("prompt");
    promptEl.addEventListener("click", (e) => { e.stopPropagation(); this._interactQueued = true; });

    // net status + remote combat
    this.net.onStatus = (s) => {
      const el = document.getElementById("net-status");
      if (!el) return;
      const room = this.net.room || "main";
      if (s === "connected") el.textContent = `● Room ${room} — connected`;
      else if (s === "connecting") el.textContent = "connecting…";
      else if (s === "error") el.textContent = "○ connection failed (check IP / server)";
      else el.textContent = "○ offline (solo)";
    };
    this.net.onRoster = (n) => {
      const el = document.getElementById("net-status");
      if (el && this.net.connected) el.textContent = `● Room ${this.net.room} — ${n} player${n > 1 ? "s" : ""}`;
    };
    this.net.onRemoteDamage = (eid, dmg, crit) => {
      const e = this.enemies.find((x) => x.id === eid && x.alive);
      if (!e) return;
      e.takeDamage(dmg, { crit });
      this.effects.bloodBurst(e.position.clone().setY(e.position.y + 1.2), crit ? 18 : 10, 5);
      this.effects.damageNumber(e.position.clone().setY(e.position.y + 2.2), String(dmg), crit ? "crit" : "");
    };
  }

  async _fetchInfo() {
    if (isCapacitor()) {
      this._hostIPs = await nativeIPs();
      if (this._pendingShare) this._showShare(this._pendingShare);
      return { ips: this._hostIPs };
    }
    try {
      const r = await fetch("/info");
      const j = await r.json();
      this._hostIPs = j.ips || [];
      if (this._pendingShare) this._showShare(this._pendingShare);
      return j;
    } catch { this._hostIPs = []; return null; }
  }

  _showShare(code) {
    this._pendingShare = code;
    const el = document.getElementById("net-share");
    if (!el) return;
    const ips = this._hostIPs && this._hostIPs.length ? this._hostIPs : [];
    const ip = ips[0] || "localhost";
    const url = `http://${ip}:5173/`;
    const ipList = ips.length ? ips.join(", ") : ip;
    el.innerHTML =
      `Room code: <b>${code}</b><br>` +
      `Friends on the same hotspot / Wi-Fi open: <code>${url}</code><br>` +
      `They enter name + code <b>${code}</b> and press <b>Join</b>.<br>` +
      `Or from an installed game: host <code>${ip}:5173</code> + code <b>${code}</b>.` +
      (ips.length > 1 ? `<br>Your IPs: ${ipList}` : "");
    el.classList.remove("hidden");
  }

  _onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  // ---------- public API ----------
  spawnProjectile(from, dir, speed, dmg, owner, color = 0xff5a1a) {
    const geo = new THREE.ConeGeometry(0.08, 0.9, 6); geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0x2a1a10, emissive: color, emissiveIntensity: 1.4 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(from); mesh.lookAt(from.clone().add(dir));
    this.scene.add(mesh);
    this.projectiles.push({ mesh, dir: dir.clone(), speed, dmg, life: 4, owner });
    if (color === 0xff6aff) this.audio.magic(); else this.audio.fire();
  }

  spawnAdd(type, x, z, zone) {
    const y = this.world.heightAt(x, z);
    const e = createEnemy(this.scene, this.world, type, new THREE.Vector3(x, y, z), zone || "caves");
    e.engaged = true; e.state = "chase";
    this.enemies.push(e);
  }

  spawnAmbush(zone) {
    const table = {
      woods: ["hound", "hound", "hollow"], cathedral: ["knight", "archer"],
      fields: ["hollow", "hollow", "hound"], pale: ["wraith", "wraith"],
      caves: ["brute", "wraith"], secret: ["wraith", "wraith", "caster"],
    };
    const types = table[zone] || ["hollow", "hollow", "hound"];
    const p = this.player.position;
    types.forEach((t, i) => {
      const a = (i / types.length) * Math.PI * 2 + rand(-0.3, 0.3), r = rand(12, 18);
      this.spawnAdd(t, p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, zone);
    });
    this.ui.toast("Ambush!", true);
    this.audio.roar();
  }

  respawnEnemies() {
    for (const e of this.enemies) {
      if (e.isBoss) continue;
      e.alive = true; e.hp = e.maxHp; e.dead = false;
      e.position.copy(e.home); e.position.y = this.world.heightAt(e.home.x, e.home.z);
      e.mesh.visible = true; e.mesh.rotation.z = 0;
      e.state = "idle"; e.stateT = 0; e.engaged = false; e.staggerTimer = 0; e.deathT = 0;
    }
    for (const pr of this.projectiles) this.scene.remove(pr.mesh);
    this.projectiles.length = 0;
  }

  startBossMusic(kind) { this.audio.startBossMusic(kind); }

  onBossEngaged(boss) {
    this.boss = boss; this.bossActive = true;
    this.ui.showBoss(boss.name);
    this.audio.startBossMusic(boss.kind || "warden");
  }

  startBossFight(kind) {
    const b = this.bosses.find((x) => (x.kind || "warden") === kind);
    if (!b) return;
    this.boss = b; this.bossActive = true; b.engaged = true;
    this.ui.showBoss(b.name);
    this.audio.startBossMusic(kind);
    this.ui.toast(b.name + " awakens", true);
    this.audio.roar();
  }

  onVictory(trueEnding) {
    this.ui.hideBoss();
    this.ui.showHUD(false);
    document.getElementById("mobile").classList.add("hidden");
    this.audio.stopBossMusic();
    this.audio.setRegion("hub");
    this.ui.showVictory(true);
    document.getElementById("victory-sub").textContent = trueEnding
      ? `The first dream is dreaming. Veyra sees a dawn · ${this.player.souls.toLocaleString()} ash · ${this.story.tablets.size}/12 tablets.`
      : `The Throne is lit, but the wound remains. Seek the Veil's Heart · ${this.player.souls.toLocaleString()} ash · ${this.story.tablets.size}/12 tablets.`;
    this.state = "victory";
    this.audio.heal();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  _doRespawn() {
    this.ui.showDeath(false);
    this.player.respawn(this.respawnPoint);
    this.player.mesh.visible = !this.fpMode;
    this.respawnEnemies();
    this.state = "playing";
    this.ui.showHUD(true);
    if (IS_TOUCH) document.getElementById("mobile").classList.remove("hidden");
    this.camYaw = this.player.facing + Math.PI; this.camYawT = this.camYaw;
    this.audio.stopBossMusic();
    this.bossActive = false;
    this.ui.hideBoss();
  }

  _resume() { this.ui.showPause(false); this.state = "playing"; if (!IS_TOUCH) this.canvas.requestPointerLock?.(); }

  // ---------- loop ----------
  _loop(now) {
    requestAnimationFrame(this._loop);
    let dt = (now - this._last) / 1000; this._last = now;
    if (dt > 0.05) dt = 0.05;
    this.time += dt;

    this.input.consumeLook(this._look);
    this._updateCamera(dt);

    // player-following light
    this.playerLight.position.set(this.player.position.x, this.player.position.y + 2.2, this.player.position.z);

    const gdt = dt * this.effects.hitScale;

    if (this.state === "playing" || this.state === "dead" || this.state === "paused") this._updateGame(gdt, dt);
    else { this.world.update(gdt * 0.4, this.player.position); this.effects.update(dt); }

    this.net.update(dt);
    this.ui.update(dt);
    this.renderer.render(this.scene, this.camera);
    this._updateQuality(dt);
    this.input.endFrame();
  }

  // Dynamically scale resolution to hold a smooth frame rate.
  _updateQuality(dt) {
    if (this.LOWFX) return;
    this._fpsAcc += dt; this._fpsFrames++;
    if (this._fpsAcc >= 0.5) {
      this._fps = this._fpsFrames / this._fpsAcc;
      this._fpsAcc = 0; this._fpsFrames = 0;
      this._qualityT += 0.5;
      if (this._qualityT >= 1.5) {
        this._qualityT = 0;
        if (this._fps < 38 && this._qualityLevel < 2) this._setQuality(this._qualityLevel + 1);
        else if (this._fps > 58 && this._qualityLevel > 0) this._setQuality(this._qualityLevel - 1);
      }
    }
  }

  _setQuality(level) {
    this._qualityLevel = level;
    const scale = level === 0 ? 1 : level === 1 ? 0.8 : 0.62;
    this._pixelRatio = Math.max(0.5, this.maxPixelRatio * scale);
    this.renderer.setPixelRatio(this._pixelRatio);
    this.renderer.shadowMap.enabled = level < 2 && !this.LOWFX;
    this._onResize();
  }

  _setFP(on) {
    this.fpMode = on;
    this.player.mesh.visible = !on;
    if (this.viewModel) this.camera.remove(this.viewModel);
    this.viewModel = buildFirstPersonArms(this.player.weaponId);
    this.viewModel.position.set(0.28, -0.32, -0.55);
    this.viewModel.visible = on;
    this.camera.add(this.viewModel);
    if (this.ui && this.ui.toast) this.ui.toast(on ? "First-person view" : "Third-person view", false);
  }

  _updateGame(gdt, dt) {
    if (this.input.wasPressed("pause") && this.state !== "dead") {
      if (this.state === "playing") { this.state = "paused"; this.ui.showPause(true); if (document.pointerLockElement) document.exitPointerLock(); }
      else if (this.state === "paused") this._resume();
    }
    if (this.state === "paused") { this.world.update(0, this.player.position); return; }

    if (this.input.wasPressed("fp") && this.state === "playing") this._setFP(!this.fpMode);

    let interactPressed = this.input.wasPressed("interact") || this._interactQueued;
    this._interactQueued = false;
    if (this.ui.dialogueOpen && interactPressed) { this.ui.advanceDialogue(); interactPressed = false; }

    const ctx = {
      input: this.input, camera: this.camera, enemies: this.enemies, game: this,
      player: this.player, world: this.world, effects: this.effects, audio: this.audio,
    };

    if (this.state === "playing") {
      this.player.update(gdt, ctx);
      // network state broadcast (~15 Hz)
      this._netAcc += dt;
      if (this._netAcc > 0.066) {
        this._netAcc = 0;
        this.net.sendState(this.player.position, this.player.facing, this.player.state, this.player.hp);
      }
      this.ui.setWeapon(this.player.weaponId);
      if (this.fpMode && this._fpWeapon !== this.player.weaponId) {
        this._fpWeapon = this.player.weaponId;
        if (this.viewModel) this.camera.remove(this.viewModel);
        this.viewModel = buildFirstPersonArms(this.player.weaponId);
        this.viewModel.position.set(0.28, -0.32, -0.55);
        this.viewModel.visible = true;
        this.camera.add(this.viewModel);
      }
    } else if (this.state === "dead") {
      this.player.update(gdt, { ...ctx, input: { wasPressed: () => false, isDown: () => false, moveVector: () => ({ x: 0, y: 0 }) } });
      this.deathTimer += dt;
      if (this.deathTimer > 1.6 && this.ui.death.classList.contains("hidden")) {
        this.ui.showDeath(true);
        if (document.pointerLockElement) document.exitPointerLock();
      }
    }

    for (const e of this.enemies) e.update(gdt, ctx);

    // boss defeat checks
    for (const b of this.bosses) {
      if (!b.alive && !this.story.bossesDefeated.has(b.kind || "warden") && this.bossActive) {
        this.bossActive = false;
        this.audio.stopBossMusic();
        this.ui.hideBoss();
        this.story.onBossDefeated(b.kind || "warden");
      }
    }
    if (this.boss && this.bossActive && this.boss.alive) this.ui.setBoss(this.boss.hp / this.boss.maxHp);

    if (this.player.dead && this.state === "playing") {
      this.state = "dead"; this.deathTimer = 0;
      this.ui.showHUD(false);
      this.audio.stopBossMusic();
      if (IS_TOUCH) document.getElementById("mobile").classList.add("hidden");
    }

    this._updateProjectiles(gdt);
    this.world.update(gdt, this.player.position);
    this.effects.update(dt);
    this.story.update(gdt, this.input, interactPressed);
    this._updateLockMarker();
    this._syncHUD();
  }

  _updateProjectiles(dt) {
    const p = this.player.position;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      pr.mesh.position.addScaledVector(pr.dir, pr.speed * dt);
      const dx = pr.mesh.position.x - p.x, dy = pr.mesh.position.y - (p.y + 1.2), dz = pr.mesh.position.z - p.z;
      if (dx * dx + dy * dy + dz * dz < 0.36) {
        this.player.takeDamage(pr.dmg, pr.mesh.position, { attacker: pr.owner });
        this.effects.sparkBurst(pr.mesh.position, [1, 0.6, 0.2], 8, 4);
        pr.life = 0;
      }
      if (pr.mesh.position.y < this.world.heightAt(pr.mesh.position.x, pr.mesh.position.z) || pr.life <= 0) {
        this.scene.remove(pr.mesh); this.projectiles.splice(i, 1);
      }
    }
  }

  _updateLockMarker() {
    const t = this.player.lockTarget;
    if (!t || !t.alive || this.ui.dialogueOpen) { this.ui.updateLockMarker(0, 0, false); return; }
    this._proj.set(t.position.x, t.position.y + 1.6, t.position.z).project(this.camera);
    if (this._proj.z > 1) { this.ui.updateLockMarker(0, 0, false); return; }
    this.ui.updateLockMarker((this._proj.x * 0.5 + 0.5) * window.innerWidth, (-this._proj.y * 0.5 + 0.5) * window.innerHeight, true);
  }

  _syncHUD() {
    this.ui.setHP(this.player.hp, this.player.maxHp);
    this.ui.setStamina(this.player.stamina, this.player.maxStamina);
    this.ui.setFP(this.player.fp, this.player.maxFp);
    this.ui.setFlasks(this.player.flasks);
    this.ui.setSouls(this.player.souls);
  }

  _updateCamera(dt) {
    const sens = 0.0028;
    if (this.state === "playing") {
      this.camYawT -= this._look.x * sens;
      this.camPitchT = clamp(this.camPitchT + this._look.y * sens, 0.08, 1.15);
    }
    if (this.fpMode) {
      this.camYaw = this.camYawT; this.camPitch = this.camPitchT;
      this.player.facing = this.camYawT;
      this.effects.getShakeOffset(this._proj);
      this.camera.position.set(this.player.position.x, this.player.position.y + 1.62, this.player.position.z).add(this._proj);
      this.camera.rotation.set(-this.camPitch, this.camYaw, 0, "YXZ");
      if (this.viewModel) {
        const sp = this.player.velocity.length();
        const bob = Math.sin(this.time * (6 + sp)) * 0.012 * (sp > 0.5 ? 1 : 0.3);
        this.viewModel.position.set(0.28 + bob, -0.32 + Math.abs(bob), -0.55);
      }
      return;
    }
    let targetYaw = this.camYawT;
    const lock = this.player.lockTarget;
    const lookTarget = this._target;
    if (lock && lock.alive) {
      const dx = this.player.position.x - lock.position.x, dz = this.player.position.z - lock.position.z;
      targetYaw = Math.atan2(dx, dz);
      lookTarget.set(lock.position.x, lock.position.y + 1.4, lock.position.z);
      this.camPitchT = damp(this.camPitchT, 0.34, 4, dt);
    } else {
      this.player.aimPoint(lookTarget); lookTarget.y += 0.2;
    }
    this.camYaw = dampAngle(this.camYaw, targetYaw, 10, dt);
    this.camPitch = damp(this.camPitch, this.camPitchT, 10, dt);
    const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch), dist = this.camDist;
    this._camPos.set(
      lookTarget.x + Math.sin(this.camYaw) * cp * dist,
      lookTarget.y + sp * dist + 0.6,
      lookTarget.z + Math.cos(this.camYaw) * cp * dist
    );
    const ground = this.world.heightAt(this._camPos.x, this._camPos.z) + 1.2;
    if (this._camPos.y < ground) this._camPos.y = ground;
    this.effects.getShakeOffset(this._proj);
    this.camera.position.copy(this._camPos).add(this._proj);
    this.camera.lookAt(lookTarget);
  }
}

let _booted = false;
function boot() { if (_booted) return; _booted = true; window.__game = new Game(); }
if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", boot); else boot();