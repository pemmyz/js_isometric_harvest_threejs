import * as THREE from 'three';
import {
  CROPS,
  DEFAULT_BOT_SETTINGS,
  ITEMS,
  ROCK_TYPES,
  TILE_STATE,
  TOOL_TIERS,
  TREE_TYPES,
  WORLD_SIZE,
} from './Config.js';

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

    // Bot Mode (configurable & stays active until explicitly turned off)
    this.botSettings = { ...DEFAULT_BOT_SETTINGS };
    this.botOrigin = null;
    this.botActionCooldown = 0;
    this.botStatus = 'Off';
    this.botSkipTiles = new Map();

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
    };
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
      this._emitTileUpdate(tile);
      this._emitDropsSync();
    };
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

  _emitTileUpdate(tile) {
    if (!this.onlineMode || !this.onLocalWorldEvent || !tile) return;
    this.onLocalWorldEvent({
      kind: 'tile_update',
      tile: this.world.exportTile(tile),
    });
  }

  _emitDropsSync() {
    if (!this.onlineMode || !this.onLocalWorldEvent) return;
    this.onLocalWorldEvent({
      kind: 'drops_sync',
      droppedItems: this.world.droppedItems.map((d) => ({ ...d })),
    });
  }

  setOptions(options) {
    const prevBot = this.options.botMode;
    this.options = { ...options };
    this.systems.options = this.options;

    if (this.options.botMode && !prevBot) {
      this.recenterBotOrigin(false);
      this.botStatus = 'Starting...';
      this.ui.toast('Bot Mode ON — runs until you turn it off.', 'good');
    } else if (!this.options.botMode && prevBot) {
      this.botOrigin = null;
      this.botSkipTiles.clear();
      this.path = [];
      this.moveTarget = null;
      this.botStatus = 'Off';
      this.sceneWorld.setWalkMarker(0, 0, false);
      this.ui.toast('Bot Mode OFF.');
    }
  }

  setBotSettings(settings) {
    this.botSettings = { ...DEFAULT_BOT_SETTINGS, ...settings };
    this.botSkipTiles.clear();
    if (this.options.botMode && !this.botOrigin) {
      this.recenterBotOrigin(false);
    }
  }

  recenterBotOrigin(showToast = true) {
    const pg = this.getGridPos();
    const size = this.botSettings.gridSize > 0 ? this.botSettings.gridSize : 6;
    const half = Math.floor(size / 2);
    this.botOrigin = {
      gx: Math.max(0, Math.min(WORLD_SIZE - size, pg.gx - half)),
      gz: Math.max(0, Math.min(WORLD_SIZE - size, pg.gz - half)),
    };
    this.botSkipTiles.clear();
    this.path = [];
    this.moveTarget = null;
    if (showToast) {
      const label = this.botSettings.gridSize > 0 ? `${size}×${size}` : 'Full Map';
      this.ui.toast(`Bot area centered here (${label}).`, 'good');
    }
  }

  enterInterior() {
    this.outdoorReturn = { wx: this.wx, wz: this.wz };
    this.inInterior = true;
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

  _interactBed() {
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
        this._interactBed();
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
      this.performContextAction();
      return;
    }
    this.handleTapOrClick(this.mouseNdc.x, this.mouseNdc.y, camera);
  }

  triggerWorldButtonClick(camera) {
    if (this.inInterior) {
      this.performContextAction();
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
      const hereHasPlantable = this._getSeedPatchCoords(pg.gx, pg.gz, false).some(([tx, tz]) =>
        this._isSeedTilePlantable(this.world.getTile(tx, tz))
      );
      if (hereHasPlantable) {
        this.lastClickedTile = null;
        this.sceneWorld.setFocusTile(0, 0, false);
        this._plantSeed(sel, this.world.getTile(pg.gx, pg.gz), false);
        return;
      }

      const center = this._findBestSeedPatchCenter();
      if (!center) {
        this.performPrimaryAction(false, false);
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
      if (this._isTileActionable(lastTile)) {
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
        this.performPrimaryAction(false, false);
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
    const front = this._getTargetCoords(false);
    const frontTile = this.world.getTile(front.gx, front.gz);
    if (this._isTileActionable(frontTile)) {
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
        if (!this._isTileActionable(tile)) continue;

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
    this.carryingStone = false;
    this.path = [];
    this.moveTarget = null;
    this.botSkipTiles.clear();
    if (this.options.botMode) this.botOrigin = null;
    this.lastClickedTile = null;
    this.sceneWorld.setFocusTile(0, 0, false);
    this.actionLock = 0;
    this.animName = 'idle';
    this.sceneWorld.setWalkMarker(0, 0, false);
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

  _faceTarget(gx, gz) {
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
    if (this.actionLock > 0 || !this.sceneWorld.groundMesh) return;
    this.mouseNdc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.mouseNdc, camera);
    const hits = this.raycaster.intersectObject(this.sceneWorld.groundMesh);
    if (hits.length === 0) return;

    const pt = hits[0].point;
    const g = this.sceneWorld.worldToGrid(pt.x, pt.z);
    if (!this.world.inBounds(g.gx, g.gz)) return;

    this.hoveredTile = g;
    const tile = this.world.getTile(g.gx, g.gz);
    const dist = Math.hypot(pt.x - this.wx, pt.z - this.wz);
    const sel = this.systems.getSelectedItem();
    const actionable = sel?.type === 'seed'
      ? this._getSeedPatchCoords(g.gx, g.gz, false).some(([tx, tz]) =>
          this._isSeedTilePlantable(this.world.getTile(tx, tz))
        )
      : this._isTileActionable(tile);

    // Retain focus on the last item/tile directly clicked on the canvas
    if (!isButtonPress && actionable) {
      this.lastClickedTile = { gx: g.gx, gz: g.gz };
      this.sceneWorld.setFocusTile(g.gx, g.gz, true);
    }

    // Within reach and actionable -> execute immediately
    if (dist <= 2.25 && actionable) {
      this.path = [];
      this.moveTarget = null;
      this.sceneWorld.setWalkMarker(0, 0, false);
      this.performPrimaryAction(true, false);
      return;
    }

    // Run A* pathfinding
    const pg = this.getGridPos();
    const path = this.world.findPathAStar(pg.gx, pg.gz, g.gx, g.gz, actionable);

    if (path && path.length > 0) {
      this.path = path;
      this.moveTarget = {
        wx: pt.x,
        wz: pt.z,
        gx: g.gx,
        gz: g.gz,
        interactOnArrive: actionable,
        stuckTimer: 0,
      };
      this.sceneWorld.setWalkMarker(pt.x, pt.z, true);
    } else if (path && path.length === 0 && actionable) {
      this.path = [];
      this.moveTarget = null;
      this.performPrimaryAction(true, false);
    } else {
      // Unreachable by A* -> warn, but still attempt to walk in that direction
      this.path = [];
      this.ui.toast('Cannot be routed', 'warn');
      this.moveTarget = {
        wx: pt.x,
        wz: pt.z,
        gx: g.gx,
        gz: g.gz,
        interactOnArrive: actionable,
        stuckTimer: 0,
      };
      this.sceneWorld.setWalkMarker(pt.x, pt.z, true);
    }
  }

  _isTileActionable(tile) {
    if (!tile) return false;
    if (this.carryingStone) return tile.isPond;
    if (tile.crop && tile.crop.stage >= 4) return true;
    if (tile.isCabin || tile.isShippingBin) return true;

    const sel = this.systems.getSelectedItem();
    if (!sel) return false;
    if (sel.id === 'stone' && tile.isPond) return true;
    if (sel.id === 'watering_can') {
      return tile.isPond || this._isTileWaterable(tile);
    }
    if (sel.id === 'axe') return !!(tile.tree || tile.prop || tile.decor);
    if (sel.id === 'pickaxe') return !!tile.rock;
    if (sel.id === 'hoe') {
      return (
        !tile.isPond &&
        !tile.isCabin &&
        !tile.isShippingBin &&
        !tile.tree &&
        !tile.rock &&
        !tile.crop &&
        !tile.decor &&
        (tile.state === TILE_STATE.UNTOUCHED ||
          tile.state === TILE_STATE.CLEARED ||
          tile.state === TILE_STATE.HARVESTED)
      );
    }
    if (sel.type === 'seed') {
      return this._isSeedTilePlantable(tile);
    }
    if (sel.type === 'sapling' || sel.type === 'decor') {
      return (
        !tile.isPond &&
        !tile.isCabin &&
        !tile.isShippingBin &&
        !tile.tree &&
        !tile.rock &&
        !tile.crop &&
        !tile.decor
      );
    }
    return false;
  }

  _isSeedTilePlantable(tile) {
    return !!(
      tile &&
      !tile.crop &&
      (tile.state === TILE_STATE.HOED ||
        tile.state === TILE_STATE.HARVESTED ||
        tile.state === TILE_STATE.WATERED)
    );
  }

  _isTileWaterable(tile) {
    if (!tile || tile.isPond || tile.isCabin || tile.isShippingBin) return false;
    if (tile.crop && (tile.crop.fullyGrown || tile.crop.stage >= 4)) return false;
    return (
      tile.state === TILE_STATE.HOED ||
      tile.state === TILE_STATE.HARVESTED ||
      tile.state === TILE_STATE.PLANTED ||
      tile.state === TILE_STATE.GROWING ||
      Boolean(tile.crop && !tile.crop.wateredToday && tile.state !== TILE_STATE.WATERED)
    );
  }

  _getPlantGridSize(isBotAction = false) {
    if (isBotAction) {
      const s = Number(this.botSettings?.plantGridSize);
      return s === 1 || s === 3 || s === 6 ? s : 3;
    }
    return 3;
  }

  _getWaterGridSize(isBotAction = false) {
    if (isBotAction) {
      const s = Number(this.botSettings?.waterGridSize);
      return s === 1 || s === 3 || s === 6 ? s : 3;
    }
    return 3;
  }

  _getPatchCoords(centerGx, centerGz, size, predicate) {
    let candidates;
    if (size <= 1) {
      candidates = [[0, 0, 0, 0]];
    } else if (size % 2 === 1) {
      const half = Math.floor(size / 2);
      candidates = [[-half, half, -half, half]];
    } else {
      const a = size / 2 - 1;
      const b = size / 2;
      candidates = [
        [-a, b, -a, b],
        [-b, a, -a, b],
        [-a, b, -b, a],
        [-b, a, -b, a],
      ];
    }

    let bestCoords = null;
    let bestCount = -1;

    for (const [minX, maxX, minZ, maxZ] of candidates) {
      const coords = [];
      let count = 0;
      for (let dz = minZ; dz <= maxZ; dz++) {
        for (let dx = minX; dx <= maxX; dx++) {
          const tx = centerGx + dx;
          const tz = centerGz + dz;
          if (!this.world.inBounds(tx, tz)) continue;
          coords.push([tx, tz]);
          if (predicate && predicate(this.world.getTile(tx, tz))) count++;
        }
      }
      if (count > bestCount) {
        bestCount = count;
        bestCoords = coords;
      }
    }

    return bestCoords || [];
  }

  _getSeedPatchCoords(centerGx, centerGz, isBotAction = false) {
    const size = this._getPlantGridSize(isBotAction);
    return this._getPatchCoords(centerGx, centerGz, size, (t) => this._isSeedTilePlantable(t));
  }

  _getWaterPatchCoords(centerGx, centerGz, isBotAction = false) {
    const size = this._getWaterGridSize(isBotAction);
    return this._getPatchCoords(centerGx, centerGz, size, (t) => this._isTileWaterable(t));
  }

  _findBestSeedPatchCenter() {
    const pg = this.getGridPos();
    const hasPlantable = (gx, gz) =>
      this._getSeedPatchCoords(gx, gz, false).some(([tx, tz]) =>
        this._isSeedTilePlantable(this.world.getTile(tx, tz))
      );

    // If the player is already in/near a plantable patch, drop centered on the player
    if (hasPlantable(pg.gx, pg.gz)) return pg;

    // Otherwise walk to the tile whose patch has the most plantable tiles
    let best = null;
    let bestCount = 0;
    let bestDist = Infinity;
    const radius = 5;

    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const tx = pg.gx + dx;
        const tz = pg.gz + dz;
        if (!this.world.inBounds(tx, tz)) continue;
        let count = 0;
        for (const [cx, cz] of this._getSeedPatchCoords(tx, tz, false)) {
          if (this._isSeedTilePlantable(this.world.getTile(cx, cz))) count++;
        }
        if (count === 0) continue;
        const d = Math.hypot(dx, dz);
        if (count > bestCount || (count === bestCount && d < bestDist)) {
          bestCount = count;
          bestDist = d;
          best = { gx: tx, gz: tz };
        }
      }
    }
    return best;
  }

  _executeBotArrival(t) {
    if (t.botAction === 'harvest') {
      this._harvestTile(this.world.getTile(t.gx, t.gz));
    } else if (
      ITEMS[t.botTool]?.type === 'seed' &&
      this.systems.getItemCount(t.botTool) <= 0 &&
      this.options?.devUnlimitedSeeds
    ) {
      this._plantSeed(ITEMS[t.botTool], this.world.getTile(t.gx, t.gz), true);
    } else {
      this.performPrimaryAction(true, true);
    }
    this.botActionCooldown = 0.08;
  }

  update(dt, elapsed, camera, modalsOpen) {
    if (this.gamepadActionCooldown > 0) this.gamepadActionCooldown -= dt;
    if (this.botActionCooldown > 0) this.botActionCooldown -= dt;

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
      if (this.options.botMode) this.botStatus = 'Paused (inside cabin)';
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
      if (!ft || (!hasObject && !this._isTileActionable(ft))) {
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

    if (this.actionLock > 0) {
      this.actionLock = Math.max(0, this.actionLock - dt);
      this.animTime += dt;
      this.sceneWorld.updatePlayerVisual(this.wx, this.wz, this.dir, this.animName, this.animTime);
      return;
    }

    // Automated Bot Mode (stays ON until explicitly turned off)
    if (this.options.botMode && this.botActionCooldown <= 0) {
      if (!this.botOrigin) this.recenterBotOrigin(false);
      this._updateBotMode();
    }

    const useArrowsForP1 = !this.options.coopMode || this.onlineMode;
    let screenX = 0;
    let screenY = 0;
    if (this.keys.has('KeyA') || (useArrowsForP1 && this.keys.has('ArrowLeft'))) screenX -= 1;
    if (this.keys.has('KeyD') || (useArrowsForP1 && this.keys.has('ArrowRight'))) screenX += 1;
    if (this.keys.has('KeyW') || (useArrowsForP1 && this.keys.has('ArrowUp'))) screenY -= 1;
    if (this.keys.has('KeyS') || (useArrowsForP1 && this.keys.has('ArrowDown'))) screenY += 1;

    let running = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.mobileRun;
    if (pad && pad.buttons[2]?.pressed) running = true;

    let moveX = screenX + screenY;
    let moveZ = -screenX + screenY;
    let len = Math.hypot(moveX, moveZ);

    if (len > 0.01) {
      this.path = [];
      this.moveTarget = null;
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
            this._executeBotArrival(t);
          } else {
            this.performPrimaryAction(true, false);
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

      const arriveDist = this.systems.getSelectedItem()?.type === 'seed' ? 0.35 : 1.55;
      if (this.moveTarget.interactOnArrive && dist <= arriveDist) {
        const t = this.moveTarget;
        this.moveTarget = null;
        this.sceneWorld.setWalkMarker(0, 0, false);
        this.hoveredTile = { gx: t.gx, gz: t.gz };
        if (t.isBotTask) {
          this._executeBotArrival(t);
        } else {
          this.performPrimaryAction(true, false);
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

      if (this.moveTarget || this.path.length > 0) {
        const moved = Math.hypot(this.wx - prevX, this.wz - prevZ);
        if (moved < 0.002) {
          if (this.moveTarget) {
            this.moveTarget.stuckTimer = (this.moveTarget.stuckTimer || 0) + dt;
            if (this.moveTarget.stuckTimer > 0.35) {
              if (this.options.botMode && this.moveTarget.gx !== undefined) {
                this.botSkipTiles.set(
                  `${this.moveTarget.gx},${this.moveTarget.gz}`,
                  performance.now() + 10000
                );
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

    this._collectNearbyDrops();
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
          this._interactBed();
          return;
        }
        if (arriveAction === 'desk') {
          this.ui.openShop('buy');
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

      if (this.interiorTarget) {
        const moved = Math.hypot(this.wx - prevX, this.wz - prevZ);
        if (moved < 0.002) {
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
    const len = Math.hypot(mx, mz);
    if (len > 0.01) {
      mx /= len;
      mz /= len;
      const spd = 3.5 * dt;
      const nx = this.p2.wx + mx * spd;
      const nz = this.p2.wz + mz * spd;
      if (this._canStandAt(nx, this.p2.wz)) this.p2.wx = nx;
      if (this._canStandAt(this.p2.wx, nz)) this.p2.wz = nz;
      if (Math.abs(sx) >= Math.abs(sy)) this.p2.dir = sx > 0 ? 3 : 1;
      else this.p2.dir = sy > 0 ? 0 : 2;
      this.p2.animName = 'walk';
    } else {
      this.p2.animName = 'idle';
    }

    this.p2.animTime += dt;
    this.sceneWorld.updatePlayer2Visual(true, this.p2.wx, this.p2.wz, this.p2.dir, this.p2.animName, this.p2.animTime);
  }

  _selectTool(toolId) {
    const idx = this.systems.slots.findIndex((s) => s && s.itemId === toolId);
    if (idx >= 0) {
      this.systems.selectedQuickIdx = idx;
      if (idx < 10) this.ui.refreshQuickbar();
    }
  }

  _findInSeasonSeedId() {
    const seasonId = this.systems.getCurrentSeason().id;
    let fallbackSeed = null;

    for (const slot of this.systems.slots) {
      if (!slot) continue;
      const def = ITEMS[slot.itemId];
      if (def?.type !== 'seed') continue;
      const crop = CROPS[def.cropId];
      if (crop && crop.seasons.includes(seasonId) && seasonId !== 'winter') {
        return slot.itemId;
      }
      if (!fallbackSeed) fallbackSeed = slot.itemId;
    }

    if (fallbackSeed) return fallbackSeed;

    if (this.options?.devUnlimitedSeeds) {
      for (const crop of Object.values(CROPS)) {
        if (crop.seasons.includes(seasonId) && seasonId !== 'winter') {
          return `seed_${crop.id}`;
        }
      }
      return 'seed_turnip';
    }

    return null;
  }

  _findNearestPondTile(pg) {
    let best = null;
    let bestDist = Infinity;
    for (const tile of this.world.tiles) {
      if (!tile.isPond) continue;
      const d = Math.hypot(tile.gx - pg.gx, tile.gz - pg.gz);
      if (d < bestDist) {
        bestDist = d;
        best = tile;
      }
    }
    return best;
  }

  _evaluateBotTile(tile, seedId, now) {
    if (!tile || tile.isCabin || tile.isShippingBin || tile.isPond) return null;
    const skipUntil = this.botSkipTiles.get(`${tile.gx},${tile.gz}`);
    if (skipUntil && skipUntil > now) return null;
    if (skipUntil) this.botSkipTiles.delete(`${tile.gx},${tile.gz}`);

    const cfg = this.botSettings;

    if (cfg.autoHarvest && tile.crop && tile.crop.stage >= 4) {
      return { gx: tile.gx, gz: tile.gz, action: 'harvest', label: 'Harvesting crop' };
    }
    if (cfg.autoWater && this._isTileWaterable(tile)) {
      return { gx: tile.gx, gz: tile.gz, action: 'tool', tool: 'watering_can', label: 'Watering soil' };
    }
    if (cfg.autoPlant && seedId && !tile.crop &&
      (tile.state === TILE_STATE.HOED || tile.state === TILE_STATE.HARVESTED || tile.state === TILE_STATE.WATERED)
    ) {
      return { gx: tile.gx, gz: tile.gz, action: 'tool', tool: seedId, label: 'Planting seeds' };
    }
    if (cfg.chopTrees && tile.tree) {
      return { gx: tile.gx, gz: tile.gz, action: 'tool', tool: 'axe', label: 'Chopping tree' };
    }
    if (cfg.mineRocks && tile.rock) {
      const reqTier = ROCK_TYPES[tile.rock.type].minTier;
      if (this.systems.toolTiers.pickaxe >= reqTier || this.options.devFreeMoney) {
        return { gx: tile.gx, gz: tile.gz, action: 'tool', tool: 'pickaxe', label: 'Mining rock' };
      }
    }
    if (cfg.clearProps && tile.prop) {
      return { gx: tile.gx, gz: tile.gz, action: 'tool', tool: 'axe', label: 'Clearing brush' };
    }
    if (cfg.tillSoil && !tile.tree && !tile.rock && !tile.crop && !tile.decor &&
      (tile.state === TILE_STATE.UNTOUCHED || tile.state === TILE_STATE.CLEARED || tile.state === TILE_STATE.HARVESTED)
    ) {
      return { gx: tile.gx, gz: tile.gz, action: 'tool', tool: 'hoe', label: 'Tilling farmland' };
    }

    return null;
  }

  _scanBotArea(minX, minZ, maxX, maxZ, pg, seedId, now) {
    let bestTask = null;
    let bestDist = Infinity;

    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const tile = this.world.getTile(tx, tz);
        const task = this._evaluateBotTile(tile, seedId, now);
        if (!task) continue;
        const d = Math.hypot(tx - pg.gx, tz - pg.gz);
        if (d < bestDist) {
          bestDist = d;
          bestTask = task;
        }
      }
    }

    return bestTask;
  }

  _updateBotMode() {
    if (this.path.length > 0 || this.moveTarget) return;

    const now = performance.now();
    const pg = this.getGridPos();
    const cfg = this.botSettings;
    const seedId = cfg.autoPlant ? this._findInSeasonSeedId() : null;

    let bestTask = null;

    if (cfg.gridSize > 0 && this.botOrigin) {
      const ox = this.botOrigin.gx;
      const oz = this.botOrigin.gz;
      const maxX = Math.min(WORLD_SIZE - 1, ox + cfg.gridSize - 1);
      const maxZ = Math.min(WORLD_SIZE - 1, oz + cfg.gridSize - 1);
      bestTask = this._scanBotArea(ox, oz, maxX, maxZ, pg, seedId, now);

      if (!bestTask && cfg.continuousMode) {
        bestTask = this._scanBotArea(0, 0, WORLD_SIZE - 1, WORLD_SIZE - 1, pg, seedId, now);
      }
    } else {
      bestTask = this._scanBotArea(0, 0, WORLD_SIZE - 1, WORLD_SIZE - 1, pg, seedId, now);
    }

    if (!bestTask) {
      this.botStatus = 'Waiting (no tasks)';
      this.botActionCooldown = 0.6;
      return;
    }

    if (bestTask.tool === 'watering_can' && this.systems.waterLevel <= 0) {
      const pond = this._findNearestPondTile(pg);
      if (!pond) {
        this.botStatus = 'Waiting (no pond)';
        this.botActionCooldown = 0.6;
        return;
      }
      bestTask = { gx: pond.gx, gz: pond.gz, action: 'tool', tool: 'watering_can', label: 'Refilling water' };
    }

    if (bestTask.action === 'tool' && bestTask.tool !== seedId && !bestTask.label.includes('Refilling')) {
      const tier = this.systems.toolTiers[bestTask.tool] || 1;
      const cost = TOOL_TIERS[tier]?.energyCost || 3;
      if (!this.systems.hasEnergy(cost)) {
        this.botStatus = 'Low energy — waiting';
        this.botActionCooldown = 0.6;
        return;
      }
    }

    this.botStatus = `${bestTask.label} (${bestTask.gx},${bestTask.gz})`;

    if (bestTask.action === 'tool') {
      this._selectTool(bestTask.tool);
    }

    const targetWorld = this.sceneWorld.gridToWorld(bestTask.gx, bestTask.gz);
    const distWorld = Math.hypot(targetWorld.x - this.wx, targetWorld.z - this.wz);

    if (distWorld <= 2.1) {
      this.hoveredTile = { gx: bestTask.gx, gz: bestTask.gz };
      this._executeBotArrival({
        gx: bestTask.gx,
        gz: bestTask.gz,
        botAction: bestTask.action,
        botTool: bestTask.tool,
      });
    } else {
      const p = this.world.findPathAStar(pg.gx, pg.gz, bestTask.gx, bestTask.gz, true);
      if (p && p.length > 0) {
        this.path = p;
      } else {
        this.botSkipTiles.set(`${bestTask.gx},${bestTask.gz}`, now + 10000);
        this.path = [];
        this.botActionCooldown = 0.15;
        return;
      }
      this.moveTarget = {
        wx: targetWorld.x,
        wz: targetWorld.z,
        gx: bestTask.gx,
        gz: bestTask.gz,
        interactOnArrive: true,
        isBotTask: true,
        botAction: bestTask.action,
        botTool: bestTask.tool,
        stuckTimer: 0,
      };
    }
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
      if (g.gx < 0 || g.gz < 0 || g.gx >= WORLD_SIZE || g.gz >= WORLD_SIZE) return false;
      if (!this.world.isWalkable(g.gx, g.gz)) return false;
    }
    return true;
  }

  _collectNearbyDrops() {
    let changed = false;
    for (let i = this.world.droppedItems.length - 1; i >= 0; i--) {
      const drop = this.world.droppedItems[i];
      const wp = this.sceneWorld.gridToWorld(drop.gx, drop.gz);
      const dist = Math.hypot(wp.x - this.wx, wp.z - this.wz);
      if (dist < 0.85) {
        const added = this.systems.addItem(drop.itemId, drop.qty);
        if (added > 0) {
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
      this._emitDropsSync();
    }
  }

  _updateHover(camera) {
    if (!this.sceneWorld.groundMesh) return;
    const equipped = this.systems.getSelectedItem();
    if (equipped?.type === 'seed') {
      const pg = this.getGridPos();
      this.hoveredTile = pg;
      const patch = this._getSeedPatchCoords(pg.gx, pg.gz, false).map(([tx, tz]) => {
        const t = this.world.getTile(tx, tz);
        return [tx, tz, this._isSeedTilePlantable(t) ? 0xffe46b : 0x6b7075];
      });
      this.sceneWorld.setHoverTiles(patch, 0xffe46b);
      return;
    }

    this.raycaster.setFromCamera(this.mouseNdc, camera);
    const hits = this.raycaster.intersectObject(this.sceneWorld.groundMesh);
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
        const patch = this._getWaterPatchCoords(g.gx, g.gz, false).map(([tx, tz]) => {
          const t = this.world.getTile(tx, tz);
          return [tx, tz, this._isTileWaterable(t) ? 0x5cc4ff : 0x6b7075];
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

  _getTargetCoords(useMouse) {
    const pg = this.getGridPos();
    if (useMouse && this.hoveredTile) {
      const wp = this.sceneWorld.gridToWorld(this.hoveredTile.gx, this.hoveredTile.gz);
      if (Math.hypot(wp.x - this.wx, wp.z - this.wz) <= 2.35) {
        return this.hoveredTile;
      }
    }
    const [fx, fz] = this._getFrontOffset();
    const tx = pg.gx + Math.sign(fx);
    const tz = pg.gz + Math.sign(fz);
    if (this.world.inBounds(tx, tz)) return { gx: tx, gz: tz };
    return pg;
  }

  _updateContextPrompt() {
    const pg = this.getGridPos();
    const target = this._getTargetCoords(true);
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

  performContextAction() {
    if (this.actionLock > 0) return;

    if (this.inInterior) {
      const nearBed = Math.hypot(this.wx + 2.2, this.wz + 0.9) < 1.55;
      const nearDesk = Math.hypot(this.wx - 2.3, this.wz + 1.0) < 1.45;
      const nearDoor = Math.hypot(this.wx, this.wz - 2.2) < 1.05;
      if (nearBed) this._interactBed();
      else if (nearDesk) this.ui.openShop('buy');
      else if (nearDoor) this.exitInterior();
      return;
    }

    const pg = this.getGridPos();
    const target = this._getTargetCoords(true);
    const tile = this.world.getTile(target.gx, target.gz);

    if (this.carryingStone) {
      if (tile && (tile.isPond || this.world.isNearPond(pg.gx, pg.gz))) {
        const pondTile = tile.isPond ? tile : this._findAdjacentPond(pg.gx, pg.gz);
        if (pondTile) {
          this._throwCarriedStone(pondTile);
          return;
        }
      }
      this.carryingStone = false;
      this.ui.setCarrying(false);
      if (this.systems.addItem('stone', 1) === 0) {
        this.world.spawnDrop('stone', 1, pg.gx, pg.gz);
        this.sceneWorld.syncDrops();
        this._emitDropsSync();
      }
      this.audio.play('pickup');
      this.ui.refreshQuickbar();
      return;
    }

    if (this.world.isNearCabin(pg.gx, pg.gz)) {
      this.enterInterior();
      return;
    }
    if (this.world.isNearBin(pg.gx, pg.gz)) {
      this.ui.openShop('buy');
      return;
    }

    if (tile?.crop && tile.crop.stage >= 4) {
      this._harvestTile(tile);
      return;
    }

    if (tile?.rock && tile.rock.type === 'small') {
      tile.rock = null;
      this.sceneWorld.syncTileObject(tile);
      this._emitTileUpdate(tile);
      this.carryingStone = true;
      this.ui.setCarrying(true);
      this.audio.play('pickup');
      this.ui.toast('Carrying stone — toss it in the pond or press [E] to pocket.', 'good');
      return;
    }

    const sel = this.systems.getSelectedItem();
    if (sel?.id === 'stone' && tile?.isPond) {
      this.systems.consumeItem('stone', 1);
      this._throwCarriedStone(tile);
      this.ui.refreshQuickbar();
      return;
    }

    if (sel && (sel.type === 'food' || sel.type === 'crop')) {
      this.systems.eatItem(sel.id);
      this.audio.play('eat');
      this.ui.refreshAll();
    }
  }

  _findAdjacentPond(gx, gz) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const t = this.world.getTile(gx + dx, gz + dz);
        if (t?.isPond) return t;
      }
    }
    return null;
  }

  _throwCarriedStone(pondTile) {
    this._faceTarget(pondTile.gx, pondTile.gz);
    this.carryingStone = false;
    this.ui.setCarrying(false);
    this.actionLock = 0.25;
    this.animName = 'plant';

    this.sceneWorld.throwStoneIntoPond(
      this.wx,
      this.wz,
      pondTile.gx,
      pondTile.gz,
      () => {
        this.audio.play('splash');
        this.systems.addXp(3);
      }
    );
    this.ui.toast('The stone vanishes into the bottomless depths...', 'good');
  }

  performPrimaryAction(useMouse = true, isBotAction = false) {
    if (this.actionLock > 0) return;

    if (this.inInterior) {
      this.performContextAction();
      return;
    }

    const target = this._getTargetCoords(useMouse);
    const tile = this.world.getTile(target.gx, target.gz);
    if (!tile) return;

    if (this.carryingStone) {
      if (tile.isPond) {
        this._throwCarriedStone(tile);
      } else {
        this.ui.toast('Walk to the pond to throw the stone, or press [E] to store it.');
      }
      return;
    }

    if (tile.crop && tile.crop.stage >= 4) {
      this._harvestTile(tile);
      return;
    }

    if (tile.isCabin) {
      this.enterInterior();
      return;
    }
    if (tile.isShippingBin) {
      this.ui.openShop('buy');
      return;
    }

    const sel = this.systems.getSelectedItem();
    if (!sel) return;

    this._faceTarget(target.gx, target.gz);

    if (sel.id === 'stone' && tile.isPond) {
      this.systems.consumeItem('stone', 1);
      this._throwCarriedStone(tile);
      this.ui.refreshQuickbar();
      return;
    }

    if (sel.type === 'tool') {
      this._useTool(sel.id, target, tile, isBotAction);
    } else if (sel.type === 'seed') {
      const pg = this.getGridPos();
      const centerTile = isBotAction ? tile : (this.world.getTile(pg.gx, pg.gz) || tile);
      this._plantSeed(sel, centerTile, isBotAction);
    } else if (sel.type === 'sapling') {
      if (this.world.plantSapling(tile.gx, tile.gz, sel.treeType)) {
        this.systems.consumeItem(sel.id, 1);
        this.sceneWorld.syncTileObject(tile);
        this._emitTileUpdate(tile);
        this.audio.play('plant');
        this.actionLock = 0.22;
        this.animName = 'plant';
        this.ui.refreshQuickbar();
      } else {
        this.audio.play('error');
        this.ui.toast('Cannot plant a sapling here.', 'warn');
      }
    } else if (sel.type === 'decor') {
      if (!tile.isPond && !tile.isCabin && !tile.isShippingBin && !tile.tree && !tile.rock && !tile.crop && !tile.decor) {
        tile.decor = { kind: sel.decorKind };
        tile.prop = null;
        this.systems.consumeItem(sel.id, 1);
        this.sceneWorld.syncTileObject(tile);
        this._emitTileUpdate(tile);
        this.audio.play('plant');
        this.ui.refreshQuickbar();
      } else {
        this.audio.play('error');
      }
    } else if (sel.type === 'food' || sel.type === 'crop') {
      this.systems.eatItem(sel.id);
      this.audio.play('eat');
      this.ui.refreshAll();
    }
  }

  _useTool(toolId, target, tile, isBotAction = false) {
    const tier = this.systems.toolTiers[toolId] || 1;
    const stats = TOOL_TIERS[tier];

    if (toolId === 'watering_can') {
      if (tile.isPond) {
        this.systems.waterLevel = stats.waterCap;
        this.audio.play('water');
        this.actionLock = stats.actionLock;
        this.animName = 'water';
        this.ui.toast(`Refilled Watering Can (${stats.waterCap}/${stats.waterCap})`, 'good');
        this.ui.refreshHUD();
        return;
      }

      if (this.systems.waterLevel <= 0) {
        this.audio.play('error');
        this.ui.toast('Watering Can is empty! Refill at the pond.', 'warn');
        return;
      }

      let wateredAny = false;
      const waterCoords = this._getWaterPatchCoords(target.gx, target.gz, isBotAction);
      for (const [tx, tz] of waterCoords) {
        if (this.systems.waterLevel <= 0) break;
        const t = this.world.getTile(tx, tz);
        if (!t || !this._isTileWaterable(t)) continue;
        t.state = TILE_STATE.WATERED;
        if (t.crop) {
          t.crop.wateredToday = true;
          if (t.crop.sproutTimer === undefined) {
            t.crop.sproutTimer = 0;
          }
        }
        this.systems.waterLevel--;
        this.sceneWorld.paintTile(t);
        this.sceneWorld.spawnParticles(t.gx, t.gz, 0x5cc4ff, 6, 1.5, 0.25);
        this._emitTileUpdate(t);
        wateredAny = true;
      }

      if (wateredAny) {
        this.systems.consumeEnergy(stats.energyCost);
        this.audio.play('water');
        this.actionLock = stats.actionLock;
        this.animName = 'water';
        this.ui.refreshHUD();
      }
      return;
    }

    if (!this.systems.hasEnergy(stats.energyCost)) {
      this.audio.play('error');
      this.ui.toast('Exhausted! Eat food or sleep in your cabin.', 'warn');
      return;
    }

    if (toolId === 'axe') {
      if (tile.tree && !tile.tree.falling) {
        this.systems.consumeEnergy(stats.energyCost);
        this.actionLock = stats.actionLock;
        this.animName = 'chop';

        if (tile.tree.isStump) {
          tile.tree.stumpHp -= stats.power;
          tile.tree.hitFlash = 1;
          this.sceneWorld.markTreeActive(tile);
          this.audio.play('chop');
          this.sceneWorld.spawnParticles(tile.gx, tile.gz, 0xb8844c, 7, 2.2, 0.35);
          if (tile.tree.stumpHp <= 0) {
            tile.tree = null;
            tile.state = TILE_STATE.CLEARED;
            this.world.spawnDrop('wood', 1, tile.gx, tile.gz);
            this.sceneWorld.syncTileObject(tile);
            this.sceneWorld.syncDrops();
            this.systems.addXp(5);
            this._emitTileUpdate(tile);
            this._emitDropsSync();
          } else {
            this._emitTileUpdate(tile);
          }
        } else {
          tile.tree.hp -= stats.power;
          tile.tree.hitFlash = 1;
          this.sceneWorld.markTreeActive(tile);
          this.audio.play('chop');
          this.sceneWorld.spawnParticles(tile.gx, tile.gz, 0xd4a468, 8, 2.5, 0.6);
          if (tile.tree.hp <= 0) {
            tile.tree.falling = true;
            this.audio.play('tree_fall');
          } else {
            this._emitTileUpdate(tile);
          }
        }
        this.ui.refreshHUD();
      } else if (tile.prop || tile.decor) {
        this.systems.consumeEnergy(1);
        this.actionLock = stats.actionLock;
        this.animName = 'chop';
        const hadDecor = Boolean(tile.decor);
        if (tile.decor) {
          this.world.spawnDrop(tile.decor.kind === 'lantern' ? 'decor_lantern' : 'decor_fence', 1, tile.gx, tile.gz);
          tile.decor = null;
          this.sceneWorld.syncDrops();
        }
        tile.prop = null;
        tile.state = TILE_STATE.CLEARED;
        this.sceneWorld.syncTileObject(tile);
        this._emitTileUpdate(tile);
        if (hadDecor) this._emitDropsSync();
        this.audio.play('chop');
        this.ui.refreshHUD();
      }
      return;
    }

    if (toolId === 'pickaxe') {
      if (tile.rock) {
        const def = ROCK_TYPES[tile.rock.type];
        if (tier < def.minTier) {
          this.audio.play('error');
          this.ui.toast(`Requires ${TOOL_TIERS[def.minTier].name} Pickaxe for ${def.name}.`, 'warn');
          return;
        }
        this.systems.consumeEnergy(stats.energyCost);
        this.actionLock = stats.actionLock;
        this.animName = 'mine';
        this.audio.play('mine');
        tile.rock.hp -= stats.power;
        this.sceneWorld.spawnParticles(
          tile.gx,
          tile.gz,
          def.veinColor ? 0x48c9d6 : 0x9aa0a6,
          8,
          2.6,
          0.35
        );

        if (tile.rock.hp <= 0) {
          const stones = def.stoneMin + Math.floor(Math.random() * (def.stoneMax - def.stoneMin + 1));
          this.world.spawnDrop('stone', stones, tile.gx, tile.gz);
          if (def.bonusItem) {
            this.world.spawnDrop(def.bonusItem, def.bonusQty || 1, tile.gx, tile.gz);
          }
          tile.rock = null;
          tile.state = TILE_STATE.CLEARED;
          this.sceneWorld.syncTileObject(tile);
          this.sceneWorld.syncDrops();
          this.systems.addXp(def.xp);
          this._emitTileUpdate(tile);
          this._emitDropsSync();
        } else {
          this._emitTileUpdate(tile);
        }
        this.ui.refreshHUD();
      }
      return;
    }

    if (toolId === 'hoe') {
      let hoedAny = false;
      for (const [ox, oz] of stats.aoe) {
        const t = this.world.getTile(target.gx + ox, target.gz + oz);
        if (!t || t.isPond || t.isCabin || t.isShippingBin || t.tree || t.rock || t.crop || t.decor) {
          continue;
        }
        if (
          t.state === TILE_STATE.UNTOUCHED ||
          t.state === TILE_STATE.CLEARED ||
          t.state === TILE_STATE.HARVESTED
        ) {
          t.prop = null;
          t.state = TILE_STATE.HOED;
          this.sceneWorld.syncTileObject(t);
          this.sceneWorld.spawnParticles(t.gx, t.gz, 0x6e4a29, 5, 1.8, 0.15);
          this._emitTileUpdate(t);
          hoedAny = true;
        }
      }
      if (hoedAny) {
        this.systems.consumeEnergy(stats.energyCost);
        this.audio.play('hoe');
        this.actionLock = stats.actionLock;
        this.animName = 'dig';
        this.ui.refreshHUD();
      }
    }
  }

  _plantSeed(seedItem, tile, isBotAction = false) {
    const cropDef = CROPS[seedItem.cropId];
    const season = this.systems.getCurrentSeason();
    const inSeason = cropDef.seasons.includes(season.id) && season.id !== 'winter';

    const plantable = this._getSeedPatchCoords(tile.gx, tile.gz, isBotAction)
      .map(([gx, gz]) => this.world.getTile(gx, gz))
      .filter((t) => this._isSeedTilePlantable(t));

    if (plantable.length === 0) {
      this.audio.play('error');
      this.ui.toast('Till the land with your Hoe first!', 'warn');
      return;
    }

    const unlimitedSeeds = Boolean(this.options?.devUnlimitedSeeds);
    if (!unlimitedSeeds && !this.systems.consumeItem(seedItem.id, 1)) return;

    let planted = 0;

    for (const t of plantable) {
      const wasWatered = t.state === TILE_STATE.WATERED;
      t.crop = {
        cropUid: this.world.nextUid++,
        cropId: cropDef.id,
        stage: 0,
        progressDays: 0,
        wateredToday: wasWatered,
        sproutTimer: 0,
        daysPlanted: 0,
        wateredDays: 0,
        outOfSeasonExtra: inSeason ? 0 : 1,
        fullyGrown: false,
      };
      t.state = wasWatered ? TILE_STATE.WATERED : TILE_STATE.PLANTED;
      this.sceneWorld.syncTileObject(t);
      if (planted < 18) {
        this.sceneWorld.spawnParticles(t.gx, t.gz, 0xffe44d, 2, 1.0, 0.08);
      }
      this._emitTileUpdate(t);
      planted++;
    }

    if (planted > 0) {
      this.audio.play('plant');
      this.actionLock = 0.22;
      this.animName = 'plant';
      const extraTag = unlimitedSeeds ? ' (Unlimited)' : '';
      const suffix = inSeason ? `${extraTag}!` : `${extraTag} (out of season: water to grow, +1 day)!`;
      this.ui.toast(`Planted ${planted} ${cropDef.name} seed${planted === 1 ? '' : 's'}${suffix}`, 'good');
      this.ui.refreshQuickbar();
    }
  }

  _harvestTile(tile) {
    if (!tile.crop || tile.crop.stage < 4) return;
    const def = CROPS[tile.crop.cropId];
    let qty = 1;
    if (def.bonusChance && Math.random() < def.bonusChance) qty = 2;

    const added = this.systems.addItem(def.id, qty);
    let droppedExtra = false;
    if (added < qty) {
      this.world.spawnDrop(def.id, qty - added, tile.gx, tile.gz);
      this.sceneWorld.syncDrops();
      droppedExtra = true;
    }

    this.audio.play('harvest');
    this.actionLock = 0.25;
    this.animName = 'harvest';
    this.sceneWorld.spawnParticles(tile.gx, tile.gz, def.color, 9, 2.0, 0.45);
    this.systems.addXp(def.xp);
    this.ui.toast(`Harvested +${qty} ${def.name}!`, 'good');

    if (def.regrowDays > 0) {
      const season = this.systems.getCurrentSeason();
      const inSeason = def.seasons.includes(season.id) && season.id !== 'winter';
      tile.crop.stage = 2;
      tile.crop.fullyGrown = false;
      tile.crop.outOfSeasonExtra = inSeason ? 0 : 1;
      tile.crop.progressDays = Math.max(0, def.growthDays - def.regrowDays);
      tile.state = tile.crop.wateredToday ? TILE_STATE.WATERED : TILE_STATE.GROWING;
    } else {
      tile.crop = null;
      tile.state = TILE_STATE.HARVESTED;
    }

    this.sceneWorld.syncTileObject(tile);
    this._emitTileUpdate(tile);
    if (droppedExtra) this._emitDropsSync();
    this.ui.refreshAll();
  }
}
