// world.js — the open world: heightfield terrain, gradient sky, moody
// lighting, instanced props, ruins, caves, a secret mesa, landmark beacons,
// colliders, zones, interactables and spawn points.
import * as THREE from "three";
import { fbm, makeRng, lerp, clamp } from "./utils.js";

const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

export const WORLD = {
  size: 1024,
  radius: 470,
  hub: new THREE.Vector3(0, 0, 0),
  boss: new THREE.Vector3(95, 0, 95),        // Ashen Warden — Cinder Throne
  king: new THREE.Vector3(-250, 0, 185),     // Hollow King — caves
  seraph: new THREE.Vector3(330, 0, -300),   // Veiled Seraph — secret mesa
  caves: new THREE.Vector3(-230, 0, 160),
  secret: new THREE.Vector3(330, 0, -300),
  dragon: new THREE.Vector3(360, 0, 120),
  demon: new THREE.Vector3(-380, 0, -60),
  sunDir: new THREE.Vector3(0.62, 0.28, -0.73).normalize(),
  zones: [
    { id: "hub", name: "Ember Shrine", biome: "hub", pos: new THREE.Vector3(0, 0, 0), r: 30 },
    { id: "fields", name: "Ashen Fields", biome: "fields", pos: new THREE.Vector3(-70, 0, 45), r: 55 },
    { id: "cathedral", name: "Ruined Cathedral", biome: "cathedral", pos: new THREE.Vector3(80, 0, -40), r: 50 },
    { id: "woods", name: "Whispering Woods", biome: "woods", pos: new THREE.Vector3(-55, 0, -80), r: 55 },
    { id: "boss", name: "The Cinder Throne", biome: "boss", pos: new THREE.Vector3(95, 0, 95), r: 42 },
    { id: "pale", name: "The Pale Reach", biome: "pale", pos: new THREE.Vector3(-320, 0, -140), r: 60 },
    { id: "caves", name: "Hollow Caves", biome: "caves", pos: new THREE.Vector3(-230, 0, 160), r: 62 },
    { id: "king", name: "Throne of the Hollow King", biome: "boss", pos: new THREE.Vector3(-250, 0, 185), r: 30 },
    { id: "secret", name: "The Veil's Heart", biome: "secret", pos: new THREE.Vector3(330, 0, -300), r: 40 },
    { id: "dragon", name: "Vharoth's Lair", biome: "infernal", pos: new THREE.Vector3(360, 0, 120), r: 46 },
    { id: "demon", name: "Malgrath's Fortress", biome: "infernal", pos: new THREE.Vector3(-380, 0, -60), r: 44 },
  ],
};

export class World {
  constructor(scene, effects, audio, opts = {}) {
    this.scene = scene;
    this.effects = effects;
    this.audio = audio;
    this.opts = opts;
    this.lowFx = !!opts.lowFx;
    this.colliders = [];
    this.interactables = [];
    this.spawnPoints = [];
    this.time = 0;
    this._tmp = new THREE.Vector3();
    this.build();
  }

  // ---------- terrain height (single source of truth) ----------
  heightAt(x, z) {
    let h = (fbm(x * 0.0075 + 11.3, z * 0.0075 - 4.7, 5) - 0.5) * 30;
    h += (fbm(x * 0.04 - 2.0, z * 0.04 + 8.0, 3) - 0.5) * 3.4;
    h = lerp(h, 0, smoothstep(30, 12, Math.hypot(x, z)) * 0.92);
    h = lerp(h, 2.0, smoothstep(34, 18, Math.hypot(x - WORLD.boss.x, z - WORLD.boss.z)) * 0.9);
    h = lerp(h, 1.0, smoothstep(30, 16, Math.hypot(x - WORLD.king.x, z - WORLD.king.z)) * 0.9);
    h = lerp(h, 18.0, smoothstep(30, 20, Math.hypot(x - WORLD.seraph.x, z - WORLD.seraph.z)) * 0.95);
    // dragon lair arena
    h = lerp(h, 3.0, smoothstep(40, 22, Math.hypot(x - WORLD.dragon.x, z - WORLD.dragon.z)) * 0.92);
    // demon fortress arena
    h = lerp(h, 4.0, smoothstep(38, 20, Math.hypot(x - WORLD.demon.x, z - WORLD.demon.z)) * 0.92);
    const r = Math.hypot(x, z);
    const rim = smoothstep(438, 470, r);
    h += rim * 60 + rim * rim * 50;
    return h;
  }

  build() {
    this._buildSky();
    this._buildLights();
    this._makeTextures();
    this._buildTerrain();
    this._buildProps();
    this._buildRuins();
    this._buildCaves();
    this._buildSecret();
    this._buildInfernal();
    this._buildLandmarks();
    this._buildBonfire();
    this._buildInteractables();
    this._buildSpawns();
    this._buildAmbientEmbers();
  }

  _buildSky() {
    const geo = new THREE.SphereGeometry(1500, 32, 20);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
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
          col += sunColor * pow(s, 220.0) * 2.2;
          col += sunColor * pow(s, 8.0) * 0.35;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.scene.fog = new THREE.FogExp2(0x241722, 0.0072);
  }

  _buildLights() {
    const sun = new THREE.DirectionalLight(0xffb070, 2.4);
    sun.position.copy(WORLD.sunDir).multiplyScalar(120);
    sun.castShadow = !this.lowFx;
    const sm = this.lowFx ? 1024 : 2048;
    sun.shadow.mapSize.set(sm, sm);
    const c = sun.shadow.camera;
    c.near = 1; c.far = 320; c.left = -60; c.right = 60; c.top = 60; c.bottom = -60;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
    this.scene.add(sun, sun.target);
    this.sun = sun;

    this.scene.add(new THREE.HemisphereLight(0x4a4266, 0x160f0a, 0.7));
    this.scene.add(new THREE.AmbientLight(0x241a24, 0.5));
    const rim = new THREE.DirectionalLight(0x4060a0, 0.5);
    rim.position.set(-0.6, 0.4, 0.7).multiplyScalar(90);
    this.scene.add(rim);
    // A single warm point light that follows the player (added in main) gives
    // local definition everywhere without a swarm of costly point lights.
  }

  _makeTextures() {
    const mk = (kind) => {
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      const g = c.getContext("2d");
      if (kind === "ground") {
        g.fillStyle = "#b8b0a0"; g.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 12000; i++) {
          const v = Math.random() * 70;
          g.fillStyle = `rgba(${150 + v},${140 + v * 0.9},${120 + v * 0.7},0.5)`;
          g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
        }
      } else if (kind === "stone") {
        g.fillStyle = "#5a564e"; g.fillRect(0, 0, 256, 256);
        for (let ry = 0; ry < 8; ry++) for (let rx = 0; rx < 4; rx++) {
          const off = (ry % 2) * 32, v = Math.random() * 26;
          g.fillStyle = `rgb(${96 + v},${90 + v},${80 + v})`;
          g.fillRect(rx * 64 + off, ry * 32, 60, 28);
        }
      } else if (kind === "wood") {
        g.fillStyle = "#4a3420"; g.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 50; i++) {
          g.strokeStyle = `rgba(${30 + Math.random() * 30},${20 + Math.random() * 20},${10 + Math.random() * 10},0.6)`;
          g.beginPath(); g.moveTo(i * 5, 0); g.lineTo(i * 5 + Math.random() * 8, 256); g.stroke();
        }
      } else {
        g.fillStyle = "#3a2c20"; g.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 70; i++) {
          g.strokeStyle = `rgba(${16 + Math.random() * 18},${12 + Math.random() * 12},${6 + Math.random() * 8},0.7)`;
          const x = Math.random() * 256; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + Math.random() * 10, 256); g.stroke();
        }
      }
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
      return t;
    };
    this.texGround = mk("ground"); this.texGround.repeat.set(80, 80);
    this.texStone = mk("stone");
    this.texWood = mk("wood");
    this.texBark = mk("bark");
  }

  _buildTerrain() {
    const seg = this.lowFx ? 140 : 220;
    const geo = new THREE.PlaneGeometry(WORLD.size, WORLD.size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cLow = new THREE.Color(0x3b3a2e), cMid = new THREE.Color(0x4a3a28);
    const cHigh = new THREE.Color(0x2a2622), cAsh = new THREE.Color(0x5a544c);
    const cPale = new THREE.Color(0x8a8a90), cCave = new THREE.Color(0x2a2420);
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const y = this.heightAt(x, z);
      pos.setY(i, y);
      const e = 1.8;
      const slope = Math.abs(this.heightAt(x + e, z) - y) + Math.abs(this.heightAt(x, z + e) - y);
      const n = fbm(x * 0.06, z * 0.06, 2);
      const inPale = Math.hypot(x + 320, z + 140) < 70;
      const inCave = Math.hypot(x + 230, z - 160) < 70;
      if (inPale) tmp.copy(cPale).offsetHSL(0, 0, (n - 0.5) * 0.05);
      else if (inCave) tmp.copy(cCave).offsetHSL(0, 0, (n - 0.5) * 0.05);
      else if (slope > 2.4 || y > 30) tmp.copy(cHigh);
      else if (y > 12) tmp.copy(cMid).lerp(cHigh, clamp((y - 12) / 20, 0, 1));
      else tmp.copy(cLow).lerp(cAsh, n * 0.6);
      colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, map: this.texGround }));
    mesh.receiveShadow = !this.lowFx;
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
      if (Math.hypot(x, z) > WORLD.radius - 10) continue;
      if (filter && !filter(x, z)) continue;
      out.push([x, z]);
    }
    return out;
  }

  _buildProps() {
    const rng = makeRng(1337);
    const dummy = new THREE.Object3D();
    const inCave = (x, z) => Math.hypot(x + 230, z - 160) < 78;
    const inSecret = (x, z) => Math.hypot(x - 330, z + 300) < 40;

    // Dead trees
    const treePts = this._scatter(rng, 340, 24, WORLD.radius - 16, (x, z) => {
      if (inCave(x, z) || inSecret(x, z)) return false;
      if (Math.hypot(x - WORLD.boss.x, z - WORLD.boss.z) < 40) return false;
      if (Math.hypot(x - WORLD.king.x, z - WORLD.king.z) < 34) return false;
      return this.heightAt(x, z) < 30;
    });
    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.5, 5, 6); trunkGeo.translate(0, 2.5, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: 1, map: this.texBark }), treePts.length);
    trunks.castShadow = !this.lowFx; trunks.receiveShadow = true;
    const canGeo = new THREE.ConeGeometry(2.4, 5.5, 7); canGeo.translate(0, 6.5, 0);
    const cans = new THREE.InstancedMesh(canGeo, new THREE.MeshStandardMaterial({ color: 0x1d2a1c, roughness: 1 }), treePts.length);
    cans.castShadow = !this.lowFx;
    treePts.forEach(([x, z], i) => {
      const y = this.heightAt(x, z), s = 0.7 + rng() * 0.9;
      dummy.position.set(x, y - 0.2, z); dummy.rotation.set(0, rng() * 6.28, 0); dummy.scale.set(s, s * (0.85 + rng() * 0.5), s); dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.y = y - 0.2; dummy.updateMatrix(); cans.setMatrixAt(i, dummy.matrix);
      this.colliders.push({ x, z, r: 0.7 * s });
    });
    this.scene.add(trunks, cans);

    // Rocks
    const rockPts = this._scatter(rng, 300, 20, WORLD.radius - 12, (x, z) => !inSecret(x, z) && this.heightAt(x, z) < 34);
    const rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0x3a3733, roughness: 0.95, flatShading: true }), rockPts.length);
    rocks.castShadow = !this.lowFx; rocks.receiveShadow = true;
    rockPts.forEach(([x, z], i) => {
      const y = this.heightAt(x, z), s = 0.6 + rng() * 2.4;
      dummy.position.set(x, y + s * 0.3, z); dummy.rotation.set(rng() * 3, rng() * 3, rng() * 3); dummy.scale.set(s, s * (0.6 + rng() * 0.6), s); dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      if (s > 1.1) this.colliders.push({ x, z, r: s * 0.7 });
    });
    this.scene.add(rocks);

    // Grass / ash tufts
    const tuftPts = this._scatter(rng, 9000, 8, WORLD.radius - 14, (x, z) => {
      const y = this.heightAt(x, z);
      return y < 24 && y > -2 && !inCave(x, z) && !inSecret(x, z);
    });
    const tuftGeo = new THREE.ConeGeometry(0.18, 0.9, 4); tuftGeo.translate(0, 0.45, 0);
    const tufts = new THREE.InstancedMesh(tuftGeo, new THREE.MeshStandardMaterial({ color: 0x4a4a34, roughness: 1 }), tuftPts.length);
    tuftPts.forEach(([x, z], i) => {
      const y = this.heightAt(x, z), s = 0.7 + rng() * 1.2;
      dummy.position.set(x, y - 0.1, z); dummy.rotation.set(0, rng() * 6.28, 0); dummy.scale.set(s, s, s); dummy.updateMatrix();
      tufts.setMatrixAt(i, dummy.matrix);
    });
    this.scene.add(tufts);

    // Dead bushes (adds ground-level density cheaply)
    const bushPts = this._scatter(rng, 700, 10, WORLD.radius - 14, (x, z) => {
      const y = this.heightAt(x, z);
      return y < 26 && y > -2 && !inCave(x, z) && !inSecret(x, z);
    });
    const bushGeo = new THREE.IcosahedronGeometry(0.5, 0); bushGeo.translate(0, 0.3, 0);
    const bushes = new THREE.InstancedMesh(bushGeo, new THREE.MeshStandardMaterial({ color: 0x3a3226, roughness: 1, flatShading: true }), bushPts.length);
    bushPts.forEach(([x, z], i) => {
      const y = this.heightAt(x, z), s = 0.6 + rng() * 1.1;
      dummy.position.set(x, y, z); dummy.rotation.set(rng(), rng() * 6.28, rng()); dummy.scale.set(s, s * 0.7, s); dummy.updateMatrix();
      bushes.setMatrixAt(i, dummy.matrix);
    });
    this.scene.add(bushes);
  }

  _buildRuins() {
    const cx = 80, cz = -40, baseY = this.heightAt(cx, cz);
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.05, map: this.texStone });
    const darkStone = new THREE.MeshStandardMaterial({ color: 0x9a9a9a, roughness: 0.95, map: this.texStone });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x9a8a7a, roughness: 0.9, map: this.texWood });
    const group = new THREE.Group(); group.position.set(cx, baseY, cz);
    const addBox = (w, h, d, x, y, z, mat = stoneMat, collide = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); m.castShadow = !this.lowFx; m.receiveShadow = true; group.add(m);
      if (collide) this.colliders.push({ x: cx + x, z: cz + z, r: Math.max(w, d) * 0.55 });
      return m;
    };
    const floor = new THREE.Mesh(new THREE.BoxGeometry(34, 0.6, 44), woodMat);
    floor.position.y = 0.3; floor.receiveShadow = true; group.add(floor);
    addBox(2, 12, 44, -17, 6, 0);
    addBox(2, 9, 20, 17, 4.5, -12);
    addBox(2, 7, 16, 17, 3.5, 14);
    addBox(30, 10, 2, 0, 5, -22);
    addBox(3, 14, 3, -6, 7, 22);
    addBox(3, 14, 3, 6, 7, 22);
    addBox(16, 2.5, 3, 0, 13.5, 22);
    for (let i = -1; i <= 1; i++) { addBox(2.2, 11, 2.2, -8, 5.5, i * 12); addBox(2.2, 8, 2.2, 8, 4, i * 12); }
    addBox(10, 1.5, 6, 0, 1.05, -16, darkStone);
    this.scene.add(group);

    const rng = makeRng(99);
    for (let i = 0; i < 14; i++) {
      const a = rng() * 6.28, rr = 20 + rng() * 34;
      const x = -55 + Math.cos(a) * rr, z = -80 + Math.sin(a) * rr, y = this.heightAt(x, z), h = 3 + rng() * 6;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1, h, 8), stoneMat);
      m.position.set(x, y + h / 2, z); m.rotation.z = (rng() - 0.5) * 0.3; m.castShadow = !this.lowFx; m.receiveShadow = true;
      this.scene.add(m); this.colliders.push({ x, z, r: 1 });
    }

    // Standing-stone circle (a landmark in the fields)
    const fx = -70, fz = 45, fy = this.heightAt(fx, fz);
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * 6.28, rr = 16;
      const x = fx + Math.cos(a) * rr, z = fz + Math.sin(a) * rr, y = this.heightAt(x, z), h = 4 + rng() * 2.5;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.4, h, 0.9), stoneMat);
      m.position.set(x, y + h / 2 - 0.3, z); m.rotation.y = a; m.rotation.z = (rng() - 0.5) * 0.12;
      m.castShadow = !this.lowFx; m.receiveShadow = true; this.scene.add(m); this.colliders.push({ x, z, r: 1 });
    }
  }

  _buildCaves() {
    const cx = WORLD.caves.x, cz = WORLD.caves.z, gy = this.heightAt(cx, cz);
    const domeGeo = new THREE.SphereGeometry(78, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const domeMat = new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 1, side: THREE.BackSide });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.set(cx, gy - 4, cz);
    dome.scale.y = 0.7;
    dome.receiveShadow = true;
    this.scene.add(dome);

    const rng = makeRng(4242);
    // crystals (emissive — no real lights needed)
    const cPts = [];
    for (let i = 0; i < 110; i++) {
      const a = rng() * 6.28, rr = rng() * 66;
      cPts.push([cx + Math.cos(a) * rr, cz + Math.sin(a) * rr]);
    }
    const cGeo = new THREE.ConeGeometry(0.5, 2.6, 5); cGeo.translate(0, 1.3, 0);
    const cMat = new THREE.MeshStandardMaterial({ color: 0x3a6a8a, emissive: 0x2a6a9a, emissiveIntensity: 2.2, roughness: 0.3 });
    const crystals = new THREE.InstancedMesh(cGeo, cMat, cPts.length);
    const dummy = new THREE.Object3D();
    cPts.forEach(([x, z], i) => {
      const y = this.heightAt(x, z), s = 0.6 + rng() * 1.4;
      dummy.position.set(x, y, z); dummy.rotation.set((rng() - 0.5) * 0.4, rng() * 6.28, (rng() - 0.5) * 0.4); dummy.scale.set(s, s, s); dummy.updateMatrix();
      crystals.setMatrixAt(i, dummy.matrix);
    });
    this.scene.add(crystals);

    // glowing mushrooms (small emissive dots for density)
    const mPts = [];
    for (let i = 0; i < 130; i++) {
      const a = rng() * 6.28, rr = rng() * 62;
      mPts.push([cx + Math.cos(a) * rr, cz + Math.sin(a) * rr]);
    }
    const mGeo = new THREE.SphereGeometry(0.18, 6, 5); mGeo.translate(0, 0.2, 0);
    const mushrooms = new THREE.InstancedMesh(mGeo, new THREE.MeshStandardMaterial({ color: 0x2a6a5a, emissive: 0x1ad0a0, emissiveIntensity: 2.0 }), mPts.length);
    mPts.forEach(([x, z], i) => {
      const y = this.heightAt(x, z), s = 0.6 + rng() * 1.2;
      dummy.position.set(x, y, z); dummy.scale.set(s, s, s); dummy.updateMatrix();
      mushrooms.setMatrixAt(i, dummy.matrix);
    });
    this.scene.add(mushrooms);

    // stalagmites
    for (let i = 0; i < 16; i++) {
      const a = rng() * 6.28, rr = 20 + rng() * 50;
      const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr, y = this.heightAt(x, z), h = 2 + rng() * 5;
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.6, h, 6), new THREE.MeshStandardMaterial({ color: 0x241e1a, roughness: 1 }));
      m.position.set(x, y + h / 2, z); m.castShadow = !this.lowFx; this.scene.add(m);
      this.colliders.push({ x, z, r: 0.6 });
    }
  }

  _buildSecret() {
    const cx = WORLD.seraph.x, cz = WORLD.seraph.z, gy = this.heightAt(cx, cz);
    const rng = makeRng(808);
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x2a2a3a, roughness: 0.8, metalness: 0.2, emissive: 0x201a3a, emissiveIntensity: 0.6 });
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * 6.28, rr = 24;
      const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr, y = this.heightAt(x, z), h = 6 + rng() * 8;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, h, 8), stoneMat);
      m.position.set(x, y + h / 2, z); m.castShadow = !this.lowFx; m.receiveShadow = true;
      this.scene.add(m); this.colliders.push({ x, z, r: 1 });
    }
    const sig = new THREE.Mesh(new THREE.RingGeometry(3, 6, 24),
      new THREE.MeshBasicMaterial({ color: 0x8a6aff, transparent: true, opacity: 0.5, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    sig.rotation.x = -Math.PI / 2; sig.position.set(cx, gy + 0.1, cz);
    this.scene.add(sig);
    this.secretSigil = sig;
  }

  // ---- landmark beacons: tall soft light shafts visible from afar ----
  _buildInfernal() {
    const rng = makeRng(9091);
    const arenas = [
      { p: WORLD.dragon, r: 30, lava: 0xff4a12 },
      { p: WORLD.demon, r: 28, lava: 0xff2a08 },
    ];
    const obsidian = new THREE.MeshStandardMaterial({ color: 0x14100e, roughness: 0.4, metalness: 0.3, emissive: 0x1a0a04, emissiveIntensity: 0.4 });
    for (const a of arenas) {
      const gy = this.heightAt(a.p.x, a.p.z);
      const lava = new THREE.Mesh(new THREE.CircleGeometry(a.r, 32),
        new THREE.MeshBasicMaterial({ color: a.lava, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
      lava.rotation.x = -Math.PI / 2; lava.position.set(a.p.x, gy + 0.05, a.p.z);
      this.scene.add(lava);
      for (let i = 0; i < 10; i++) {
        const ang = i / 10 * 6.28, rr = a.r * 0.85;
        const x = a.p.x + Math.cos(ang) * rr, z = a.p.z + Math.sin(ang) * rr, y = this.heightAt(x, z), h = 5 + rng() * 6;
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.0, h, 6), obsidian);
        m.position.set(x, y + h / 2, z); m.castShadow = !this.lowFx; m.receiveShadow = true;
        this.scene.add(m); this.colliders.push({ x, z, r: 0.9 });
      }
      for (let i = 0; i < 4; i++) {
        const ang = i / 4 * 6.28 + 0.4, rr = a.r * 0.5;
        const x = a.p.x + Math.cos(ang) * rr, z = a.p.z + Math.sin(ang) * rr, y = this.heightAt(x, z);
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.25, 0.4, 8), obsidian);
        bowl.position.set(x, y + 1.0, z); this.scene.add(bowl);
        const fire = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.8, 8),
          new THREE.MeshBasicMaterial({ color: a.lava, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
        fire.position.set(x, y + 1.5, z); this.scene.add(fire);
      }
    }
  }

  _buildLandmarks() {
    const defs = [
      { p: WORLD.boss, c: 0xff5a1a }, { p: WORLD.king, c: 0x8a6aff },
      { p: WORLD.seraph, c: 0x6ad0ff }, { p: new THREE.Vector3(-320, 0, -140), c: 0xbfe0ff },
      { p: new THREE.Vector3(-70, 0, 45), c: 0xffa050 }, { p: new THREE.Vector3(80, 0, -40), c: 0xffc080 },
    ];
    this.beacons = [];
    const geo = new THREE.CylinderGeometry(0.6, 2.2, 60, 8, 1, true);
    geo.translate(0, 30, 0);
    for (const d of defs) {
      const y = this.heightAt(d.p.x, d.p.z);
      const mat = new THREE.MeshBasicMaterial({ color: d.c, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(d.p.x, y, d.p.z);
      this.scene.add(m);
      this.beacons.push(m);
    }
  }

  _buildBonfire() {
    const y = this.heightAt(0, 0);
    const g = new THREE.Group(); g.position.set(0, y, 0);
    const pile = new THREE.Mesh(new THREE.ConeGeometry(1.6, 0.8, 10), new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 1 }));
    pile.position.y = 0.4; pile.receiveShadow = true; g.add(pile);
    const sword = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6), new THREE.MeshStandardMaterial({ color: 0x8a8a92, metalness: 0.9, roughness: 0.35 }));
    sword.position.set(0.2, 1.3, 0); sword.rotation.z = 0.28; sword.castShadow = !this.lowFx; g.add(sword);
    this.flames = [];
    for (let i = 0; i < 5; i++) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.5 - i * 0.06, 1.4 - i * 0.12, 8),
        new THREE.MeshBasicMaterial({ color: i < 2 ? 0xffd27a : 0xff7a2f, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
      f.position.set((Math.random() - 0.5) * 0.4, 0.9 + i * 0.1, (Math.random() - 0.5) * 0.4);
      g.add(f); this.flames.push(f);
    }
    // No shadow from the bonfire point light (a shadow-casting point light
    // re-renders the scene 6x — a major cost).
    const light = new THREE.PointLight(0xff8a3a, 6, 22, 2);
    light.position.set(0, 2, 0); g.add(light);
    this.bonfireLight = light;
    this.scene.add(g);
    this.bonfire = { pos: new THREE.Vector3(0, y, 0), group: g };
  }

  _addTablet(x, z, i) {
    const y = this.heightAt(x, z);
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 0.4), new THREE.MeshStandardMaterial({ color: 0x5a5048, roughness: 0.9 }));
    m.position.set(x, y + 1.1, z); m.rotation.y = i * 1.3; m.castShadow = !this.lowFx; m.receiveShadow = true;
    this.scene.add(m);
    this.interactables.push({ pos: new THREE.Vector3(x, y, z), radius: 2.6, type: "tablet", id: "tablet_" + i, label: "Read the weathered tablet", data: { index: i } });
  }

  _buildInteractables() {
    const y0 = this.heightAt(0, 0);
    this.interactables.push({ pos: new THREE.Vector3(0, y0, 0), radius: 3.4, type: "bonfire", id: "bonfire", label: "Rest at the Ember Shrine" });
    this.interactables.push({ pos: new THREE.Vector3(4.5, this.heightAt(4.5, 3), 3), radius: 3, type: "npc", id: "keeper", label: "Speak with the Keeper" });

    const sealDefs = [
      { id: "seal_fields", zone: "fields", p: [-70, 45] },
      { id: "seal_cathedral", zone: "cathedral", p: [80, -40] },
      { id: "seal_woods", zone: "woods", p: [-55, -80] },
    ];
    for (const s of sealDefs) {
      const [x, z] = s.p, y = this.heightAt(x, z) + 1.2;
      const seal = new THREE.Mesh(new THREE.OctahedronGeometry(0.7, 0),
        new THREE.MeshStandardMaterial({ color: 0xff7a2f, emissive: 0xff5a1a, emissiveIntensity: 2.6, roughness: 0.4 }));
      seal.position.set(x, y, z); this.scene.add(seal);
      this.interactables.push({ pos: new THREE.Vector3(x, this.heightAt(x, z), z), radius: 3.2, type: "seal", id: s.id, label: "Claim the Ember Seal", data: { mesh: seal, zone: s.zone } });
    }

    const tabletSpots = [[-30, 10], [40, 20], [-90, -20], [20, -60], [60, 70], [-10, 90], [-180, 60], [-300, -120], [-210, 150], [300, -270], [120, 10], [-120, -160]];
    tabletSpots.forEach((p, i) => this._addTablet(p[0], p[1], i));

    const bg = new THREE.Vector3().subVectors(WORLD.boss, WORLD.hub).normalize().multiplyScalar(-30).add(WORLD.boss);
    this.bossGatePos = new THREE.Vector3(bg.x, this.heightAt(bg.x, bg.z), bg.z);
    this.interactables.push({ pos: this.bossGatePos.clone(), radius: 4, type: "bossgate", id: "bossgate", label: "Enter the Cinder Throne" });
    const kg = new THREE.Vector3(-165, 0, 120);
    this.kingGatePos = new THREE.Vector3(kg.x, this.heightAt(kg.x, kg.z), kg.z);
    this.interactables.push({ pos: this.kingGatePos.clone(), radius: 4, type: "bossgate", id: "kinggate", label: "Enter the Hollow Throne" });
    const dg = new THREE.Vector3(WORLD.dragon.x - 34, 0, WORLD.dragon.z);
    this.dragonGatePos = new THREE.Vector3(dg.x, this.heightAt(dg.x, dg.z), dg.z);
    this.interactables.push({ pos: this.dragonGatePos.clone(), radius: 4, type: "bossgate", id: "dragongate", label: "Enter Vharoth's Lair" });
    const mg = new THREE.Vector3(WORLD.demon.x + 32, 0, WORLD.demon.z);
    this.demonGatePos = new THREE.Vector3(mg.x, this.heightAt(mg.x, mg.z), mg.z);
    this.interactables.push({ pos: this.demonGatePos.clone(), radius: 4, type: "bossgate", id: "demongate", label: "Enter Malgrath's Fortress" });

    const pw = new THREE.Vector3(-40, 0, -95);
    this.interactables.push({ pos: new THREE.Vector3(pw.x, this.heightAt(pw.x, pw.z), pw.z), radius: 3.5, type: "portal", id: "portal_whisper", label: "Step through the Veil", data: { to: "secret" } });
    const ph = new THREE.Vector3(WORLD.seraph.x, 0, WORLD.seraph.z + 8);
    this.interactables.push({ pos: new THREE.Vector3(ph.x, this.heightAt(ph.x, ph.z), ph.z), radius: 3.5, type: "portal", id: "portal_home", label: "Return to the Ember Shrine", data: { to: "hub" } });

    const gy = this.heightAt(-210, 150);
    this.interactables.push({ pos: new THREE.Vector3(-210, gy, 150), radius: 3, type: "npc", id: "ghost", label: "Speak with the First Ashbearer" });
    const sy = this.heightAt(WORLD.seraph.x - 6, WORLD.seraph.z);
    this.interactables.push({ pos: new THREE.Vector3(WORLD.seraph.x - 6, sy, WORLD.seraph.z), radius: 3, type: "npc", id: "stranger", label: "Speak with the Veiled Stranger" });

    const wp = [
      { id: "greatsword", p: [86, -46] },
      { id: "spear", p: [-78, 52] },
      { id: "daggers", p: [-48, -88] },
      { id: "staff", p: [-238, 168] },
    ];
    for (const w of wp) {
      const [x, z] = w.p, y = this.heightAt(x, z) + 1.0;
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0),
        new THREE.MeshStandardMaterial({ color: 0x8ad0ff, emissive: 0x4a9aff, emissiveIntensity: 2.2, roughness: 0.3 }));
      m.position.set(x, y, z); this.scene.add(m);
      this.interactables.push({ pos: new THREE.Vector3(x, this.heightAt(x, z), z), radius: 2.6, type: "weapon", id: w.id, label: "Take " + w.id, data: { mesh: m, weapon: w.id } });
    }
  }

  _buildSpawns() {
    const defs = [
      { zone: "fields", type: "hollow", n: 5, c: [-70, 45], spread: 26 },
      { zone: "fields", type: "hound", n: 3, c: [-70, 45], spread: 26 },
      { zone: "fields", type: "spear", n: 1, c: [-70, 45], spread: 20 },
      { zone: "cathedral", type: "knight", n: 4, c: [80, -40], spread: 22 },
      { zone: "cathedral", type: "archer", n: 3, c: [80, -40], spread: 22 },
      { zone: "cathedral", type: "caster", n: 1, c: [80, -40], spread: 18 },
      { zone: "woods", type: "hollow", n: 4, c: [-55, -80], spread: 26 },
      { zone: "woods", type: "hound", n: 4, c: [-55, -80], spread: 26 },
      { zone: "woods", type: "archer", n: 1, c: [-55, -80], spread: 26 },
      { zone: "pale", type: "wraith", n: 5, c: [-320, -140], spread: 40 },
      { zone: "pale", type: "brute", n: 2, c: [-320, -140], spread: 40 },
      { zone: "caves", type: "brute", n: 3, c: [-230, 160], spread: 40 },
      { zone: "caves", type: "wraith", n: 3, c: [-230, 160], spread: 40 },
      { zone: "caves", type: "caster", n: 2, c: [-230, 160], spread: 30 },
      { zone: "secret", type: "wraith", n: 3, c: [330, -300], spread: 26 },
      { zone: "secret", type: "caster", n: 1, c: [330, -300], spread: 20 },
      { zone: "dragon", type: "revenant", n: 3, c: [360, 120], spread: 30 },
      { zone: "dragon", type: "demon", n: 2, c: [360, 120], spread: 26 },
      { zone: "demon", type: "demon", n: 3, c: [-380, -60], spread: 28 },
      { zone: "demon", type: "revenant", n: 2, c: [-380, -60], spread: 24 },
    ];
    const rng = makeRng(555);
    for (const d of defs) {
      for (let i = 0; i < d.n; i++) {
        const a = rng() * 6.28, rr = rng() * d.spread;
        const x = d.c[0] + Math.cos(a) * rr, z = d.c[1] + Math.sin(a) * rr, y = this.heightAt(x, z);
        this.spawnPoints.push({ pos: new THREE.Vector3(x, y, z), type: d.type, zone: d.zone });
      }
    }
    this.spawnPoints.push({ pos: new THREE.Vector3(WORLD.boss.x, this.heightAt(WORLD.boss.x, WORLD.boss.z), WORLD.boss.z), type: "boss", zone: "boss" });
    this.spawnPoints.push({ pos: new THREE.Vector3(WORLD.king.x, this.heightAt(WORLD.king.x, WORLD.king.z), WORLD.king.z), type: "boss_king", zone: "king" });
    this.spawnPoints.push({ pos: new THREE.Vector3(WORLD.seraph.x, this.heightAt(WORLD.seraph.x, WORLD.seraph.z), WORLD.seraph.z), type: "boss_seraph", zone: "secret" });
    this.spawnPoints.push({ pos: new THREE.Vector3(WORLD.dragon.x, this.heightAt(WORLD.dragon.x, WORLD.dragon.z), WORLD.dragon.z), type: "boss_dragon", zone: "dragon" });
    this.spawnPoints.push({ pos: new THREE.Vector3(WORLD.demon.x, this.heightAt(WORLD.demon.x, WORLD.demon.z), WORLD.demon.z), type: "boss_demonlord", zone: "demon" });
  }

  _buildAmbientEmbers() {
    const N = 500;
    const pos = new Float32Array(N * 3);
    const rng = makeRng(21);
    for (let i = 0; i < N; i++) { pos[i * 3] = (rng() - 0.5) * 160; pos[i * 3 + 1] = rng() * 30; pos[i * 3 + 2] = (rng() - 0.5) * 160; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.ambient = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xff8a3a, size: 0.18, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.ambient.frustumCulled = false;
    this.scene.add(this.ambient);
  }

  collide(pos, radius) {
    let hit = false;
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      const dx = pos.x - c.x, dz = pos.z - c.z, rr = radius + c.r, d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-6) {
        const d = Math.sqrt(d2), push = rr - d;
        pos.x += (dx / d) * push; pos.z += (dz / d) * push; hit = true;
      }
    }
    const r = Math.hypot(pos.x, pos.z);
    if (r > WORLD.radius) { pos.x = (pos.x / r) * WORLD.radius; pos.z = (pos.z / r) * WORLD.radius; hit = true; }
    return hit;
  }

  zoneAt(x, z) {
    for (const zn of WORLD.zones) if (Math.hypot(x - zn.pos.x, z - zn.pos.z) < zn.r) return zn;
    return null;
  }

  update(dt, playerPos) {
    this.time += dt;
    const t = this.time;
    if (playerPos) {
      this.sun.position.copy(playerPos).add(this._tmp.copy(WORLD.sunDir).multiplyScalar(120));
      this.sun.target.position.copy(playerPos);
      this.sun.target.updateMatrixWorld();
    }
    if (this.bonfireLight) this.bonfireLight.intensity = 5.5 + Math.sin(t * 11) * 0.8 + Math.sin(t * 23.3) * 0.5;
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      f.scale.y = 0.85 + Math.sin(t * 9 + i) * 0.18;
      f.position.y = 0.9 + i * 0.1 + Math.sin(t * 7 + i * 2) * 0.06;
    }
    for (const it of this.interactables) {
      if (it.type === "seal" && it.data.mesh && it.data.mesh.visible) {
        it.data.mesh.rotation.y += dt * 1.5;
        it.data.mesh.position.y = it.pos.y + 1.2 + Math.sin(t * 2 + it.pos.x) * 0.25;
      }
      if (it.type === "weapon" && it.data.mesh && it.data.mesh.visible) {
        it.data.mesh.rotation.y += dt * 2;
      }
    }
    if (this.secretSigil) this.secretSigil.rotation.z += dt * 0.4;
    if (this.beacons) {
      for (let i = 0; i < this.beacons.length; i++) {
        this.beacons[i].material.opacity = 0.09 + Math.sin(t * 1.5 + i) * 0.04;
      }
    }
    if (this.ambient) {
      const p = this.ambient.geometry.attributes.position, arr = p.array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] += dt * (0.4 + (i % 7) * 0.05);
        arr[i] += Math.sin(t * 0.5 + i) * dt * 0.3;
        if (arr[i + 1] > 30) arr[i + 1] = 0;
      }
      p.needsUpdate = true;
      this.ambient.position.set(playerPos ? playerPos.x : 0, 0, playerPos ? playerPos.z : 0);
    }
  }
}