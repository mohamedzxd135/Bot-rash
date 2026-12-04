// main.js — bootstrap, camera rig, projectiles, game states, main loop.
import * as THREE from "three";
import { clamp, damp, dampAngle, rand, dist2D } from "./utils.js";
import { Effects } from "./effects.js";
import { AudioEngine } from "./audio.js";
import { World, WORLD } from "./world.js";
import { Player } from "./player.js";
import { createEnemy, Boss } from "./enemy.js";
import { Input } from "./input.js";
import { UI } from "./ui.js";
import { Story } from "./story.js";

const IS_TOUCH = ("ontouchstart" in window) || navigator.maxTouchPoints > 0 ||
  (window.matchMedia && window.matchMedia("(pointer: coarse)").matches);

class Game {
  constructor() {
    this.canvas = document.getElementById("game");
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: "high-performance" });
    const LOWFX = location.hash.includes("lowfx");
    this.renderer.setPixelRatio(LOWFX ? 0.5 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = !LOWFX;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 900);

    this.effects = new Effects(this.scene);
    this.effects.setCamera(this.camera, this.renderer);
    this.audio = new AudioEngine();
    this.world = new World(this.scene, this.effects, this.audio);
    this.player = new Player(this.scene, this.world, this.effects, this.audio);
    this.ui = new UI();
    this.input = new Input(this.canvas);

    this.enemies = [];
    this.projectiles = [];
    this.time = 0;
    this.state = "title";
    this.respawnPoint = new THREE.Vector3(0, 0, 6);
    this.bossActive = false;
    this.boss = null;
    this.deathTimer = 0;
    this._interactQueued = false;

    // camera rig
    this.camYaw = Math.PI;
    this.camYawT = Math.PI;
    this.camPitch = 0.42;
    this.camPitchT = 0.42;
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
      if (sp.type === "boss") { this.boss = createEnemy(this.scene, this.world, "boss", sp.pos, sp.zone); this.enemies.push(this.boss); continue; }
      const e = createEnemy(this.scene, this.world, sp.type, sp.pos, sp.zone);
      this.enemies.push(e);
    }
  }

  _bindUI() {
    const startAudio = () => { this.audio.init(); this.audio.resume(); };
    document.getElementById("btn-start").addEventListener("click", () => {
      startAudio();
      this.ui.showTitle(false);
      this.ui.showHUD(true);
      this.state = "playing";
      this.ui.setQuest("Seek the Ember Seals (0/3)");
      this.ui.toast("Bear the last flame, Ashbearer", true);
      if (!IS_TOUCH) this.canvas.requestPointerLock?.();
    });
    document.getElementById("btn-help").addEventListener("click", () => this.ui.showHelp(true));
    document.getElementById("btn-help-close").addEventListener("click", () => { this.ui.showHelp(false); if (this.state === "paused") this.ui.showPause(true); });
    document.getElementById("btn-pause-help").addEventListener("click", () => { this.ui.showPause(false); this.ui.showHelp(true); });
    document.getElementById("btn-resume").addEventListener("click", () => this._resume());
    document.getElementById("btn-continue").addEventListener("click", () => {
      this.ui.showVictory(false);
      this.state = "playing";
      this.ui.showHUD(true);
    });
    // respawn on any input while dead
    const respawn = () => { if (this.state === "dead") this._doRespawn(); };
    window.addEventListener("keydown", respawn);
    this.canvas.addEventListener("mousedown", respawn);
    // mobile: tap the interaction prompt
    const promptEl = document.getElementById("prompt");
    promptEl.addEventListener("click", (e) => { e.stopPropagation(); this._interactQueued = true; });
  }

  _onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  // ---------- public API used by story/enemies ----------
  spawnProjectile(from, dir, speed, dmg, owner) {
    const geo = new THREE.ConeGeometry(0.08, 0.9, 6);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0x2a1a10, emissive: 0xff5a1a, emissiveIntensity: 1.2 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(from);
    mesh.lookAt(from.clone().add(dir));
    this.scene.add(mesh);
    this.projectiles.push({ mesh, dir: dir.clone(), speed, dmg, life: 4, owner });
  }

  spawnAmbush(zone) {
    const types = zone === "woods" ? ["hound", "hound", "hollow"] : zone === "cathedral" ? ["knight", "archer"] : ["hollow", "hollow", "hound"];
    const p = this.player.position;
    types.forEach((t, i) => {
      const a = (i / types.length) * Math.PI * 2 + rand(-0.3, 0.3);
      const r = rand(12, 18);
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      const y = this.world.heightAt(x, z);
      const e = createEnemy(this.scene, this.world, t, new THREE.Vector3(x, y, z), zone);
      e.engaged = true; e.state = "chase";
      this.enemies.push(e);
    });
    this.ui.toast("Ambush!", true);
    this.audio.roar();
  }

  respawnEnemies() {
    for (const e of this.enemies) {
      if (e.isBoss) continue;
      e.alive = true; e.hp = e.maxHp; e.dead = false;
      e.position.copy(e.home);
      e.position.y = this.world.heightAt(e.home.x, e.home.z);
      e.mesh.visible = true; e.mesh.rotation.z = 0;
      e.state = "idle"; e.stateT = 0; e.engaged = false; e.staggerTimer = 0;
      e.deathT = 0;
    }
    // clear projectiles
    for (const pr of this.projectiles) this.scene.remove(pr.mesh);
    this.projectiles.length = 0;
  }

  onBossEngaged(boss) {
    this.bossActive = true;
    this.ui.showBoss(boss.name);
  }

  startBossFight() {
    this.bossActive = true;
    if (this.boss) { this.boss.engaged = true; this.ui.showBoss(this.boss.name); }
    this.ui.toast("The Ashen Warden awakens", true);
  }

  onVictory() {
    this.ui.hideBoss();
    this.ui.showHUD(false);
    document.getElementById("mobile").classList.add("hidden");
    this.ui.showVictory(true);
    document.getElementById("victory-sub").textContent =
      `The flame endures. ${this.player.souls.toLocaleString()} ash gathered · ${this.story.tablets.size}/6 tablets read.`;
    this.state = "victory";
    this.audio.heal();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  _doRespawn() {
    this.ui.showDeath(false);
    this.player.respawn(this.respawnPoint);
    this.respawnEnemies();
    this.state = "playing";
    this.ui.showHUD(true);
    if (IS_TOUCH) document.getElementById("mobile").classList.remove("hidden");
    this.camYaw = this.player.facing + Math.PI; this.camYawT = this.camYaw;
  }

  _resume() { this.ui.showPause(false); this.state = "playing"; if (!IS_TOUCH) this.canvas.requestPointerLock?.(); }

  // ---------- main loop ----------
  _loop(now) {
    requestAnimationFrame(this._loop);
    let dt = (now - this._last) / 1000;
    this._last = now;
    if (dt > 0.05) dt = 0.05; // clamp big gaps
    this.time += dt;

    this.input.consumeLook(this._look);
    this._updateCamera(dt);

    const gdt = dt * this.effects.hitScale; // hit-stop slows the world

    if (this.state === "playing" || this.state === "dead" || this.state === "paused") {
      this._updateGame(gdt, dt);
    } else {
      // idle world animation on menus
      this.world.update(gdt * 0.4, this.player.position);
      this.effects.update(dt);
    }

    this.ui.update(dt);
    this.renderer.render(this.scene, this.camera);
    this.input.endFrame();
  }

  _updateGame(gdt, dt) {
    // pause toggle
    if (this.input.wasPressed("pause") && this.state !== "dead") {
      if (this.state === "playing") { this.state = "paused"; this.ui.showPause(true); if (document.pointerLockElement) document.exitPointerLock(); }
      else if (this.state === "paused") this._resume();
    }

    if (this.state === "paused") {
      this.world.update(0, this.player.position);
      return;
    }

    // dialogue / interaction (single interact action per frame)
    let interactPressed = this.input.wasPressed("interact") || this._interactQueued;
    this._interactQueued = false;
    if (this.ui.dialogueOpen && interactPressed) {
      this.ui.advanceDialogue();
      interactPressed = false; // consumed by the dialogue
    }

    const ctx = {
      input: this.input, camera: this.camera, enemies: this.enemies, game: this,
      player: this.player, world: this.world, effects: this.effects, audio: this.audio,
    };

    if (this.state === "playing") {
      this.player.update(gdt, ctx);
    } else if (this.state === "dead") {
      this.player.update(gdt, { ...ctx, input: { wasPressed: () => false, isDown: () => false, moveVector: () => ({ x: 0, y: 0 }) } });
      this.deathTimer += dt;
      if (this.deathTimer > 1.6 && this.ui.death.classList.contains("hidden")) {
        this.ui.showDeath(true);
        if (document.pointerLockElement) document.exitPointerLock();
      }
      if (this.player.dead && this.deathTimer > 1.6) { /* wait for input */ }
    }

    // enemies
    for (const e of this.enemies) e.update(gdt, ctx);

    // boss defeat check
    if (this.boss && !this.boss.alive && !this.story.bossDefeated && this.bossActive) {
      this.story.onBossDefeated();
    }
    if (this.boss && this.bossActive) this.ui.setBoss(this.boss.hp / this.boss.maxHp);

    // player death transition
    if (this.player.dead && this.state === "playing") {
      this.state = "dead"; this.deathTimer = 0;
      this.ui.showHUD(false);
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
      // hit player
      const dx = pr.mesh.position.x - p.x, dy = pr.mesh.position.y - (p.y + 1.2), dz = pr.mesh.position.z - p.z;
      if (dx * dx + dy * dy + dz * dz < 0.6 * 0.6) {
        this.player.takeDamage(pr.dmg, pr.mesh.position, { attacker: pr.owner });
        this.effects.sparkBurst(pr.mesh.position, [1, 0.6, 0.2], 8, 4);
        pr.life = 0;
      }
      // hit ground
      if (pr.mesh.position.y < this.world.heightAt(pr.mesh.position.x, pr.mesh.position.z)) pr.life = 0;
      if (pr.life <= 0) { this.scene.remove(pr.mesh); this.projectiles.splice(i, 1); }
    }
  }

  _updateLockMarker() {
    const t = this.player.lockTarget;
    if (!t || !t.alive || this.ui.dialogueOpen) { this.ui.updateLockMarker(0, 0, false); return; }
    this._proj.set(t.position.x, t.position.y + 1.6, t.position.z).project(this.camera);
    if (this._proj.z > 1) { this.ui.updateLockMarker(0, 0, false); return; }
    const x = (this._proj.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-this._proj.y * 0.5 + 0.5) * window.innerHeight;
    this.ui.updateLockMarker(x, y, true);
  }

  _syncHUD() {
    this.ui.setHP(this.player.hp, this.player.maxHp);
    this.ui.setStamina(this.player.stamina, this.player.maxStamina);
    this.ui.setFP(this.player.fp, this.player.maxFp);
    this.ui.setFlasks(this.player.flasks);
    this.ui.setSouls(this.player.souls);
  }

  _updateCamera(dt) {
    // apply look input
    const sens = 0.0028;
    if (this.state === "playing") {
      this.camYawT -= this._look.x * sens;
      this.camPitchT = clamp(this.camPitchT + this._look.y * sens, 0.08, 1.15);
    }

    let targetYaw = this.camYawT;
    const lock = this.player.lockTarget;
    const lookTarget = this._target;
    if (lock && lock.alive) {
      const dx = this.player.position.x - lock.position.x;
      const dz = this.player.position.z - lock.position.z;
      targetYaw = Math.atan2(dx, dz);
      lookTarget.set(lock.position.x, lock.position.y + 1.4, lock.position.z);
      this.camPitchT = damp(this.camPitchT, 0.34, 4, dt);
    } else {
      this.player.aimPoint(lookTarget);
      lookTarget.y += 0.2;
    }
    this.camYaw = dampAngle(this.camYaw, targetYaw, 10, dt);
    this.camPitch = damp(this.camPitch, this.camPitchT, 10, dt);

    const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    const dist = this.camDist;
    this._camPos.set(
      lookTarget.x + Math.sin(this.camYaw) * cp * dist,
      lookTarget.y + sp * dist + 0.6,
      lookTarget.z + Math.cos(this.camYaw) * cp * dist
    );
    // keep camera above ground
    const ground = this.world.heightAt(this._camPos.x, this._camPos.z) + 1.2;
    if (this._camPos.y < ground) this._camPos.y = ground;

    // screen shake
    this.effects.getShakeOffset(this._proj);
    this.camera.position.copy(this._camPos).add(this._proj);
    this.camera.lookAt(lookTarget);
  }
}

let _booted = false;
function boot() {
  if (_booted) return;
  _booted = true;
  window.__game = new Game();
}
if (document.readyState === "loading") {
  window.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}