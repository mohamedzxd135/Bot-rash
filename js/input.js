// input.js — unified input: keyboard + mouse (pointer-lock) + touch.
// Exposes action queries (isDown / wasPressed), a move vector, and
// accumulated look deltas for the camera.
import { clamp } from "./utils.js";

const KEYMAP = {
  forward: ["KeyW", "ArrowUp"],
  back: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  sprint: ["ShiftLeft", "ShiftRight"],
  roll: ["Space"],
  jump: ["KeyV"],
  light: ["KeyJ", "Mouse0"],
  heavy: ["KeyK"],
  block: ["KeyL", "Mouse2"],
  lock: ["KeyQ", "Mouse1"],
  interact: ["KeyE"],
  flask: ["KeyR"],
  pause: ["Escape", "KeyP"],
  map: ["KeyM"],
  swap: ["KeyT"],
  fp: ["KeyF"],
  weapon1: ["Digit1"],
  weapon2: ["Digit2"],
  weapon3: ["Digit3"],
  weapon4: ["Digit4"],
  weapon5: ["Digit5"],
};

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.pressed = new Set();
    this.look = { x: 0, y: 0 };
    this.joy = { x: 0, y: 0, active: false };
    this.enabled = true;

    this._bindKeyboard();
    this._bindMouse();
    this._bindTouch();
  }

  _bindKeyboard() {
    window.addEventListener("keydown", (e) => {
      if (e.repeat) return;
      // stop page scroll for game keys
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
      this.down.add(e.code);
      this.pressed.add(e.code);
    });
    window.addEventListener("keyup", (e) => this.down.delete(e.code));
    window.addEventListener("blur", () => this.down.clear());
  }

  _bindMouse() {
    this.canvas.addEventListener("mousedown", (e) => {
      const code = "Mouse" + e.button;
      this.down.add(code); this.pressed.add(code);
      if (e.button === 0 && document.pointerLockElement !== this.canvas) {
        this.canvas.requestPointerLock?.();
      }
    });
    window.addEventListener("mouseup", (e) => this.down.delete("Mouse" + e.button));
    window.addEventListener("mousemove", (e) => {
      if (document.pointerLockElement === this.canvas) {
        this.look.x += e.movementX;
        this.look.y += e.movementY;
      }
    });
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  _bindTouch() {
    // Joystick
    const joyEl = document.getElementById("joystick");
    const knob = document.getElementById("joystick-knob");
    let joyId = null;
    const R = 55;
    const setKnob = (dx, dy) => { knob.style.transform = `translate(${dx}px,${dy}px)`; };

    const joyStart = (e) => {
      if (joyId !== null) return;
      joyId = e.pointerId;
      joyEl.setPointerCapture?.(e.pointerId);
      this.joy.active = true;
      joyMove(e);
      e.preventDefault();
    };
    const joyMove = (e) => {
      if (e.pointerId !== joyId) return;
      const rect = joyEl.getBoundingClientRect();
      let dx = e.clientX - (rect.left + rect.width / 2);
      let dy = e.clientY - (rect.top + rect.height / 2);
      const len = Math.hypot(dx, dy);
      if (len > R) { dx = dx / len * R; dy = dy / len * R; }
      setKnob(dx, dy);
      this.joy.x = dx / R;
      this.joy.y = dy / R;
      e.preventDefault();
    };
    const joyEnd = (e) => {
      if (e.pointerId !== joyId) return;
      joyId = null; this.joy.active = false; this.joy.x = 0; this.joy.y = 0; setKnob(0, 0);
    };
    joyEl.addEventListener("pointerdown", joyStart);
    joyEl.addEventListener("pointermove", joyMove);
    joyEl.addEventListener("pointerup", joyEnd);
    joyEl.addEventListener("pointercancel", joyEnd);

    // Action buttons
    document.querySelectorAll(".tbtn").forEach((btn) => {
      const act = btn.dataset.act;
      const codes = KEYMAP[act] || [];
      const code = codes[0] || act;
      const press = (e) => {
        this.down.add(code); this.pressed.add(code);
        btn.classList.add("press");
        e.preventDefault();
      };
      const release = (e) => { this.down.delete(code); btn.classList.remove("press"); e.preventDefault(); };
      btn.addEventListener("pointerdown", press);
      btn.addEventListener("pointerup", release);
      btn.addEventListener("pointercancel", release);
      btn.addEventListener("pointerleave", release);
    });

    // Camera drag anywhere on the 3D area (not on controls)
    let lookId = null, lastX = 0, lastY = 0;
    const isControl = (t) => t.closest && (t.closest("#joystick") || t.closest(".tbtn") || t.closest(".overlay") || t.closest("#title-screen"));
    this.canvas.addEventListener("pointerdown", (e) => {
      if (isControl(e.target)) return;
      lookId = e.pointerId; lastX = e.clientX; lastY = e.clientY;
      this.canvas.setPointerCapture?.(e.pointerId);
    });
    this.canvas.addEventListener("pointermove", (e) => {
      if (e.pointerId !== lookId) return;
      this.look.x += (e.clientX - lastX) * 1.6;
      this.look.y += (e.clientY - lastY) * 1.6;
      lastX = e.clientX; lastY = e.clientY;
    });
    const lookEnd = (e) => { if (e.pointerId === lookId) lookId = null; };
    this.canvas.addEventListener("pointerup", lookEnd);
    this.canvas.addEventListener("pointercancel", lookEnd);
  }

  isDown(action) {
    const codes = KEYMAP[action];
    if (!codes) return false;
    for (const c of codes) if (this.down.has(c)) return true;
    return false;
  }
  wasPressed(action) {
    const codes = KEYMAP[action];
    if (!codes) return false;
    for (const c of codes) if (this.pressed.has(c)) return true;
    return false;
  }

  // Local-space move: x = strafe (right +), y = forward (+).
  moveVector(out) {
    let x = 0, y = 0;
    if (this.isDown("right")) x += 1;
    if (this.isDown("left")) x -= 1;
    if (this.isDown("forward")) y += 1;
    if (this.isDown("back")) y -= 1;
    if (this.joy.active) { x += this.joy.x; y += -this.joy.y; }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    out.x = x; out.y = y;
    return out;
  }

  consumeLook(out) {
    out.x = this.look.x; out.y = this.look.y;
    this.look.x = 0; this.look.y = 0;
    return out;
  }

  endFrame() { this.pressed.clear(); }
}