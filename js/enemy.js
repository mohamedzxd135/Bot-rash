// enemy.js — state-machine AI for the fallen: hollows, hounds, knights,
// archers, plus wraiths, brutes and casters — and three multi-phase bosses.
import * as THREE from "three";
import { clamp, damp, dampAngle, lerp, rand, choice, dist2D } from "./utils.js";

let _id = 1;

const STATS = {
  hollow: { hp: 42, speed: 3.2, dmg: 12, aggro: 16, range: 2.3, windup: 0.5, recover: 0.7, souls: 40, radius: 0.5, scale: 0.95, color: 0x6a6258 },
  hound: { hp: 28, speed: 5.4, dmg: 9, aggro: 20, range: 2.0, windup: 0.34, recover: 0.5, souls: 30, radius: 0.5, scale: 0.8, color: 0x3a2f2a },
  knight: { hp: 95, speed: 3.0, dmg: 20, aggro: 18, range: 2.7, windup: 0.62, recover: 0.9, souls: 95, radius: 0.6, scale: 1.12, color: 0x2c2f36 },
  archer: { hp: 34, speed: 3.0, dmg: 14, aggro: 27, range: 16, windup: 0.7, recover: 1.1, souls: 55, radius: 0.5, scale: 0.95, color: 0x4a3a2a },
  wraith: { hp: 30, speed: 5.0, dmg: 16, aggro: 24, range: 2.4, windup: 0.4, recover: 0.55, souls: 70, radius: 0.5, scale: 1.0, color: 0x8aa0b8 },
  brute: { hp: 170, speed: 2.4, dmg: 28, aggro: 18, range: 3.2, windup: 0.8, recover: 1.1, souls: 140, radius: 0.9, scale: 1.5, color: 0x4a3a30 },
  caster: { hp: 40, speed: 2.8, dmg: 18, aggro: 28, range: 18, windup: 0.8, recover: 1.2, souls: 80, radius: 0.5, scale: 1.0, color: 0x5a3a6a },
};

const BOSS_DEFS = {
  warden: { name: "Ashen Warden, Keeper of the Last Flame", hp: 950, speed: 3.4, dmg: 26, radius: 1.3, scale: 1.9, color: 0x1e2026, glow: 0xff5a1a, souls: 1000, phases: [0.6, 0.3] },
  king: { name: "The Hollow King", hp: 1300, speed: 2.8, dmg: 30, radius: 1.6, scale: 2.2, color: 0x2a2438, glow: 0x8a6aff, souls: 1500, phases: [0.66, 0.33] },
  seraph: { name: "Veiled Seraph of the Heart", hp: 1150, speed: 4.6, dmg: 24, radius: 1.1, scale: 1.7, color: 0x2a3a4a, glow: 0x6ad0ff, souls: 2000, phases: [0.7, 0.35] },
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
    const g = new THREE.Group();
    const col = new THREE.Color(s.color);
    const bodyMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.9, metalness: this.type === "knight" ? 0.6 : 0.1 });
    const darkMat = new THREE.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.6), roughness: 1 });
    const eyeColor = this.type === "wraith" ? 0x6ad0ff : this.type === "caster" ? 0xff6aff : 0xff3020;
    const eyeMat = new THREE.MeshStandardMaterial({ color: eyeColor, emissive: eyeColor, emissiveIntensity: 2.5 });

    if (this.type === "hound") {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 1.3), bodyMat); body.position.y = 0.7; body.castShadow = true; g.add(body);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.5), darkMat); head.position.set(0, 0.8, 0.8); head.castShadow = true; g.add(head);
      const e1 = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), eyeMat); e1.position.set(0.12, 0.9, 1.0); g.add(e1);
      const e2 = e1.clone(); e2.position.x = -0.12; g.add(e2);
      this.legs = [];
      for (const [lx, lz] of [[-0.22, 0.5], [0.22, 0.5], [-0.22, -0.5], [0.22, -0.5]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.6, 0.14), darkMat);
        leg.position.set(lx, 0.3, lz); leg.castShadow = true; g.add(leg); this.legs.push(leg);
      }
      this.head = head;
    } else {
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.0, 0.45), bodyMat); torso.position.y = 1.4; torso.castShadow = true; g.add(torso);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), darkMat); head.position.y = 2.1; head.castShadow = true; g.add(head);
      const e1 = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), eyeMat); e1.position.set(0.09, 2.12, 0.2); g.add(e1);
      const e2 = e1.clone(); e2.position.x = -0.09; g.add(e2);
      this.head = head;
      this.armL = new THREE.Group(); this.armL.position.set(-0.5, 1.8, 0);
      const al = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.8, 0.18), bodyMat); al.position.y = -0.4; al.castShadow = true; this.armL.add(al); g.add(this.armL);
      this.armR = new THREE.Group(); this.armR.position.set(0.5, 1.8, 0);
      const ar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.8, 0.18), bodyMat); ar.position.y = -0.4; ar.castShadow = true; this.armR.add(ar); g.add(this.armR);
      this.legL = new THREE.Group(); this.legL.position.set(-0.22, 0.9, 0);
      const ll = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.9, 0.24), darkMat); ll.position.y = -0.45; ll.castShadow = true; this.legL.add(ll); g.add(this.legL);
      this.legR = new THREE.Group(); this.legR.position.set(0.22, 0.9, 0);
      const lr = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.9, 0.24), darkMat); lr.position.y = -0.45; lr.castShadow = true; this.legR.add(lr); g.add(this.legR);

      if (this.type === "archer") {
        const bow = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.05, 6, 12, Math.PI), new THREE.MeshStandardMaterial({ color: 0x5a3a1a }));
        bow.position.set(0, -0.5, 0.2); bow.rotation.z = Math.PI / 2; this.armL.add(bow);
      } else if (this.type === "caster") {
        const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6), new THREE.MeshStandardMaterial({ color: 0x3a2a1a }));
        staff.position.set(0, -0.4, 0.1); this.armR.add(staff);
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), new THREE.MeshStandardMaterial({ color: 0xff6aff, emissive: 0xff3aff, emissiveIntensity: 2.5 }));
        orb.position.set(0, 0.55, 0.1); this.armR.add(orb);
      } else {
        const sw = new THREE.Group();
        const blade = new THREE.Mesh(new THREE.BoxGeometry(this.type === "brute" ? 0.16 : 0.08, this.type === "brute" ? 1.6 : 1.2, 0.03), new THREE.MeshStandardMaterial({ color: 0x9a9aa2, metalness: 0.9, roughness: 0.3 }));
        blade.position.y = 0.65; blade.castShadow = true; sw.add(blade);
        sw.position.set(0, -0.8, 0.1); this.armR.add(sw); this.weapon = sw;
        if (this.type === "knight") {
          const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.08, 12), new THREE.MeshStandardMaterial({ color: 0x2a2a30, metalness: 0.6, roughness: 0.5 }));
          shield.rotation.x = Math.PI / 2; shield.position.set(0, -0.6, 0.15); this.armL.add(shield);
        }
      }
      if (this.type === "wraith") {
        // ghostly lower wisp instead of legs
        this.legL.visible = false; this.legR.visible = false;
        const wisp = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.2, 8), new THREE.MeshStandardMaterial({ color: 0x8aa0b8, emissive: 0x4a6a8a, emissiveIntensity: 0.8, transparent: true, opacity: 0.6 }));
        wisp.position.y = 0.5; wisp.rotation.x = Math.PI; g.add(wisp);
      }
    }
    g.scale.setScalar(s.scale);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.mesh = g;
    this.bodyMat = bodyMat;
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
    if (this.hitFlash > 0) { this.bodyMat.emissive = new THREE.Color(0xff4030); this.bodyMat.emissiveIntensity = this.hitFlash * 1.5; }
    else this.bodyMat.emissiveIntensity = 0;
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
    this.animPhase += dt * (2 + hspeed * 1.5);
    if (this.type === "hound") {
      const s = Math.sin(this.animPhase * 2);
      if (this.legs) this.legs.forEach((l, i) => (l.rotation.x = s * (i % 2 ? 0.6 : -0.6) * clamp(hspeed, 0.2, 1)));
      this.head.rotation.x = attacking ? -0.4 : 0; return;
    }
    const s = Math.sin(this.animPhase * 2), amp = clamp(hspeed * 0.18, 0, 0.7);
    if (this.legL && this.legL.visible) {
      this.legL.rotation.x = s * amp; this.legR.rotation.x = -s * amp;
      this.armL.rotation.x = -s * amp * 0.6;
      this.armR.rotation.x = attacking ? -1.8 + Math.sin(this.animPhase * 6) * 0.3 : s * amp * 0.6;
      if (attacking && this.state === "windup") this.armR.rotation.x = lerp(0, -2.4, clamp(this.stateT / this.stats.windup, 0, 1));
    } else {
      this.armL.rotation.x = -s * amp * 0.4; this.armR.rotation.x = attacking ? -1.6 : s * amp * 0.4;
    }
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
    this.mesh.scale.setScalar(def.scale);
    this.bodyMat.color = new THREE.Color(def.color);
    this.bodyMat.metalness = 0.8; this.bodyMat.roughness = 0.4;
    if (this.weapon) this.weapon.scale.set(1.6, 1.8, 1.6);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 12),
      new THREE.MeshStandardMaterial({ color: def.glow, emissive: def.glow, emissiveIntensity: 3 }));
    glow.position.set(0, 1.5, 0.3); this.mesh.add(glow); this.chestGlow = glow;
    const aura = new THREE.PointLight(def.glow, 4, 24, 2);
    aura.position.set(0, 1.6, 0); this.mesh.add(aura); this.aura = aura;
    this.name = def.name;
    if (kind === "seraph") {
      // seraph has no legs (floats) and a staff
      if (this.legL) this.legL.visible = false;
      if (this.legR) this.legR.visible = false;
    }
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
      this.aura.intensity = 5 + Math.sin(ctx.game.time * 8) * 1.5;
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
    this.animPhase += dt * (2 + hspeed);
    const s = Math.sin(this.animPhase * 2), amp = clamp(hspeed * 0.12, 0, 0.5);
    if (this.legL && this.legL.visible) {
      this.legL.rotation.x = s * amp; this.legR.rotation.x = -s * amp;
    }
    if (this.armR) {
      if (this.state === "windup") {
        this.armR.rotation.x = lerp(0, -2.6, clamp(this.stateT / (this.currentAttack ? this.currentAttack.windup : 0.7), 0, 1));
        if (this.armL) this.armL.rotation.x = -0.4;
      } else if (this.state === "exec" || this.state === "charge") {
        this.armR.rotation.x = 1.2;
      } else {
        this.armR.rotation.x = damp(this.armR.rotation.x, s * amp * 0.5, 6, dt);
        if (this.armL) this.armL.rotation.x = damp(this.armL.rotation.x, -s * amp * 0.5, 6, dt);
      }
    }
    if (this.chestGlow) this.chestGlow.material.emissiveIntensity = 2.5 + Math.sin(this.animPhase * 3) * 1.0 + (this.phase - 1) * 0.8;
  }
}

export function createEnemy(scene, world, type, pos, zone) {
  if (type === "boss") return new Boss(scene, world, "warden", pos);
  if (type === "boss_king") return new Boss(scene, world, "king", pos);
  if (type === "boss_seraph") return new Boss(scene, world, "seraph", pos);
  return new Enemy(scene, world, type, pos, zone);
}