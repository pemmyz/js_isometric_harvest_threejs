import {
  CROPS,
  DEFAULT_BOT_SETTINGS,
  ITEMS,
  ROCK_TYPES,
  TILE_STATE,
  TOOL_TIERS,
  WORLD_SIZE,
} from './Config.js';

export class PlayerBot {
  constructor(player, actions) {
    this.player = player;
    this.actions = actions;

    this.settings = { ...DEFAULT_BOT_SETTINGS };
    this.origin = null;
    this.returnPos = null; // Saved spot to return to after refilling water at the pond
    this.actionCooldown = 0;
    this.status = 'Off';
    this.skipTiles = new Map();
  }

  get world() { return this.player.world; }
  get sceneWorld() { return this.player.sceneWorld; }
  get systems() { return this.player.systems; }
  get ui() { return this.player.ui; }

  tickCooldown(dt) {
    if (this.actionCooldown > 0) this.actionCooldown -= dt;
  }

  onModeChange(enabled, prevEnabled) {
    if (enabled && !prevEnabled) {
      this.recenter(false);
      this.status = 'Starting...';
      this.ui.toast('Bot Mode ON — runs until you turn it off.', 'good');
    } else if (!enabled && prevEnabled) {
      this.origin = null;
      this.returnPos = null;
      this.skipTiles.clear();
      this.player.path = [];
      this.player.moveTarget = null;
      this.status = 'Off';
      this.sceneWorld.setWalkMarker(0, 0, false);
      this.ui.toast('Bot Mode OFF.');
    }
  }

  setSettings(settings) {
    this.settings = { ...DEFAULT_BOT_SETTINGS, ...settings };
    this.skipTiles.clear();
    if (this.player.options.botMode && !this.origin) {
      this.recenter(false);
    }
  }

  recenter(showToast = true) {
    const pg = this.player.getGridPos();
    const size = this.settings.gridSize > 0 ? this.settings.gridSize : 6;
    const half = Math.floor(size / 2);
    this.origin = {
      gx: Math.max(0, Math.min(WORLD_SIZE - size, pg.gx - half)),
      gz: Math.max(0, Math.min(WORLD_SIZE - size, pg.gz - half)),
    };
    this.returnPos = null;
    this.skipTiles.clear();
    this.player.path = [];
    this.player.moveTarget = null;
    if (showToast) {
      const label = this.settings.gridSize > 0 ? `${size}×${size}` : 'Full Map';
      this.ui.toast(`Bot area centered here (${label}).`, 'good');
    }
  }

  reset() {
    this.returnPos = null;
    this.skipTiles.clear();
    if (this.player.options.botMode) this.origin = null;
  }

  clearReturnPos() {
    this.returnPos = null;
  }

  skipTile(gx, gz, durationMs = 10000) {
    this.skipTiles.set(`${gx},${gz}`, performance.now() + durationMs);
  }

  selectTool(toolId) {
    const idx = this.systems.slots.findIndex((s) => s && s.itemId === toolId);
    if (idx >= 0) {
      this.systems.selectedQuickIdx = idx;
      if (idx < 10) this.ui.refreshQuickbar();
    }
  }

  findInSeasonSeedId() {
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

    if (this.player.options?.devUnlimitedSeeds) {
      for (const crop of Object.values(CROPS)) {
        if (crop.seasons.includes(seasonId) && seasonId !== 'winter') {
          return `seed_${crop.id}`;
        }
      }
      return 'seed_turnip';
    }

    return null;
  }

  findNearestPondTile(pg) {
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

  evaluateTile(tile, seedId, now) {
    if (!tile || tile.isCabin || tile.isShippingBin || tile.isPond) return null;
    const skipUntil = this.skipTiles.get(`${tile.gx},${tile.gz}`);
    if (skipUntil && skipUntil > now) return null;
    if (skipUntil) this.skipTiles.delete(`${tile.gx},${tile.gz}`);

    const cfg = this.settings;

    if (cfg.autoHarvest && tile.crop && tile.crop.stage >= 4) {
      return { gx: tile.gx, gz: tile.gz, action: 'harvest', label: 'Harvesting crop' };
    }
    if (cfg.autoWater && this.actions.isTileWaterable(tile)) {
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
      if (this.systems.toolTiers.pickaxe >= reqTier || this.player.options.devFreeMoney) {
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

  scanArea(minX, minZ, maxX, maxZ, pg, seedId, now) {
    let bestTask = null;
    let bestDist = Infinity;

    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const tile = this.world.getTile(tx, tz);
        const task = this.evaluateTile(tile, seedId, now);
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

  executeArrival(t) {
    if (t.isBotReturn) {
      this.returnPos = null;
      const tile = this.world.getTile(t.gx, t.gz);
      if (t.resumeWater && this.actions.isTileWaterable(tile) && this.systems.waterLevel > 0) {
        this.selectTool('watering_can');
        this.player.hoveredTile = { gx: t.gx, gz: t.gz };
        this.actions.performPrimaryAction(true, true);
      }
      this.actionCooldown = 0.08;
      return;
    }

    if (t.botAction === 'harvest') {
      this.actions.harvestTile(this.world.getTile(t.gx, t.gz));
    } else if (
      ITEMS[t.botTool]?.type === 'seed' &&
      this.systems.getItemCount(t.botTool) <= 0 &&
      this.player.options?.devUnlimitedSeeds
    ) {
      this.actions.plantSeed(ITEMS[t.botTool], this.world.getTile(t.gx, t.gz), true);
    } else {
      this.actions.performPrimaryAction(true, true);
    }
    this.actionCooldown = 0.08;
  }

  update() {
    const p = this.player;
    if (!this.origin) this.recenter(false);
    if (p.path.length > 0 || p.moveTarget) return;

    const now = performance.now();
    const pg = p.getGridPos();
    const cfg = this.settings;

    // After refilling water, walk back to where the bot left off before scanning near the pond
    if (this.returnPos && this.systems.waterLevel > 0) {
      const ret = this.returnPos;
      const targetTile = this.world.getTile(ret.targetGx, ret.targetGz);
      const canResumeWater = this.actions.isTileWaterable(targetTile);
      let returnGx = canResumeWater ? ret.targetGx : ret.gx;
      let returnGz = canResumeWater ? ret.targetGz : ret.gz;
      let resumeWater = canResumeWater;

      const returnWorld = this.sceneWorld.gridToWorld(returnGx, returnGz);
      const distReturn = Math.hypot(returnWorld.x - p.wx, returnWorld.z - p.wz);

      if (distReturn <= 2.1) {
        this.executeArrival({
          gx: returnGx,
          gz: returnGz,
          isBotReturn: true,
          resumeWater,
        });
        return;
      }

      let path = this.world.findPathAStar(pg.gx, pg.gz, returnGx, returnGz, true);
      if ((!path || path.length === 0) && (returnGx !== ret.gx || returnGz !== ret.gz)) {
        returnGx = ret.gx;
        returnGz = ret.gz;
        resumeWater = false;
        path = this.world.findPathAStar(pg.gx, pg.gz, returnGx, returnGz, true);
      }

      if (path && path.length > 0) {
        const destWorld = this.sceneWorld.gridToWorld(returnGx, returnGz);
        this.status = `Returning to farm (${returnGx},${returnGz})`;
        p.path = path;
        p.moveTarget = {
          wx: destWorld.x,
          wz: destWorld.z,
          gx: returnGx,
          gz: returnGz,
          interactOnArrive: true,
          isBotTask: true,
          isBotReturn: true,
          resumeWater,
          stuckTimer: 0,
        };
        return;
      }

      // Unreachable return spot — clear so the bot doesn't get stuck
      this.returnPos = null;
    }

    const seedId = cfg.autoPlant ? this.findInSeasonSeedId() : null;

    let bestTask = null;

    if (cfg.gridSize > 0 && this.origin) {
      const ox = this.origin.gx;
      const oz = this.origin.gz;
      const maxX = Math.min(WORLD_SIZE - 1, ox + cfg.gridSize - 1);
      const maxZ = Math.min(WORLD_SIZE - 1, oz + cfg.gridSize - 1);
      bestTask = this.scanArea(ox, oz, maxX, maxZ, pg, seedId, now);

      if (!bestTask && cfg.continuousMode) {
        bestTask = this.scanArea(0, 0, WORLD_SIZE - 1, WORLD_SIZE - 1, pg, seedId, now);
      }
    } else {
      bestTask = this.scanArea(0, 0, WORLD_SIZE - 1, WORLD_SIZE - 1, pg, seedId, now);
    }

    if (!bestTask) {
      this.status = 'Waiting (no tasks)';
      this.actionCooldown = 0.6;
      return;
    }

    if (bestTask.tool === 'watering_can' && this.systems.waterLevel <= 0) {
      const pond = this.findNearestPondTile(pg);
      if (!pond) {
        this.status = 'Waiting (no pond)';
        this.actionCooldown = 0.6;
        return;
      }
      if (!this.returnPos) {
        this.returnPos = {
          gx: pg.gx,
          gz: pg.gz,
          targetGx: bestTask.gx,
          targetGz: bestTask.gz,
        };
      }
      bestTask = { gx: pond.gx, gz: pond.gz, action: 'tool', tool: 'watering_can', label: 'Refilling water' };
    }

    if (bestTask.action === 'tool' && bestTask.tool !== seedId && !bestTask.label.includes('Refilling')) {
      const tier = this.systems.toolTiers[bestTask.tool] || 1;
      const cost = TOOL_TIERS[tier]?.energyCost || 3;
      if (!this.systems.hasEnergy(cost)) {
        this.status = 'Low energy — waiting';
        this.actionCooldown = 0.6;
        return;
      }
    }

    this.status = `${bestTask.label} (${bestTask.gx},${bestTask.gz})`;

    if (bestTask.action === 'tool') {
      this.selectTool(bestTask.tool);
    }

    const targetWorld = this.sceneWorld.gridToWorld(bestTask.gx, bestTask.gz);
    const distWorld = Math.hypot(targetWorld.x - p.wx, targetWorld.z - p.wz);

    if (distWorld <= 2.1) {
      p.hoveredTile = { gx: bestTask.gx, gz: bestTask.gz };
      this.executeArrival({
        gx: bestTask.gx,
        gz: bestTask.gz,
        botAction: bestTask.action,
        botTool: bestTask.tool,
      });
    } else {
      const path = this.world.findPathAStar(pg.gx, pg.gz, bestTask.gx, bestTask.gz, true);
      if (path && path.length > 0) {
        p.path = path;
      } else {
        this.skipTile(bestTask.gx, bestTask.gz, 10000);
        p.path = [];
        this.actionCooldown = 0.15;
        return;
      }
      p.moveTarget = {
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
}
