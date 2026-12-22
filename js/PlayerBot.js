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
    this.center = null; // Exact starting tile; bot clears an expanding circle around it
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
      this.center = null;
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
    if (this.player.options.botMode && !this.center) {
      this.recenter(false);
    }
  }

  recenter(showToast = true) {
    const pg = this.player.getGridPos();
    this.center = { gx: pg.gx, gz: pg.gz };
    this.returnPos = null;
    this.skipTiles.clear();
    this.player.path = [];
    this.player.moveTarget = null;
    if (showToast) {
      const label = this.settings.gridSize > 0
        ? `radius ${this.settings.gridSize / 2}`
        : 'Full Map';
      this.ui.toast(`Bot circle centered here (${label}).`, 'good');
    }
  }

  reset() {
    this.returnPos = null;
    this.skipTiles.clear();
    if (this.player.options.botMode) this.center = null;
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

  _canClearObstacle(tile) {
    if (!tile || tile.isPond || tile.isCabin || tile.isShippingBin) return false;
    if (tile.decor && tile.decor.kind === 'fence') return false;
    if (tile.tree) return true;
    if (tile.rock) {
      const reqTier = ROCK_TYPES[tile.rock.type].minTier;
      return this.systems.toolTiers.pickaxe >= reqTier || Boolean(this.player.options.devFreeMoney);
    }
    return Boolean(tile.prop);
  }

  _findBlockerTask(pg, goalGx, goalGz, labelPrefix = 'Clearing path') {
    const passable = (x, z) => this.world.isWalkable(x, z) || this._canClearObstacle(this.world.getTile(x, z));
    const stepCost = (x, z) => (this.world.isWalkable(x, z) ? 0 : 25);
    const path = this.world.findPathAStar(
      pg.gx,
      pg.gz,
      goalGx,
      goalGz,
      true,
      this.world.size * this.world.size,
      passable,
      stepCost
    );
    if (!path) return null;

    const blockerNode = path.find((n) => !this.world.isWalkable(n.gx, n.gz));
    if (!blockerNode) return null;

    const tile = this.world.getTile(blockerNode.gx, blockerNode.gz);
    if (!tile) return null;
    if (tile.tree) return { gx: tile.gx, gz: tile.gz, action: 'tool', tool: 'axe', label: labelPrefix };
    if (tile.rock) return { gx: tile.gx, gz: tile.gz, action: 'tool', tool: 'pickaxe', label: labelPrefix };
    if (tile.prop) return { gx: tile.gx, gz: tile.gz, action: 'tool', tool: 'axe', label: labelPrefix };
    return null;
  }

  findReachablePondRoute(pg, now) {
    const candidates = [];
    for (const tile of this.world.tiles) {
      if (!tile.isPond) continue;
      // Only consider pond shoreline tiles with at least one non-pond neighbor
      let isEdge = false;
      for (let dz = -1; dz <= 1 && !isEdge; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          const n = this.world.getTile(tile.gx + dx, tile.gz + dz);
          if (n && !n.isPond) {
            isEdge = true;
            break;
          }
        }
      }
      if (!isEdge) continue;

      const skipUntil = this.skipTiles.get(`${tile.gx},${tile.gz}`);
      if (skipUntil && skipUntil > now) continue;
      if (skipUntil) this.skipTiles.delete(`${tile.gx},${tile.gz}`);

      candidates.push({ tile, dist: Math.hypot(tile.gx - pg.gx, tile.gz - pg.gz) });
    }

    candidates.sort((a, b) => a.dist - b.dist);

    // 1. Try full-map walkable path to any reachable shoreline pond tile
    for (const { tile } of candidates) {
      const path = this.world.findPathAStar(pg.gx, pg.gz, tile.gx, tile.gz, true);
      if (path) {
        return { pond: tile, path, blocker: null };
      }
    }

    // 2. No open path — find the minimal obstacle to clear toward the nearest pond shoreline
    for (const { tile } of candidates) {
      const blocker = this._findBlockerTask(pg, tile.gx, tile.gz, 'Clearing path to pond');
      if (blocker) {
        return { pond: tile, path: null, blocker };
      }
    }

    return null;
  }

  _canFitItem(itemId) {
    const def = ITEMS[itemId];
    if (!def) return false;
    if (def.type !== 'tool' && this.systems.slots.some((s) => s && s.itemId === itemId)) {
      return true;
    }
    return this.systems.slots.some((s) => !s);
  }

  findNearestDrop(center, maxRadius, pg, now) {
    const maxR2 = Number.isFinite(maxRadius) ? maxRadius * maxRadius : Infinity;
    let bestDrop = null;
    let bestDist = Infinity;

    for (const drop of this.world.droppedItems) {
      if (!this._canFitItem(drop.itemId)) continue;
      const gx = Math.max(0, Math.min(WORLD_SIZE - 1, Math.floor(drop.gx)));
      const gz = Math.max(0, Math.min(WORLD_SIZE - 1, Math.floor(drop.gz)));
      const dx = gx - center.gx;
      const dz = gz - center.gz;
      if (dx * dx + dz * dz > maxR2) continue;

      const skipKey = `drop_${drop.uid}`;
      const skipUntil = this.skipTiles.get(skipKey);
      if (skipUntil && skipUntil > now) continue;
      if (skipUntil) this.skipTiles.delete(skipKey);

      const d = Math.hypot(drop.gx - pg.gx, drop.gz - pg.gz);
      if (d < bestDist) {
        bestDist = d;
        bestDrop = {
          gx,
          gz,
          dropUid: drop.uid,
          action: 'collect',
          label: `Collecting ${ITEMS[drop.itemId]?.name || drop.itemId}`,
        };
      }
    }

    return bestDrop;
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
    if (cfg.autoWater && !this.systems.isRaining && this.actions.isTileWaterable(tile)) {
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

  scanCircle(center, maxRadius, pg, seedId, now) {
    const bounded = Number.isFinite(maxRadius);
    const rCeil = bounded ? Math.ceil(maxRadius) : WORLD_SIZE;
    const minX = Math.max(0, Math.floor(center.gx - rCeil));
    const maxX = Math.min(WORLD_SIZE - 1, Math.ceil(center.gx + rCeil));
    const minZ = Math.max(0, Math.floor(center.gz - rCeil));
    const maxZ = Math.min(WORLD_SIZE - 1, Math.ceil(center.gz + rCeil));
    const maxR2 = bounded ? maxRadius * maxRadius : Infinity;

    let bestTask = null;
    let bestScore = Infinity;

    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const dx = tx - center.gx;
        const dz = tz - center.gz;
        const d2 = dx * dx + dz * dz;
        if (d2 > maxR2) continue;

        const tile = this.world.getTile(tx, tz);
        const task = this.evaluateTile(tile, seedId, now);
        if (!task) continue;

        // Clear concentric circle rings outward from the starting spot;
        // within the same ring, pick the tile closest to the player.
        const ring = Math.floor(Math.sqrt(d2));
        const playerDist = Math.hypot(tx - pg.gx, tz - pg.gz);
        const score = ring * 1000 + playerDist;

        if (score < bestScore) {
          bestScore = score;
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
      if (t.resumeWater && !this.systems.isRaining && this.actions.isTileWaterable(tile) && this.systems.waterLevel > 0) {
        this.selectTool('watering_can');
        this.player.hoveredTile = { gx: t.gx, gz: t.gz };
        this.actions.performPrimaryAction(true, true);
      }
      this.actionCooldown = 0.08;
      return;
    }

    if (t.isBotCollect) {
      const before = this.world.droppedItems.length;
      this.player.collectNearbyDrops(1.8);
      if (t.dropUid !== undefined && this.world.droppedItems.length === before) {
        const stillThere = this.world.droppedItems.some((d) => d.uid === t.dropUid);
        if (stillThere) this.skipTiles.set(`drop_${t.dropUid}`, performance.now() + 10000);
      }
      this.actionCooldown = 0.06;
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
    if (!this.center) this.recenter(false);
    if (p.path.length > 0 || p.moveTarget) return;

    const now = performance.now();
    const pg = p.getGridPos();
    const cfg = this.settings;
    const seedId = cfg.autoPlant ? this.findInSeasonSeedId() : null;

    // After refilling water, walk back to where the bot left off before scanning near the pond
    if (this.returnPos && this.systems.waterLevel > 0) {
      const ret = this.returnPos;
      const targetTile = this.world.getTile(ret.targetGx, ret.targetGz);
      const canResumeWater = !this.systems.isRaining && this.actions.isTileWaterable(targetTile);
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
      if (!path && (returnGx !== ret.gx || returnGz !== ret.gz)) {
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

      if (path && path.length === 0) {
        this.executeArrival({
          gx: returnGx,
          gz: returnGz,
          isBotReturn: true,
          resumeWater,
        });
        return;
      }

      // If no open walkable route back exists, chop/mine/clear the blocking obstacle (keeping returnPos)
      const blocker = this._findBlockerTask(pg, returnGx, returnGz, 'Clearing return path');
      if (blocker) {
        this._dispatchTask(blocker, seedId, pg, p, now);
        return;
      }

      // Truly unreachable (e.g. walled in by fences/boulders)
      this.returnPos = null;
    }

    const maxRadius = cfg.gridSize > 0 ? cfg.gridSize / 2 : Infinity;

    let bestTask = null;

    if (cfg.autoCollect) {
      bestTask = this.findNearestDrop(this.center, maxRadius, pg, now);
    }
    if (!bestTask) {
      bestTask = this.scanCircle(this.center, maxRadius, pg, seedId, now);
    }

    if (!bestTask && cfg.continuousMode && Number.isFinite(maxRadius)) {
      if (cfg.autoCollect) {
        bestTask = this.findNearestDrop(this.center, Infinity, pg, now);
      }
      if (!bestTask) {
        bestTask = this.scanCircle(this.center, Infinity, pg, seedId, now);
      }
    }

    if (!bestTask) {
      this.status = 'Waiting (no tasks)';
      this.actionCooldown = 0.6;
      return;
    }

    let refillPath = null;
    if (bestTask.tool === 'watering_can' && this.systems.waterLevel <= 0) {
      if (!this.returnPos) {
        this.returnPos = {
          gx: pg.gx,
          gz: pg.gz,
          targetGx: bestTask.gx,
          targetGz: bestTask.gz,
        };
      }
      const route = this.findReachablePondRoute(pg, now);
      if (!route) {
        this.status = 'Waiting (no path to pond)';
        this.actionCooldown = 0.6;
        return;
      }
      if (route.blocker) {
        bestTask = route.blocker;
      } else {
        refillPath = route.path;
        bestTask = { gx: route.pond.gx, gz: route.pond.gz, action: 'tool', tool: 'watering_can', label: 'Refilling water' };
      }
    }

    this._dispatchTask(bestTask, seedId, pg, p, now, refillPath);
  }

  _dispatchTask(bestTask, seedId, pg, p, now, precomputedPath = null) {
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

    if (distWorld <= (bestTask.action === 'collect' ? 1.5 : 2.1)) {
      p.hoveredTile = { gx: bestTask.gx, gz: bestTask.gz };
      this.executeArrival({
        gx: bestTask.gx,
        gz: bestTask.gz,
        botAction: bestTask.action,
        botTool: bestTask.tool,
        isBotCollect: bestTask.action === 'collect',
        dropUid: bestTask.dropUid,
      });
    } else {
      const path = precomputedPath ?? this.world.findPathAStar(pg.gx, pg.gz, bestTask.gx, bestTask.gz, true);
      if (path && path.length > 0) {
        p.path = path;
      } else if (path && path.length === 0) {
        p.hoveredTile = { gx: bestTask.gx, gz: bestTask.gz };
        this.executeArrival({
          gx: bestTask.gx,
          gz: bestTask.gz,
          botAction: bestTask.action,
          botTool: bestTask.tool,
          isBotCollect: bestTask.action === 'collect',
          dropUid: bestTask.dropUid,
        });
        return;
      } else {
        if (bestTask.action === 'collect' && bestTask.dropUid !== undefined) {
          this.skipTiles.set(`drop_${bestTask.dropUid}`, now + 10000);
        } else {
          this.skipTile(bestTask.gx, bestTask.gz, 10000);
        }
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
        isBotCollect: bestTask.action === 'collect',
        dropUid: bestTask.dropUid,
        botAction: bestTask.action,
        botTool: bestTask.tool,
        stuckTimer: 0,
      };
    }
  }
}
