// effects.js — particles, floating damage numbers, screen shake, hit-stop.
import * as THREE from "three";
import { rand, clamp } from "./utils.js";

class ParticlePool {
  constructor(scene, max, blending, baseSize) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.cursor = 0;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    const mat = new THREE.PointsMaterial({
      size: baseSize,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    // park everything far away initially
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -9999;
  }

  spawn(x, y, z, vx, vy, vz, r, g, b, life, gravity = 0) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = r; this.col[i3 + 1] = g; this.col[i3 + 2] = b;
    this.life[i] = life; this.maxLife[i] = life; this.grav[i] = gravity;
  }

  update(dt) {
    const { pos, vel, life, maxLife, col, grav } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      const i3 = i * 3;
      if (life[i] <= 0) { pos[i3 + 1] = -9999; continue; }
      vel[i3 + 1] -= grav[i] * dt;
      pos[i3] += vel[i3] * dt;
      pos[i3 + 1] += vel[i3 + 1] * dt;
      pos[i3 + 2] += vel[i3 + 2] * dt;
      // fade color toward black as it dies
      const f = clamp(life[i] / maxLife[i], 0, 1);
      col[i3] *= 0.999; // keep hue, fade handled by moving offscreen at end
      if (f < 0.2) { col[i3] *= 0.9; col[i3 + 1] *= 0.9; col[i3 + 2] *= 0.9; }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.sparks = new ParticlePool(scene, 600, THREE.AdditiveBlending, 0.35);
    this.blood = new ParticlePool(scene, 400, THREE.NormalBlending, 0.22);
    this.embers = new ParticlePool(scene, 300, THREE.AdditiveBlending, 0.5);

    this.numbers = []; // {pos, text, cls, life, max, vy}
    this.layer = document.getElementById("float-layer");
    this.camera = null;
    this.renderer = null;

    this.trauma = 0;      // screen shake 0..1
    this.hitScale = 1;    // hit-stop time multiplier
    this._hitTarget = 1;
    this._shakeT = 0;
  }

  setCamera(camera, renderer) { this.camera = camera; this.renderer = renderer; }

  // ---- emitters ----
  sparkBurst(pos, color = [1, 0.6, 0.2], n = 14, power = 6) {
    for (let i = 0; i < n; i++) {
      this.sparks.spawn(
        pos.x, pos.y, pos.z,
        rand(-1, 1) * power, rand(0.2, 1) * power, rand(-1, 1) * power,
        color[0], color[1], color[2], rand(0.25, 0.6), 9
      );
    }
  }
  bloodBurst(pos, n = 16, power = 5) {
    for (let i = 0; i < n; i++) {
      this.blood.spawn(
        pos.x, pos.y + rand(-0.2, 0.4), pos.z,
        rand(-1, 1) * power, rand(0.3, 1.2) * power, rand(-1, 1) * power,
        0.45, 0.02, 0.02, rand(0.4, 0.9), 14
      );
    }
  }
  emberTrail(pos) {
    this.embers.spawn(
      pos.x + rand(-0.3, 0.3), pos.y + rand(0, 0.6), pos.z + rand(-0.3, 0.3),
      rand(-0.3, 0.3), rand(0.6, 1.6), rand(-0.3, 0.3),
      1.0, rand(0.4, 0.7), 0.15, rand(0.6, 1.4), -1.5
    );
  }

  // ---- floating combat text ----
  damageNumber(pos, text, cls = "") {
    this.numbers.push({ pos: pos.clone(), text, cls, life: 1.0, max: 1.0, vy: 1.6, drift: rand(-0.6, 0.6) });
  }

  shake(amount) { this.trauma = clamp(this.trauma + amount, 0, 1); }
  hitStop(scale = 0.12, dur = 0.06) { this._hitTarget = scale; this._hitDur = dur; this._hitTimer = dur; }

  getShakeOffset(out) {
    const s = this.trauma * this.trauma;
    this._shakeT += 0.5;
    out.set(
      (Math.sin(this._shakeT * 1.7) + Math.sin(this._shakeT * 2.9)) * 0.5 * s,
      (Math.sin(this._shakeT * 2.3) + Math.sin(this._shakeT * 3.7)) * 0.5 * s,
      0
    );
    return out;
  }

  update(dt) {
    this.sparks.update(dt);
    this.blood.update(dt);
    this.embers.update(dt);

    // trauma decay
    this.trauma = Math.max(0, this.trauma - dt * 1.6);

    // hit-stop timer
    if (this._hitTimer > 0) {
      this._hitTimer -= dt;
      if (this._hitTimer <= 0) this._hitTarget = 1;
    }
    this.hitScale = this._hitTarget;

    // update floating numbers (project to screen)
    if (!this.camera || !this.renderer) return;
    const w = this.renderer.domElement.clientWidth;
    const h = this.renderer.domElement.clientHeight;
    const v = new THREE.Vector3();
    for (let i = this.numbers.length - 1; i >= 0; i--) {
      const n = this.numbers[i];
      n.life -= dt;
      if (n.life <= 0) {
        if (n.el) n.el.remove();
        this.numbers.splice(i, 1);
        continue;
      }
      n.pos.y += n.vy * dt;
      n.pos.x += n.drift * dt;
      v.copy(n.pos).project(this.camera);
      if (v.z > 1) continue;
      const sx = (v.x * 0.5 + 0.5) * w;
      const sy = (-v.y * 0.5 + 0.5) * h;
      let el = n.el;
      if (!el) {
        el = document.createElement("div");
        el.className = "dmg " + n.cls;
        el.textContent = n.text;
        this.layer.appendChild(el);
        n.el = el;
      }
      const t = n.life / n.max;
      el.style.transform = `translate(-50%,-50%) scale(${0.7 + t * 0.5})`;
      el.style.opacity = String(clamp(t * 1.4, 0, 1));
      el.style.left = sx + "px";
      el.style.top = sy + "px";
    }
  }
}