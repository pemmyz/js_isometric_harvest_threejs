import * as THREE from 'three';
import {
  CROPS,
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
    this.mobileRun = false;

    // Input state
    this.keys = new Set();
    this.mouseNdc = new THREE.Vector2(0, 0);
    this.raycaster = new THREE.Raycaster();
    this.hoveredTile = null;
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
    };
  }

  resetToSpawn() {
    const spawn = this.sceneWorld.gridToWorld(this.world.spawnPos.gx, this.world.spawnPos.gz);
    this.wx = spawn.x;
    this.wz = spawn.z;
    this.carryingStone = false;
    this.moveTarget = null;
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

  handleTapOrClick(ndcX, ndcY, camera) {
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
    const actionable = this._isTileActionable(tile);

    // Within reach and actionable -> execute immediately
    if (dist <= 2.25 && actionable) {
      this.moveTarget = null;
      this.sceneWorld.setWalkMarker(0, 0, false);
      this.performPrimaryAction(true);
      return;
    }

    // Otherwise walk to clicked/tapped location (and act on arrival if actionable)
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

  _isTileActionable(tile) {
    if (!tile) return false;
    if (this.carryingStone) return tile.isPond;
    if (tile.crop && tile.crop.stage >= 4) return true;
    if (tile.isCabin || tile.isShippingBin) return true;

    const sel = this.systems.getSelectedItem();
    if (!sel) return false;
    if (sel.id === 'stone' && tile.isPond) return true;
    if (sel.id === 'watering_can') {
      return (
        tile.isPond ||
        tile.state === TILE_STATE.HOED ||
        tile.state === TILE_STATE.PLANTED ||
        tile.state === TILE_STATE.GROWING ||
        tile.state === TILE_STATE.MATURE
      );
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
      return (
        !tile.crop &&
        (tile.state === TILE_STATE.HOED ||
          tile.state === TILE_STATE.HARVESTED ||
          tile.state === TILE_STATE.WATERED)
      );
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

  update(dt, elapsed, camera, modalsOpen) {
    if (this.gamepadActionCooldown > 0) this.gamepadActionCooldown -= dt;

    if (modalsOpen) {
      this.animTime += dt;
      this.sceneWorld.updatePlayerVisual(this.wx, this.wz, this.dir, 'idle', this.animTime);
      return;
    }

    this._updateHover(camera);

    if (this.actionLock > 0) {
      this.actionLock = Math.max(0, this.actionLock - dt);
      this.animTime += dt;
      this.sceneWorld.updatePlayerVisual(this.wx, this.wz, this.dir, this.animName, this.animTime);
      return;
    }

    let screenX = 0;
    let screenY = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) screenX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) screenX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) screenY -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) screenY += 1;

    let running = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.mobileRun;

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && pads[0];
    if (pad) {
      const ax = Math.abs(pad.axes[0]) > 0.2 ? pad.axes[0] : 0;
      const ay = Math.abs(pad.axes[1]) > 0.2 ? pad.axes[1] : 0;
      if (ax || ay) {
        screenX += ax;
        screenY += ay;
      }
      if (pad.buttons[2]?.pressed) running = true;
      if (pad.buttons[0]?.pressed && this.gamepadActionCooldown <= 0) {
        this.gamepadActionCooldown = 0.26;
        this.performPrimaryAction(false);
      }
      if (pad.buttons[1]?.pressed && this.gamepadActionCooldown <= 0) {
        this.gamepadActionCooldown = 0.26;
        this.performContextAction();
      }
    }

    let moveX = screenX + screenY;
    let moveZ = -screenX + screenY;
    let len = Math.hypot(moveX, moveZ);

    if (len > 0.01) {
      // Manual keyboard/gamepad cancels click-to-walk
      this.moveTarget = null;
      this.sceneWorld.setWalkMarker(0, 0, false);
    } else if (this.moveTarget) {
      const dx = this.moveTarget.wx - this.wx;
      const dz = this.moveTarget.wz - this.wz;
      const dist = Math.hypot(dx, dz);

      if (this.moveTarget.interactOnArrive && dist <= 1.55) {
        const t = this.moveTarget;
        this.moveTarget = null;
        this.sceneWorld.setWalkMarker(0, 0, false);
        this.hoveredTile = { gx: t.gx, gz: t.gz };
        this.performPrimaryAction(true);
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

      if (this.moveTarget) {
        const moved = Math.hypot(this.wx - prevX, this.wz - prevZ);
        if (moved < 0.002) {
          this.moveTarget.stuckTimer += dt;
          if (this.moveTarget.stuckTimer > 0.3) {
            this.moveTarget = null;
            this.sceneWorld.setWalkMarker(0, 0, false);
          }
        } else {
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
    }
  }

  _updateHover(camera) {
    if (!this.sceneWorld.groundMesh) return;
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

    const equipped = this.systems.getSelectedItem();
    const coords = [[g.gx, g.gz]];

    if (
      inReach &&
      equipped &&
      (equipped.id === 'hoe' || equipped.id === 'watering_can')
    ) {
      const tier = this.systems.toolTiers[equipped.id] || 1;
      const aoe = TOOL_TIERS[tier].aoe;
      coords.length = 0;
      for (const [ox, oz] of aoe) {
        const tx = g.gx + ox;
        const tz = g.gz + oz;
        if (this.world.inBounds(tx, tz)) coords.push([tx, tz]);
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
      msg = '[E]: Rest in Cozy Cabin (Sleep & Save)';
    } else if (this.world.isNearBin(pg.gx, pg.gz)) {
      msg = '[E]: Open Forest Merchant & Upgrades';
    } else if (tile?.crop && tile.crop.stage >= 4) {
      msg = `Click or [E]: Harvest ${CROPS[tile.crop.cropId].name}`;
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
      }
      this.audio.play('pickup');
      this.ui.refreshQuickbar();
      return;
    }

    if (this.world.isNearCabin(pg.gx, pg.gz)) {
      this.ui.openSleepModal();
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

  performPrimaryAction(useMouse = true) {
    if (this.actionLock > 0) return;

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
      this.ui.openSleepModal();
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
      this._useTool(sel.id, target, tile);
    } else if (sel.type === 'seed') {
      this._plantSeed(sel, tile);
    } else if (sel.type === 'sapling') {
      if (this.world.plantSapling(tile.gx, tile.gz, sel.treeType)) {
        this.systems.consumeItem(sel.id, 1);
        this.sceneWorld.syncTileObject(tile);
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

  _useTool(toolId, target, tile) {
    const tier = this.systems.toolTiers[toolId] || 1;
    const stats = TOOL_TIERS[tier];

    if (toolId === 'watering_can') {
      if (tile.isPond) {
        this.systems.waterLevel = stats.waterCap;
        this.audio.play('water');
        this.actionLock = 0.28;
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
      for (const [ox, oz] of stats.aoe) {
        if (this.systems.waterLevel <= 0) break;
        const t = this.world.getTile(target.gx + ox, target.gz + oz);
        if (!t) continue;
        if (
          t.state === TILE_STATE.HOED ||
          t.state === TILE_STATE.PLANTED ||
          t.state === TILE_STATE.GROWING ||
          t.state === TILE_STATE.MATURE
        ) {
          t.state = TILE_STATE.WATERED;
          if (t.crop) t.crop.wateredToday = true;
          this.systems.waterLevel--;
          this.sceneWorld.paintTile(t);
          this.sceneWorld.spawnParticles(t.gx, t.gz, 0x5cc4ff, 6, 1.5, 0.25);
          wateredAny = true;
        }
      }

      if (wateredAny) {
        this.systems.consumeEnergy(stats.energyCost);
        this.audio.play('water');
        this.actionLock = 0.28;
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
        this.actionLock = 0.28;
        this.animName = 'chop';

        const def = TREE_TYPES[tile.tree.type];
        if (tile.tree.isStump) {
          if (tier < def.minStumpTier) {
            this.audio.play('error');
            this.ui.toast(`Requires ${TOOL_TIERS[def.minStumpTier].name} Axe to uproot this stump.`, 'warn');
            return;
          }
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
          }
        }
        this.ui.refreshHUD();
      } else if (tile.prop || tile.decor) {
        this.systems.consumeEnergy(1);
        this.actionLock = 0.22;
        this.animName = 'chop';
        if (tile.decor) {
          this.world.spawnDrop(tile.decor.kind === 'lantern' ? 'decor_lantern' : 'decor_fence', 1, tile.gx, tile.gz);
          tile.decor = null;
          this.sceneWorld.syncDrops();
        }
        tile.prop = null;
        tile.state = TILE_STATE.CLEARED;
        this.sceneWorld.syncTileObject(tile);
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
        this.actionLock = 0.3;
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
          hoedAny = true;
        }
      }
      if (hoedAny) {
        this.systems.consumeEnergy(stats.energyCost);
        this.audio.play('hoe');
        this.actionLock = 0.25;
        this.animName = 'dig';
        this.ui.refreshHUD();
      }
    }
  }

  _plantSeed(seedItem, tile) {
    if (
      tile.crop ||
      (tile.state !== TILE_STATE.HOED &&
        tile.state !== TILE_STATE.HARVESTED &&
        tile.state !== TILE_STATE.WATERED)
    ) {
      this.audio.play('error');
      this.ui.toast('Till the land with your Hoe first!', 'warn');
      return;
    }

    const cropDef = CROPS[seedItem.cropId];
    const season = this.systems.getCurrentSeason();
    if (!cropDef.seasons.includes(season.id)) {
      this.audio.play('error');
      this.ui.toast(`${cropDef.name} grows in ${cropDef.seasons.join(' / ')}!`, 'warn');
      return;
    }

    const wasWatered = tile.state === TILE_STATE.WATERED;
    tile.crop = {
      cropId: cropDef.id,
      stage: 0,
      progressDays: 0,
      wateredToday: wasWatered,
    };
    tile.state = wasWatered ? TILE_STATE.WATERED : TILE_STATE.PLANTED;
    this.systems.consumeItem(seedItem.id, 1);
    this.sceneWorld.syncTileObject(tile);
    this.audio.play('plant');
    this.actionLock = 0.22;
    this.animName = 'plant';
    this.ui.refreshQuickbar();
  }

  _harvestTile(tile) {
    if (!tile.crop || tile.crop.stage < 4) return;
    const def = CROPS[tile.crop.cropId];
    let qty = 1;
    if (def.bonusChance && Math.random() < def.bonusChance) qty = 2;

    const added = this.systems.addItem(def.id, qty);
    if (added < qty) {
      this.world.spawnDrop(def.id, qty - added, tile.gx, tile.gz);
      this.sceneWorld.syncDrops();
    }

    this.audio.play('harvest');
    this.actionLock = 0.25;
    this.animName = 'harvest';
    this.sceneWorld.spawnParticles(tile.gx, tile.gz, def.color, 9, 2.0, 0.45);
    this.systems.addXp(def.xp);
    this.ui.toast(`Harvested +${qty} ${def.name}!`, 'good');

    if (def.regrowDays > 0) {
      tile.crop.stage = 2;
      tile.crop.progressDays = Math.max(0, def.growthDays - def.regrowDays);
      tile.state = tile.crop.wateredToday ? TILE_STATE.WATERED : TILE_STATE.GROWING;
    } else {
      tile.crop = null;
      tile.state = TILE_STATE.HARVESTED;
    }

    this.sceneWorld.syncTileObject(tile);
    this.ui.refreshAll();
  }
}
