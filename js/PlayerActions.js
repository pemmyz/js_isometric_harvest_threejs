// --- PlayerActions.js ---

import {
  CROPS,
  ROCK_TYPES,
  TILE_STATE,
  TOOL_TIERS,
  TREE_TYPES,
} from './Config.js';

export class PlayerActions {
  constructor(player) {
    this.player = player;
  }

  get world() { return this.player.world; }
  get sceneWorld() { return this.player.sceneWorld; }
  get systems() { return this.player.systems; }
  get audio() { return this.player.audio; }
  get ui() { return this.player.ui; }

  isTileActionable(tile) {
    if (!tile) return false;
    if (this.player.carryingStone) return tile.isPond;
    if (tile.crop && tile.crop.stage >= 4) return true;
    if (tile.isCabin || tile.isShippingBin) return true;

    const sel = this.systems.getSelectedItem();
    if (!sel) return false;
    if (sel.id === 'stone' && tile.isPond) return true;
    if (sel.id === 'watering_can') {
      return tile.isPond || this.isTileWaterable(tile);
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
      return this.isSeedTilePlantable(tile);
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

  isSeedTilePlantable(tile) {
    return !!(
      tile &&
      !tile.crop &&
      (tile.state === TILE_STATE.HOED ||
        tile.state === TILE_STATE.HARVESTED ||
        tile.state === TILE_STATE.WATERED)
    );
  }

  isTileWaterable(tile) {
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

  getPlantGridSize(isBotAction = false) {
    if (isBotAction) {
      const s = Number(this.player.bot?.settings?.plantGridSize);
      return s === 1 || s === 3 || s === 6 ? s : 3;
    }
    return 3;
  }

  getWaterGridSize(isBotAction = false) {
    if (isBotAction) {
      const s = Number(this.player.bot?.settings?.waterGridSize);
      return s === 1 || s === 3 || s === 6 ? s : 3;
    }
    return 3;
  }

  getPatchCoords(centerGx, centerGz, size, predicate) {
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

  getSeedPatchCoords(centerGx, centerGz, isBotAction = false) {
    const size = this.getPlantGridSize(isBotAction);
    return this.getPatchCoords(centerGx, centerGz, size, (t) => this.isSeedTilePlantable(t));
  }

  getWaterPatchCoords(centerGx, centerGz, isBotAction = false) {
    const size = this.getWaterGridSize(isBotAction);
    return this.getPatchCoords(centerGx, centerGz, size, (t) => this.isTileWaterable(t));
  }

  findBestSeedPatchCenter() {
    const pg = this.player.getGridPos();
    let best = null;
    let bestCount = 0;
    let bestCenterMatch = -1;
    let bestDist = Infinity;
    const radius = 5;

    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const tx = pg.gx + dx;
        const tz = pg.gz + dz;
        if (!this.world.inBounds(tx, tz) || !this.world.isWalkable(tx, tz)) continue;
        let count = 0;
        for (const [cx, cz] of this.getSeedPatchCoords(tx, tz, false)) {
          if (this.isSeedTilePlantable(this.world.getTile(cx, cz))) count++;
        }
        if (count === 0) continue;

        const centerMatch = this.isSeedTilePlantable(this.world.getTile(tx, tz)) ? 1 : 0;
        const d = Math.hypot(dx, dz);
        if (
          count > bestCount ||
          (count === bestCount && centerMatch > bestCenterMatch) ||
          (count === bestCount && centerMatch === bestCenterMatch && d < bestDist)
        ) {
          bestCount = count;
          bestCenterMatch = centerMatch;
          bestDist = d;
          best = { gx: tx, gz: tz };
        }
      }
    }
    return best;
  }

  performContextAction() {
    const p = this.player;
    if (p.actionLock > 0) return;

    if (p.inInterior) {
      const nearBed = Math.hypot(p.wx + 2.2, p.wz + 0.9) < 1.55;
      const nearDesk = Math.hypot(p.wx - 2.3, p.wz + 1.0) < 1.45;
      const nearDoor = Math.hypot(p.wx, p.wz - 2.2) < 1.05;
      if (nearBed) p.interactBed();
      else if (nearDesk) this.ui.openShop('buy');
      else if (nearDoor) p.exitInterior();
      return;
    }

    const pg = p.getGridPos();
    const target = p.getTargetCoords(true);
    const tile = this.world.getTile(target.gx, target.gz);

    if (p.carryingStone) {
      if (tile && (tile.isPond || this.world.isNearPond(pg.gx, pg.gz))) {
        const pondTile = tile.isPond ? tile : this.findAdjacentPond(pg.gx, pg.gz);
        if (pondTile) {
          this.throwCarriedStone(pondTile);
          return;
        }
      }
      p.carryingStone = false;
      this.ui.setCarrying(false);
      if (this.systems.addItem('stone', 1) === 0) {
        this.world.spawnDrop('stone', 1, pg.gx, pg.gz);
        this.sceneWorld.syncDrops();
        p.emitDropsSync();
      }
      this.audio.play('pickup');
      this.ui.refreshQuickbar();
      return;
    }

    if (this.world.isNearCabin(pg.gx, pg.gz)) {
      p.enterInterior();
      return;
    }
    if (this.world.isNearBin(pg.gx, pg.gz)) {
      this.ui.openShop('buy');
      return;
    }

    if (tile?.crop && tile.crop.stage >= 4) {
      this.harvestTile(tile);
      return;
    }

    if (tile?.rock && tile.rock.type === 'small') {
      tile.rock = null;
      this.sceneWorld.syncTileObject(tile);
      p.emitTileUpdate(tile);
      p.carryingStone = true;
      this.ui.setCarrying(true);
      this.audio.play('pickup');
      this.ui.toast('Carrying stone — toss it in the pond or press [E] to pocket.', 'good');
      return;
    }

    const sel = this.systems.getSelectedItem();
    if (sel?.id === 'stone' && tile?.isPond) {
      this.systems.consumeItem('stone', 1);
      this.throwCarriedStone(tile);
      this.ui.refreshQuickbar();
      return;
    }

    if (sel && (sel.type === 'food' || sel.type === 'crop')) {
      this.systems.eatItem(sel.id);
      this.audio.play('eat');
      this.ui.refreshAll();
    }
  }

  findAdjacentPond(gx, gz) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const t = this.world.getTile(gx + dx, gz + dz);
        if (t?.isPond) return t;
      }
    }
    return null;
  }

  throwCarriedStone(pondTile) {
    const p = this.player;
    p.faceTarget(pondTile.gx, pondTile.gz);
    p.carryingStone = false;
    this.ui.setCarrying(false);
    p.actionLock = 0.25;
    p.animName = 'plant';

    this.sceneWorld.throwStoneIntoPond(
      p.wx,
      p.wz,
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
    const p = this.player;
    if (p.actionLock > 0) return;

    if (p.inInterior) {
      this.performContextAction();
      return;
    }

    const target = p.getTargetCoords(useMouse);
    const tile = this.world.getTile(target.gx, target.gz);
    if (!tile) return;

    if (p.carryingStone) {
      if (tile.isPond) {
        this.throwCarriedStone(tile);
      } else {
        this.ui.toast('Walk to the pond to throw the stone, or press [E] to store it.');
      }
      return;
    }

    if (tile.crop && tile.crop.stage >= 4) {
      this.harvestTile(tile);
      return;
    }

    if (tile.isCabin) {
      p.enterInterior();
      return;
    }
    if (tile.isShippingBin) {
      this.ui.openShop('buy');
      return;
    }

    const sel = this.systems.getSelectedItem();
    if (!sel) return;

    p.faceTarget(target.gx, target.gz);

    if (sel.id === 'stone' && tile.isPond) {
      this.systems.consumeItem('stone', 1);
      this.throwCarriedStone(tile);
      this.ui.refreshQuickbar();
      return;
    }

    if (sel.type === 'tool') {
      this.useTool(sel.id, target, tile, isBotAction);
    } else if (sel.type === 'seed') {
      const pg = p.getGridPos();
      const centerTile = isBotAction ? tile : (this.world.getTile(pg.gx, pg.gz) || tile);
      this.plantSeed(sel, centerTile, isBotAction);
    } else if (sel.type === 'sapling') {
      if (this.world.plantSapling(tile.gx, tile.gz, sel.treeType)) {
        this.systems.consumeItem(sel.id, 1);
        this.sceneWorld.syncTileObject(tile);
        p.emitTileUpdate(tile);
        this.audio.play('plant');
        p.actionLock = 0.22;
        p.animName = 'plant';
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
        p.emitTileUpdate(tile);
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

  useTool(toolId, target, tile, isBotAction = false) {
    const p = this.player;
    const tier = this.systems.toolTiers[toolId] || 1;
    const stats = TOOL_TIERS[tier];

    if (toolId === 'watering_can') {
      if (tile.isPond) {
        this.systems.waterLevel = stats.waterCap;
        this.audio.play('water');
        p.actionLock = stats.actionLock;
        p.animName = 'water';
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
      const wateredTiles = [];
      const waterCoords = this.getWaterPatchCoords(target.gx, target.gz, isBotAction);
      for (const [tx, tz] of waterCoords) {
        if (this.systems.waterLevel <= 0) break;
        const t = this.world.getTile(tx, tz);
        if (!t || !this.isTileWaterable(t)) continue;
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
        wateredTiles.push(t);
        wateredAny = true;
      }

      if (wateredAny) {
        p.emitTileUpdates(wateredTiles);
        this.systems.consumeEnergy(stats.energyCost);
        this.audio.play('water');
        p.actionLock = stats.actionLock;
        p.animName = 'water';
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
      if (tile.tree) {
        if (tile.tree.falling) {
          if (this.sceneWorld.activeTrees.has(tile)) return;
          // Recover an orphaned falling tree so it can always be cleared
          tile.tree.falling = false;
          tile.tree.fallAngle = 0;
          if (!tile.tree.isStump && (!Number.isFinite(tile.tree.hp) || tile.tree.hp <= 0)) {
            tile.tree.isStump = true;
            this.sceneWorld.syncTileObject(tile);
            if (this.sceneWorld.onTreeFallComplete) this.sceneWorld.onTreeFallComplete(tile);
            return;
          }
          this.sceneWorld.syncTileObject(tile);
        }

        this.systems.consumeEnergy(stats.energyCost);
        p.actionLock = stats.actionLock;
        p.animName = 'chop';

        if (tile.tree.isStump) {
          const curStumpHp = Number.isFinite(tile.tree.stumpHp) ? tile.tree.stumpHp : 2;
          tile.tree.stumpHp = curStumpHp - stats.power;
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
            p.emitTileUpdate(tile);
            p.emitDropsSync();
          } else {
            p.emitTileUpdate(tile);
          }
        } else {
          const defHp = TREE_TYPES[tile.tree.type]?.hp ?? 5;
          const curHp = Number.isFinite(tile.tree.hp) ? tile.tree.hp : defHp;
          tile.tree.hp = curHp - stats.power;
          tile.tree.hitFlash = 1;
          this.sceneWorld.markTreeActive(tile);
          this.audio.play('chop');
          this.sceneWorld.spawnParticles(tile.gx, tile.gz, 0xd4a468, 8, 2.5, 0.6);
          if (tile.tree.hp <= 0) {
            tile.tree.falling = true;
            this.audio.play('tree_fall');
          } else {
            p.emitTileUpdate(tile);
          }
        }
        this.ui.refreshHUD();
      } else if (tile.prop || tile.decor) {
        this.systems.consumeEnergy(1);
        p.actionLock = stats.actionLock;
        p.animName = 'chop';
        const hadDecor = Boolean(tile.decor);
        if (tile.decor) {
          this.world.spawnDrop(tile.decor.kind === 'lantern' ? 'decor_lantern' : 'decor_fence', 1, tile.gx, tile.gz);
          tile.decor = null;
          this.sceneWorld.syncDrops();
        }
        tile.prop = null;
        tile.state = TILE_STATE.CLEARED;
        this.sceneWorld.syncTileObject(tile);
        p.emitTileUpdate(tile);
        if (hadDecor) p.emitDropsSync();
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
        p.actionLock = stats.actionLock;
        p.animName = 'mine';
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
          if (this.systems.sessionStats) {
            this.systems.sessionStats.destroyedRocks += 1;
          }
          this.sceneWorld.syncTileObject(tile);
          this.sceneWorld.syncDrops();
          this.systems.addXp(def.xp);
          p.emitTileUpdate(tile);
          p.emitDropsSync();
        } else {
          p.emitTileUpdate(tile);
        }
        this.ui.refreshHUD();
      }
      return;
    }

    if (toolId === 'hoe') {
      let hoedAny = false;
      const hoedTiles = [];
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
          hoedTiles.push(t);
          hoedAny = true;
        }
      }
      if (hoedAny) {
        p.emitTileUpdates(hoedTiles);
        this.systems.consumeEnergy(stats.energyCost);
        this.audio.play('hoe');
        p.actionLock = stats.actionLock;
        p.animName = 'dig';
        this.ui.refreshHUD();
      }
    }
  }

  plantSeed(seedItem, tile, isBotAction = false) {
    const p = this.player;
    const cropDef = CROPS[seedItem.cropId];
    const season = this.systems.getCurrentSeason();
    const inSeason = cropDef.seasons.includes(season.id) && season.id !== 'winter';

    const plantable = this.getSeedPatchCoords(tile.gx, tile.gz, isBotAction)
      .map(([gx, gz]) => this.world.getTile(gx, gz))
      .filter((t) => this.isSeedTilePlantable(t));

    if (plantable.length === 0) {
      this.audio.play('error');
      this.ui.toast('Till the land with your Hoe first!', 'warn');
      return;
    }

    const unlimitedSeeds = Boolean(p.options?.devUnlimitedSeeds);
    if (!unlimitedSeeds && !this.systems.consumeItem(seedItem.id, 1)) return;

    let planted = 0;
    const updatedTiles = [];

    for (const t of plantable) {
      const wasWatered = t.state === TILE_STATE.WATERED;
      t.crop = {
        cropUid: this.world.nextUid++,
        cropId: cropDef.id,
        stage: 0,
        progressDays: 0,
        wateredToday: wasWatered,
        sproutTimer: -planted * 0.15,
        daysPlanted: 0,
        wateredDays: 0,
        outOfSeasonExtra: inSeason ? 0 : 1,
        fullyGrown: false,
      };
      t.state = wasWatered ? TILE_STATE.WATERED : TILE_STATE.PLANTED;
      this.sceneWorld.syncTileObject(t, false);
      if (planted < 18 && planted % 3 === 0) {
        this.sceneWorld.spawnParticles(t.gx, t.gz, 0xffe44d, 2, 1.0, 0.08);
      }
      updatedTiles.push(t);
      planted++;
    }

    if (updatedTiles.length > 0) {
      p.emitTileUpdates(updatedTiles);
    }

    if (planted > 0) {
      if (this.systems.sessionStats) {
        this.systems.sessionStats.plantedPlants += planted;
      }
      if (isBotAction && p.bot?.onSeedPlanted) {
        p.bot.onSeedPlanted(cropDef.id);
      }
      this.audio.play('plant');
      p.actionLock = 0.22;
      p.animName = 'plant';
      const extraTag = unlimitedSeeds ? ' (Unlimited)' : '';
      const suffix = inSeason ? `${extraTag}!` : `${extraTag} (out of season: water to grow, +1 day)!`;
      this.ui.toast(`Planted ${planted} ${cropDef.name} seed${planted === 1 ? '' : 's'}${suffix}`, 'good');
      this.ui.refreshQuickbar();
    }
  }

  harvestTile(tile) {
    const p = this.player;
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
    p.actionLock = 0.25;
    p.animName = 'harvest';
    this.sceneWorld.spawnParticles(tile.gx, tile.gz, def.color, 9, 2.0, 0.45);
    this.systems.addXp(def.xp);
    if (this.systems.sessionStats) {
      this.systems.sessionStats.harvestedPlants += 1;
    }
    this.ui.toast(`Harvested +${qty} ${def.name}!`, 'good');

    if (def.regrowDays > 0) {
      const season = this.systems.getCurrentSeason();
      const inSeason = def.seasons.includes(season.id) && season.id !== 'winter';
      tile.crop.stage = def.id === 'strawberry' ? 3 : 2;
      tile.crop.fullyGrown = false;
      tile.crop.outOfSeasonExtra = inSeason ? 0 : 1;
      tile.crop.progressDays = Math.max(0, def.growthDays - def.regrowDays);
      tile.state = tile.crop.wateredToday ? TILE_STATE.WATERED : TILE_STATE.GROWING;
    } else {
      tile.crop = null;
      tile.state = TILE_STATE.HARVESTED;
    }

    this.sceneWorld.syncTileObject(tile);
    p.emitTileUpdate(tile);
    if (droppedExtra) p.emitDropsSync();
    this.ui.refreshAll();
  }
}
