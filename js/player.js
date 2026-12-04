// player.js — the Ashbearer: third-person controller, smooth movement,
// dodge-roll with i-frames, stamina, lock-on, and a full melee moveset.
import * as THREE from "three";
import { clamp, damp, dampAngle, lerp, rand, angleDelta } from "./utils.js";

const UP = new THREE.Vector3(0, 1, 0);

const CFG = {
  radius: 0.55,
  walk: 4.3,
  sprint: 7.6,
  accel: 14,
  turn: 12,
  maxHp: 100,
  maxStamina: 100,
  maxFp: 60,
  staminaRegen: 26,
  staminaDelay: 0.55,
  rollCost: 22,
  rollSpeed: 10.5,
  rollTime: 0.55,
  rollIFrames: 0.34,
  lightCost: 14,
  heavyCost: 30,
  lightRange: 2.6,
  heavyRange: 3.2,
  lightArc: 1.1,   // radians half-angle
  heavyArc: 1.3,
  flasks: 3,
  healAmount: 45,
};

// Weapon archetypes — each changes reach, damage, stamina and feel.
export const WEAPONS = {
  longsword: { name: "Longsword", range: 2.6, heavyRange: 3.2, arc: 1.1, heavyArc: 1.3, light: 14, heavy: 30, lightCost: 14, heavyCost: 30, color: 0xb8bcc4, len: 1.35, thick: 0.09, type: "melee" },
  greatsword: { name: "Greatsword", range: 3.2, heavyRange: 4.0, arc: 1.2, heavyArc: 1.5, light: 22, heavy: 48, lightCost: 20, heavyCost: 40, color: 0xc8ccd4, len: 1.9, thick: 0.16, type: "melee" },
  spear: { name: "Spear", range: 3.6, heavyRange: 4.4, arc: 0.7, heavyArc: 0.9, light: 16, heavy: 28, lightCost: 12, heavyCost: 26, color: 0xb0b0a0, len: 2.4, thick: 0.05, type: "melee" },
  daggers: { name: "Twin Daggers", range: 2.0, heavyRange: 2.6, arc: 1.3, heavyArc: 1.5, light: 10, heavy: 20, lightCost: 9, heavyCost: 18, color: 0xd0d0d8, len: 0.9, thick: 0.07, type: "melee" },
  staff: { name: "Ember Staff", range: 3.0, heavyRange: 3.0, arc: 1.0, heavyArc: 1.0, light: 12, heavy: 26, lightCost: 14, heavyCost: 24, color: 0x8a5a2a, len: 1.8, thick: 0.06, type: "staff" },
};

export class Player {
  constructor(scene, world, effects, audio) {
    this.scene = scene;
    this.world = world;
    this.effects = effects;
    this.audio = audio;

    this.position = new THREE.Vector3(0, 0, 6);
    this.velocity = new THREE.Vector3();
    this.facing = Math.PI; // face toward -z initially (toward hub)
    this.radius = CFG.radius;

    this.maxHp = CFG.maxHp; this.hp = CFG.maxHp;
    this.maxStamina = CFG.maxStamina; this.stamina = CFG.maxStamina;
    this.maxFp = CFG.maxFp; this.fp = CFG.maxFp;
    this.flasks = CFG.flasks;
    this.souls = 0;
    this.weaponId = "longsword";
    this.unlocked = new Set(["longsword"]);
    this._weaponOrder = ["longsword", "greatsword", "spear", "daggers", "staff"];

    this.state = "idle";      // idle|move|sprint|roll|attack|heavy|block|drink|stagger|dead
    this.stateT = 0;
    this.comboStep = 0;
    this.comboTimer = 0;
    this.attackHitDone = false;
    this.swingHits = new Set();
    this.iframe = 0;
    this.staminaTimer = 0;
    this.blockStart = -10;
    this.lockTarget = null;
    this.dead = false;
    this.rollDir = new THREE.Vector3();
    this._move = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._camDir = new THREE.Vector3();
    this.animPhase = 0;
    this.stepTimer = 0;
    this.hitFlash = 0;
    this.airY = 0;
    this.jumpVel = 0;

    this._buildMesh();
    this.position.y = world.heightAt(this.position.x, this.position.z);
    this.mesh.position.copy(this.position);
  }

  _buildMesh() {
    const armor = new THREE.MeshStandardMaterial({ color: 0x2c2f36, metalness: 0.7, roughness: 0.5 });
    const armorDark = new THREE.MeshStandardMaterial({ color: 0x1a1c22, metalness: 0.6, roughness: 0.6 });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x5a1f1a, roughness: 0.95 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xb9a08a, roughness: 0.8 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.95, roughness: 0.25 });

    const root = new THREE.Group();
    const body = new THREE.Group(); root.add(body);
    this.body = body;

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.0, 0.48), armor);
    torso.position.y = 1.45; torso.castShadow = true; body.add(torso);
    // chest emblem
    const emblem = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12),
      new THREE.MeshStandardMaterial({ color: 0xff7a2f, emissive: 0xff5a1a, emissiveIntensity: 1.4 }));
    emblem.position.set(0, 1.55, 0.25); body.add(emblem);
    // tattered cape
    const cape = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.2), cloth);
    cape.position.set(0, 1.2, -0.28); cape.rotation.x = 0.15; body.add(cape);
    this.cape = cape;

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), skin);
    head.position.y = 2.18; head.castShadow = true; body.add(head);
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.5, 10), armorDark);
    hood.position.y = 2.34; body.add(hood);
    this.head = head;

    // arms
    const mkArm = (side) => {
      const pivot = new THREE.Group();
      pivot.position.set(0.55 * side, 1.85, 0);
      const upper = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.85, 0.2), armor);
      upper.position.y = -0.42; upper.castShadow = true; pivot.add(upper);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), skin);
      hand.position.y = -0.85; pivot.add(hand);
      body.add(pivot);
      return pivot;
    };
    this.armL = mkArm(-1);
    this.armR = mkArm(1);

    // legs
    const mkLeg = (side) => {
      const pivot = new THREE.Group();
      pivot.position.set(0.24 * side, 0.95, 0);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.95, 0.26), armorDark);
      leg.position.y = -0.47; leg.castShadow = true; pivot.add(leg);
      body.add(pivot);
      return pivot;
    };
    this.legL = mkLeg(-1);
    this.legR = mkLeg(1);

    // weapon in right hand (rebuilt by setWeapon)
    this._buildWeapon();

    // small shield on left
    const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 16),
      new THREE.MeshStandardMaterial({ color: 0x3a2a22, metalness: 0.5, roughness: 0.6 }));
    shield.rotation.x = Math.PI / 2;
    shield.position.set(0, -0.7, 0.15);
    shield.castShadow = true;
    this.armL.add(shield);
    this.shield = shield;

    root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.mesh = root;
    this.scene.add(root);
    this.mesh.rotation.y = this.facing;
  }

  _buildWeapon() {
    if (this.sword) this.armR.remove(this.sword);
    const w = WEAPONS[this.weaponId] || WEAPONS.longsword;
    const steel = new THREE.MeshStandardMaterial({ color: w.color, metalness: 0.9, roughness: 0.3 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1c22, metalness: 0.6, roughness: 0.6 });
    const g = new THREE.Group();
    if (w.type === "staff") {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(w.thick, w.thick, w.len, 6), new THREE.MeshStandardMaterial({ color: 0x5a3a1a }));
      shaft.position.y = w.len / 2 - 0.2; shaft.castShadow = true; g.add(shaft);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), new THREE.MeshStandardMaterial({ color: 0xff7a2f, emissive: 0xff5a1a, emissiveIntensity: 2.5 }));
      orb.position.y = w.len - 0.2; g.add(orb);
    } else {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(w.thick, w.len, 0.03), steel);
      blade.position.y = w.len / 2 + 0.1; blade.castShadow = true; g.add(blade);
      if (this.weaponId !== "spear") { const guard = new THREE.Mesh(new THREE.BoxGeometry(w.thick * 4, 0.08, 0.08), steel); guard.position.y = 0.1; g.add(guard); }
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 6), dark); grip.position.y = -0.1; g.add(grip);
    }
    g.position.set(0, -0.85, 0.1);
    g.rotation.x = -0.2;
    this.armR.add(g);
    this.sword = g;
    this._swordBaseRot = g.rotation.clone();
  }

  setWeapon(id) {
    if (!this.unlocked.has(id)) return;
    if (this.weaponId === id) return;
    this.weaponId = id;
    this._buildWeapon();
  }
  unlockWeapon(id) { this.unlocked.add(id); }
  cycleWeapon() {
    const avail = this._weaponOrder.filter((w) => this.unlocked.has(w));
    const i = avail.indexOf(this.weaponId);
    this.setWeapon(avail[(i + 1) % avail.length]);
  }

  get alive() { return !this.dead; }
  get busy() {
    return ["roll", "attack", "heavy", "drink", "stagger"].includes(this.state);
  }
  get blocking() { return this.state === "block"; }

  aimPoint(out) {
    return out.set(this.position.x, this.position.y + 1.6, this.position.z);
  }

  setState(s) { this.state = s; this.stateT = 0; }

  update(dt, ctx) {
    const { input, camera, enemies } = ctx;
    this.stateT += dt;
    this.iframe = Math.max(0, this.iframe - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 3);
    this.comboTimer = Math.max(0, this.comboTimer - dt);

    if (this.dead) { this._updateDead(dt); return; }

    // ---- lock-on toggle ----
    if (input.wasPressed("lock")) this._toggleLock(enemies);
    if (this.lockTarget && (!this.lockTarget.alive || this._tmp.subVectors(this.lockTarget.position, this.position).length() > 28)) {
      this.lockTarget = null;
    }

    // ---- weapon switching ----
    const wkeys = ["weapon1", "weapon2", "weapon3", "weapon4", "weapon5"];
    for (let i = 0; i < wkeys.length; i++) if (input.wasPressed(wkeys[i])) this.setWeapon(this._weaponOrder[i]);
    if (input.wasPressed("swap")) this.cycleWeapon();

    // ---- movement input (camera relative) ----
    input.moveVector(this._move);
    camera.getWorldDirection(this._camDir);
    this._camDir.y = 0; this._camDir.normalize();
    this._right.crossVectors(this._camDir, UP).normalize();
    this._fwd.copy(this._camDir);
    const wish = this._tmp.copy(this._fwd).multiplyScalar(this._move.y).addScaledVector(this._right, this._move.x);
    const wishLen = wish.length();

    // ---- state machine ----
    this._handleActions(dt, input, wish, wishLen);

    // ---- locomotion ----
    if (this.state === "roll") {
      const t = this.stateT / CFG.rollTime;
      const sp = CFG.rollSpeed * (1 - t * 0.6);
      this.velocity.copy(this.rollDir).multiplyScalar(sp);
      if (this.stateT >= CFG.rollTime) this.setState("idle");
    } else if (this.state === "attack" || this.state === "heavy") {
      // small forward drift during swing
      this.velocity.multiplyScalar(1 - Math.min(1, dt * 8));
      this._updateAttack(dt, ctx);
    } else if (this.state === "stagger") {
      this.velocity.multiplyScalar(1 - Math.min(1, dt * 6));
      if (this.stateT > 0.5) this.setState("idle");
    } else if (this.state === "drink") {
      this.velocity.multiplyScalar(1 - Math.min(1, dt * 6));
      if (this.stateT > 0.9 && !this._drank) { this._drank = true; this._applyHeal(); }
      if (this.stateT > 1.1) this.setState("idle");
    } else {
      // free movement
      let speed = CFG.walk;
      const wantSprint = this.state !== "block" && input.isDown("sprint") && wishLen > 0.1 && this.stamina > 1;
      if (this.state !== "block") {
        if (wantSprint) { speed = CFG.sprint; this.state = "sprint"; }
        else if (wishLen > 0.1) this.state = "move";
        else this.state = "idle";
      } else {
        speed = CFG.walk * 0.45; // slow shuffle while guarding
      }
      const targetVel = this._tmp.copy(wish).multiplyScalar(wishLen > 0.01 ? speed : 0);
      this.velocity.x = damp(this.velocity.x, targetVel.x, CFG.accel, dt);
      this.velocity.z = damp(this.velocity.z, targetVel.z, CFG.accel, dt);

      if (wantSprint) { this.stamina -= 18 * dt; this.staminaTimer = CFG.staminaDelay; }

      // facing
      if (this.lockTarget) {
        const d = this._tmp.subVectors(this.lockTarget.position, this.position);
        const targetFace = Math.atan2(d.x, d.z);
        this.facing = dampAngle(this.facing, targetFace, CFG.turn, dt);
      } else if (wishLen > 0.1) {
        const targetFace = Math.atan2(wish.x, wish.z);
        this.facing = dampAngle(this.facing, targetFace, CFG.turn, dt);
      }
    }

    // ---- integrate ----
    this.position.addScaledVector(this.velocity, dt);
    this.world.collide(this.position, this.radius);
    // vertical (jump) offset
    if (this.airY > 0 || this.jumpVel > 0) {
      this.jumpVel -= 18 * dt;
      this.airY += this.jumpVel * dt;
      if (this.airY <= 0) { this.airY = 0; this.jumpVel = 0; }
    }
    this.position.y = this.world.heightAt(this.position.x, this.position.z) + this.airY;

    // ---- stamina regen ----
    this.staminaTimer = Math.max(0, this.staminaTimer - dt);
    if (this.staminaTimer <= 0 && this.state !== "block" && this.state !== "sprint") {
      this.stamina = Math.min(this.maxStamina, this.stamina + CFG.staminaRegen * dt);
    }
    this.stamina = clamp(this.stamina, 0, this.maxStamina);

    // ---- footsteps ----
    const hspeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (hspeed > 0.5 && this.state !== "roll") {
      this.stepTimer -= dt * hspeed;
      if (this.stepTimer <= 0) { this.stepTimer = 2.4; this.audio.swing(false); }
    }

    this._animate(dt, hspeed);
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.facing;

    // ember trail while sprinting / low hp
    if (this.state === "sprint" && Math.random() < 0.5) this.effects.emberTrail(this.position);
  }

  _handleActions(dt, input, wish, wishLen) {
    // dodge roll
    if (input.wasPressed("roll") && this.stamina >= CFG.rollCost && (this.state === "idle" || this.state === "move" || this.state === "sprint" || this.state === "block")) {
      this.stamina -= CFG.rollCost; this.staminaTimer = CFG.staminaDelay;
      let dir = wishLen > 0.1 ? wish.clone().normalize() : new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
      this.rollDir.copy(dir);
      this.facing = Math.atan2(dir.x, dir.z);
      this.iframe = CFG.rollIFrames;
      this.setState("roll");
      this.audio.roll();
      return;
    }
    // jump (small hop)
    if (input.wasPressed("jump") && (this.state === "idle" || this.state === "move") && this.airY <= 0.01) {
      this.jumpVel = 6.8;
      this.airY = 0.02;
    }
    // flask
    if (input.wasPressed("flask") && this.flasks > 0 && !this.busy && this.state !== "block") {
      this.flasks--;
      this._drank = false; this.setState("drink"); this.audio.heal(); return;
    }
    // block (hold)
    if (this.state !== "roll" && this.state !== "attack" && this.state !== "heavy" && this.state !== "drink" && this.state !== "stagger") {
      if (input.isDown("block") && this.stamina > 0) {
        if (this.state !== "block") { this.blockStart = performance.now() / 1000; }
        this.state = "block";
      } else if (this.state === "block") {
        this.state = "idle";
      }
    }
    // light attack (combo)
    const w = WEAPONS[this.weaponId] || WEAPONS.longsword;
    if (input.wasPressed("light") && this.stamina >= w.lightCost && (this.state === "idle" || this.state === "move" || this.state === "sprint" || this.state === "block" || (this.state === "attack" && this.stateT > 0.25))) {
      if (this.state === "attack" && this.comboTimer > 0) this.comboStep = (this.comboStep + 1) % 3;
      else this.comboStep = 0;
      this.stamina -= w.lightCost; this.staminaTimer = CFG.staminaDelay;
      this.attackHitDone = false; this.swingHits.clear();
      this.setState("attack");
      this.comboTimer = 0.6;
      this.audio.swing(false);
      return;
    }
    // heavy attack
    if (input.wasPressed("heavy") && this.stamina >= w.heavyCost && (this.state === "idle" || this.state === "move" || this.state === "sprint")) {
      this.stamina -= w.heavyCost; this.staminaTimer = CFG.staminaDelay;
      this.attackHitDone = false; this.swingHits.clear();
      this.setState("heavy");
      this.audio.swing(true);
      return;
    }
  }

  _updateAttack(dt, ctx) {
    const heavy = this.state === "heavy";
    const windup = heavy ? 0.42 : 0.14;
    const active = heavy ? 0.22 : 0.16;
    const recover = heavy ? 0.5 : 0.24;
    const t = this.stateT;
    if (t >= windup && t <= windup + active && !this.attackHitDone) {
      this._doHit(ctx, heavy);
    }
    if (t >= windup + active + recover) {
      this.setState("idle");
    }
  }

  _doHit(ctx, heavy) {
    this.attackHitDone = true;
    const w = WEAPONS[this.weaponId] || WEAPONS.longsword;
    // Ember Staff: heavy attack hurls a fireball instead of a melee swing.
    if (w.type === "staff" && heavy) {
      const from = this.position.clone().setY(this.position.y + 1.5);
      const dir = new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
      if (ctx.game && ctx.game.spawnProjectile) ctx.game.spawnProjectile(from, dir, 18, w.heavy * 2, this, 0xff7a2f);
      this.audio.swing(true);
      return;
    }
    const range = heavy ? w.heavyRange : w.range;
    const arc = heavy ? w.heavyArc : w.arc;
    const dmgBase = heavy ? w.heavy : (this.comboStep === 2 ? Math.round(w.light * 1.5) : w.light);
    const faceX = Math.sin(this.facing), faceZ = Math.cos(this.facing);
    for (const e of ctx.enemies) {
      if (!e.alive || this.swingHits.has(e.id)) continue;
      const dx = e.position.x - this.position.x, dz = e.position.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range + e.radius) continue;
      const dot = (dx * faceX + dz * faceZ) / (dist || 1);
      if (dot < Math.cos(arc)) continue;
      this.swingHits.add(e.id);
      let crit = false;
      if (e.staggered) crit = true;
      const dmg = crit ? Math.round(dmgBase * 2.2) : dmgBase;
      e.takeDamage(dmg, { from: this.position, heavy, crit, player: this });
      if (ctx.game && ctx.game.net) ctx.game.net.sendEnemyDamage(e.id, dmg, crit);
      this.effects.bloodBurst(e.position.clone().setY(e.position.y + 1.2), heavy ? 22 : 12, heavy ? 7 : 5);
      this.effects.damageNumber(e.position.clone().setY(e.position.y + 2.2), crit ? dmg + "!" : String(dmg), crit ? "crit" : "");
      this.effects.hitStop(crit ? 0.05 : 0.12, crit ? 0.09 : 0.05);
      this.effects.shake(heavy ? 0.5 : 0.25);
      this.audio.hit(crit);
    }
  }

  _applyHeal() {
    if (this.hp >= this.maxHp) return;
    this.hp = Math.min(this.maxHp, this.hp + CFG.healAmount);
    this.effects.damageNumber(this.position.clone().setY(this.position.y + 2.4), "+" + CFG.healAmount, "heal");
  }

  drinkFlask() { this.flasks = Math.max(0, this.flasks - 1); }

  takeDamage(amount, fromPos, opts = {}) {
    if (this.dead || this.iframe > 0) return;
    // parry
    const now = performance.now() / 1000;
    if (this.state === "block" && (now - this.blockStart) < 0.28 && opts.attacker) {
      opts.attacker.stagger(1.2);
      this.effects.sparkBurst(this.position.clone().setY(this.position.y + 1.5), [1, 1, 0.7], 20, 7);
      this.effects.damageNumber(this.position.clone().setY(this.position.y + 2.4), "PARRY", "crit");
      this.audio.block();
      this.effects.hitStop(0.05, 0.1);
      return;
    }
    let dmg = amount;
    if (this.state === "block") {
      const cost = amount * 0.7;
      if (this.stamina >= cost) {
        this.stamina -= cost; this.staminaTimer = CFG.staminaDelay;
        dmg = amount * 0.15;
        this.audio.block();
        this.effects.sparkBurst(this.position.clone().setY(this.position.y + 1.4), [1, 0.9, 0.6], 10, 5);
      } else {
        this.stamina = 0; this.setState("stagger"); dmg = amount * 0.6; // guard break
        this.audio.block();
      }
    }
    this.hp -= dmg;
    this.hitFlash = 1;
    this.effects.shake(0.35);
    this.effects.damageNumber(this.position.clone().setY(this.position.y + 2.2), "-" + Math.round(dmg), "hurt");
    document.getElementById("damage-flash").style.opacity = "0.8";
    setTimeout(() => (document.getElementById("damage-flash").style.opacity = "0"), 120);
    if (this.hp <= 0) { this.hp = 0; this._die(); }
    else if (this.state !== "block") this.setState("stagger");
  }

  stagger(dur = 0.4) { if (!this.dead && this.state !== "roll") { this.setState("stagger"); this.stateT = 0.5 - dur; } }

  _die() {
    this.dead = true; this.setState("dead");
    this.audio.death();
  }
  _updateDead(dt) {
    this.velocity.multiplyScalar(1 - Math.min(1, dt * 4));
    this.body.rotation.z = damp(this.body.rotation.z, Math.PI / 2, 4, dt);
    this.body.position.y = damp(this.body.position.y, 0.3, 4, dt);
    this.mesh.position.copy(this.position);
  }

  respawn(pos) {
    this.dead = false;
    this.hp = this.maxHp; this.stamina = this.maxStamina; this.fp = this.maxFp;
    this.flasks = CFG.flasks;
    this.position.copy(pos);
    this.position.y = this.world.heightAt(pos.x, pos.z);
    this.velocity.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
    this.lockTarget = null;
    this.setState("idle");
    this.mesh.position.copy(this.position);
  }

  _toggleLock(enemies) {
    if (this.lockTarget) { this.lockTarget = null; return; }
    let best = null, bestScore = 1e9;
    const fx = Math.sin(this.facing), fz = Math.cos(this.facing);
    for (const e of enemies) {
      if (!e.alive || e.isBoss && !e.engaged) continue;
      const dx = e.position.x - this.position.x, dz = e.position.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 26) continue;
      const dot = (dx * fx + dz * fz) / (dist || 1);
      if (dot < 0.2) continue;
      const score = dist - dot * 8;
      if (score < bestScore) { bestScore = score; best = e; }
    }
    this.lockTarget = best;
  }

  // ---------------- procedural animation ----------------
  _animate(dt, hspeed) {
    const t = this.stateT;
    let legAmp = 0, armAmp = 0, lean = 0, bodyY = 0, bodyRoll = 0;
    const moving = hspeed > 0.4 && (this.state === "move" || this.state === "sprint");

    if (moving) {
      this.animPhase += dt * (this.state === "sprint" ? 12 : 8);
      const s = Math.sin(this.animPhase), c = Math.cos(this.animPhase);
      legAmp = 0.7; armAmp = 0.5;
      this.legL.rotation.x = s * legAmp;
      this.legR.rotation.x = -s * legAmp;
      this.armL.rotation.x = -s * armAmp;
      this.armR.rotation.x = s * armAmp;
      lean = this.state === "sprint" ? 0.25 : 0.08;
      bodyY = Math.abs(c) * 0.05;
    } else {
      this.legL.rotation.x = damp(this.legL.rotation.x, 0, 8, dt);
      this.legR.rotation.x = damp(this.legR.rotation.x, 0, 8, dt);
      this.armL.rotation.x = damp(this.armL.rotation.x, 0, 8, dt);
      this.armR.rotation.x = damp(this.armR.rotation.x, 0, 8, dt);
      bodyY = Math.sin(performance.now() / 700) * 0.02;
    }

    // state overrides
    if (this.state === "roll") {
      const p = t / CFG.rollTime;
      this.body.rotation.x = p * Math.PI * 2;
      bodyY = -0.3 + Math.sin(p * Math.PI) * 0.2;
      this.legL.rotation.x = 1.2; this.legR.rotation.x = 1.2;
      this.armL.rotation.x = 1.4; this.armR.rotation.x = 1.4;
    } else {
      this.body.rotation.x = damp(this.body.rotation.x % (Math.PI * 2), 0, 10, dt);
      if (Math.abs(this.body.rotation.x) > Math.PI) this.body.rotation.x = 0;
    }

    if (this.state === "attack" || this.state === "heavy") {
      const heavy = this.state === "heavy";
      const windup = heavy ? 0.42 : 0.14;
      const active = heavy ? 0.22 : 0.16;
      const total = windup + active + 0.2;
      const p = clamp(t / total, 0, 1);
      // sword swing arc
      let swing;
      if (t < windup) swing = lerp(-2.2, -0.6, t / windup); // raise
      else if (t < windup + active) swing = lerp(-0.6, 1.4, (t - windup) / active); // slash
      else swing = lerp(1.4, 0, (t - windup - active) / 0.2);
      this.armR.rotation.x = swing;
      this.armR.rotation.z = heavy ? 0.4 : 0.15;
      this.body.rotation.y = Math.sin(p * Math.PI) * (heavy ? 0.6 : 0.35) * (this.comboStep === 1 ? -1 : 1);
      lean = 0.15;
      if (t >= windup && t <= windup + active) this.sword.rotation.z = -0.4;
      else this.sword.rotation.z = damp(this.sword.rotation.z, 0, 10, dt);
    } else {
      this.armR.rotation.z = damp(this.armR.rotation.z, 0, 8, dt);
      this.body.rotation.y = damp(this.body.rotation.y, 0, 8, dt);
      this.sword.rotation.z = damp(this.sword.rotation.z, 0, 8, dt);
    }

    if (this.state === "block") {
      this.armL.rotation.x = damp(this.armL.rotation.x, -1.5, 12, dt);
      this.armL.rotation.z = damp(this.armL.rotation.z, 0.5, 12, dt);
      this.armR.rotation.x = damp(this.armR.rotation.x, -0.4, 12, dt);
      lean = 0.1;
    } else {
      this.armL.rotation.z = damp(this.armL.rotation.z, 0, 8, dt);
    }

    if (this.state === "drink") {
      this.armR.rotation.x = damp(this.armR.rotation.x, -2.4, 10, dt);
      this.head.rotation.x = damp(this.head.rotation.x, -0.3, 8, dt);
    } else {
      this.head.rotation.x = damp(this.head.rotation.x, 0, 8, dt);
    }

    this.body.position.y = damp(this.body.position.y, bodyY, 10, dt);
    this.body.rotation.z = damp(this.body.rotation.z, bodyRoll, 8, dt);
    // lean forward relative to facing
    this.body.rotation.x = this.state === "roll" ? this.body.rotation.x : damp(this.body.rotation.x, lean, 8, dt);
  }
}