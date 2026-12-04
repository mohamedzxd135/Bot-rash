// world.js — the open world: heightfield terrain, gradient sky, moody
// lighting, instanced props, ruins, colliders, zones and interactables.
import * as THREE from "three";
import { fbm, makeRng, lerp, clamp } from "./utils.js";

const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

export const WORLD = {
  size: 440,
  radius: 205,
  hub: new THREE.Vector3(0, 0, 0),
  boss: new THREE.Vector3(95, 0, 95),
  sunDir: new THREE.Vector3(0.62, 0.28, -0.73).normalize(),
  zones: [
    { id: "hub", name: "Ember Shrine", pos: new THREE.Vector3(0, 0, 0), r: 30 },
    { id: "fields", name: "Ashen Fields", pos: new THREE.Vector3(-70, 0, 45), r: 55 },
    { id: "cathedral", name: "Ruined Cathedral", pos: new THREE.Vector3(80, 0, -40), r: 50 },
    { id: "woods", name: "Whispering Woods", pos: new THREE.Vector3(-55, 0, -80), r: 55 },
    { id: "boss", name: "The Cinder Throne", pos: new THREE.Vector3(95, 0, 95), r: 42 },
  ],
};

export class World {
  constructor(scene, effects, audio) {
    this.scene = scene;
    this.effects = effects;
    this.audio = audio;
    this.colliders = [];      // {x,z,r}
    this.interactables = [];  // {pos, radius, type, id, label, data}
    this.spawnPoints = [];    // {pos, type, zone}
    this.time = 0;
    this._tmp = new THREE.Vector3();
    this.build();
  }

  // ---------- terrain height (single source of truth) ----------
  heightAt(x, z) {
    let h = (fbm(x * 0.010 + 11.3, z * 0.010 - 4.7, 5) - 0.5) * 24;
    h += (fbm(x * 0.045 - 2.0, z * 0.045 + 8.0, 3) - 0.5) * 3.2;
    // flatten hub
    const dh = Math.hypot(x, z);
    h = lerp(h, 0, smoothstep(30, 12, dh) * 0.92);
    // flatten boss arena
    const db = Math.hypot(x - WORLD.boss.x, z - WORLD.boss.z);
    h = lerp(h, 2.0, smoothstep(34, 18, db) * 0.9);
    // mountain rim (natural boundary)
    const r = Math.hypot(x, z);
    const rim = smoothstep(178, 208, r);
    h += rim * 42 + rim * rim * 34;
    return h;
  }

  build() {
    this._buildSky();
    this._buildLights();
    this._buildTerrain();
    this._buildProps();
    this._buildRuins();
    this._buildBonfire();
    this._buildInteractables();
    this._buildSpawns();
    this._buildAmbientEmbers();
  }

  _buildSky() {
    const geo = new THREE.SphereGeometry(700, 32, 20);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(0x0a0f20) },
        mid: { value: new THREE.Color(0x2a1830) },
        bot: { value: new THREE.Color(0x7a3418) },
        sunDir: { value: WORLD.sunDir.clone() },
        sunColor: { value: new THREE.Color(0xff9a4a) },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        varying vec3 vDir; uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform vec3 sunDir; uniform vec3 sunColor;
        void main(){
          float y = clamp(vDir.y*0.5+0.5, 0.0, 1.0);
          vec3 col = mix(bot, mid, smoothstep(0.35,0.55,y));
          col = mix(col, top, smoothstep(0.55,0.95,y));
          float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
          col += sunColor * pow(s, 220.0) * 2.2;          // sun disc
          col += sunColor * pow(s, 8.0) * 0.35;           // glow
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.scene.fog = new THREE.FogExp2(0x241722, 0.0085);
  }

  _buildLights() {
    const sun = new THREE.DirectionalLight(0xffb070, 2.4);
    sun.position.copy(WORLD.sunDir).multiplyScalar(90);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const c = sun.shadow.camera;
    c.near = 1; c.far = 260; c.left = -55; c.right = 55; c.top = 55; c.bottom = -55;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;

    const hemi = new THREE.HemisphereLight(0x4a4266, 0x160f0a, 0.7);
    this.scene.add(hemi);
    this.scene.add(new THREE.AmbientLight(0x241a24, 0.5));

    // cool rim light from opposite side for shape separation
    const rim = new THREE.DirectionalLight(0x4060a0, 0.5);
    rim.position.set(-0.6, 0.4, 0.7).multiplyScalar(80);
    this.scene.add(rim);
  }

  _buildTerrain() {
    const seg = 220;
    const geo = new THREE.PlaneGeometry(WORLD.size, WORLD.size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cLow = new THREE.Color(0x3b3a2e);
    const cMid = new THREE.Color(0x4a3a28);
    const cHigh = new THREE.Color(0x2a2622);
    const cAsh = new THREE.Color(0x5a544c);
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const y = this.heightAt(x, z);
      pos.setY(i, y);
      // slope estimate
      const e = 1.5;
      const slope = Math.abs(this.heightAt(x + e, z) - y) + Math.abs(this.heightAt(x, z + e) - y);
      const n = fbm(x * 0.08, z * 0.08, 2);
      if (slope > 2.2 || y > 26) tmp.copy(cHigh);
      else if (y > 10) tmp.copy(cMid).lerp(cHigh, clamp((y - 10) / 18, 0, 1));
      else tmp.copy(cLow).lerp(cAsh, n * 0.6);
      tmp.offsetHSL(0, 0, (n - 0.5) * 0.06);
      colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.terrain = mesh;
  }

  _scatter(rng, count, minR, maxR, filter) {
    const out = [];
    let guard = 0;
    while (out.length < count && guard < count * 30) {
      guard++;
      const a = rng() * Math.PI * 2;
      const rr = lerp(minR, maxR, Math.sqrt(rng()));
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      if (Math.hypot(x, z) > WORLD.radius - 8) continue;
      if (filter && !filter(x, z)) continue;
      out.push([x, z]);
    }
    return out;
  }

  _buildProps() {
    const rng = makeRng(1337);
    const dummy = new THREE.Object3D();

    // ---- Dead trees (trunk + canopy) ----
    const treePts = this._scatter(rng, 150, 24, WORLD.radius - 14, (x, z) => {
      if (Math.hypot(x - WORLD.boss.x, z - WORLD.boss.z) < 40) return false;
      const y = this.heightAt(x, z);
      return y < 24;
    });
    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.5, 5, 6);
    trunkGeo.translate(0, 2.5, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 1 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePts.length);
    trunks.castShadow = true; trunks.receiveShadow = true;

    const canGeo = new THREE.ConeGeometry(2.4, 5.5, 7);
    canGeo.translate(0, 6.5, 0);
    const canMat = new THREE.MeshStandardMaterial({ color: 0x1d2a1c, roughness: 1 });
    const cans = new THREE.InstancedMesh(canGeo, canMat, treePts.length);
    cans.castShadow = true;

    treePts.forEach(([x, z], i) => {
      const y = this.heightAt(x, z);
      const s = 0.7 + rng() * 0.9;
      dummy.position.set(x, y - 0.2, z);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(s, s * (0.85 + rng() * 0.5), s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.y = y - 0.2;
      dummy.updateMatrix();
      cans.setMatrixAt(i, dummy.matrix);
      this.colliders.push({ x, z, r: 0.7 * s });
    });
    this.scene.add(trunks, cans);

    // ---- Rocks ----
    const rockPts = this._scatter(rng, 120, 20, WORLD.radius - 10, (x, z) => this.heightAt(x, z) < 28);
    const rockGeo = new THREE.IcosahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x3a3733, roughness: 0.95, flatShading: true });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockPts.length);
    rocks.castShadow = true; rocks.receiveShadow = true;
    rockPts.forEach(([x, z], i) => {
      const y = this.heightAt(x, z);
      const s = 0.6 + rng() * 2.2;
      dummy.position.set(x, y + s * 0.3, z);
      dummy.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      dummy.scale.set(s, s * (0.6 + rng() * 0.6), s);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      if (s > 1.1) this.colliders.push({ x, z, r: s * 0.7 });
    });
    this.scene.add(rocks);

    // ---- Grass / ash tufts ----
    const tuftPts = this._scatter(rng, 5000, 8, WORLD.radius - 12, (x, z) => {
      const y = this.heightAt(x, z);
      return y < 18 && y > -2;
    });
    const tuftGeo = new THREE.ConeGeometry(0.18, 0.9, 4);
    tuftGeo.translate(0, 0.45, 0);
    const tuftMat = new THREE.MeshStandardMaterial({ color: 0x4a4a34, roughness: 1 });
    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftPts.length);
    tuftPts.forEach(([x, z], i) => {
      const y = this.heightAt(x, z);
      dummy.position.set(x, y - 0.1, z);
      dummy.rotation.set(0, rng() * 6.28, 0);
      const s = 0.7 + rng() * 1.2;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      tufts.setMatrixAt(i, dummy.matrix);
    });
    this.scene.add(tufts);
  }

  _buildRuins() {
    // Ruined cathedral at the cathedral zone: floor, broken walls, pillars.
    const cx = 80, cz = -40;
    const baseY = this.heightAt(cx, cz);
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x4a463f, roughness: 0.9, metalness: 0.05 });
    const darkStone = new THREE.MeshStandardMaterial({ color: 0x35322d, roughness: 0.95 });
    const group = new THREE.Group();
    group.position.set(cx, baseY, cz);

    const addBox = (w, h, d, x, y, z, mat = stoneMat, collide = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true; m.receiveShadow = true;
      group.add(m);
      if (collide) this.colliders.push({ x: cx + x, z: cz + z, r: Math.max(w, d) * 0.55 });
      return m;
    };

    // floor
    const floor = new THREE.Mesh(new THREE.BoxGeometry(34, 0.6, 44), darkStone);
    floor.position.y = 0.3; floor.receiveShadow = true; group.add(floor);

    // outer walls (with gaps)
    addBox(2, 12, 44, -17, 6, 0);
    addBox(2, 9, 20, 17, 4.5, -12);
    addBox(2, 7, 16, 17, 3.5, 14);
    addBox(30, 10, 2, 0, 5, -22);
    // entrance pillars
    addBox(3, 14, 3, -6, 7, 22);
    addBox(3, 14, 3, 6, 7, 22);
    addBox(16, 2.5, 3, 0, 13.5, 22); // lintel
    // inner columns (two rows)
    for (let i = -1; i <= 1; i++) {
      addBox(2.2, 11, 2.2, -8, 5.5, i * 12);
      addBox(2.2, 8, 2.2, 8, 4, i * 12);
    }
    // a raised altar at the far end
    addBox(10, 1.5, 6, 0, 0.75 + 0.3, -16, darkStone);
    this.scene.add(group);

    // A few standalone broken pillars around the woods
    const rng = makeRng(99);
    for (let i = 0; i < 8; i++) {
      const a = rng() * 6.28, rr = 20 + rng() * 30;
      const x = -55 + Math.cos(a) * rr, z = -80 + Math.sin(a) * rr;
      const y = this.heightAt(x, z);
      const h = 3 + rng() * 6;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1, h, 8), stoneMat);
      m.position.set(x, y + h / 2, z);
      m.rotation.z = (rng() - 0.5) * 0.3;
      m.castShadow = true; m.receiveShadow = true;
      this.scene.add(m);
      this.colliders.push({ x, z, r: 1 });
    }
  }

  _buildBonfire() {
    const y = this.heightAt(0, 0);
    const g = new THREE.Group();
    g.position.set(0, y, 0);
    // ash pile
    const pile = new THREE.Mesh(new THREE.ConeGeometry(1.6, 0.8, 10),
      new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 1 }));
    pile.position.y = 0.4; pile.receiveShadow = true; g.add(pile);
    // coiled sword
    const sword = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6),
      new THREE.MeshStandardMaterial({ color: 0x8a8a92, metalness: 0.9, roughness: 0.35 }));
    sword.position.set(0.2, 1.3, 0); sword.rotation.z = 0.28; sword.castShadow = true; g.add(sword);
    // flames (additive cones)
    this.flames = [];
    for (let i = 0; i < 5; i++) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.5 - i * 0.06, 1.4 - i * 0.12, 8),
        new THREE.MeshBasicMaterial({ color: i < 2 ? 0xffd27a : 0xff7a2f, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
      f.position.set((Math.random() - 0.5) * 0.4, 0.9 + i * 0.1, (Math.random() - 0.5) * 0.4);
      g.add(f); this.flames.push(f);
    }
    const light = new THREE.PointLight(0xff8a3a, 6, 22, 2);
    light.position.set(0, 2, 0); light.castShadow = true;
    light.shadow.mapSize.set(512, 512);
    g.add(light);
    this.bonfireLight = light;
    this.scene.add(g);
    this.bonfire = { pos: new THREE.Vector3(0, y, 0), group: g };
  }

  _buildInteractables() {
    const y0 = this.heightAt(0, 0);
    this.interactables.push({ pos: new THREE.Vector3(0, y0, 0), radius: 3.4, type: "bonfire", id: "bonfire", label: "Rest at the Ember Shrine" });
    this.interactables.push({ pos: new THREE.Vector3(4.5, this.heightAt(4.5, 3), 3), radius: 3, type: "npc", id: "keeper", label: "Speak with the Keeper" });

    // Three Ember Seals
    const sealDefs = [
      { id: "seal_fields", zone: "fields", p: [-70, 45] },
      { id: "seal_cathedral", zone: "cathedral", p: [80, -40] },
      { id: "seal_woods", zone: "woods", p: [-55, -80] },
    ];
    for (const s of sealDefs) {
      const [x, z] = s.p;
      const y = this.heightAt(x, z) + 1.2;
      // glowing seal mesh
      const seal = new THREE.Mesh(new THREE.OctahedronGeometry(0.7, 0),
        new THREE.MeshStandardMaterial({ color: 0xff7a2f, emissive: 0xff5a1a, emissiveIntensity: 2.2, roughness: 0.4 }));
      seal.position.set(x, y, z);
      this.scene.add(seal);
      const l = new THREE.PointLight(0xff7a2f, 3, 14, 2);
      l.position.set(x, y, z); this.scene.add(l);
      this.interactables.push({ pos: new THREE.Vector3(x, this.heightAt(x, z), z), radius: 3.2, type: "seal", id: s.id, label: "Claim the Ember Seal", data: { mesh: seal, light: l, zone: s.zone } });
    }

    // Lore tablets scattered
    const rng = makeRng(7);
    const tabletSpots = [[-30, 10], [40, 20], [-90, -20], [20, -60], [60, 70], [-10, 90]];
    const tabletMat = new THREE.MeshStandardMaterial({ color: 0x5a5048, roughness: 0.9 });
    tabletSpots.forEach((p, i) => {
      const [x, z] = p;
      const y = this.heightAt(x, z);
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 0.4), tabletMat);
      m.position.set(x, y + 1.1, z);
      m.rotation.y = rng() * 6.28;
      m.castShadow = true; m.receiveShadow = true;
      this.scene.add(m);
      this.interactables.push({ pos: new THREE.Vector3(x, y, z), radius: 2.6, type: "tablet", id: "tablet_" + i, label: "Read the weathered tablet", data: { index: i } });
    });

    // Boss fog gate (between hub and the throne)
    const bg = new THREE.Vector3().subVectors(WORLD.boss, WORLD.hub).normalize().multiplyScalar(-30).add(WORLD.boss);
    this.interactables.push({ pos: new THREE.Vector3(bg.x, this.heightAt(bg.x, bg.z), bg.z), radius: 4, type: "bossgate", id: "bossgate", label: "Enter the Cinder Throne" });
    this.bossGatePos = new THREE.Vector3(bg.x, this.heightAt(bg.x, bg.z), bg.z);
  }

  _buildSpawns() {
    const defs = [
      // fields
      { zone: "fields", type: "hollow", n: 4, c: [-70, 45], spread: 26 },
      { zone: "fields", type: "hound", n: 2, c: [-70, 45], spread: 26 },
      // cathedral
      { zone: "cathedral", type: "knight", n: 3, c: [80, -40], spread: 22 },
      { zone: "cathedral", type: "archer", n: 2, c: [80, -40], spread: 22 },
      // woods
      { zone: "woods", type: "hollow", n: 3, c: [-55, -80], spread: 26 },
      { zone: "woods", type: "hound", n: 3, c: [-55, -80], spread: 26 },
      { zone: "woods", type: "archer", n: 1, c: [-55, -80], spread: 26 },
    ];
    const rng = makeRng(555);
    for (const d of defs) {
      for (let i = 0; i < d.n; i++) {
        const a = rng() * 6.28, rr = rng() * d.spread;
        const x = d.c[0] + Math.cos(a) * rr, z = d.c[1] + Math.sin(a) * rr;
        const y = this.heightAt(x, z);
        this.spawnPoints.push({ pos: new THREE.Vector3(x, y, z), type: d.type, zone: d.zone });
      }
    }
    // boss
    this.spawnPoints.push({ pos: new THREE.Vector3(WORLD.boss.x, this.heightAt(WORLD.boss.x, WORLD.boss.z), WORLD.boss.z), type: "boss", zone: "boss" });
  }

  _buildAmbientEmbers() {
    const N = 400;
    const pos = new Float32Array(N * 3);
    const rng = makeRng(21);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (rng() - 0.5) * 120;
      pos[i * 3 + 1] = rng() * 30;
      pos[i * 3 + 2] = (rng() - 0.5) * 120;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: 0xff8a3a, size: 0.18, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
    this.ambient = new THREE.Points(geo, mat);
    this.ambient.frustumCulled = false;
    this.scene.add(this.ambient);
    this._ambientBase = pos.slice(0);
  }

  // Push a circle (pos, radius) out of static colliders. Mutates pos.
  collide(pos, radius) {
    let hit = false;
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      const dx = pos.x - c.x, dz = pos.z - c.z;
      const rr = radius + c.r;
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        const push = (rr - d);
        pos.x += (dx / d) * push;
        pos.z += (dz / d) * push;
        hit = true;
      }
    }
    // world bounds
    const r = Math.hypot(pos.x, pos.z);
    if (r > WORLD.radius) {
      pos.x = (pos.x / r) * WORLD.radius;
      pos.z = (pos.z / r) * WORLD.radius;
      hit = true;
    }
    return hit;
  }

  zoneAt(x, z) {
    for (const zn of WORLD.zones) {
      if (Math.hypot(x - zn.pos.x, z - zn.pos.z) < zn.r) return zn;
    }
    return null;
  }

  update(dt, playerPos) {
    this.time += dt;
    const t = this.time;
    // sun shadow follows player
    if (playerPos) {
      this.sun.position.copy(playerPos).add(this._tmp.copy(WORLD.sunDir).multiplyScalar(90));
      this.sun.target.position.copy(playerPos);
      this.sun.target.updateMatrixWorld();
    }
    // bonfire flicker
    if (this.bonfireLight) {
      this.bonfireLight.intensity = 5.5 + Math.sin(t * 11) * 0.8 + Math.sin(t * 23.3) * 0.5;
    }
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      f.scale.y = 0.85 + Math.sin(t * 9 + i) * 0.18;
      f.position.y = 0.9 + i * 0.1 + Math.sin(t * 7 + i * 2) * 0.06;
    }
    // seal bobbing
    for (const it of this.interactables) {
      if (it.type === "seal" && it.data.mesh.visible) {
        it.data.mesh.rotation.y += dt * 1.5;
        it.data.mesh.position.y = it.pos.y + 1.2 + Math.sin(t * 2 + it.pos.x) * 0.25;
      }
    }
    // ambient embers drift
    if (this.ambient) {
      const p = this.ambient.geometry.attributes.position;
      const arr = p.array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] += dt * (0.4 + (i % 7) * 0.05);
        arr[i] += Math.sin(t * 0.5 + i) * dt * 0.3;
        if (arr[i + 1] > 30) { arr[i + 1] = 0; }
      }
      p.needsUpdate = true;
      this.ambient.position.set(playerPos ? playerPos.x : 0, 0, playerPos ? playerPos.z : 0);
    }
  }
}