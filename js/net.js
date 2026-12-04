// net.js — LAN multiplayer client (WebSocket). Renders remote Ashbearers as
// ghostly figures with name tags, and relays combat damage to peers.
import * as THREE from "three";
import { damp, dampAngle, clamp } from "./utils.js";

const NAME_CACHE = new Map();
function nameSprite(name) {
  if (NAME_CACHE.has(name)) return NAME_CACHE.get(name).clone();
  const c = document.createElement("canvas");
  c.width = 256; c.height = 64;
  const g = c.getContext("2d");
  g.font = "bold 30px Georgia";
  g.textAlign = "center";
  g.fillStyle = "rgba(0,0,0,0.55)";
  g.fillText(name, 128, 40);
  g.fillStyle = "#ffcf9a";
  g.fillText(name, 128, 40);
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const s = new THREE.Sprite(mat);
  s.scale.set(2.4, 0.6, 1);
  NAME_CACHE.set(name, s);
  return s.clone();
}

function buildGhost() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0x6a7a8a, emissive: 0x2a4a6a, emissiveIntensity: 0.6,
    transparent: true, opacity: 0.55, roughness: 0.6, metalness: 0.3,
  });
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.0, 0.45), mat);
  torso.position.y = 1.4; g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), mat);
  head.position.y = 2.1; g.add(head);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.8, 0.18), mat); armL.position.set(-0.5, 1.4, 0); g.add(armL);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.8, 0.18), mat); armR.position.set(0.5, 1.4, 0); g.add(armR);
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.9, 0.24), mat); legL.position.set(-0.22, 0.45, 0); g.add(legL);
  const legR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.9, 0.24), mat); legR.position.set(0.22, 0.45, 0); g.add(legR);
  g.userData = { armL, armR, legL, legR, mat };
  return g;
}

export class NetClient {
  constructor(scene) {
    this.scene = scene;
    this.ws = null;
    this.connected = false;
    this.id = null;
    this.name = "Ashbearer";
    this.remotes = new Map(); // id -> { mesh, tx,ty,tz,try, hp, anim, name }
    this.sendAcc = 0;
    this.status = "offline";
    this.onStatus = null;
    this.onJoin = null;
    this.latency = 0;
  }

  connect(name) {
    this.name = name || "Ashbearer";
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const url = `${proto}://${location.host}`;
    this.status = "connecting";
    this._emit();
    let ws;
    try { ws = new WebSocket(url); } catch { this.status = "error"; this._emit(); return; }
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this.status = "connected";
      this._emit();
      ws.send(JSON.stringify({ t: "join", name: this.name }));
      if (this.onJoin) this.onJoin(this.name);
    };
    ws.onclose = () => { this.connected = false; this.status = "offline"; this._emit(); this._clearRemotes(); };
    ws.onerror = () => { this.status = "error"; this._emit(); };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === "welcome") {
        this.id = m.id;
        for (const p of m.players) if (p.id !== this.id) this._addRemote(p.id, p.name);
      } else if (m.t === "join") {
        this._addRemote(m.id, m.name);
      } else if (m.t === "leave") {
        this._removeRemote(m.id);
      } else if (m.t === "state") {
        const r = this.remotes.get(m.id) || this._addRemote(m.id, "Ashbearer");
        if (m.p) { r.tx = m.p[0]; r.ty = m.p[1]; r.tz = m.p[2]; }
        r.tyaw = m.ry; r.anim = m.anim; r.hp = m.hp;
      } else if (m.t === "edmg") {
        if (this.onRemoteDamage) this.onRemoteDamage(m.eid, m.dmg, m.crit, m.from);
      } else if (m.t === "ping") {
        this.latency = performance.now() - m.ts;
      }
    };
  }

  _emit() { if (this.onStatus) this.onStatus(this.status); }
  _addRemote(id, name) {
    if (this.remotes.has(id)) return this.remotes.get(id);
    const mesh = buildGhost();
    const tag = nameSprite(name);
    tag.position.y = 2.7; mesh.add(tag);
    this.scene.add(mesh);
    const r = { mesh, tx: 0, ty: 0, tz: 0, tyaw: 0, anim: "idle", hp: 100, name, tag };
    this.remotes.set(id, r);
    return r;
  }
  _removeRemote(id) {
    const r = this.remotes.get(id);
    if (r) { this.scene.remove(r.mesh); this.remotes.delete(id); }
  }
  _clearRemotes() { for (const id of [...this.remotes.keys()]) this._removeRemote(id); }

  sendState(pos, facing, anim, hp) {
    if (!this.connected || !this.ws) return;
    this.ws.send(JSON.stringify({ t: "state", p: [+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)], ry: +facing.toFixed(2), anim, hp: Math.round(hp) }));
  }
  sendEnemyDamage(eid, dmg, crit) {
    if (!this.connected || !this.ws) return;
    this.ws.send(JSON.stringify({ t: "edmg", eid, dmg, crit }));
  }

  update(dt) {
    for (const r of this.remotes.values()) {
      const m = r.mesh;
      m.position.x = damp(m.position.x, r.tx, 12, dt);
      m.position.y = damp(m.position.y, r.ty, 12, dt);
      m.position.z = damp(m.position.z, r.tz, 12, dt);
      m.rotation.y = dampAngle(m.rotation.y, r.tyaw, 12, dt);
      const u = m.userData;
      const moving = r.anim === "move" || r.anim === "sprint";
      const sp = moving ? 8 : 2;
      const s = Math.sin(performance.now() / 1000 * sp);
      u.legL.rotation.x = moving ? s * 0.6 : 0;
      u.legR.rotation.x = moving ? -s * 0.6 : 0;
      u.armL.rotation.x = moving ? -s * 0.4 : 0;
      u.armR.rotation.x = r.anim === "attack" || r.anim === "heavy" ? -1.6 : (moving ? s * 0.4 : 0);
      u.mat.opacity = 0.35 + clamp(r.hp / 100, 0, 1) * 0.3;
    }
  }

  get count() { return this.remotes.size; }
}