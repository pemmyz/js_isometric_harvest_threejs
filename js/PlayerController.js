// --- PlayerController.js ---

import * as THREE from 'three';
import {
  CROPS,
  ITEMS,
  TOOL_TIERS,
  TREE_TYPES,
} from './Config.js';
import { PlayerActions } from './PlayerActions.js';
import { PlayerBot } from './PlayerBot.js';

export class PlayerController {
  constructor(worldState, sceneWorld, systems, audio, ui) {
    this.world = worldState;
    this.sceneWorld = sceneWorld;
    this.systems = systems;
    this.audio = audio;
    this.ui = ui;

    // World position
    const spawn = sceneWorld.gridToWorld(worldState.spawnPos.gx, worldState.spawnPos.gz);
    this.wx = spawn.x;
    this.wz = spawn.z;

    this.dir = 0; // 0: SE(front), 1: SW(left), 2: NW(back), 3: NE(right)
    this.animName = 'idle';
    this.animTime = 0;
    this.actionLock = 0;
    this.stepTimer = 0;
    this.carryingStone = false;
    this.moveTarget = null;
    this.path = [];
    this.mobileRun = false;

    // Options & Cabin interior state
    this.options = {};
    this.inInterior = false;
    this.outdoorReturn = { wx: spawn.x, wz: spawn.z };
    this.interiorTarget = null;

    // Gamepad left-stick virtual cursor
    this.gamepadCursorActive = false;
    this.gamepadCursorEl = document.getElementById('gamepad-cursor');

    // Co-op Player 2 state (used by both local splitscreen and PeerJS online co-op)
    this.onlineMode = false;
    this.onLocalWorldEvent = null;
    this.p2 = {
      wx: spawn.x + 1.0,
      wz: spawn.z,
      dir: 0,
      animName: 'idle',
      animTime: 0,
      actionLock: 0,
      hp: 100,
      maxHp: 100,
      energy: 100,
      maxEnergy: 100,
      xp: 0,
      level: 1,
      selectedQuickIdx: 0,
      path: [],
      moveTarget: null,
      hoveredTile: null,
      carryingStone: false,
      inInterior: false,
    };
    this.p2Options = { botMode: false };
    this.remoteP2 = {
      active: false,
      wx: spawn.x + 1.0,
      wz: spawn.z,
      dir: 0,
      animName: 'idle',
      inInterior: false,
    };

    // Input state
    this.keys = new Set();
    this.mouseNdc = new THREE.Vector2(0, 0);
    this.raycaster = new THREE.Raycaster();
    this.hoveredTile = null;
    this.lastClickedTile = null;
    this.gamepadActionCooldown = 0;

    // Sub-modules: Actions/Farming & Bot Mode AI (P1)
    this.actions = new PlayerActions(this);
    this.bot = new PlayerBot(this, this.actions);

    // Independent P2 systems wrapper, actor proxy, Actions & Bot
    const self = this;
    this.p2Systems = {
      get world() { return self.world; },
      get options() { return self.p2Options; },
      get sessionStats() { return self.systems.sessionStats; },
      get slots() { return self.systems.slots; },
      get toolTiers() { return self.systems.toolTiers; },
      get waterLevel() { return self.systems.waterLevel; },
      set waterLevel(v) { self.systems.waterLevel = v; },
      get isRaining() { return self.systems.isRaining; },
      get minutesOfDay() { return self.systems.minutesOfDay; },
      get selectedQuickIdx() { return self.p2.selectedQuickIdx; },
      set selectedQuickIdx(v) { self.p2.selectedQuickIdx = v; },
      get hp() { return self.p2.hp; },
      set hp(v) { self.p2.hp = v; },
      get maxHp() { return self.p2.maxHp; },
      set maxHp(v) { self.p2.maxHp = v; },
      get energy() { return self.p2.energy; },
      set energy(v) { self.p2.energy = v; },
      get maxEnergy() { return self.p2.maxEnergy; },
      set maxEnergy(v) { self.p2.maxEnergy = v; },
      getSelectedItem: () => {
        const slot = self.systems.slots[self.p2.selectedQuickIdx];
        return slot ? ITEMS[slot.itemId] : null;
      },
      getItemCount: (id) => self.systems.getItemCount(id),
      addItem: (id, qty) => self.systems.addItem(id, qty),
      consumeItem: (id, qty) => self.systems.consumeItem(id, qty),
      eatItem: (id) => {
        const def = ITEMS[id];
        if (!def || (!def.energyGain && !def.hpGain)) return false;
        if (!self.systems.consumeItem(id, 1)) return false;
        self.p2.energy = Math.min(self.p2.maxEnergy, self.p2.energy + (def.energyGain || 0));
        self.p2.hp = Math.min(self.p2.maxHp, self.p2.hp + (def.hpGain || 0));
        return true;
      },
      getCurrentSeason: () => self.systems.getCurrentSeason(),
      hasEnergy: (amt) => (self.p2Options?.devNoTired ? true : self.p2.energy >= amt),
      consumeEnergy: (amt) => {
        if (self.p2Options?.devNoTired) {
          self.p2.energy = self.p2.maxEnergy;
          return;
        }
        self.p2.energy = Math.max(0, self.p2.energy - amt);
      },
      addXp: (amt) => {
        self.p2.xp += amt;
        const needed = self.p2.level * 100;
        if (self.p2.xp >= needed) {
          self.p2.xp -= needed;
          self.p2.level += 1;
          self.p2.maxEnergy += 5;
          self.p2.maxHp += 5;
          self.p2.energy = Math.min(self.p2.maxEnergy, self.p2.energy + 25);
          self.p2.hp = Math.min(self.p2.maxHp, self.p2.hp + 25);
          return true;
        }
        return false;
      },
    };

    this.p2Actor = {
      isP2: true,
      get world() { return self.world; },
      get sceneWorld() { return self.sceneWorld; },
      get systems() { return self.p2Systems; },
      get audio() { return self.audio; },
      get ui() { return self.ui; },
      get options() { return self.p2Options; },
      get bot() { return self.p2Bot; },
      get wx() { return self.p2.wx; },
      set wx(v) { self.p2.wx = v; },
      get wz() { return self.p2.wz; },
      set wz(v) { self.p2.wz = v; },
      get dir() { return self.p2.dir; },
      set dir(v) { self.p2.dir = v; },
      get animName() { return self.p2.animName; },
      set animName(v) { self.p2.animName = v; },
      get actionLock() { return self.p2.actionLock; },
      set actionLock(v) { self.p2.actionLock = v; },
      get path() { return self.p2.path; },
      set path(v) { self.p2.path = v; },
      get moveTarget() { return self.p2.moveTarget; },
      set moveTarget(v) { self.p2.moveTarget = v; },
      get hoveredTile() { return self.p2.hoveredTile; },
      set hoveredTile(v) { self.p2.hoveredTile = v; },
      get carryingStone() { return self.p2.carryingStone; },
      set carryingStone(v) { self.p2.carryingStone = v; },
      get inInterior() { return false; },
      getGridPos: () => self.sceneWorld.worldToGrid(self.p2.wx, self.p2.wz),
      _canStandAt: (wx, wz) => self._canStandAt(wx, wz),
      faceTarget: (gx, gz) => {
        const pt = self.sceneWorld.gridToWorld(gx, gz);
        const dx = pt.x - self.p2.wx;
        const dz = pt.z - self.p2.wz;
        if (Math.abs(dx) < 0.05 && Math.abs(dz) < 0.05) return;
        const sx = dx - dz;
        const sy = dx + dz;
        self.p2.dir = Math.abs(sx) > Math.abs(sy) ? (sx > 0 ? 3 : 1) : (sy > 0 ? 0 : 2);
      },
      getTargetCoords: (useMouse) => {
        const pg = self.sceneWorld.worldToGrid(self.p2.wx, self.p2.wz);
        if (useMouse && self.p2.hoveredTile) {
          const wp = self.sceneWorld.gridToWorld(self.p2.hoveredTile.gx, self.p2.hoveredTile.gz);
          if (Math.hypot(wp.x - self.p2.wx, wp.z - self.p2.wz) <= 2.5) return self.p2.hoveredTile;
        }
        return pg;
      },
      enterInterior: () => {
        self.p2Bot.goHomeRequested = false;
        self.ui.toast('P2 arrived at Cozy Cabin.');
      },
      exitInterior: () => {},
      collectNearbyDrops: (radius = 0.85) => self._collectDropsFor(self.p2.wx, self.p2.wz, radius),
      emitTileUpdate: (t) => self.emitTileUpdate(t),
      emitTileUpdates: (ts) => self.emitTileUpdates(ts),
      emitDropsSync: () => self.emitDropsSync(),
    };
    this.p2Actions = new PlayerActions(this.p2Actor);
    this.p2Bot = new PlayerBot(this.p2Actor, this.p2Actions);

    // Hook tree fall completion
    this.sceneWorld.onTreeFallComplete = (tile) => {
      const def = TREE_TYPES[tile.tree.type];
      const count =
        def.woodMin + Math.floor(Math.random() * (def.woodMax - def.woodMin + 1));
      this.world.spawnDrop('wood', count, tile.gx, tile.gz);
      if (def.bonusItem) {
        this.world.spawnDrop(def.bonusItem, 1, tile.gx, tile.gz);
      }
      this.sceneWorld.syncDrops();
      this.systems.addXp(def.xp);
      if (this.systems.sessionStats) {
        this.systems.sessionStats.fallenTrees += 1;
      }
      this.emitTileUpdate(tile);
      this.emitDropsSync();
    };
  }

  get botStatus() {
    return this.bot.status;
  }

  set botStatus(value) {
    this.bot.status = value;
  }

  get p2BotStatus() {
    return this.p2Bot.status;
  }

  setP2BotEnabled(enabled) {
    const prev = Boolean(this.p2Options.botMode);
    this.p2Options.botMode = Boolean(enabled);
    this.p2Bot.onModeChange(Boolean(enabled), prev);
  }

  setP2BotSettings(settings) {
    this.p2Bot.setSettings(settings);
  }

  recenterP2BotOrigin(showToast = true) {
    this.p2Bot.recenter(showToast);
  }

  goHomeP1() {
    return this.bot.goHome();
  }

  goHomeP2() {
    return this.p2Bot.goHome();
  }

  teleportToGrid(gx, gz) {
    const maxCoord = this.world.size - 1;
    const clampedX = Math.max(0, Math.min(maxCoord, Math.round(gx)));
    const clampedZ = Math.max(0, Math.min(maxCoord, Math.round(gz)));

    let dest = null;
    if (this.world.isWalkable(clampedX, clampedZ)) {
      dest = { gx: clampedX, gz: clampedZ };
    } else {
      for (let r = 1; r <= 8 && !dest; r++) {
        for (let dz = -r; dz <= r && !dest; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            const tx = clampedX + dx;
            const tz = clampedZ + dz;
            if (this.world.inBounds(tx, tz) && this.world.isWalkable(tx, tz)) {
              dest = { gx: tx, gz: tz };
              break;
            }
          }
        }
      }
    }

    if (!dest) return { ok: false };

    if (this.inInterior) {
      this.exitInterior();
    }

    const wp = this.sceneWorld.gridToWorld(dest.gx, dest.gz);
    this.wx = wp.x;
    this.wz = wp.z;
    this.outdoorReturn = { wx: wp.x, wz: wp.z };
    this.path = [];
    this.moveTarget = null;
    this.lastClickedTile = null;
    this.bot.clearReturnPos();
    this.bot.goHomeRequested = false;
    this.sceneWorld.setWalkMarker(0, 0, false);
    this.sceneWorld.setFocusTile(0, 0, false);
    this.sceneWorld.updatePlayerVisual(this.wx, this.wz, this.dir, 'idle', 0);

    return {
      ok: true,
      gx: dest.gx,
      gz: dest.gz,
      adjusted: dest.gx !== clampedX || dest.gz !== clampedZ,
    };
  }

  exportLocation() {
    return {
      wx: this.wx,
      wz: this.wz,
      dir: this.dir,
      inInterior: this.inInterior,
      outdoorReturn: { wx: this.outdoorReturn.wx, wz: this.outdoorReturn.wz },
      p2: {
        wx: this.p2.wx,
        wz: this.p2.wz,
        dir: this.p2.dir,
      },
    };
  }

  importLocation(loc) {
    if (!loc || !Number.isFinite(loc.wx) || !Number.isFinite(loc.wz)) return;
    const half = this.world.size / 2;
    if (loc.inInterior) {
      const rx = Number.isFinite(loc.outdoorReturn?.wx)
        ? Math.max(-half + 0.3, Math.min(half - 0.3, loc.outdoorReturn.wx))
        : this.outdoorReturn.wx;
      const rz = Number.isFinite(loc.outdoorReturn?.wz)
        ? Math.max(-half + 0.3, Math.min(half - 0.3, loc.outdoorReturn.wz))
        : this.outdoorReturn.wz;
      this.outdoorReturn = { wx: rx, wz: rz };
      this.inInterior = true;
      this.wx = Math.max(-3.45, Math.min(3.45, loc.wx));
      this.wz = Math.max(-2.35, Math.min(2.5, loc.wz));
      this.dir = Number.isInteger(loc.dir) ? loc.dir : 2;
      this.sceneWorld.setInteriorMode(true);
    } else {
      this.inInterior = false;
      this.sceneWorld.setInteriorMode(false);
      this.wx = Math.max(-half + 0.3, Math.min(half - 0.3, loc.wx));
      this.wz = Math.max(-half + 0.3, Math.min(half - 0.3, loc.wz));
      this.dir = Number.isInteger(loc.dir) ? loc.dir : 0;
      this.outdoorReturn = { wx: this.wx, wz: this.wz };
    }

    if (loc.p2 && Number.isFinite(loc.p2.wx) && Number.isFinite(loc.p2.wz)) {
      this.p2.wx = Math.max(-half + 0.3, Math.min(half - 0.3, loc.p2.wx));
      this.p2.wz = Math.max(-half + 0.3, Math.min(half - 0.3, loc.p2.wz));
      this.p2.dir = Number.isInteger(loc.p2.dir) ? loc.p2.dir : 0;
    }

    this.sceneWorld.updatePlayerVisual(this.wx, this.wz, this.dir, 'idle', 0);
  }

  setOnlineMode(enabled) {
    this.onlineMode = Boolean(enabled);
    if (!this.onlineMode) {
      this.remoteP2.active = false;
    }
  }

  applyRemotePlayerState(msg) {
    if (!msg) return;
    if (!this.remoteP2.active) {
      this.p2.wx = msg.wx ?? this.p2.wx;
      this.p2.wz = msg.wz ?? this.p2.wz;
    }
    this.remoteP2.active = true;
    this.remoteP2.wx = msg.wx ?? this.remoteP2.wx;
    this.remoteP2.wz = msg.wz ?? this.remoteP2.wz;
    this.remoteP2.dir = msg.dir ?? 0;
    this.remoteP2.animName = msg.animName || 'idle';
    this.remoteP2.inInterior = Boolean(msg.inInterior);
  }

  emitTileUpdate(tile) {
    if (!this.onlineMode || !this.onLocalWorldEvent || !tile) return;
    this.onLocalWorldEvent({
      kind: 'tile_update',
      tile: this.world.exportTile(tile),
    });
  }

  emitTileUpdates(tiles) {
    if (!this.onlineMode || !this.onLocalWorldEvent || !tiles || tiles.length === 0) return;
    if (tiles.length === 1) {
      this.emitTileUpdate(tiles[0]);
      return;
    }
    this.onLocalWorldEvent({
      kind: 'tiles_batch',
      tiles: tiles.map((t) => this.world.exportTile(t)),
    });
  }

  emitDropsSync() {
    if (!this.onlineMode || !this.onLocalWorldEvent) return;
    this.onLocalWorldEvent({
      kind: 'drops_sync',
      droppedItems: this.world.droppedItems.map((d) => ({ ...d })),
    });
  }

  setOptions(options) {
    const prevBot = this.options.botMode;
    this.options = { ...options };
    this.p2Options = { ...options, botMode: Boolean(this.p2Options.botMode) };
    this.systems.options = this.options;
    this.bot.onModeChange(Boolean(this.options.botMode), Boolean(prevBot));
  }

  setBotSettings(settings) {
    this.bot.setSettings(settings);
  }

  recenterBotOrigin(showToast = true) {
    this.bot.recenter(showToast);
  }

  enterInterior() {
    this.outdoorReturn = { wx: this.wx, wz: this.wz };
    this.inInterior = true;
    this.bot.goHomeRequested = false;
    this.wx = 0;
    this.wz = 1.65;
    this.dir = 2; // facing into the room
    this.path = [];
    this.moveTarget = null;
    this.interiorTarget = null;
    this.lastClickedTile = null;
    this.sceneWorld.setFocusTile(0, 0, false);
    this.sceneWorld.setWalkMarker(0, 0, false);
    this.sceneWorld.setInteriorMode(true);
    this.audio.play('pickup');
    this.ui.toast('Entered Cozy Cabin. Click floor to move, bed to save & sleep.');
  }

  exitInterior() {
    this.inInterior = false;
    this.wx = this.outdoorReturn.wx;
    this.wz = this.outdoorReturn.wz;
    this.dir = 0;
    this.path = [];
    this.moveTarget = null;
    this.interiorTarget = null;
    this.sceneWorld.setWalkMarker(0, 0, false);
    this.sceneWorld.setInteriorMode(false);
    this.audio.play('step');
  }

  interactBed() {
    // Save immediately when clicking/using the bed, and offer Sleep Until Morning
    if (this.ui.onManualSave) this.ui.onManualSave();
    this.ui.openSleepModal();
  }

  _canStandInterior(nx, nz) {
    if (nx < -3.45 || nx > 3.45 || nz < -2.35 || nz > 2.5) return false;
    const inBed = nx < -1.35 && nz < -0.25;
    const inDesk = nx > 1.4 && nz < -0.95;
    const inFireplace = nx > -0.55 && nx < 1.35 && nz < -2.0;
    return !inBed && !inDesk && !inFireplace;
  }

  _handleInteriorClick(ndcX, ndcY, camera) {
    this.mouseNdc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.mouseNdc, camera);

    const hits = this.raycaster.intersectObject(this.sceneWorld.interiorGroup, true);

    // Clicked outside the cabin base (the black void all around) -> go outside
    if (hits.length === 0) {
      this.exitInterior();
      return;
    }

    const hit = hits[0];
    let kind = null;
    let obj = hit.object;
    while (obj && !kind) {
      kind = obj.userData?.interiorKind || null;
      obj = obj.parent;
    }

    if (kind === 'exit') {
      this.exitInterior();
      return;
    }

    if (kind === 'bed') {
      const dist = Math.hypot(this.wx + 2.2, this.wz + 0.9);
      if (dist <= 2.1) {
        this.interiorTarget = null;
        this.sceneWorld.setWalkMarker(0, 0, false);
        this.interactBed();
      } else {
        this.interiorTarget = { wx: -1.0, wz: -0.9, onArrive: 'bed', stuckTimer: 0 };
        this.sceneWorld.setWalkMarker(-1.0, -0.9, true);
      }
      return;
    }

    if (kind === 'desk') {
      const dist = Math.hypot(this.wx - 2.3, this.wz + 1.0);
      if (dist <= 2.0) {
        this.interiorTarget = null;
        this.sceneWorld.setWalkMarker(0, 0, false);
        this.ui.openShop('buy');
      } else {
        this.interiorTarget = { wx: 1.1, wz: -1.0, onArrive: 'desk', stuckTimer: 0 };
        this.sceneWorld.setWalkMarker(1.1, -1.0, true);
      }
      return;
    }

    if (kind === 'floor') {
      const tx = THREE.MathUtils.clamp(hit.point.x, -3.45, 3.45);
      const tz = THREE.MathUtils.clamp(hit.point.z, -2.35, 2.5);
      this.interiorTarget = { wx: tx, wz: tz, onArrive: null, stuckTimer: 0 };
      this.sceneWorld.setWalkMarker(tx, tz, true);
    }
  }

  triggerMB1AtCursor(camera) {
    if (this.inInterior) {
      this.actions.performContextAction();
      return;
    }
    this.handleTapOrClick(this.mouseNdc.x, this.mouseNdc.y, camera);
  }

  triggerWorldButtonClick(camera) {
    if (this.inInterior) {
      this.actions.performContextAction();
      return;
    }

    // If using the gamepad virtual cursor, click directly at the cursor position
    if (this.gamepadCursorActive) {
      this.triggerMB1AtCursor(camera);
      return;
    }

    const sel = this.systems.getSelectedItem();
    if (sel?.type === 'seed') {
      const pg = this.getGridPos();
      const center = this.actions.findBestSeedPatchCenter();
      if (!center) {
        this.actions.performPrimaryAction(false, false);
        return;
      }
      if (center.gx === pg.gx && center.gz === pg.gz) {
        this.lastClickedTile = null;
        this.sceneWorld.setFocusTile(0, 0, false);
        this.actions.plantSeed(sel, this.world.getTile(pg.gx, pg.gz), false);
        return;
      }
      this.lastClickedTile = { gx: center.gx, gz: center.gz };
      this.sceneWorld.setFocusTile(center.gx, center.gz, true);
      const wp = this.sceneWorld.gridToWorld(center.gx, center.gz);
      const ndc = new THREE.Vector3(wp.x, 0, wp.z).project(camera);
      const prevNdcX = this.mouseNdc.x;
      const prevNdcY = this.mouseNdc.y;
      this.handleTapOrClick(ndc.x, ndc.y, camera, true);
      this.mouseNdc.set(prevNdcX, prevNdcY);
      return;
    }

    // Keep targeting the last clicked item/tile as long as it is still actionable
    let target = null;
    if (this.lastClickedTile) {
      const lastTile = this.world.getTile(this.lastClickedTile.gx, this.lastClickedTile.gz);
      if (this.actions.isTileActionable(lastTile)) {
        target = this.lastClickedTile;
      } else {
        this.lastClickedTile = null;
        this.sceneWorld.setFocusTile(0, 0, false);
      }
    }

    // If no retained focus target, pick the best nearby actionable target and lock focus onto it
    if (!target) {
      target = this._findBestButtonTarget();
      if (!target) {
        this.actions.performPrimaryAction(false, false);
        return;
      }
      this.lastClickedTile = { gx: target.gx, gz: target.gz };
      this.sceneWorld.setFocusTile(target.gx, target.gz, true);
    }

    // Project the target tile to screen NDC and run the exact same click path
    // as clicking/tapping that object directly on the canvas (A* walk + interact).
    const wp = this.sceneWorld.gridToWorld(target.gx, target.gz);
    const ndc = new THREE.Vector3(wp.x, 0, wp.z).project(camera);
    const prevNdcX = this.mouseNdc.x;
    const prevNdcY = this.mouseNdc.y;

    this.handleTapOrClick(ndc.x, ndc.y, camera, true);

    // Restore cursor coords so it doesn't snap away unexpectedly
    this.mouseNdc.set(prevNdcX, prevNdcY);
  }

  _findBestButtonTarget() {
    const pg = this.getGridPos();

    // 1. Tile directly in front of the player if actionable
    const front = this.getTargetCoords(false);
    const frontTile = this.world.getTile(front.gx, front.gz);
    if (this.actions.isTileActionable(frontTile)) {
      return front;
    }

    // 2. Otherwise find the nearest actionable object within 4 tiles (same feel as tapping it)
    let best = null;
    let bestDist = Infinity;
    const radius = 4;

    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx === 0 && dz === 0) continue;
        const tx = pg.gx + dx;
        const tz = pg.gz + dz;
        const tile = this.world.getTile(tx, tz);
        if (!this.actions.isTileActionable(tile)) continue;

        const d = Math.hypot(dx, dz);
        if (d < bestDist) {
          bestDist = d;
          best = { gx: tx, gz: tz };
        }
      }
    }

    return best;
  }

  resetToSpawn() {
    const spawn = this.sceneWorld.gridToWorld(this.world.spawnPos.gx, this.world.spawnPos.gz);
    this.inInterior = false;
    this.sceneWorld.setInteriorMode(false);
    this.wx = spawn.x;
    this.wz = spawn.z;
    this.outdoorReturn = { wx: spawn.x, wz: spawn.z };
    this.interiorTarget = null;
    this.p2.wx = spawn.x + 1.0;
    this.p2.wz = spawn.z;
    this.p2.path = [];
    this.p2.moveTarget = null;
    this.p2.actionLock = 0;
    this.p2.animName = 'idle';
    this.p2Bot.reset();
    this.carryingStone = false;
    this.path = [];
    this.moveTarget = null;
    this.bot.reset();
    this.lastClickedTile = null;
    this.sceneWorld.setFocusTile(0, 0, false);
    this.actionLock = 0;
    this.animName = 'idle';
    this.sceneWorld.setWalkMarker(0, 0, false);
    this.sceneWorld.updatePlayerVisual(this.wx, this.wz, this.dir, this.animName, 0);
  }

  getGridPos() {
    return this.sceneWorld.worldToGrid(this.wx, this.wz);
  }

  _getFrontOffset() {
    switch (this.dir) {
      case 0: return [1, 1];   // SE
      case 1: return [-1, 1];  // SW
      case 2: return [-1, -1]; // NW
      case 3: return [1, -1];  // NE
      default: return [0, 1];
    }
  }

  faceTarget(gx, gz) {
    const p = this.sceneWorld.gridToWorld(gx, gz);
    const dx = p.x - this.wx;
    const dz = p.z - this.wz;
    if (Math.abs(dx) < 0.05 && Math.abs(dz) < 0.05) return;
    const sx = dx - dz;
    const sy = dx + dz;
    if (Math.abs(sx) > Math.abs(sy)) {
      this.dir = sx > 0 ? 3 : 1;
    } else {
      this.dir = sy > 0 ? 0 : 2;
    }
  }

  handleTapOrClick(ndcX, ndcY, camera, isButtonPress = false) {
    if (this.inInterior) {
      this._handleInteriorClick(ndcX, ndcY, camera);
      return;
    }
    if (this.actionLock > 0 || !this.sceneWorld.groundGroup) return;
    this.mouseNdc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.mouseNdc, camera);
    const hits = this.raycaster.intersectObject(this.sceneWorld.groundGroup, true);
    if (hits.length === 0) return;

    const pt = hits[0].point;
    const g = this.sceneWorld.worldToGrid(pt.x, pt.z);
    if (!this.world.inBounds(g.gx, g.gz)) return;

    this.bot.goHomeRequested = false;

    const wp = this.sceneWorld.gridToWorld(g.gx, g.gz);
    this.hoveredTile = g;
    const tile = this.world.getTile(g.gx, g.gz);
    const dist = Math.hypot(wp.x - this.wx, wp.z - this.wz);
    const sel = this.systems.getSelectedItem();
    const actionable = sel?.type === 'seed'
      ? this.actions
          .getSeedPatchCoords(g.gx, g.gz, false)
          .some(([tx, tz]) => this.actions.isSeedTilePlantable(this.world.getTile(tx, tz)))
      : this.actions.isTileActionable(tile);

    // Retain focus on the last item/tile directly clicked on the canvas
    if (!isButtonPress && actionable) {
      this.lastClickedTile = { gx: g.gx, gz: g.gz };
      this.sceneWorld.setFocusTile(g.gx, g.gz, true);
    }

    // Within reach and actionable -> execute immediately
    const immediateReach = sel?.type === 'seed' ? 0.45 : 2.35;
    if (dist <= immediateReach && actionable) {
      this.path = [];
      this.moveTarget = null;
      this.sceneWorld.setWalkMarker(0, 0, false);
      this.actions.performPrimaryAction(true, false);
      return;
    }

    // Run A* pathfinding
    const pg = this.getGridPos();
    const allowAdj = sel?.type === 'seed' ? !this.world.isWalkable(g.gx, g.gz) : actionable;
    const path = this.world.findPathAStar(pg.gx, pg.gz, g.gx, g.gz, allowAdj);

    if (path && path.length > 0) {
      this.path = path;
      this.moveTarget = {
        wx: actionable ? wp.x : pt.x,
        wz: actionable ? wp.z : pt.z,
        gx: g.gx,
        gz: g.gz,
        interactOnArrive: actionable,
        stuckTimer: 0,
      };
      this.sceneWorld.setWalkMarker(pt.x, pt.z, true);
    } else if (path && path.length === 0 && actionable) {
      this.path = [];
      this.moveTarget = null;
      this.actions.performPrimaryAction(true, false);
    } else {
      // Unreachable by A* -> warn, but still attempt to walk in that direction
      this.path = [];
      this.ui.toast('Cannot be routed', 'warn');
      this.moveTarget = {
        wx: actionable ? wp.x : pt.x,
        wz: actionable ? wp.z : pt.z,
        gx: g.gx,
        gz: g.gz,
        interactOnArrive: actionable,
        stuckTimer: 0,
      };
      this.sceneWorld.setWalkMarker(pt.x, pt.z, true);
    }
  }

  performContextAction() {
    this.actions.performContextAction();
  }

  performPrimaryAction(useMouse = true, isBotAction = false) {
    this.actions.performPrimaryAction(useMouse, isBotAction);
  }

  getTargetCoords(useMouse) {
    const pg = this.getGridPos();
    if (useMouse && this.hoveredTile) {
      const wp = this.sceneWorld.gridToWorld(this.hoveredTile.gx, this.hoveredTile.gz);
      if (Math.hypot(wp.x - this.wx, wp.z - this.wz) <= 2.5) {
        return this.hoveredTile;
      }
    }
    const [fx, fz] = this._getFrontOffset();
    const tx = pg.gx + Math.sign(fx);
    const tz = pg.gz + Math.sign(fz);
    if (this.world.inBounds(tx, tz)) return { gx: tx, gz: tz };
    return pg;
  }

  update(dt, elapsed, camera, modalsOpen) {
    if (this.gamepadActionCooldown > 0) this.gamepadActionCooldown -= dt;
    this.bot.tickCooldown(dt);

    if (modalsOpen) {
      this.animTime += dt;
      this.sceneWorld.updatePlayerVisual(this.wx, this.wz, this.dir, 'idle', this.animTime);
      if (this.onlineMode) {
        this._updateRemotePlayer2(dt);
      } else {
        this.sceneWorld.updatePlayer2Visual(false);
      }
      return;
    }

    // Gamepad 0: Left stick moves cursor, A/B triggers MB1 click at cursor
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && pads[0];
    if (pad) {
      const lx = Math.abs(pad.axes[0]) > 0.16 ? pad.axes[0] : 0;
      const ly = Math.abs(pad.axes[1]) > 0.16 ? pad.axes[1] : 0;
      if (lx || ly) {
        this.mouseNdc.x = THREE.MathUtils.clamp(this.mouseNdc.x + lx * dt * 1.45, -1, 1);
        this.mouseNdc.y = THREE.MathUtils.clamp(this.mouseNdc.y - ly * dt * 1.45, -1, 1);
        this.gamepadCursorActive = true;
      }
      if (this.gamepadCursorEl && this.gamepadCursorActive) {
        this.gamepadCursorEl.classList.remove('hidden');
        this.gamepadCursorEl.style.left = `${((this.mouseNdc.x + 1) * 0.5) * window.innerWidth}px`;
        this.gamepadCursorEl.style.top = `${((1 - this.mouseNdc.y) * 0.5) * window.innerHeight}px`;
      }
      if ((pad.buttons[0]?.pressed || pad.buttons[1]?.pressed) && this.gamepadActionCooldown <= 0) {
        this.gamepadActionCooldown = 0.25;
        this.triggerMB1AtCursor(camera);
      }
    }

    // Handle Cozy Cabin Interior separately
    if (this.inInterior) {
      if (this.options.botMode) {
        if (!this.bot.updateInterior()) {
          this.bot.status = 'Paused (inside cabin)';
        }
      }
      this._updateInterior(dt);
      this.sceneWorld.updatePlayer2Visual(false);
      return;
    }

    this._updateHover(camera);

    if (this.lastClickedTile) {
      const ft = this.world.getTile(this.lastClickedTile.gx, this.lastClickedTile.gz);
      const hasObject = ft && (
        ft.tree || ft.rock || ft.crop || ft.prop || ft.decor ||
        ft.isPond || ft.isCabin || ft.isShippingBin
      );
      if (!ft || (!hasObject && !this.actions.isTileActionable(ft))) {
        this.lastClickedTile = null;
        this.sceneWorld.setFocusTile(0, 0, false);
      }
    }

    // Update Co-op Player 2 (Remote PeerJS peer OR local splitscreen)
    if (this.onlineMode) {
      this._updateRemotePlayer2(dt);
    } else if (this.options.coopMode) {
      this._updatePlayer2(dt, pads && pads[1]);
    } else {
      this.sceneWorld.updatePlayer2Visual(false);
    }

    if (this.options.botMode || this.bot.goHomeRequested) {
      this.bot.tickSleepStuck(dt);
    }

    if (this.actionLock > 0) {
      this.actionLock = Math.max(0, this.actionLock - dt);
      this.animTime += dt;
      this.sceneWorld.updatePlayerVisual(this.wx, this.wz, this.dir, this.animName, this.animTime);
      return;
    }

    // Automated Bot Mode (stays ON until explicitly turned off) or manual Go Home
    if (this.options.botMode && this.bot.actionCooldown <= 0) {
      this.bot.update();
    } else if (this.bot.goHomeRequested && this.bot.actionCooldown <= 0) {
      this.bot.updateGoHome();
    }

    const useArrowsForP1 = !this.options.coopMode || this.onlineMode;
    let screenX = 0;
    let screenY = 0;
    if (this.keys.has('KeyA') || (useArrowsForP1 && this.keys.has('ArrowLeft'))) screenX -= 1;
    if (this.keys.has('KeyD') || (useArrowsForP1 && this.keys.has('ArrowRight'))) screenX += 1;
    if (this.keys.has('KeyW') || (useArrowsForP1 && this.keys.has('ArrowUp'))) screenY -= 1;
    if (this.keys.has('KeyS') || (useArrowsForP1 && this.keys.has('ArrowDown'))) screenY += 1;

    const shiftHeld =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      Boolean(pad && pad.buttons[2]?.pressed);
    const running = Boolean(this.options.runToggle) || this.mobileRun || shiftHeld;

    let moveX = screenX + screenY;
    let moveZ = -screenX + screenY;
    let len = Math.hypot(moveX, moveZ);

    if (len > 0.01) {
      this.path = [];
      this.moveTarget = null;
      this.bot.clearReturnPos();
      this.bot.goHomeRequested = false;
      this.sceneWorld.setWalkMarker(0, 0, false);
    } else if (this.path.length > 0) {
      const nextNode = this.path[0];
      const wp = this.sceneWorld.gridToWorld(nextNode.gx, nextNode.gz);
      const dx = wp.x - this.wx;
      const dz = wp.z - this.wz;
      const dist = Math.hypot(dx, dz);

      if (dist <= 0.16) {
        this.path.shift();
        if (this.path.length === 0 && this.moveTarget?.interactOnArrive) {
          const t = this.moveTarget;
          this.moveTarget = null;
          this.sceneWorld.setWalkMarker(0, 0, false);
          this.hoveredTile = { gx: t.gx, gz: t.gz };
          if (t.isBotTask) {
            this.bot.executeArrival(t);
          } else {
            this.actions.performPrimaryAction(true, false);
          }
          return;
        }
      } else {
        moveX = dx;
        moveZ = dz;
        len = dist;
        screenX = dx - dz;
        screenY = dx + dz;
      }
    } else if (this.moveTarget) {
      const dx = this.moveTarget.wx - this.wx;
      const dz = this.moveTarget.wz - this.wz;
      const dist = Math.hypot(dx, dz);

      const arriveDist =
        this.systems.getSelectedItem()?.type === 'seed' || this.moveTarget.requireCenter
          ? 0.28
          : 1.55;
      if (this.moveTarget.interactOnArrive && dist <= arriveDist) {
        const t = this.moveTarget;
        this.moveTarget = null;
        this.sceneWorld.setWalkMarker(0, 0, false);
        this.hoveredTile = { gx: t.gx, gz: t.gz };
        if (t.isBotTask) {
          this.bot.executeArrival(t);
        } else {
          this.actions.performPrimaryAction(true, false);
        }
        return;
      }

      if (dist <= 0.14) {
        this.moveTarget = null;
        this.sceneWorld.setWalkMarker(0, 0, false);
      } else {
        moveX = dx;
        moveZ = dz;
        len = dist;
        screenX = dx - dz;
        screenY = dx + dz;
      }
    }

    if (len > 0.01) {
      moveX /= len;
      moveZ /= len;

      const speed = (running ? 5.2 : 3.4) * dt;
      const nextX = this.wx + moveX * speed;
      const nextZ = this.wz + moveZ * speed;

      const prevX = this.wx;
      const prevZ = this.wz;
      if (this._canStandAt(nextX, this.wz)) this.wx = nextX;
      if (this._canStandAt(this.wx, nextZ)) this.wz = nextZ;

      const stepDist = Math.hypot(this.wx - prevX, this.wz - prevZ);
      if (stepDist > 0.0001 && this.systems.sessionStats) {
        this.systems.sessionStats.distanceTravelled += stepDist;
        this.systems.sessionStats.travelTimeSeconds += dt;
      }

      if (this.moveTarget || this.path.length > 0) {
        if (stepDist < 0.002) {
          if (this.moveTarget) {
            this.moveTarget.stuckTimer = (this.moveTarget.stuckTimer || 0) + dt;
            if (this.moveTarget.stuckTimer > 0.35) {
              if (this.options.botMode && this.moveTarget.gx !== undefined && !this.moveTarget.isBotSleep) {
                if (this.moveTarget.isBotCollect && this.moveTarget.dropUid !== undefined) {
                  this.bot.onDropPickupFailed(this.moveTarget.dropUid, this.moveTarget.gx, this.moveTarget.gz);
                } else {
                  this.bot.skipTile(this.moveTarget.gx, this.moveTarget.gz, 10000);
                }
              }
              this.path = [];
              this.moveTarget = null;
              this.sceneWorld.setWalkMarker(0, 0, false);
            }
          }
        } else if (this.moveTarget) {
          this.moveTarget.stuckTimer = 0;
        }
      }

      if (Math.abs(screenX) >= Math.abs(screenY)) {
        this.dir = screenX > 0 ? 3 : 1;
      } else {
        this.dir = screenY > 0 ? 0 : 2;
      }

      this.animName = this.carryingStone ? 'carry' : running ? 'run' : 'walk';

      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = running ? 0.24 : 0.36;
        this.audio.play('step');
      }

      if (running) {
        this.systems.consumeEnergy(dt * 0.65);
      }
    } else {
      this.animName = this.carryingStone ? 'carry' : 'idle';
    }

    this.animTime += dt;
    this.sceneWorld.updatePlayerVisual(this.wx, this.wz, this.dir, this.animName, this.animTime);

    this.collectNearbyDrops();
    this._updateContextPrompt();
  }

  _updateRemotePlayer2(dt) {
    if (!this.remoteP2.active) {
      this.sceneWorld.updatePlayer2Visual(false);
      return;
    }

    const alpha = 1 - Math.exp(-12 * dt);
    this.p2.wx = THREE.MathUtils.lerp(this.p2.wx, this.remoteP2.wx, alpha);
    this.p2.wz = THREE.MathUtils.lerp(this.p2.wz, this.remoteP2.wz, alpha);
    this.p2.dir = this.remoteP2.dir;
    this.p2.animName = this.remoteP2.animName;
    this.p2.animTime += dt;

    const visible = !this.inInterior && !this.remoteP2.inInterior;
    this.sceneWorld.updatePlayer2Visual(
      visible,
      this.p2.wx,
      this.p2.wz,
      this.p2.dir,
      this.p2.animName,
      this.p2.animTime
    );
  }

  _updateInterior(dt) {
    let sx = 0;
    let sy = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) sx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) sx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) sy -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) sy += 1;

    let mx = sx + sy;
    let mz = -sx + sy;
    let len = Math.hypot(mx, mz);

    if (len > 0.01) {
      this.interiorTarget = null;
      this.sceneWorld.setWalkMarker(0, 0, false);
    } else if (this.interiorTarget) {
      const dx = this.interiorTarget.wx - this.wx;
      const dz = this.interiorTarget.wz - this.wz;
      const dist = Math.hypot(dx, dz);

      if (dist <= 0.16) {
        const arriveAction = this.interiorTarget.onArrive;
        this.interiorTarget = null;
        this.sceneWorld.setWalkMarker(0, 0, false);
        if (arriveAction === 'bed') {
          this.interactBed();
          return;
        }
        if (arriveAction === 'desk') {
          this.ui.openShop('buy');
          return;
        }
        if (arriveAction === 'bot_bed') {
          this.bot.onArriveBed();
          return;
        }
        if (arriveAction === 'bot_exit') {
          this.bot.onArriveExit();
          return;
        }
      } else {
        mx = dx;
        mz = dz;
        len = dist;
        sx = dx - dz;
        sy = dx + dz;
      }
    }

    if (len > 0.01) {
      mx /= len;
      mz /= len;
      const spd = 3.2 * dt;
      const prevX = this.wx;
      const prevZ = this.wz;
      const nx = this.wx + mx * spd;
      const nz = this.wz + mz * spd;

      if (this._canStandInterior(nx, this.wz)) this.wx = nx;
      if (this._canStandInterior(this.wx, nz)) this.wz = nz;

      const stepDist = Math.hypot(this.wx - prevX, this.wz - prevZ);
      if (stepDist > 0.0001 && this.systems.sessionStats) {
        this.systems.sessionStats.distanceTravelled += stepDist;
        this.systems.sessionStats.travelTimeSeconds += dt;
      }

      if (this.interiorTarget) {
        if (stepDist < 0.002) {
          this.interiorTarget.stuckTimer += dt;
          if (this.interiorTarget.stuckTimer > 0.25) {
            this.interiorTarget = null;
            this.sceneWorld.setWalkMarker(0, 0, false);
          }
        } else {
          this.interiorTarget.stuckTimer = 0;
        }
      }

      if (Math.abs(sx) >= Math.abs(sy)) this.dir = sx > 0 ? 3 : 1;
      else this.dir = sy > 0 ? 0 : 2;
      this.animName = 'walk';
    } else {
      this.animName = 'idle';
    }

    this.animTime += dt;
    this.sceneWorld.updatePlayerVisual(this.wx, this.wz, this.dir, this.animName, this.animTime);

    const nearBed = Math.hypot(this.wx + 2.2, this.wz + 0.9) < 1.55;
    const nearDesk = Math.hypot(this.wx - 2.3, this.wz + 1.0) < 1.45;
    const nearDoor = Math.hypot(this.wx, this.wz - 2.2) < 1.05;

    if (nearBed) this.ui.setContextPrompt('[E] or Click Bed: Save & Sleep');
    else if (nearDesk) this.ui.setContextPrompt('[E] or Click Desk: Merchant Ledger (Shop & Upgrades)');
    else if (nearDoor) this.ui.setContextPrompt('[E] or Click Mat/Outside: Exit Cabin');
    else this.ui.setContextPrompt('Inside Cozy Cabin — Click floor to move • Click outside to exit');
  }

  _updatePlayer2(dt, pad2) {
    this.p2Bot.tickCooldown(dt);
    if (this.p2Bot.goHomeRequested || this.p2Options.botMode) {
      this.p2Bot.tickSleepStuck(dt);
    }

    if (this.p2.actionLock > 0) {
      this.p2.actionLock = Math.max(0, this.p2.actionLock - dt);
      this.p2.animTime += dt;
      this.sceneWorld.updatePlayer2Visual(true, this.p2.wx, this.p2.wz, this.p2.dir, this.p2.animName, this.p2.animTime);
      return;
    }

    if (this.p2Options.botMode && this.p2Bot.actionCooldown <= 0) {
      this.p2Bot.update();
    } else if (this.p2Bot.goHomeRequested && this.p2Bot.actionCooldown <= 0) {
      this.p2Bot.updateGoHome();
    }

    let sx = 0;
    let sy = 0;
    if (this.keys.has('ArrowLeft')) sx -= 1;
    if (this.keys.has('ArrowRight')) sx += 1;
    if (this.keys.has('ArrowUp')) sy -= 1;
    if (this.keys.has('ArrowDown')) sy += 1;
    if (pad2) {
      if (Math.abs(pad2.axes[0]) > 0.2) sx += pad2.axes[0];
      if (Math.abs(pad2.axes[1]) > 0.2) sy += pad2.axes[1];
    }

    let mx = sx + sy;
    let mz = -sx + sy;
    let len = Math.hypot(mx, mz);

    if (len > 0.01) {
      this.p2.path = [];
      this.p2.moveTarget = null;
      this.p2Bot.clearReturnPos();
      this.p2Bot.goHomeRequested = false;
    } else if (this.p2.path.length > 0) {
      const nextNode = this.p2.path[0];
      const wp = this.sceneWorld.gridToWorld(nextNode.gx, nextNode.gz);
      const dx = wp.x - this.p2.wx;
      const dz = wp.z - this.p2.wz;
      const dist = Math.hypot(dx, dz);
      if (dist <= 0.16) {
        this.p2.path.shift();
        if (this.p2.path.length === 0 && this.p2.moveTarget?.interactOnArrive) {
          const t = this.p2.moveTarget;
          this.p2.moveTarget = null;
          this.p2.hoveredTile = { gx: t.gx, gz: t.gz };
          this.p2Bot.executeArrival(t);
          this.sceneWorld.updatePlayer2Visual(true, this.p2.wx, this.p2.wz, this.p2.dir, this.p2.animName, this.p2.animTime);
          return;
        }
      } else {
        mx = dx;
        mz = dz;
        len = dist;
        sx = dx - dz;
        sy = dx + dz;
      }
    } else if (this.p2.moveTarget) {
      const dx = this.p2.moveTarget.wx - this.p2.wx;
      const dz = this.p2.moveTarget.wz - this.p2.wz;
      const dist = Math.hypot(dx, dz);
      const arriveDist = this.p2.moveTarget.requireCenter ? 0.28 : 1.55;
      if (this.p2.moveTarget.interactOnArrive && dist <= arriveDist) {
        const t = this.p2.moveTarget;
        this.p2.moveTarget = null;
        this.p2.hoveredTile = { gx: t.gx, gz: t.gz };
        this.p2Bot.executeArrival(t);
        this.sceneWorld.updatePlayer2Visual(true, this.p2.wx, this.p2.wz, this.p2.dir, this.p2.animName, this.p2.animTime);
        return;
      }
      if (dist <= 0.14) {
        this.p2.moveTarget = null;
      } else {
        mx = dx;
        mz = dz;
        len = dist;
        sx = dx - dz;
        sy = dx + dz;
      }
    }

    if (len > 0.01) {
      mx /= len;
      mz /= len;
      const spd = 3.5 * dt;
      const prevX = this.p2.wx;
      const prevZ = this.p2.wz;
      const nx = this.p2.wx + mx * spd;
      const nz = this.p2.wz + mz * spd;
      if (this._canStandAt(nx, this.p2.wz)) this.p2.wx = nx;
      if (this._canStandAt(this.p2.wx, nz)) this.p2.wz = nz;

      if (this.p2.moveTarget || this.p2.path.length > 0) {
        const moved = Math.hypot(this.p2.wx - prevX, this.p2.wz - prevZ);
        if (moved < 0.002 && this.p2.moveTarget) {
          this.p2.moveTarget.stuckTimer = (this.p2.moveTarget.stuckTimer || 0) + dt;
          if (this.p2.moveTarget.stuckTimer > 0.35) {
            if (!this.p2.moveTarget.isBotSleep && this.p2.moveTarget.gx !== undefined) {
              if (this.p2.moveTarget.isBotCollect && this.p2.moveTarget.dropUid !== undefined) {
                this.p2Bot.onDropPickupFailed(
                  this.p2.moveTarget.dropUid,
                  this.p2.moveTarget.gx,
                  this.p2.moveTarget.gz
                );
              } else {
                this.p2Bot.skipTile(this.p2.moveTarget.gx, this.p2.moveTarget.gz, 10000);
              }
            }
            this.p2.path = [];
            this.p2.moveTarget = null;
          }
        } else if (this.p2.moveTarget) {
          this.p2.moveTarget.stuckTimer = 0;
        }
      }

      if (Math.abs(sx) >= Math.abs(sy)) this.dir = sx > 0 ? 3 : 1;
      else this.p2.dir = sy > 0 ? 0 : 2;
      this.p2.animName = 'walk';
    } else {
      this.p2.animName = 'idle';
    }

    this.p2.animTime += dt;
    this._collectDropsFor(this.p2.wx, this.p2.wz, 0.85);
    this.sceneWorld.updatePlayer2Visual(true, this.p2.wx, this.p2.wz, this.p2.dir, this.p2.animName, this.p2.animTime);
  }

  _canStandAt(wx, wz) {
    const r = 0.26;
    const checks = [
      [wx - r, wz - r],
      [wx + r, wz - r],
      [wx - r, wz + r],
      [wx + r, wz + r],
    ];
    for (const [cx, cz] of checks) {
      const g = this.sceneWorld.worldToGrid(cx, cz);
      if (g.gx < 0 || g.gz < 0 || g.gx >= this.world.size || g.gz >= this.world.size) return false;
      if (!this.world.isWalkable(g.gx, g.gz)) return false;
    }
    return true;
  }

  collectNearbyDrops(radius = 0.85) {
    this._collectDropsFor(this.wx, this.wz, radius);
  }

  _collectDropsFor(wx, wz, radius = 0.85) {
    let changed = false;
    for (let i = this.world.droppedItems.length - 1; i >= 0; i--) {
      const drop = this.world.droppedItems[i];
      const wp = this.sceneWorld.gridToWorld(drop.gx, drop.gz);
      const dist = Math.hypot(wp.x - wx, wp.z - wz);
      if (dist < radius) {
        const added = this.systems.addItem(drop.itemId, drop.qty);
        if (added > 0) {
          if (
            this.systems.sessionStats &&
            (drop.itemId === 'wood' || drop.itemId === 'hardwood')
          ) {
            this.systems.sessionStats.collectedTrees += added;
          }
          this.audio.play('pickup');
          const name = ITEMS[drop.itemId]?.name || drop.itemId;
          this.ui.toast(`+${added} ${name}`, 'good');
          if (added >= drop.qty) {
            this.world.droppedItems.splice(i, 1);
          } else {
            drop.qty -= added;
          }
          changed = true;
        }
      }
    }
    if (changed) {
      this.sceneWorld.syncDrops();
      this.ui.refreshQuickbar();
      this.emitDropsSync();
    }
  }

  _updateHover(camera) {
    if (!this.sceneWorld.groundGroup) return;
    const equipped = this.systems.getSelectedItem();
    if (equipped?.type === 'seed') {
      const pg = this.getGridPos();
      this.hoveredTile = pg;
      const patch = this.actions.getSeedPatchCoords(pg.gx, pg.gz, false).map(([tx, tz]) => {
        const t = this.world.getTile(tx, tz);
        return [tx, tz, this.actions.isSeedTilePlantable(t) ? 0xffe46b : 0x6b7075];
      });
      this.sceneWorld.setHoverTiles(patch, 0xffe46b);
      return;
    }

    this.raycaster.setFromCamera(this.mouseNdc, camera);
    const hits = this.raycaster.intersectObject(this.sceneWorld.groundGroup, true);
    if (hits.length === 0) {
      this.hoveredTile = null;
      this.sceneWorld.setHoverTiles([]);
      return;
    }

    const pt = hits[0].point;
    const g = this.sceneWorld.worldToGrid(pt.x, pt.z);
    if (!this.world.inBounds(g.gx, g.gz)) {
      this.hoveredTile = null;
      this.sceneWorld.setHoverTiles([]);
      return;
    }

    this.hoveredTile = g;
    const dist = Math.hypot(pt.x - this.wx, pt.z - this.wz);
    const inReach = dist <= 2.35;

    const coords = [[g.gx, g.gz]];

    if (inReach && equipped) {
      if (equipped.id === 'watering_can') {
        const patch = this.actions.getWaterPatchCoords(g.gx, g.gz, false).map(([tx, tz]) => {
          const t = this.world.getTile(tx, tz);
          return [tx, tz, this.actions.isTileWaterable(t) ? 0x5cc4ff : 0x6b7075];
        });
        this.sceneWorld.setHoverTiles(patch, 0x5cc4ff);
        return;
      }
      if (equipped.id === 'hoe') {
        const tier = this.systems.toolTiers[equipped.id] || 1;
        const aoe = TOOL_TIERS[tier].aoe;
        coords.length = 0;
        for (const [ox, oz] of aoe) {
          const tx = g.gx + ox;
          const tz = g.gz + oz;
          if (this.world.inBounds(tx, tz)) coords.push([tx, tz]);
        }
      }
    }

    this.sceneWorld.setHoverTiles(coords, inReach ? 0xffe46b : 0x7bffa8);
  }

  _updateContextPrompt() {
    const pg = this.getGridPos();
    const target = this.getTargetCoords(true);
    const tile = this.world.getTile(target.gx, target.gz);
    let msg = '';

    if (this.carryingStone) {
      if (tile && tile.isPond) msg = 'Click or [E]: Throw stone into the Bottomless Pond';
      else msg = '[E]: Put carried stone in bag';
    } else if (this.world.isNearCabin(pg.gx, pg.gz)) {
      msg = '[E] or Click: Enter Cozy Cabin';
    } else if (this.world.isNearBin(pg.gx, pg.gz)) {
      msg = '[E]: Open Forest Merchant & Upgrades';
    } else if (tile?.crop) {
      const def = CROPS[tile.crop.cropId];
      const season = this.systems.getCurrentSeason();
      const inSeason = def.seasons.includes(season.id) && season.id !== 'winter';
      const extra = tile.crop.outOfSeasonExtra || (inSeason ? 0 : 1);
      const requiredDays = def.growthDays + extra;
      const prog = Math.min(requiredDays, Math.round((tile.crop.progressDays || 0) * 10) / 10);
      const planted = tile.crop.daysPlanted || 0;
      const watered = tile.crop.wateredDays || 0;

      if (tile.crop.stage >= 4 || tile.crop.fullyGrown) {
        msg = `Click or [E]: Harvest ${def.name} (Fully Grown • Planted ${planted}d • Watered ${watered}d)`;
      } else {
        const seasonNote = !inSeason ? ' [Out of Season +1d]' : '';
        const waterNote = tile.crop.wateredToday ? '💧 Watered' : 'Needs Water';
        msg = `${def.name}${seasonNote} • ${waterNote} • ${prog}/${requiredDays}d (Planted ${planted}d, Watered ${watered}d)`;
      }
    } else if (tile?.rock?.type === 'small') {
      msg = '[E]: Pick up & carry stone | Click (Pickaxe): Mine';
    } else if (tile?.isPond) {
      const sel = this.systems.getSelectedItem();
      if (sel?.id === 'watering_can') msg = 'Click: Refill Watering Can at Pond';
      else if (sel?.id === 'stone') msg = '[E] or Click: Toss stone into the Bottomless Pond';
      else msg = 'Mysterious Bottomless Pond';
    }

    this.ui.setContextPrompt(msg);
  }
}
