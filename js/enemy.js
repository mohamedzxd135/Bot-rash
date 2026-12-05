// enemy.js — state-machine AI for the fallen: hollows, hounds, knights,
// archers, plus wraiths, brutes and casters — and three multi-phase bosses.
import * as THREE from "three";
import { clamp, damp, dampAngle, lerp, rand, choice, dist2D } from "./utils.js";
import { createHumanoid, createDragon } from "./rig.js";

let _id = 1;

const STATS = {
  hollow: { hp: 42, speed: 3.2, dmg: 12, aggro: 16, range: 2.3, windup: 0.5, recover: 0.7, souls: 40, radius: 0.5, scale: 0.95, color: 0x6a6258 },
  hound: { hp: 28, speed: 5.4, dmg: 9, aggro: 20, range: 2.0, windup: 0.34, recover: 0.5, souls: 30, radius: 0.5, scale: 0.8, color: 0x3a2f2a },
  knight: { hp: 95, speed: 3.0, dmg: 20, aggro: 18, range: 2.7, windup: 0.62, recover: 0.9, souls: 95, radius: 0.6, scale: 1.12, color: 0x2c2f36 },
  archer: { hp: 34, speed: 3.0, dmg: 14, aggro: 27, range: 16, windup: 0.7, recover: 1.1, souls: 55, radius: 0.5, scale: 0.95, color: 0x4a3a2a },
  wraith: { hp: 30, speed: 5.0, dmg: 16, aggro: 24, range: 2.4, windup: 0.4, recover: 0.55, souls: 70, radius: 0.5, scale: 1.0, color: 0x8aa0b8 },
  brute: { hp: 170, speed: 2.4, dmg: 28, aggro: 18, range: 3.2, windup: 0.8, recover: 1.1, souls: 140, radius: 0.9, scale: 1.5, color: 0x4a3a30 },
  caster: { hp: 40, speed: 2.8, dmg: 18, aggro: 28, range: 18, windup: 0.8, recover: 1.2, souls: 80, radius: 0.5, scale: 1.0, color: 0x5a3a6a },
  revenant: { hp: 120, speed: 3.1, dmg: 22, aggro: 20, range: 2.6, windup: 0.55, recover: 0.8, souls: 110, radius: 0.6, scale: 1.05, color: 0x2a3a30 },
  demon: { hp: 150, speed: 3.6, dmg: 26, aggro: 22, range: 2.8, windup: 0.5, recover: 0.7, souls: 130, radius: 0.7, scale: 1.15, color: 0x8a2a1a },
};

const BOSS_DEFS = {
  warden: { name: "Ashen Warden, Keeper of the Last Flame", hp: 950, speed: 3.4, dmg: 26, radius: 1.3, scale: 1.9, color: 0x1e2026, glow: 0xff5a1a, souls: 1000, phases: [0.6, 0.3] },
  king: { name: "The Hollow King", hp: 1300, speed: 2.8, dmg: 30, radius: 1.6, scale: 2.2, color: 0x2a2438, glow: 0x8a6aff, souls: 1500, phases: [0.66, 0.33] },
  seraph: { name: "Veiled Seraph of the Heart", hp: 1150, speed: 4.6, dmg: 24, radius: 1.1, scale: 1.7, color: 0x2a3a4a, glow: 0x6ad0ff, souls: 2000, phases: [0.7, 0.35] },
  dragon: { name: "Vharoth, the Ash Dragon", hp: 1600, speed: 3.6, dmg: 34, radius: 2.2, scale: 1.5, color: 0x4a1e12, glow: 0xff5a1a, souls: 2500, phases: [0.65, 0.3] },
  demonlord: { name: "Malgrath, the Demon Lord", hp: 1450, speed: 3.2, dmg: 32, radius: 1.5, scale: 2.0, color: 0x3a1414, glow: 0xff3010, souls: 2200, phases: [0.66, 0.33] },
};

export class Enemy {
  constructor(scene, world, type, pos, zone) {
    this.scene = scene; this.world = world;
    this.type = type; this.zone = zone;
    this.id = _id++;
    const s = STATS[type] || STATS.hollow;
    this.stats = s;
    this.isBoss = false;
    this.maxHp = s.hp; this.hp = s.hp;
    this.speed = s.speed; this.damage = s.dmg; this.radius = s.radius;
    this.alive = true; this.engaged = false; this.staggered = false; this.staggerTimer = 0;
    this.state = "idle"; this.stateT = 0;
    this.facing = rand(0, Math.PI * 2);
    this.home = pos.clone(); this.position = pos.clone();
    this.velocity = new THREE.Vector3();
    this.attackDone = false;
    this.patrolTarget = this._pickPatrol();
    this.animPhase = rand(0, 10);
    this.hitFlash = 0; this.deathT = 0;
    this._tmp = new THREE.Vector3();
    this._buildMesh(s);
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.facing;
    scene.add(this.mesh);
  }

  _pickPatrol() {
    const a = rand(0, Math.PI * 2), r = rand(3, 12);
    return new THREE.Vector3(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r);
  }

  _buildMesh(s) {
    const t = this.type;
    let rig;
    if (t === "dragon") {
      rig = createDragon({ color: s.color || 0x3a1a1a, glow: 0xff4a1a, scale: s.scale || 1 });
    } else if (t === "hound") {
      rig = createDragon({ color: s.color || 0x3a2f2a, glow: 0xff3020, scale: (s.scale || 1) * 0.55, wings: false });
    } else {
      const cfg = {
        hollow: { weapon: "sword", shield: false, cape: true, eye: 0xff3020 },
        knight: { weapon: "sword", shield: true, cape: false, eye: 0xff3020, armor: 0x2c2f36, armorDark: 0x1a1c22 },
        archer: { weapon: "none", shield: false, cape: true, eye: 0xffaa30, armor: 0x4a3a2a },
        brute: { weapon: "greatsword", shield: false, cape: false, eye: 0xff3020, scale: 1.5, horns: true, armor: 0x4a3a30 },
        wraith: { weapon: "none", shield: false, cape: true, eye: 0x6ad0ff, floating: true, armor: 0x3a4a5a, skin: 0x8aa0b8 },
        caster: { weapon: "staff", shield: false, cape: true, eye: 0xff6aff, armor: 0x5a3a6a },
        revenant: { weapon: "sword", shield: true, cape: false, eye: 0x30ff80, armor: 0x2a3a30, skin: 0x6a7a6a },
        demon: { weapon: "greatsword", shield: false, cape: false, eye: 0xff5020, horns: true, wings: true, armor: 0x3a1414, skin: 0x8a2a1a, scale: 1.15 },
      }[t] || { weapon: "sword", shield: false, cape: true, eye: 0xff3020 };
      rig = createHumanoid(Object.assign({ scale: s.scale || 1, metal: 0x9a9aa2, cloth: 0x3a1414 }, cfg));
    }
    this.rig = rig;
    this.mesh = rig.mesh;
    this.bodyMat = null;
    this.weapon = rig.weaponGroup || null;
  }

  takeDamage(amount, opts = {}) {
    if (!this.alive) return;
    this.hp -= amount; this.hitFlash = 1; this.engaged = true;
    if (!this.isBoss && (opts.heavy || opts.crit) && Math.random() < 0.6) this.stagger(0.5);
    if (this.hp <= 0) { this.hp = 0; this._die(opts); }
  }
  stagger(dur) { if (!this.alive || this.isBoss) return; this.staggerTimer = Math.max(this.staggerTimer, dur); this.state = "stagger"; this.stateT = 0; }
  _die(opts) { this.alive = false; this.state = "dead"; this.deathT = 0; if (opts && opts.player) opts.player.souls += this.stats.souls; }

  update(dt, ctx) {
    const { player, effects } = ctx;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 3);
    if (!this.alive) { this._updateDeath(dt, effects); return; }
    this.stateT += dt;
    if (this.staggerTimer > 0) {
      this.staggerTimer -= dt;
      if (this.staggerTimer <= 0) { this.staggered = false; this.state = "chase"; this.stateT = 0; }
      this._animate(dt, 0); this._applyTransform(); return;
    }
    const p = player.position;
    const d = dist2D(this.position.x, this.position.z, p.x, p.z);
    if (!player.alive) { if (this.state === "chase" || this.state === "windup" || this.state === "attack") this.state = "idle"; }
    switch (this.state) {
      case "idle": this._idle(dt, ctx, d); break;
      case "patrol": this._patrol(dt, ctx); break;
      case "chase": this._chase(dt, ctx, d); break;
      case "windup": this._windup(dt, ctx, d); break;
      case "attack": this._attack(dt, ctx, d); break;
      case "recover": if (this.stateT > this.stats.recover) { this.state = "chase"; this.stateT = 0; } this._animate(dt, 0); break;
      default: this.state = "idle";
    }
    this._applyTransform();
  }

  _idle(dt, ctx, d) {
    const { player } = ctx;
    this._animate(dt, 0);
    if (player.alive && d < this.stats.aggro) { this.engaged = true; this.state = "chase"; this.stateT = 0; }
    else if (this.stateT > 2 && Math.random() < 0.5) { this.patrolTarget = this._pickPatrol(); this.state = "patrol"; this.stateT = 0; }
  }
  _patrol(dt, ctx) {
    const t = this._tmp.subVectors(this.patrolTarget, this.position); t.y = 0;
    const dist = t.length();
    if (dist < 1) { this.state = "idle"; this.stateT = 0; this._animate(dt, 0); return; }
    t.normalize();
    this.facing = dampAngle(this.facing, Math.atan2(t.x, t.z), 6, dt);
    this.velocity.copy(t).multiplyScalar(this.speed * 0.5);
    this._move(dt, ctx); this._animate(dt, this.velocity.length());
    if (ctx.player.alive && dist2D(this.position.x, this.position.z, ctx.player.position.x, ctx.player.position.z) < this.stats.aggro * 0.8) { this.state = "chase"; this.stateT = 0; }
  }
  _chase(dt, ctx, d) {
    const { player } = ctx;
    const t = this._tmp.subVectors(player.position, this.position); t.y = 0;
    const dist = t.length();
    this.facing = dampAngle(this.facing, Math.atan2(t.x, t.z), 8, dt);
    if (this.type === "archer" || this.type === "caster") {
      if (dist < this.stats.range * 0.6) { t.normalize(); this.velocity.copy(t).multiplyScalar(-this.speed); }
      else if (dist > this.stats.range) { t.normalize(); this.velocity.copy(t).multiplyScalar(this.speed); }
      else { this.velocity.set(0, 0, 0); if (this.stateT > 0.4) { this.state = "windup"; this.stateT = 0; this.attackDone = false; } }
      this._move(dt, ctx); this._animate(dt, this.velocity.length()); return;
    }
    if (dist2D(this.position.x, this.position.z, this.home.x, this.home.z) > 60) { this.state = "idle"; this.stateT = 0; this.engaged = false; return; }
    if (dist > this.stats.range) {
      t.normalize(); this.velocity.copy(t).multiplyScalar(this.speed);
      this._move(dt, ctx); this._animate(dt, this.velocity.length());
    } else {
      this.velocity.set(0, 0, 0); this.state = "windup"; this.stateT = 0; this.attackDone = false; this._animate(dt, 0);
    }
  }
  _windup(dt, ctx, d) {
    this.velocity.set(0, 0, 0); this._animate(dt, 0, true);
    if (this.stateT >= this.stats.windup) { this.state = "attack"; this.stateT = 0; this.attackDone = false; }
  }
  _attack(dt, ctx, d) {
    if (!this.attackDone) {
      this.attackDone = true;
      if (this.type === "archer" || this.type === "caster") this._shoot(ctx);
      else {
        const { player } = ctx;
        const dd = dist2D(this.position.x, this.position.z, player.position.x, player.position.z);
        if (dd < this.stats.range + 0.6) player.takeDamage(this.damage, this.position, { attacker: this });
      }
    }
    this._animate(dt, 0, true);
    if (this.stateT > 0.18) { this.state = "recover"; this.stateT = 0; }
  }
  _shoot(ctx) {
    const from = this.position.clone().setY(this.position.y + 1.5);
    const dir = new THREE.Vector3().subVectors(ctx.player.position.clone().setY(ctx.player.position.y + 1.2), from).normalize();
    const magic = this.type === "caster";
    ctx.game.spawnProjectile(from, dir, magic ? 18 : 22, this.damage, this, magic ? 0xff6aff : 0xff5a1a);
    ctx.audio.swing(true);
  }
  _move(dt, ctx) {
    this.position.addScaledVector(this.velocity, dt);
    ctx.world.collide(this.position, this.radius);
    this.position.y = ctx.world.heightAt(this.position.x, this.position.z);
    for (const o of ctx.enemies) {
      if (o === this || !o.alive) continue;
      const dx = this.position.x - o.position.x, dz = this.position.z - o.position.z, rr = this.radius + o.radius, d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-4) { const dd = Math.sqrt(d2), push = (rr - dd) * 0.5; this.position.x += dx / dd * push; this.position.z += dz / dd * push; }
    }
  }
  _applyTransform() {
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.facing;
    if (this.rig && this.rig.kind === "humanoid" && !this.rig.opts.floating) {
      // hit flash handled via emissive on the skinned material
      const m = this.rig.mesh.material;
      if (m && m.emissive) {
        if (this.hitFlash > 0) { m.emissive.setHex(0xff4030); m.emissiveIntensity = this.hitFlash * 1.2; }
        else m.emissiveIntensity = 0;
      }
    }
    if (this.type === "wraith") this.mesh.position.y = this.position.y + 0.4 + Math.sin(this.animPhase * 2) * 0.15;
  }
  _updateDeath(dt, effects) {
    this.deathT += dt;
    this.mesh.rotation.z = damp(this.mesh.rotation.z, Math.PI / 2, 5, dt);
    this.mesh.position.y = this.position.y + 0.3;
    if (this.deathT < 1.2 && Math.random() < 0.3) effects.emberTrail(this.position);
    if (this.deathT > 3) this.mesh.visible = false;
  }
  _animate(dt, hspeed, attacking = false) {
    if (!this.rig) return;
    const st = attacking ? (this.state === "windup" ? "windup" : "attack") : (this.state === "chase" ? "move" : this.state === "idle" ? "idle" : this.state);
    this.rig.animate(dt, { state: st, speed: hspeed, t: this.stateT, baseY: this.position.y });
  }
}

// ------------------------------------------------------------------
//  BOSSES — three multi-phase encounters
// ------------------------------------------------------------------
export class Boss extends Enemy {
  constructor(scene, world, kind, pos) {
    const def = BOSS_DEFS[kind] || BOSS_DEFS.warden;
    super(scene, world, "knight", pos, "boss");
    this.kind = kind;
    this.def = def;
    this.isBoss = true;
    this.stats = Object.assign({}, this.stats, { souls: def.souls });
    this.maxHp = def.hp; this.hp = def.hp;
    this.speed = def.speed; this.damage = def.dmg; this.radius = def.radius;
    this.phase = 1; this.attackCd = 1.5; this.currentAttack = null; this.engaged = false; this.dead = false;
    this.scene.remove(this.mesh);
    const bossCfg = {
      warden: { weapon: "greatsword", cape: true, horns: true, eye: def.glow, armor: 0x1e2026, armorDark: 0x0e0e12 },
      king: { weapon: "staff", cape: true, eye: def.glow, armor: 0x2a2438, armorDark: 0x14121e },
      seraph: { weapon: "staff", cape: true, eye: def.glow, floating: true, wings: true, armor: 0x2a3a4a, armorDark: 0x16222e },
      demonlord: { weapon: "greatsword", cape: false, horns: true, wings: true, eye: def.glow, armor: 0x3a1414, skin: 0x8a2a1a },
      dragon: null,
    }[kind];
    if (kind === "dragon") this.rig = createDragon({ color: def.color, glow: def.glow, scale: def.scale });
    else this.rig = createHumanoid(Object.assign({ scale: def.scale, metal: 0xc8ccd4, cloth: 0x2a1414 }, bossCfg));
    this.mesh = this.rig.mesh;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.facing;
    this.scene.add(this.mesh);
    this.weapon = this.rig.weaponGroup || null;
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 12),
      new THREE.MeshStandardMaterial({ color: def.glow, emissive: def.glow, emissiveIntensity: 3 }));
    glow.position.set(0, 1.5, 0.3); this.mesh.add(glow); this.chestGlow = glow;
    // Aura is emissive-only (a real PointLight per boss is costly with many
    // lights in the scene); the chest glow + bloom-like emissive carry it.
    this.aura = null;
    this.name = def.name;
  }

  update(dt, ctx) {
    if (!this.alive) { this._updateDeath(dt, ctx.effects); return; }
    this.stateT += dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 3);
    this.attackCd -= dt;
    const p = ctx.player.position;
    const d = dist2D(this.position.x, this.position.z, p.x, p.z);

    if (!this.engaged && ctx.player.alive && d < 26) {
      this.engaged = true;
      if (ctx.game.onBossEngaged) ctx.game.onBossEngaged(this);
      ctx.audio.roar();
      if (ctx.game.startBossMusic) ctx.game.startBossMusic(this.kind);
      ctx.effects.shake(0.6);
    }

    const frac = this.hp / this.maxHp;
    const [t1, t2] = this.def.phases;
    const newPhase = frac > t1 ? 1 : frac > t2 ? 2 : 3;
    if (newPhase !== this.phase) {
      this.phase = newPhase;
      ctx.audio.roar();
      if (ctx.game.startBossMusic) ctx.game.startBossMusic(this.kind);
      ctx.effects.shake(0.7);
      ctx.effects.sparkBurst(this.position.clone().setY(this.position.y + 2), [1, 0.5, 0.1], 40, 10);
      this.attackCd = 0.8;
      if (ctx.game && ctx.game.ui) ctx.game.ui.toast(this.name + " grows stronger!", true);
    }

    if (this.kind === "seraph") {
      // seraph floats
      this.mesh.position.y = this.position.y + 0.6 + Math.sin(ctx.game.time * 2) * 0.2;
    }

    if (!this.engaged || !ctx.player.alive) {
      this.velocity.set(0, 0, 0); this._bossAnimate(dt, 0); this._applyTransform(); return;
    }

    const t = this._tmp.subVectors(p, this.position); t.y = 0;
    if (this.state !== "charge") this.facing = dampAngle(this.facing, Math.atan2(t.x, t.z), 4, dt);

    if (this.state === "idle" || this.state === "chase") {
      this.state = "chase";
      if (this.attackCd <= 0) this._chooseAttack(ctx, d);
      else {
        if (d > 4) { t.normalize(); this.velocity.copy(t).multiplyScalar(this.speed * (this.phase === 3 ? 1.35 : 1)); this._move(dt, ctx); }
        else this.velocity.set(0, 0, 0);
      }
    } else if (this.state === "windup") {
      this.velocity.set(0, 0, 0);
      const w = this.currentAttack.windup * (this.phase === 3 ? 0.75 : 1);
      if (this.stateT >= w) { this.state = "exec"; this.stateT = 0; this.attackDone = false; }
    } else if (this.state === "exec") {
      this._execAttack(dt, ctx, d);
    } else if (this.state === "charge") {
      this.position.addScaledVector(this.velocity, dt);
      ctx.world.collide(this.position, this.radius);
      this.position.y = ctx.world.heightAt(this.position.x, this.position.z);
      if (d < 3 || this.stateT > 0.9) {
        if (d < 3.5) ctx.player.takeDamage(this.damage * 1.2, this.position, { attacker: this });
        this.state = "recover"; this.stateT = 0; this.attackCd = this.phase === 3 ? 0.8 : 1.4; ctx.effects.shake(0.4);
      }
    } else if (this.state === "recover") {
      this.velocity.set(0, 0, 0);
      if (this.stateT > 0.6) { this.state = "chase"; this.stateT = 0; }
    }

    if (this.phase === 3) {
      if (Math.random() < 0.4) ctx.effects.emberTrail(this.position);
    }
    this._bossAnimate(dt, this.velocity.length());
    if (this.kind !== "seraph") this._applyTransform();
    else { this.mesh.rotation.y = this.facing; }
  }

  _chooseAttack(ctx, d) {
    const opts = [];
    if (d <= 5) { opts.push("slam", "sweep"); if (this.phase >= 2) opts.push("slam"); }
    if (d > 6 && d < 24) opts.push("charge");
    if (this.phase >= 2) opts.push("shock");
    if (this.kind === "king" && this.phase >= 2) opts.push("summon");
    if (this.kind === "seraph") { if (d > 4) opts.push("volley"); if (this.phase >= 2) opts.push("blink"); }
    if (this.phase === 3) opts.push("shock", "charge");
    const pick = opts.length ? choice(opts) : "slam";
    const defs = {
      slam: { windup: 0.7, range: 5, dmg: this.damage * 1.3, type: "aoe" },
      sweep: { windup: 0.5, range: 6, dmg: this.damage, type: "arc" },
      charge: { windup: 0.45, range: 0, dmg: 0, type: "charge" },
      shock: { windup: 0.9, range: 10, dmg: this.damage * 0.9, type: "ring" },
      summon: { windup: 0.8, range: 0, dmg: 0, type: "summon" },
      volley: { windup: 0.6, range: 0, dmg: 0, type: "volley" },
      blink: { windup: 0.3, range: 0, dmg: 0, type: "blink" },
    };
    this.currentAttack = defs[pick]; this.currentAttackName = pick;
    this.state = "windup"; this.stateT = 0;
    ctx.audio.swing(pick === "slam" || pick === "shock");
  }

  _execAttack(dt, ctx, d) {
    const a = this.currentAttack;
    if (!this.attackDone) {
      this.attackDone = true;
      const p = ctx.player.position;
      if (a.type === "charge") {
        const t = this._tmp.subVectors(p, this.position); t.y = 0; t.normalize();
        this.velocity.copy(t).multiplyScalar(16); this.facing = Math.atan2(t.x, t.z);
        this.state = "charge"; this.stateT = 0; ctx.audio.roar(); return;
      }
      if (a.type === "summon") {
        const adds = this.kind === "king" ? ["wraith", "hollow"] : ["hollow"];
        adds.forEach((tp, i) => {
          const ang = i / adds.length * 6.28;
          const x = this.position.x + Math.cos(ang) * 6, z = this.position.z + Math.sin(ang) * 6;
          if (ctx.game.spawnAdd) ctx.game.spawnAdd(tp, x, z, this.zone);
        });
        ctx.effects.sparkBurst(this.position.clone().setY(this.position.y + 1), [0.6, 0.4, 1], 30, 8);
        return;
      }
      if (a.type === "volley") {
        const from = this.position.clone().setY(this.position.y + 2);
        for (let i = -1; i <= 1; i++) {
          const dir = new THREE.Vector3().subVectors(p.clone().setY(p.y + 1.2), from).normalize();
          dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), i * 0.18);
          ctx.game.spawnProjectile(from, dir, 20, this.damage * 0.8, this, 0x6ad0ff);
        }
        ctx.audio.swing(true);
        return;
      }
      if (a.type === "blink") {
        const ang = rand(0, 6.28), rr = rand(6, 10);
        ctx.effects.sparkBurst(this.position.clone().setY(this.position.y + 1), [0.4, 0.8, 1], 24, 7);
        this.position.set(p.x + Math.cos(ang) * rr, 0, p.z + Math.sin(ang) * rr);
        this.position.y = ctx.world.heightAt(this.position.x, this.position.z);
        ctx.effects.sparkBurst(this.position.clone().setY(this.position.y + 1), [0.4, 0.8, 1], 24, 7);
        return;
      }
      const dd = dist2D(this.position.x, this.position.z, p.x, p.z);
      if (dd < a.range) ctx.player.takeDamage(a.dmg, this.position, { attacker: this });
      if (a.type === "ring") { ctx.effects.sparkBurst(this.position.clone().setY(this.position.y + 0.5), [1, 0.5, 0.1], 50, 12); ctx.effects.shake(0.6); }
      else { ctx.effects.sparkBurst(this.position.clone().setY(this.position.y + 0.5), [1, 0.6, 0.2], 30, 9); ctx.effects.shake(0.45); }
      ctx.audio.hit(true);
    }
    if (this.stateT > 0.4) { this.state = "recover"; this.stateT = 0; this.attackCd = this.phase === 3 ? 0.7 : 1.2; }
  }

  _bossAnimate(dt, hspeed) {
    if (!this.rig) return;
    let st = "chase";
    if (this.state === "windup") st = "windup";
    else if (this.state === "exec" || this.state === "charge") st = "attack";
    else if (this.state === "recover") st = "idle";
    this.rig.animate(dt, { state: st, speed: hspeed, t: this.stateT, baseY: this.position.y });
    if (this.chestGlow) this.chestGlow.material.emissiveIntensity = 2.5 + Math.sin((this.rig.phase || 0) * 3) * 1.0 + (this.phase - 1) * 0.8;
  }
}

export function createEnemy(scene, world, type, pos, zone) {
  if (type === "boss") return new Boss(scene, world, "warden", pos);
  if (type === "boss_king") return new Boss(scene, world, "king", pos);
  if (type === "boss_seraph") return new Boss(scene, world, "seraph", pos);
  if (type === "boss_dragon") return new Boss(scene, world, "dragon", pos);
  if (type === "boss_demonlord") return new Boss(scene, world, "demonlord", pos);
  return new Enemy(scene, world, type, pos, zone);
}