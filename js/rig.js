// rig.js — procedural skinned humanoid + creature rigs with 30+ bones,
// smooth skeletal animation, sculpted body/armor/weapon meshes, and
// first-person view-model support. No external assets.
import * as THREE from "three";
import { clamp, damp, lerp } from "./utils.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();

function compose(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(V(x, y, z), _q, V(sx, sy, sz));
}

// Accumulates transformed parts into one skinned BufferGeometry.
class MeshBuilder {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.idx = []; this.w = []; }
  add(geo, boneIndex, color, matrix) {
    if (matrix) geo.applyMatrix4(matrix);
    const p = geo.attributes.position, n = geo.attributes.normal;
    const c = color instanceof THREE.Color ? color : new THREE.Color(color);
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.col.push(c.r, c.g, c.b);
      this.idx.push(boneIndex, 0, 0, 0);
      this.w.push(1, 0, 0, 0);
    }
    geo.dispose();
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(this.idx, 4));
    g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(this.w, 4));
    return g;
  }
}

// capsule between two points
function capsule(p1, p2, r, color, mb, boneIndex) {
  const dir = new THREE.Vector3().subVectors(p2, p1);
  const len = dir.length();
  const geo = new THREE.CapsuleGeometry(r, Math.max(0.02, len - 2 * r), 3, 8);
  const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());
  const m = new THREE.Matrix4().compose(mid, quat, V(1, 1, 1));
  mb.add(geo, boneIndex, color, m);
}

function sphere(p, r, color, mb, boneIndex, seg = 10, sy = 1) {
  const geo = new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2));
  mb.add(geo, boneIndex, color, compose(p.x, p.y, p.z, 0, 0, 0, 1, sy, 1));
}

// ------------------------------------------------------------------
//  Weapon / shield / accessory builders (return Object3D groups)
// ------------------------------------------------------------------
function buildSword(kind, metalColor) {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: metalColor || 0xc8ccd4, metalness: 0.95, roughness: 0.22 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x14161c, metalness: 0.5, roughness: 0.6 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.9, roughness: 0.35 });
  const heavy = kind === "greatsword";
  const isSpear = kind === "spear";
  const isStaff = kind === "staff";
  const isDagger = kind === "daggers";
  const len = isSpear ? 2.4 : isStaff ? 1.9 : heavy ? 1.9 : isDagger ? 0.85 : 1.35;
  const thick = heavy ? 0.16 : isDagger ? 0.07 : 0.09;

  if (isStaff) {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, len, 8), new THREE.MeshStandardMaterial({ color: 0x5a3a1a, roughness: 0.8 }));
    shaft.position.y = len / 2; shaft.castShadow = true; g.add(shaft);
    for (let i = 0; i < 3; i++) {
      const prong = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.3, 6), gold);
      const a = i / 3 * 6.28; prong.position.set(Math.cos(a) * 0.12, len + 0.05, Math.sin(a) * 0.12);
      prong.rotation.z = Math.cos(a) * 0.5; prong.rotation.x = Math.sin(a) * 0.5; g.add(prong);
    }
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0xff7a2f, emissive: 0xff5a1a, emissiveIntensity: 2.6, roughness: 0.3 }));
    orb.position.y = len + 0.12; g.add(orb);
    g.userData.tip = orb;
    return g;
  }

  // blade with a central fuller
  const blade = new THREE.Mesh(new THREE.BoxGeometry(thick, len, 0.03), steel);
  blade.position.y = len / 2 + 0.1; blade.castShadow = true; g.add(blade);
  const fuller = new THREE.Mesh(new THREE.BoxGeometry(thick * 0.4, len * 0.9, 0.035), dark);
  fuller.position.y = len / 2 + 0.1; g.add(fuller);
  // tip
  const tip = new THREE.Mesh(new THREE.ConeGeometry(thick * 0.7, 0.22, 4), steel);
  tip.position.y = len + 0.2; g.add(tip);
  if (!isSpear) {
    const guard = new THREE.Mesh(new THREE.BoxGeometry(thick * 4.5, 0.08, 0.09), gold);
    guard.position.y = 0.1; g.add(guard);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.3, 8), dark);
    grip.position.y = -0.1; g.add(grip);
    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), gold);
    pommel.position.y = -0.27; g.add(pommel);
  }
  return g;
}

function buildShield() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x3a2a22, metalness: 0.3, roughness: 0.7 });
  const rim = new THREE.MeshStandardMaterial({ color: 0x8a8a92, metalness: 0.9, roughness: 0.3 });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.07, 20), wood);
  disc.rotation.x = Math.PI / 2; disc.castShadow = true; g.add(disc);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 8, 24), rim);
  g.add(ring);
  const boss = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), rim);
  boss.position.z = 0.06; g.add(boss);
  return g;
}

// ------------------------------------------------------------------
//  Humanoid rig
// ------------------------------------------------------------------
export function createHumanoid(opts = {}) {
  const O = Object.assign({
    skin: 0xb9a08a, armor: 0x2c2f36, armorDark: 0x1a1c22, cloth: 0x5a1f1a,
    metal: 0xc8ccd4, eye: 0xff3020, scale: 1, weapon: "sword", shield: false,
    horns: false, wings: false, cape: true, floating: false, pauldrons: true,
  }, opts);

  const C = {
    skin: new THREE.Color(O.skin), armor: new THREE.Color(O.armor),
    armorDark: new THREE.Color(O.armorDark), cloth: new THREE.Color(O.cloth),
    metal: new THREE.Color(O.metal),
  };

  // ---- bone table (name, parent, x,y,z) in T-pose ----
  const B = [
    ["hips", null, 0, 0.95, 0],
    ["spine1", "hips", 0, 0.18, 0],
    ["spine2", "spine1", 0, 0.18, 0],
    ["chest", "spine2", 0, 0.16, 0],
    ["neck", "chest", 0, 0.12, 0],
    ["head", "neck", 0, 0.12, 0],
    ["clavL", "chest", 0.12, 0.08, 0],
    ["upArmL", "clavL", 0.28, 0, 0],
    ["loArmL", "upArmL", 0.28, 0, 0],
    ["handL", "loArmL", 0.26, 0, 0],
    ["clavR", "chest", -0.12, 0.08, 0],
    ["upArmR", "clavR", -0.28, 0, 0],
    ["loArmR", "upArmR", -0.28, 0, 0],
    ["handR", "loArmR", -0.26, 0, 0],
    ["thighL", "hips", 0.11, -0.10, 0],
    ["shinL", "thighL", 0, -0.42, 0],
    ["footL", "shinL", 0, -0.40, 0],
    ["toeL", "footL", 0, -0.02, 0.14],
    ["thighR", "hips", -0.11, -0.10, 0],
    ["shinR", "thighR", 0, -0.42, 0],
    ["footR", "shinR", 0, -0.40, 0],
    ["toeR", "footR", 0, -0.02, 0.14],
    ["cape1", "chest", 0, 0.02, -0.16],
    ["cape2", "cape1", 0, -0.3, 0],
    ["cape3", "cape2", 0, -0.3, 0],
    ["weapon", "handR", 0, -0.05, 0.02],
    // fingers (3 per hand) for 30+ bones
    ["f1L", "handL", 0.08, 0, 0], ["f2L", "handL", 0.08, 0, 0.06], ["f3L", "handL", 0.08, 0, -0.06],
    ["f1R", "handR", -0.08, 0, 0], ["f2R", "handR", -0.08, 0, 0.06], ["f3R", "handR", -0.08, 0, -0.06],
  ];
  const index = {};
  B.forEach((b, i) => (index[b[0]] = i));

  // ---- build geometry ----
  const mb = new MeshBuilder();
  const bi = (n) => index[n];
  // pelvis + abdomen + chest
  sphere(V(0, 0.95, 0), 0.2, C.armorDark, mb, bi("hips"), 12, 0.8);
  capsule(V(0, 1.02, 0), V(0, 1.31, 0), 0.16, C.armor, mb, bi("spine1"));
  capsule(V(0, 1.28, 0), V(0, 1.47, 0), 0.19, C.armor, mb, bi("chest"));
  sphere(V(0, 1.47, 0), 0.2, C.armor, mb, bi("chest"), 12, 0.85);
  // neck + head + jaw
  capsule(V(0, 1.5, 0), V(0, 1.62, 0), 0.07, C.skin, mb, bi("neck"));
  sphere(V(0, 1.72, 0), 0.15, C.skin, mb, bi("head"), 14, 1.1);
  mb.add(new THREE.BoxGeometry(0.16, 0.1, 0.14), bi("head"), C.skin, compose(0, 1.63, 0.03));
  // helmet / hood
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), C.armorDark);
  mb.add(helm.geometry, bi("head"), C.armorDark, compose(0, 1.74, 0));
  // arms
  for (const s of [1, -1]) {
    const side = s > 0 ? "L" : "R";
    sphere(V(0.4 * s, 1.55, 0), 0.11, C.armor, mb, bi("upArm" + side), 10);
    capsule(V(0.4 * s, 1.55, 0), V(0.68 * s, 1.55, 0), 0.08, C.armor, mb, bi("upArm" + side));
    sphere(V(0.68 * s, 1.55, 0), 0.08, C.armorDark, mb, bi("loArm" + side), 8);
    capsule(V(0.68 * s, 1.55, 0), V(0.92 * s, 1.55, 0), 0.07, C.armor, mb, bi("loArm" + side));
    mb.add(new THREE.BoxGeometry(0.1, 0.12, 0.12), bi("hand" + side), C.skin, compose(0.96 * s, 1.55, 0));
    if (O.pauldrons) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), C.armorDark);
      mb.add(p.geometry, bi("upArm" + side), C.armorDark, compose(0.4 * s, 1.6, 0));
    }
  }
  // legs
  for (const s of [1, -1]) {
    const side = s > 0 ? "L" : "R";
    capsule(V(0.11 * s, 0.85, 0), V(0.11 * s, 0.45, 0), 0.1, C.armorDark, mb, bi("thigh" + side));
    sphere(V(0.11 * s, 0.44, 0), 0.09, C.armor, mb, bi("shin" + side), 8);
    capsule(V(0.11 * s, 0.44, 0), V(0.11 * s, 0.06, 0), 0.08, C.armor, mb, bi("shin" + side));
    mb.add(new THREE.BoxGeometry(0.14, 0.1, 0.26), bi("foot" + side), C.armorDark, compose(0.11 * s, 0.05, 0.05));
  }
  // cloth tabard
  mb.add(new THREE.BoxGeometry(0.24, 0.5, 0.04), bi("spine1"), C.cloth, compose(0, 1.05, 0.14));

  const geom = mb.build();
  // A small emissive floor keeps the sculpted body readable even in the dark
  // night scenes (pure-black armor would otherwise vanish against the world).
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.55, metalness: 0.35,
    emissive: 0x2a2630, emissiveIntensity: 0.55,
  });
  const mesh = new THREE.SkinnedMesh(geom, mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  // ---- bones ----
  const bones = B.map(() => new THREE.Bone());
  B.forEach((b, i) => {
    bones[i].name = b[0];
    if (b[1]) bones[index[b[1]]].add(bones[i]);
    bones[i].position.set(b[2], b[3], b[4]);
  });
  const skeleton = new THREE.Skeleton(bones);
  mesh.add(bones[0]);
  mesh.bind(skeleton);

  const R = {}; B.forEach((b) => (R[b[0]] = bones[index[b[0]]]));
  const rig = {
    mesh, bones, R, skeleton, opts: O, phase: 0, kind: "humanoid",
    body: bones[0], head: bones[index["head"]],
  };

  // ---- extras ----
  // eyes
  const eyeMat = new THREE.MeshStandardMaterial({ color: O.eye, emissive: O.eye, emissiveIntensity: 3 });
  for (const s of [1, -1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), eyeMat);
    e.position.set(0.055 * s, 1.74, 0.13); R.head.add(e);
  }
  // horns
  if (O.horns) {
    const hornMat = new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.5 });
    for (const s of [1, -1]) {
      const h = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.4, 8), hornMat);
      h.position.set(0.1 * s, 1.86, 0); h.rotation.z = -s * 0.5; h.rotation.x = -0.3; R.head.add(h);
    }
  }
  // wings (demon/dragon-ish)
  if (O.wings) {
    const wmat = new THREE.MeshStandardMaterial({ color: 0x2a1520, roughness: 0.7, side: THREE.DoubleSide, transparent: true, opacity: 0.95 });
    for (const s of [1, -1]) {
      const wg = new THREE.Group();
      const shape = new THREE.Shape();
      shape.moveTo(0, 0); shape.lineTo(0.9 * s, 0.5); shape.lineTo(1.1 * s, -0.1);
      shape.lineTo(0.6 * s, -0.5); shape.lineTo(0.2 * s, -0.3); shape.lineTo(0, 0);
      const geo = new THREE.ShapeGeometry(shape);
      const w = new THREE.Mesh(geo, wmat); wg.add(w);
      wg.position.set(0.1 * s, 1.5, -0.15); R.chest.add(wg);
      rig["wing" + (s > 0 ? "L" : "R")] = wg;
    }
  }
  // cape (skinned to cape bones)
  if (O.cape) {
    const capeGeo = new THREE.PlaneGeometry(0.5, 0.9, 1, 3);
    capeGeo.translate(0, -0.45, 0);
    const cmb = new MeshBuilder();
    // assign rows to cape bones by vertex y
    const p = capeGeo.attributes.position;
    const arr = { pos: [], nor: [], col: [], idx: [], w: [] };
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const row = y > -0.3 ? 0 : y > -0.6 ? 1 : 2;
      const bone = bi("cape" + (row + 1));
      arr.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      arr.nor.push(0, 0, 1);
      arr.col.push(C.cloth.r, C.cloth.g, C.cloth.b);
      arr.idx.push(bone, 0, 0, 0); arr.w.push(1, 0, 0, 0);
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute("position", new THREE.Float32BufferAttribute(arr.pos, 3));
    cg.setAttribute("normal", new THREE.Float32BufferAttribute(arr.nor, 3));
    cg.setAttribute("color", new THREE.Float32BufferAttribute(arr.col, 3));
    cg.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(arr.idx, 4));
    cg.setAttribute("skinWeight", new THREE.Float32BufferAttribute(arr.w, 4));
    const capeMesh = new THREE.SkinnedMesh(cg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, emissive: 0x2a1418, emissiveIntensity: 0.5 }));
    capeMesh.castShadow = true; capeMesh.frustumCulled = false;
    // cape uses same skeleton
    mesh.add(capeMesh); capeMesh.bind(skeleton);
    capeMesh.position.copy(mesh.position);
    rig.capeMesh = capeMesh;
  }

  // weapon + shield
  rig.weaponGroup = null;
  rig.setWeapon = (kind) => {
    if (rig.weaponGroup) R.weapon.remove(rig.weaponGroup);
    const wg = buildSword(kind, O.metal);
    wg.position.set(0, -0.05, 0.05); wg.rotation.x = -0.2;
    R.weapon.add(wg); rig.weaponGroup = wg;
  };
  if (O.weapon !== "none") rig.setWeapon(O.weapon);
  // Shield is parented to the chest (not the hand) so it stays oriented with the
  // torso and can be driven to a reliable "in front" pose while blocking.
  if (O.shield) {
    const sh = buildShield();
    sh.position.set(-0.34, -0.12, 0.3);
    R.chest.add(sh);
    rig.shield = sh;
  }

  rig.mesh.scale.setScalar(O.scale);

  // ---- animation ----
  rig.animate = (dt, a) => {
    const st = a.state || "idle";
    const spd = a.speed || 0;
    const t = a.t || 0;
    rig.phase += dt * (2 + spd * 1.4);
    const ph = rig.phase;
    const s = Math.sin(ph), c = Math.cos(ph);
    const moving = spd > 0.4 && (st === "move" || st === "sprint");
    const runK = st === "sprint" ? 1.35 : 1;
    const D = (bone, x, y, z, lam = 10) => {
      bones[bone].rotation.x = damp(bones[bone].rotation.x, x, lam, dt);
      bones[bone].rotation.y = damp(bones[bone].rotation.y, y, lam, dt);
      bones[bone].rotation.z = damp(bones[bone].rotation.z, z, lam, dt);
    };
    // base pose: arms down
    let upLz = -1.15, upRz = 1.15, upLx = 0, upRx = 0, loY = 0.25;
    let thL = 0, thR = 0, shL = 0, shR = 0;
    let leanX = 0.06, bodyY = 0, twistY = 0;
    if (moving) {
      thL = s * 0.7 * runK; thR = -s * 0.7 * runK;
      shL = Math.max(0, -s) * 0.9 * runK; shR = Math.max(0, s) * 0.9 * runK;
      upLx = -s * 0.5 * runK; upRx = s * 0.5 * runK;
      leanX = st === "sprint" ? 0.28 : 0.1;
      bodyY = Math.abs(c) * 0.05;
    } else {
      bodyY = Math.sin(performance.now() / 700) * 0.02;
      upLz = -1.15 + Math.sin(ph * 0.5) * 0.03;
      upRz = 1.15 - Math.sin(ph * 0.5) * 0.03;
    }
    if (st === "block") { upLx = -1.3; upLz = -0.5; upRx = -0.5; loY = 0.6; leanX = 0.12; }
    if (st === "drink") { upRx = -2.3; upRz = 0.4; }
    if (st === "attack" || st === "heavy") {
      const heavy = st === "heavy";
      const windup = heavy ? 0.42 : 0.14, active = heavy ? 0.22 : 0.16, total = windup + active + 0.2;
      let sw;
      if (t < windup) sw = lerp(-2.4, -0.6, t / windup);
      else if (t < windup + active) sw = lerp(-0.6, 1.5, (t - windup) / active);
      else sw = lerp(1.5, 0, (t - windup - active) / 0.2);
      upRx = sw; upRz = heavy ? 0.5 : 0.2; upLx = -0.4;
      twistY = Math.sin(clamp(t / total, 0, 1) * Math.PI) * (heavy ? 0.6 : 0.35) * (a.comboStep === 1 ? -1 : 1);
      leanX = 0.16;
    }
    if (st === "roll") {
      const p = clamp(t / 0.55, 0, 1);
      bones[0].rotation.x = p * Math.PI * 2;
      bodyY = -0.3 + Math.sin(p * Math.PI) * 0.2;
      thL = thR = 1.2; shL = shR = 1.2; upLx = upRx = 1.4;
    } else {
      bones[0].rotation.x = damp(bones[0].rotation.x % (Math.PI * 2), 0, 10, dt);
      if (Math.abs(bones[0].rotation.x) > Math.PI) bones[0].rotation.x = 0;
    }
    if (st === "dead") {
      bones[0].rotation.z = damp(bones[0].rotation.z, Math.PI / 2, 4, dt);
      bones[0].position.y = damp(bones[0].position.y, 0.3, 4, dt);
    } else {
      bones[0].rotation.z = damp(bones[0].rotation.z, 0, 8, dt);
      bones[0].position.y = damp(bones[0].position.y, 0.95, 8, dt);
    }
    D(index["upArmL"], upLx, 0, upLz);
    D(index["upArmR"], upRx, 0, upRz);
    D(index["loArmL"], 0, loY, 0);
    D(index["loArmR"], 0, -loY, 0);
    D(index["thighL"], thL, 0, 0);
    D(index["thighR"], thR, 0, 0);
    D(index["shinL"], shL, 0, 0);
    D(index["shinR"], shR, 0, 0);
    D(index["footL"], -shL * 0.4, 0, 0);
    D(index["footR"], -shR * 0.4, 0, 0);
    D(index["spine1"], leanX * 0.5, twistY * 0.3, 0);
    D(index["chest"], leanX * 0.5, twistY * 0.7, 0);
    D(index["head"], -leanX * 0.5, -twistY * 0.5, 0);
    // shield: rest on the left forearm, swing to the front while blocking
    if (rig.shield) {
      const sh = rig.shield;
      if (st === "block") {
        sh.position.x = damp(sh.position.x, 0.0, 12, dt);
        sh.position.y = damp(sh.position.y, -0.05, 12, dt);
        sh.position.z = damp(sh.position.z, 0.52, 12, dt);
        sh.rotation.y = damp(sh.rotation.y, 0, 12, dt);
      } else {
        sh.position.x = damp(sh.position.x, -0.34, 8, dt);
        sh.position.y = damp(sh.position.y, -0.12, 8, dt);
        sh.position.z = damp(sh.position.z, 0.3, 8, dt);
        sh.rotation.y = damp(sh.rotation.y, 0.25, 8, dt);
      }
    }
    // cape sway
    if (O.cape) {
      D(index["cape1"], 0.1 + Math.sin(ph * 0.8) * 0.05 + spd * 0.02, 0, 0, 6);
      D(index["cape2"], 0.1 + Math.sin(ph * 0.8 + 1) * 0.08 + spd * 0.03, 0, 0, 6);
      D(index["cape3"], 0.1 + Math.sin(ph * 0.8 + 2) * 0.1 + spd * 0.04, 0, 0, 6);
    }
    if (O.wings) {
      const flap = Math.sin(ph * 2) * 0.5;
      if (rig.wingL) rig.wingL.rotation.y = 0.4 + flap;
      if (rig.wingR) rig.wingR.rotation.y = -0.4 - flap;
    }
    // floating bob
    if (O.floating) mesh.position.y = (a.baseY || 0) + 0.4 + Math.sin(ph) * 0.15;
    else mesh.position.y = (a.baseY || 0);
    bones[0].position.y = damp(bones[0].position.y, 0.95 + bodyY, 8, dt);
  };

  rig.dispose = () => {
    mesh.geometry.dispose(); mat.dispose();
  };
  return rig;
}

// First-person arms + weapon view-model (attached to the camera).
export function buildFirstPersonArms(weaponId = "longsword") {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0xb9a08a, roughness: 0.8 });
  const armor = new THREE.MeshStandardMaterial({ color: 0x2c2f36, metalness: 0.7, roughness: 0.5 });
  const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.34, 4, 8), armor);
  fore.position.set(0.16, -0.28, -0.5); fore.rotation.set(1.2, 0, -0.3); g.add(fore);
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.12), skin);
  hand.position.set(0.2, -0.16, -0.62); g.add(hand);
  const wg = buildSword(weaponId === "staff" ? "staff" : weaponId, 0xc8ccd4);
  wg.position.set(0.2, -0.14, -0.66);
  wg.rotation.set(-0.25, 0, 0.05);
  wg.scale.setScalar(0.9);
  g.add(wg);
  g.userData.weapon = wg;
  return g;
}

// A quadruped dragon / hound rig with wings + tail (boss-capable).
export function createDragon(opts = {}) {
  const O = Object.assign({ color: 0x3a1a1a, glow: 0xff4a1a, scale: 1, wings: true }, opts);
  const bodyMat = new THREE.MeshStandardMaterial({ color: O.color, roughness: 0.7, metalness: 0.2 });
  const bellyMat = new THREE.MeshStandardMaterial({ color: 0x2a1410, roughness: 0.8 });
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  // torso
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.9, 1.6, 6, 12), bodyMat);
  torso.rotation.z = Math.PI / 2; torso.position.y = 1.4; torso.castShadow = true; body.add(torso);
  const belly = new THREE.Mesh(new THREE.CapsuleGeometry(0.7, 1.4, 6, 10), bellyMat);
  belly.rotation.z = Math.PI / 2; belly.position.set(0, 1.15, 0.1); body.add(belly);
  // neck + head
  const neck = new THREE.Group(); neck.position.set(0, 1.6, 1.1); body.add(neck);
  const neckM = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1.0, 6, 10), bodyMat);
  neckM.rotation.x = 0.6; neckM.position.set(0, 0.3, 0.4); neckM.castShadow = true; neck.add(neckM);
  const head = new THREE.Group(); head.position.set(0, 0.7, 1.0); neck.add(head);
  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.9), bodyMat); skull.castShadow = true; head.add(skull);
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.15, 0.8), bellyMat); jaw.position.set(0, -0.2, 0.1); head.add(jaw);
  const eyeMat = new THREE.MeshStandardMaterial({ color: O.glow, emissive: O.glow, emissiveIntensity: 3 });
  for (const s of [1, -1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), eyeMat); e.position.set(0.18 * s, 0.1, 0.35); head.add(e); }
  for (const s of [1, -1]) { const h = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.5, 8), new THREE.MeshStandardMaterial({ color: 0x120c0a })); h.position.set(0.2 * s, 0.3, -0.2); h.rotation.x = -0.6; head.add(h); }
  // legs (4)
  const legs = [];
  for (const [lx, lz] of [[0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
    const hip = new THREE.Group(); hip.position.set(lx, 1.1, lz); body.add(hip);
    const up = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.6, 4, 8), bodyMat); up.position.y = -0.3; up.castShadow = true; hip.add(up);
    const knee = new THREE.Group(); knee.position.y = -0.6; hip.add(knee);
    const lo = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.5, 4, 8), bodyMat); lo.position.y = -0.25; knee.add(lo);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.3), bellyMat); foot.position.set(0, -0.5, 0.05); knee.add(foot);
    legs.push({ hip, knee });
  }
  // tail (chain)
  const tail = [];
  let prev = body;
  for (let i = 0; i < 5; i++) {
    const seg = new THREE.Group(); seg.position.set(0, i === 0 ? 1.3 : 0, i === 0 ? -1.0 : -0.5);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.18 - i * 0.03, 0.5, 4, 8), bodyMat);
    m.rotation.x = Math.PI / 2; m.position.z = -0.25; seg.add(m); prev.add(seg); tail.push(seg); prev = seg;
  }
  // wings
  const wings = [];
  const wmat = new THREE.MeshStandardMaterial({ color: 0x2a1018, roughness: 0.6, side: THREE.DoubleSide, transparent: true, opacity: 0.95 });
  for (const s of [1, -1]) {
    if (!O.wings) break;
    const wg = new THREE.Group(); wg.position.set(0.3 * s, 1.9, 0); body.add(wg);
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(1.6 * s, 1.0); shape.lineTo(2.0 * s, 0.1);
    shape.lineTo(1.2 * s, -0.7); shape.lineTo(0.4 * s, -0.4); shape.lineTo(0, 0);
    const w = new THREE.Mesh(new THREE.ShapeGeometry(shape), wmat); wg.add(w); wings.push(wg);
  }
  root.scale.setScalar(O.scale);
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });

  const rig = {
    mesh: root, kind: "dragon", phase: 0, body, head, legs, tail, wings,
    animate(dt, a) {
      rig.phase += dt * (2 + (a.speed || 0));
      const ph = rig.phase, s = Math.sin(ph), c = Math.cos(ph);
      const moving = (a.speed || 0) > 0.4;
      legs.forEach((l, i) => {
        const off = i % 2 ? Math.PI : 0;
        l.hip.rotation.x = moving ? Math.sin(ph + off) * 0.6 : damp(l.hip.rotation.x, 0, 6, dt);
        l.knee.rotation.x = moving ? Math.max(0, -Math.sin(ph + off)) * 0.7 : damp(l.knee.rotation.x, 0, 6, dt);
      });
      tail.forEach((t, i) => { t.rotation.y = Math.sin(ph * 0.7 - i * 0.5) * 0.25; });
      wings.forEach((w, i) => { w.rotation.y = (i ? -1 : 1) * (0.5 + Math.sin(ph * 1.5) * 0.5); });
      neck.rotation.x = 0.1 + Math.sin(ph * 0.5) * 0.08;
      head.rotation.x = -0.05 + Math.sin(ph * 0.5 + 1) * 0.06;
      body.position.y = moving ? Math.abs(c) * 0.08 : Math.sin(ph * 0.5) * 0.05;
      if (a.state === "attack") { neck.rotation.x = -0.5; jaw.rotation.x = 0.5; }
      else jaw.rotation.x = damp(jaw.rotation.x, 0, 8, dt);
    },
  };
  return rig;
}