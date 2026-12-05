// story.js — the interconnected narrative: the origin of Veyra, the Keeper,
// the First Ashbearer, the Veiled Stranger, the Ember Seals, weapons, hidden
// portals, and the three great bosses.
import * as THREE from "three";
import { dist2D } from "./utils.js";
import { WEAPONS } from "./player.js";

const LORE = [
  { title: "Tablet of the First Flame", text: "Before the Veil, Veyra burned with a sun that never set. The people carved their oaths into ember-glass, and the flame answered. Then the sky cracked, and the ash came down like grey snow — and the sun went out." },
  { title: "Tablet of the Ashbearers", text: "We who carry the last coals are called Ashbearers. Each of us swore the same oath: feed the flame, or become the ash. Most of us broke it. The Warden did not. That is why he still stands, and why we do not." },
  { title: "Tablet of the Three Seals", text: "The great flame was sundered into three Ember Seals to keep it from the dark: one in the Ashen Fields, one beneath the Ruined Cathedral, one in the Whispering Woods. United, they may rekindle the Cinder Throne." },
  { title: "Tablet of the Betrayal", text: "The Warden was once the Keeper's sworn shield. When the flame dimmed, he sealed the Throne and let the others burn, believing a single steady coal was kinder than a thousand guttering ones. The Keeper has never forgiven him." },
  { title: "Tablet of the Veil", text: "The Veil is not a wall but a wound. It drinks memory. Walk far enough into the ash and you forget your own name — this is how the hollows are made. Remember why you came, Ashbearer, or the ash will remember for you." },
  { title: "Tablet of the Oath", text: "An oath is a flame you agree to carry. It is heavy. It burns the hand. Set it down and the dark rushes in. Carry it to the Throne and the world may yet see a dawn. There is no third choice. There never was." },
  { title: "Tablet of the Making", text: "In the beginning there was no sun and no dark — only the Ember, dreaming. It dreamed a world and the world was Veyra. It dreamed a people and we woke. The Ember is not a god; it is the first dream, and it is tired." },
  { title: "Tablet of the Hollow King", text: "Beneath the hills a king once ruled the deep places. When the ash came he would not kneel to any flame but his own. He is still down there, crowned in crystal, feeding on the dark he hoarded." },
  { title: "Tablet of the Pale Reach", text: "North, where the ash fell thickest, the sun's memory froze into glass. The wraiths there are not dead — they are the parts of us that refused to be forgotten. They will take your warmth to stay themselves." },
  { title: "Tablet of the Veiled Heart", text: "At the world's edge the Veil thins to a single wound, and beyond it the first dream still turns in its sleep. A seraph keeps that door. It was made to keep all things out. It has forgotten it was also made to let one thing in." },
  { title: "Tablet of the Stranger", text: "You will meet one who wears a veil of their own. They have walked every road and remember none. Trust the stranger, for they are the only one here who is not pretending to be certain." },
  { title: "Tablet of the Last Dawn", text: "If the three seals wake the Throne, and the Warden yields, and the Seraph is unbound — then the first dream may dream again, and Veyra will see a dawn. This has never happened. The tablets are a hope, not a memory." },
];

export class Story {
  constructor(game) {
    this.game = game;
    this.player = game.player;
    this.world = game.world;
    this.ui = game.ui;
    this.audio = game.audio;

    this.seals = new Set();
    this.tablets = new Set();
    this.visited = new Set();
    this.bossesDefeated = new Set();
    this.keeperMet = false;
    this.bossDefeated = false;   // warden defeated (main quest)
    this.currentBiome = null;
    this.nearInteractable = null;
    this._promptShown = null;
  }

  update(dt, input, interactPressed = false) {
    const p = this.player.position;

    // region ambience
    const zone = this.world.zoneAt(p.x, p.z);
    if (zone && zone.biome !== this.currentBiome) {
      this.currentBiome = zone.biome;
      this.audio.setRegion(zone.biome);
    }
    if (zone && !this.visited.has(zone.id)) {
      this.visited.add(zone.id);
      if (!["hub", "boss", "king"].includes(zone.id)) this.ui.toast("Discovered: " + zone.name, false);
      if (zone.id === "boss") this.ui.setQuest("Face the Ashen Warden");
      if (zone.id === "secret") this.ui.setQuest("Find the Veiled Stranger");
    }

    // nearest interactable
    let best = null, bestD = 1e9;
    for (const it of this.world.interactables) {
      if (it.type === "seal" && this.seals.has(it.id)) continue;
      if ((it.type === "seal" || it.type === "weapon") && it.data.mesh && !it.data.mesh.visible) continue;
      const d = dist2D(p.x, p.z, it.pos.x, it.pos.z);
      if (d < it.radius && d < bestD) { bestD = d; best = it; }
    }
    this.nearInteractable = best;

    if (best && !this.ui.dialogueOpen) {
      let label = best.label;
      if (best.type === "bossgate") {
        if (best.id === "bossgate") label = this.seals.size >= 3 ? "Enter the Cinder Throne" : `Sealed — ${3 - this.seals.size} Ember Seal(s) remain`;
        else label = "Enter the Hollow Throne";
      }
      if (this._promptShown !== label) { this.ui.showPrompt(label); this._promptShown = label; }
    } else if (this._promptShown !== null) {
      this.ui.hidePrompt(); this._promptShown = null;
    }

    if (best && interactPressed && !this.ui.dialogueOpen && this.player.alive) this._interact(best);
  }

  _interact(it) {
    switch (it.type) {
      case "bonfire": this._rest(); break;
      case "npc": this._talk(it.id); break;
      case "seal": this._claimSeal(it); break;
      case "tablet": this._readTablet(it); break;
      case "weapon": this._takeWeapon(it); break;
      case "portal": this._portal(it); break;
      case "bossgate": this._enterBoss(it.id); break;
    }
  }

  _rest() {
    this.player.hp = this.player.maxHp;
    this.player.stamina = this.player.maxStamina;
    this.player.fp = this.player.maxFp;
    this.player.flasks = 3;
    this.game.respawnPoint = this.player.position.clone();
    this.audio.heal();
    this.ui.toast("Rested — flame restored", false);
    this.game.respawnEnemies();
    this.ui.say([{ speaker: "Ember Shrine", text: "You rest. The last flame steadies your hands. The fallen stir once more in the ash." }]);
  }

  _talk(id) {
    if (id === "keeper") return this._talkKeeper();
    if (id === "ghost") return this._talkGhost();
    if (id === "stranger") return this._talkStranger();
  }

  _talkKeeper() {
    this.keeperMet = true;
    const n = this.seals.size;
    let pages;
    if (this.bossesDefeated.has("seraph")) {
      pages = [
        { speaker: "The Keeper", text: "The first dream is dreaming again. I can feel the sun's memory warming the ash." },
        { speaker: "The Keeper", text: "You did what no Ashbearer ever did. Rest now — the world is yours." },
      ];
    } else if (this.bossDefeated) {
      pages = [
        { speaker: "The Keeper", text: "The Warden has fallen. The Throne is lit — but the flame is not yet whole." },
        { speaker: "The Keeper", text: "There is a wound at the world's edge, past the Pale Reach. A veil that thins. Find the stranger there, and unbind the Seraph that keeps the door." },
        { speaker: "The Keeper", text: "Take the old road through the Whispering Woods. A hidden gate waits where the veil is thin." },
      ];
    } else if (n >= 3) {
      pages = [
        { speaker: "The Keeper", text: "Three seals. Three coals of the old sun. I can feel the Throne waking from here." },
        { speaker: "The Keeper", text: "The Warden will not yield it. He sealed the flame to spare us a slow death — he is not wrong, only certain." },
        { speaker: "The Keeper", text: "Take the coals to the Cinder Throne, beyond the eastern ridge. Break his oath, and rekindle ours." },
      ];
    } else if (n > 0) {
      pages = [
        { speaker: "The Keeper", text: `${n} seal${n > 1 ? "s" : ""} claimed. The flame remembers you, even if the world does not.` },
        { speaker: "The Keeper", text: "Seek the others — the Fields to the west, the Cathedral to the east, the Woods to the south. Beware the hollows between." },
        { speaker: "The Keeper", text: "Read the old tablets if you lose your way. And seek the weapons hidden in the world — a sharper oath cuts deeper." },
      ];
    } else {
      pages = [
        { speaker: "The Keeper", text: "Another Ashbearer. The ash sends me one every age, and every age I watch them gutter out." },
        { speaker: "The Keeper", text: "The world's fire is dying. Three Ember Seals were hidden when the sun cracked — in the Fields, the Cathedral, and the Woods." },
        { speaker: "The Keeper", text: "Bring them to the Cinder Throne and the flame may yet endure. Or rest here, and let the dark have its due. The choice is the only freedom left." },
      ];
    }
    this.ui.say(pages);
  }

  _talkGhost() {
    pages = [
      { speaker: "The First Ashbearer", text: "…you can see me? Then the Veil is thinner than I feared." },
      { speaker: "The First Ashbearer", text: "I was the first to carry the flame. I carried it into the deep places and I did not come out. The Hollow King keeps my name in his crown." },
      { speaker: "The First Ashbearer", text: "Take my staff, if the crystal still holds a coal. And beware the King — he hoards the dark because he fears the dawn." },
    ];
    this.ui.say(pages);
  }

  _talkStranger() {
    pages = [
      { speaker: "The Veiled Stranger", text: "You found the wound. Most never do. Most forget they were looking." },
      { speaker: "The Veiled Stranger", text: "I have walked every road in Veyra and remember none of them. That is my curse and my gift: I am not certain, and so I am not yet ash." },
      { speaker: "The Veiled Stranger", text: "The Seraph keeps the last door. It was made to keep all things out — but it has forgotten it was made to let one thing in. Remind it." },
      { speaker: "The Veiled Stranger", text: "Break it, and the first dream may dream again. Or walk away. I will not judge you. I am the last one who can." },
    ];
    this.ui.say(pages);
  }

  _claimSeal(it) {
    this.seals.add(it.id);
    it.data.mesh.visible = false;
    this.player.souls += 250;
    this.audio.pickup();
    this.ui.toast("Ember Seal claimed  (" + this.seals.size + "/3)", true);
    this.game.effects.sparkBurst(it.pos.clone().setY(it.pos.y + 1.5), [1, 0.6, 0.2], 40, 9);
    this._updateQuest();
    this.ui.say([{ speaker: "Whisper of the Veil", text: "The ash stirs. Something felt the flame leave its cradle…" }], () => this.game.spawnAmbush(it.data.zone));
  }

  _readTablet(it) {
    const entry = LORE[it.data.index % LORE.length];
    if (!this.tablets.has(it.id)) { this.tablets.add(it.id); this.player.souls += 20; }
    this.ui.say([{ speaker: entry.title, text: entry.text }]);
    this.audio.pickup();
  }

  _takeWeapon(it) {
    const id = it.data.weapon;
    this.player.unlockWeapon(id);
    this.player.setWeapon(id);
    it.data.mesh.visible = false;
    this.audio.levelup();
    const w = WEAPONS[id];
    this.ui.toast("Acquired: " + (w ? w.name : id), true);
    this.ui.say([{ speaker: "Weapon", text: `You claim the ${w ? w.name : id}. A new weight, a new oath. Press ${id === "staff" ? "heavy attack to hurl fire" : "1–5 or T to switch weapons"}.` }]);
  }

  _portal(it) {
    this.audio.secret();
    if (it.data.to === "secret") {
      const p = new THREE.Vector3(330, 0, -292);
      p.y = this.world.heightAt(p.x, p.z);
      this.player.position.copy(p);
      this.player.velocity.set(0, 0, 0);
      this.ui.toast("You step beyond the Veil", true);
      this.ui.setQuest("Find the Veiled Stranger");
    } else {
      const p = new THREE.Vector3(0, 0, 6);
      p.y = this.world.heightAt(p.x, p.z);
      this.player.position.copy(p);
      this.player.velocity.set(0, 0, 0);
      this.ui.toast("You return to the Ember Shrine", false);
    }
  }

  _enterBoss(id) {
    if (id === "bossgate") {
      if (this.seals.size < 3) { this.ui.say([{ speaker: "Veil of Ash", text: `The fog will not part. ${3 - this.seals.size} Ember Seal(s) still sleep in the world.` }]); return; }
      this.game.startBossFight("warden");
    } else if (id === "kinggate") {
      this.game.startBossFight("king");
    } else if (id === "dragongate") {
      this.game.startBossFight("dragon");
    } else if (id === "demongate") {
      this.game.startBossFight("demonlord");
    }
  }

  _updateQuest() {
    const n = this.seals.size;
    if (this.bossesDefeated.has("seraph")) this.ui.setQuest("The first dream is dreaming — Veyra endures");
    else if (this.bossDefeated) this.ui.setQuest("Find the Veil's Heart beyond the Pale Reach");
    else if (n >= 3) this.ui.setQuest("Carry the Seals to the Cinder Throne");
    else this.ui.setQuest(`Seek the Ember Seals (${n}/3)`);
  }

  onBossDefeated(kind) {
    this.bossesDefeated.add(kind);
    if (kind === "king") {
      this.player.souls += 500;
      this.audio.levelup();
      this.ui.toast("The Hollow King has fallen", true);
      this.ui.say([{ speaker: "The Deep Places", text: "The crystal crown shatters. Somewhere, a forgotten name is finally allowed to rest." }]);
      this._updateQuest();
    } else if (kind === "seraph") {
      this._updateQuest();
      this.game.onVictory(true);
    } else if (kind === "dragon") {
      this.player.souls += 800;
      this.audio.levelup();
      this.ui.toast("Vharoth, the Ash Dragon has fallen", true);
      this.ui.say([{ speaker: "The Scorched Sky", text: "The dragon's fire gutters out. Ash rains upward for a heartbeat, then stills." }]);
      this._updateQuest();
    } else if (kind === "demonlord") {
      this.player.souls += 700;
      this.audio.levelup();
      this.ui.toast("Malgrath, the Demon Lord is banished", true);
      this.ui.say([{ speaker: "The Fortress", text: "The demon lord dissolves into cinders. The fortress falls silent, its fires dimming." }]);
      this._updateQuest();
    } else {
      this.bossDefeated = true;
      this._updateQuest();
      this.game.onVictory(false);
    }
  }
}