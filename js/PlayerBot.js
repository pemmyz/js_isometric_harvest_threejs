// --- PlayerBot.js ---

import {
  CROPS,
  DEFAULT_BOT_SETTINGS,
  ITEMS,
  ROCK_TYPES,
  TILE_STATE,
  TOOL_TIERS,
} from './Config.js';

export class PlayerBot {
  constructor(player, actions) {
    this.player = player;
    this.actions = actions;

    this.settings = { ...DEFAULT_BOT_SETTINGS };
    this.center = null; // Exact starting tile; bot clears an expanding circle around it
    this.returnPos = null; // Saved spot to return to after refilling water at the pond
    this.sleepPhase = 'none'; // 'none' | 'to_bed' | 'to_exit'
    this.goHomeRequested = false;
    this.sleepStuckTimer = 0;
    this.sleepClearingActive = false;
    this.sleepRerouteDone = false;
    this.lastSleepCheckPos = null;
    this.lastSleepNextStep = null;
    this.sleepClearAnchor = null;
    this.sleepClearBlockerCount = 0;
    this.sleepAvoidKeys = new Map();
    this.actionCooldown = 0;
    this.status = 'Off';
    this.skipTiles = new Map();
    this.dropRetries = new Map();
    this.dropClearTask = null;
    this.plantCycleIdx = 0;
  }

  get world() { return this.player.world; }
  get sceneWorld() { return this.player.sceneWorld; }
  get systems() { return this.player.systems; }
  get ui() { return this.player.ui; }

  tickCooldown(dt) {
    if (this.actionCooldown > 0) this.actionCooldown -= dt;
  }

  _resetSleepStuck() {
    this.sleepStuckTimer = 0;
    this.sleepClearingActive = false;
    this.sleepRerouteDone = false;
    this.lastSleepCheckPos = null;
    this.lastSleepNextStep = null;
    this.sleepClearAnchor = null;
    this.sleepClearBlockerCount = 0;
  }

  onModeChange(enabled, prevEnabled) {
    if (enabled && !prevEnabled) {
      this.recenter(false);
      this.status = 'Starting...';
      this.ui.toast('Bot Mode ON — runs until you turn it off.', 'good');
    } else if (!enabled && prevEnabled) {
      this.center = null;
      this.returnPos = null;
      this.sleepPhase = 'none';
      this.goHomeRequested = false;
      this._resetSleepStuck();
      this.sleepAvoidKeys.clear();
      this.skipTiles.clear();
      this.dropRetries.clear();
      this.dropClearTask = null;
      this.player.path = [];
      this.player.moveTarget = null;
      this.player.interiorTarget = null;
      this.status = 'Off';
      this.sceneWorld.setWalkMarker(0, 0, false);
      this.ui.toast('Bot Mode OFF.');
    }
  }

  setSettings(settings) {
    this.settings = { ...DEFAULT_BOT_SETTINGS, ...settings };
    if (this.settings.plantCrop !== 'alternate') {
      this.plantCycleIdx = 0;
    }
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
    this.dropRetries.clear();
    this.dropClearTask = null;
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
    this.sleepPhase = 'none';
    this.goHomeRequested = false;
    this._resetSleepStuck();
    this.sleepAvoidKeys.clear();
    this.skipTiles.clear();
    this.dropRetries.clear();
    this.dropClearTask = null;
    this.plantCycleIdx = 0;
    if (this.player.options.botMode) this.center = null;
  }

  goHome() {
    if (this.player.inInterior) {
      this.goHomeRequested = false;
      this.status = 'Already at cabin';
      this.ui.toast('Already inside the Cozy Cabin.');
      return false;
    }
    this.goHomeRequested = true;
    this.returnPos = null;
    this.dropClearTask = null;
    this.player.path = [];
    this.player.moveTarget = null;
    this.sceneWorld.setWalkMarker(0, 0, false);
    this.status = 'Going home to cabin';
    const pg = this.player.getGridPos();
    this._tryNightSleep(pg);
    return true;
  }

  updateGoHome() {
    const p = this.player;
    if (!this.goHomeRequested || p.inInterior) return;

    const pg = p.getGridPos();
    if (this.sleepClearingActive && this._stepSleepClearing(pg)) {
      return;
    }

    if (p.path.length > 0 || p.moveTarget) return;

    if (!this._tryNightSleep(pg)) {
      this.status = 'Cannot reach cabin';
      this.actionCooldown = 0.5;
    }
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

  onSeedPlanted(cropId) {
    if (this.settings.plantCrop !== 'alternate') return;
    const order = Object.keys(CROPS);
    const idx = order.indexOf(cropId);
    if (idx >= 0) {
      this.plantCycleIdx = (idx + 1) % order.length;
    } else {
      this.plantCycleIdx = (this.plantCycleIdx + 1) % order.length;
    }
  }

  findInSeasonSeedId() {
    const chosen = this.settings.plantCrop;
    if (chosen === 'alternate') {
      const order = Object.keys(CROPS);
      const startIdx = ((this.plantCycleIdx % order.length) + order.length) % order.length;
      for (let offset = 0; offset < order.length; offset++) {
        const cropId = order[(startIdx + offset) % order.length];
        const targetSeedId = `seed_${cropId}`;
        if (this.systems.getItemCount(targetSeedId) > 0 || this.player.options?.devUnlimitedSeeds) {
          return targetSeedId;
        }
      }
      return null;
    }

    if (chosen && chosen !== 'auto') {
      const targetSeedId = `seed_${chosen}`;
      if (this.systems.getItemCount(targetSeedId) > 0 || this.player.options?.devUnlimitedSeeds) {
        return targetSeedId;
      }
      return null;
    }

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
    const trapped = this._findPlayerBlockingObstacle(labelPrefix);
    if (trapped) return trapped;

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
    if (tile.tree || tile.rock || tile.prop || tile.decor) {
      return this._makeBreakTask(tile, labelPrefix);
    }
    return null;
  }

  _enterHouseToSleep() {
    const manualGoHome = this.goHomeRequested;
    this.goHomeRequested = false;
    this.returnPos = null;
    this.player.path = [];
    this.player.moveTarget = null;
    this.sceneWorld.setWalkMarker(0, 0, false);

    if (this.player.isP2) {
      this._resetSleepStuck();
      this.status = 'At cabin';
      this.ui.toast('P2 arrived at Cozy Cabin.');
      this.actionCooldown = 0.25;
      return;
    }

    const shouldAutoSleep =
      Boolean(this.player.options.botMode) &&
      this.settings.autoSleep &&
      this.systems.minutesOfDay >= 19.5 * 60;

    this.sleepPhase = shouldAutoSleep ? 'to_bed' : 'none';
    this.status = shouldAutoSleep
      ? 'Entering cabin to sleep'
      : manualGoHome
        ? 'Arrived home'
        : 'Entering cabin';
    this.player.enterInterior();
    this.actionCooldown = 0.25;
  }

  onArriveBed() {
    this._resetSleepStuck();
    this.status = 'Sleeping in bed';
    if (this.ui.onSleepConfirm) {
      this.ui.onSleepConfirm();
    }
    this.sleepPhase = 'to_exit';
    this.actionCooldown = 0.6;
  }

  onArriveExit() {
    this.sleepPhase = 'none';
    this._resetSleepStuck();
    this.player.exitInterior();
    this.status = 'Resuming farm work';
    this.actionCooldown = 0.2;
  }

  updateInterior() {
    const p = this.player;

    if (this.sleepPhase === 'none') {
      if (this.settings.autoSleep && this.systems.minutesOfDay >= 19.5 * 60) {
        this.sleepPhase = 'to_bed';
      } else {
        return false;
      }
    }

    if (this.actionCooldown > 0) return true;

    // If midnight faint already advanced to morning while inside, head back out
    if (this.sleepPhase === 'to_bed' && this.systems.minutesOfDay < 19.5 * 60) {
      this.sleepPhase = 'to_exit';
    }

    if (this.sleepPhase === 'to_bed') {
      this.status = 'Walking to bed';
      if (!p.interiorTarget) {
        const distBed = Math.hypot(p.wx + 1.0, p.wz + 0.9);
        const nearBed = Math.hypot(p.wx + 2.2, p.wz + 0.9) < 1.55;
        if (distBed <= 0.25 || nearBed) {
          this.onArriveBed();
        } else if (p.wx < -1.35 && p.wz > -0.25) {
          p.interiorTarget = { wx: 0, wz: 0.4, onArrive: null, stuckTimer: 0 };
          this.sceneWorld.setWalkMarker(0, 0.4, true);
        } else {
          p.interiorTarget = { wx: -1.0, wz: -0.9, onArrive: 'bot_bed', stuckTimer: 0 };
          this.sceneWorld.setWalkMarker(-1.0, -0.9, true);
        }
      }
      return true;
    }

    if (this.sleepPhase === 'to_exit') {
      this.status = 'Leaving cabin to resume work';
      if (!p.interiorTarget) {
        const distExit = Math.hypot(p.wx, p.wz - 2.2);
        if (distExit <= 0.28) {
          this.onArriveExit();
        } else if (p.wx < -1.35 && p.wz < -0.25) {
          p.interiorTarget = { wx: 0, wz: 0.4, onArrive: null, stuckTimer: 0 };
          this.sceneWorld.setWalkMarker(0, 0.4, true);
        } else {
          p.interiorTarget = { wx: 0, wz: 2.2, onArrive: 'bot_exit', stuckTimer: 0 };
          this.sceneWorld.setWalkMarker(0, 2.2, true);
        }
      }
      return true;
    }

    return false;
  }

  _tryNightSleep(pg) {
    const nightSleep = this.settings.autoSleep && this.systems.minutesOfDay >= 19.5 * 60;
    if (!this.goHomeRequested && !nightSleep) {
      return false;
    }

    this.returnPos = null;

    if (this.world.isNearCabin(pg.gx, pg.gz)) {
      this._enterHouseToSleep();
      return true;
    }

    const trapped = this._findPlayerBlockingObstacle('Clearing blocking');
    if (trapped) {
      this._dispatchTask(trapped, null, pg, this.player, performance.now());
      return true;
    }

    const cabinGx = this.world.cabinOrigin.gx;
    const cabinGz = this.world.cabinOrigin.gz + 1;
    const path = this.world.findPathAStar(pg.gx, pg.gz, cabinGx, cabinGz, true);

    if (path && path.length > 0) {
      const targetWorld = this.sceneWorld.gridToWorld(cabinGx, cabinGz);
      this.status = this.goHomeRequested && !nightSleep
        ? 'Going home to cabin'
        : 'Going home to sleep';
      this.player.path = path;
      this.player.moveTarget = {
        wx: targetWorld.x,
        wz: targetWorld.z,
        gx: cabinGx,
        gz: cabinGz,
        interactOnArrive: true,
        isBotTask: true,
        isBotSleep: true,
        stuckTimer: 0,
      };
      return true;
    }

    if (path && path.length === 0) {
      this._enterHouseToSleep();
      return true;
    }

    const blocker = this._findBlockerTask(pg, cabinGx, cabinGz, 'Clearing path to cabin');
    if (blocker) {
      this._dispatchTask(blocker, null, pg, this.player, performance.now());
      return true;
    }

    return false;
  }

  _isReturningHome(pg) {
    const nightSleep = Boolean(this.settings.autoSleep) && this.systems.minutesOfDay >= 19.5 * 60;
    return (
      (this.goHomeRequested || nightSleep) &&
      !this.player.inInterior &&
      !this.world.isNearCabin(pg.gx, pg.gz)
    );
  }

  _canBreakTile(tile) {
    if (!tile || tile.isPond || tile.isCabin || tile.isShippingBin) return false;
    if (tile.tree) return Boolean(tile.tree.isStump || !tile.tree.falling);
    if (tile.rock) {
      const reqTier = ROCK_TYPES[tile.rock.type].minTier;
      return this.systems.toolTiers.pickaxe >= reqTier || Boolean(this.player.options.devFreeMoney);
    }
    return Boolean(tile.prop || tile.decor);
  }

  _makeBreakTask(tile, prefix = 'Clearing nearby') {
    let tool = 'axe';
    let label = `${prefix} obstacle`;
    if (tile.tree) {
      tool = 'axe';
      label = tile.tree.isStump ? `${prefix} stump` : `${prefix} tree`;
    } else if (tile.rock) {
      tool = 'pickaxe';
      label = `${prefix} stone`;
    } else if (tile.prop) {
      tool = 'axe';
      label = `${prefix} brush`;
    } else if (tile.decor) {
      tool = 'axe';
      label = `${prefix} fence`;
    }
    return {
      gx: tile.gx,
      gz: tile.gz,
      action: 'tool',
      tool,
      label,
      isPropOnly: Boolean(!tile.tree && !tile.rock && tile.prop),
    };
  }

  _findPlayerBlockingObstacle(prefix = 'Clearing blocking') {
    const p = this.player;
    const r = 0.28; // slightly larger than PlayerController's 0.26 hitbox half-size
    const checks = [
      [p.wx, p.wz],
      [p.wx - r, p.wz - r],
      [p.wx + r, p.wz - r],
      [p.wx - r, p.wz + r],
      [p.wx + r, p.wz + r],
    ];
    const seen = new Set();

    for (const [cx, cz] of checks) {
      const g = this.sceneWorld.worldToGrid(cx, cz);
      const key = `${g.gx},${g.gz}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const tile = this.world.getTile(g.gx, g.gz);
      if (!this._canBreakTile(tile)) continue;

      return this._makeBreakTask(tile, prefix);
    }
    return null;
  }

  _countNearbyBlockers(pg) {
    let count = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tile = this.world.getTile(pg.gx + dx, pg.gz + dz);
        if (this._canBreakTile(tile)) count++;
      }
    }
    return count;
  }

  _findNearbyBreakable(pg) {
    const trapped = this._findPlayerBlockingObstacle('Clearing blocking');
    if (trapped) return trapped;

    const p = this.player;
    let best = null;
    let bestScore = Infinity;

    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const tx = pg.gx + dx;
        const tz = pg.gz + dz;
        const tile = this.world.getTile(tx, tz);
        if (!this._canBreakTile(tile)) continue;

        const wp = this.sceneWorld.gridToWorld(tx, tz);
        const dist = Math.hypot(wp.x - p.wx, wp.z - p.wz);
        if (dist > 2.45) continue; // stay within getTargetCoords(true) reach

        const ring = Math.max(Math.abs(dx), Math.abs(dz));
        const score = ring * 10 + dist;
        if (score < bestScore) {
          bestScore = score;
          best = this._makeBreakTask(tile, 'Clearing nearby');
        }
      }
    }
    return best;
  }

  _stepSleepClearing(pg) {
    const p = this.player;
    if (!this._isReturningHome(pg)) {
      this._resetSleepStuck();
      return false;
    }

    const target = this._findNearbyBreakable(pg);
    if (!target) {
      let hasFalling = false;
      for (let dz = -2; dz <= 2 && !hasFalling; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const t = this.world.getTile(pg.gx + dx, pg.gz + dz);
          if (t?.tree?.falling) {
            hasFalling = true;
            break;
          }
        }
      }
      if (hasFalling) {
        this.status = 'Waiting for falling tree';
        this.actionCooldown = 0.15;
        return true;
      }
      // Keep sleepStuckTimer running so the 15s A* reroute still triggers
      this.sleepClearingActive = false;
      this.status = 'No breakable obstacle nearby — waiting to reroute';
      return false;
    }

    const tier = this.systems.toolTiers[target.tool] || 1;
    const cost = target.isPropOnly ? 1 : (TOOL_TIERS[tier]?.energyCost || 3);
    if (!this.systems.hasEnergy(cost)) {
      this.status = 'Stuck returning home — low energy';
      this.actionCooldown = 0.5;
      return true;
    }

    this.status = `${target.label} (${target.gx},${target.gz})`;
    this.selectTool(target.tool);
    p.hoveredTile = { gx: target.gx, gz: target.gz };
    this.actions.performPrimaryAction(true, true);
    this.actionCooldown = 0.08;
    return true;
  }

  _getCabinGoalCandidates() {
    const { gx, gz } = this.world.cabinOrigin;
    return [
      { gx, gz: gz + 2 },
      { gx: gx + 1, gz: gz + 2 },
      { gx, gz: gz + 1 },
      { gx: gx + 2, gz: gz + 1 },
      { gx: gx + 2, gz },
      { gx: gx - 1, gz: gz + 1 },
      { gx: gx - 1, gz },
      { gx, gz: gz - 1 },
      { gx: gx + 1, gz: gz - 1 },
    ].filter((c) => this.world.inBounds(c.gx, c.gz));
  }

  _tryRerouteHome(pg) {
    const p = this.player;
    const now = performance.now();

    for (const [k, exp] of this.sleepAvoidKeys.entries()) {
      if (exp <= now) this.sleepAvoidKeys.delete(k);
    }

    if (this.lastSleepNextStep) {
      this.sleepAvoidKeys.set(`${this.lastSleepNextStep.gx},${this.lastSleepNextStep.gz}`, now + 20000);
    }

    const stepCost = (x, z) => (this.sleepAvoidKeys.get(`${x},${z}`) > now ? 40 : 0);
    const candidates = this._getCabinGoalCandidates();

    let bestGoal = null;
    let bestPath = null;
    let bestScore = Infinity;

    // 1. Try a fresh walkable A* route avoiding previously stuck tiles
    for (const goal of candidates) {
      const path = this.world.findPathAStar(
        pg.gx,
        pg.gz,
        goal.gx,
        goal.gz,
        true,
        this.world.size * this.world.size,
        null,
        stepCost
      );
      if (!path) continue;
      if (path.length === 0) {
        this._enterHouseToSleep();
        return true;
      }
      const firstPenalty = this.sleepAvoidKeys.get(`${path[0].gx},${path[0].gz}`) > now ? 100 : 0;
      const score = path.length + firstPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestGoal = goal;
        bestPath = path;
      }
    }

    if (bestPath && bestGoal) {
      const targetWorld = this.sceneWorld.gridToWorld(bestGoal.gx, bestGoal.gz);
      this.sleepClearingActive = false;
      this.sleepRerouteDone = false;
      this.sleepStuckTimer = 0;
      this.lastSleepCheckPos = { wx: p.wx, wz: p.wz };
      this.lastSleepNextStep = bestPath[0] ? { gx: bestPath[0].gx, gz: bestPath[0].gz } : null;
      this.status = 'Stuck 15s — trying new A* route home';
      this.ui.toast('Rerouting home via new A* path...');
      p.path = bestPath;
      p.moveTarget = {
        wx: targetWorld.x,
        wz: targetWorld.z,
        gx: bestGoal.gx,
        gz: bestGoal.gz,
        interactOnArrive: true,
        isBotTask: true,
        isBotSleep: true,
        stuckTimer: 0,
      };
      this.actionCooldown = 0.05;
      return true;
    }

    // 2. Fallback: find a breakable blocker along an alternate cabin path
    for (const goal of candidates) {
      const blocker = this._findBlockerTask(pg, goal.gx, goal.gz, 'Clearing new path home');
      if (blocker) {
        this.sleepClearingActive = false;
        this.sleepRerouteDone = false;
        this.sleepStuckTimer = 10; // re-attempt reroute in 5s if still stuck
        this._dispatchTask(blocker, null, pg, p, now);
        return true;
      }
    }

    // No path found at all — clear avoid list and keep retrying cleanly
    this.sleepAvoidKeys.clear();
    this.sleepRerouteDone = false;
    this.sleepStuckTimer = 10;
    this.status = 'Cannot find alternate path home — retrying';
    return false;
  }

  _canMoveTowardCabin(pg) {
    if (this._findPlayerBlockingObstacle()) return false;

    const p = this.player;
    const cabinGx = this.world.cabinOrigin.gx;
    const cabinGz = this.world.cabinOrigin.gz + 1;
    const path = this.world.findPathAStar(pg.gx, pg.gz, cabinGx, cabinGz, true);
    if (!path) return false;
    if (path.length === 0) return true;

    const first = path[0];
    const firstTile = this.world.getTile(first.gx, first.gz);
    if (!firstTile || firstTile.tree || firstTile.rock) return false;

    const wp = this.sceneWorld.gridToWorld(first.gx, first.gz);
    const dx = wp.x - p.wx;
    const dz = wp.z - p.wz;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.01) return true;

    const ux = dx / dist;
    const uz = dz / dist;
    return p._canStandAt(p.wx + ux * 0.25, p.wz + uz * 0.25);
  }

  tickSleepStuck(dt) {
    const p = this.player;
    const pg = p.getGridPos();

    if (!this._isReturningHome(pg)) {
      if (this.sleepStuckTimer > 0 || this.sleepClearingActive || this.lastSleepCheckPos) {
        this._resetSleepStuck();
      }
      return;
    }

    if (p.path && p.path.length > 0) {
      this.lastSleepNextStep = { gx: p.path[0].gx, gz: p.path[0].gz };
    }

    if (!this.lastSleepCheckPos) {
      this.lastSleepCheckPos = { wx: p.wx, wz: p.wz };
      return;
    }

    const moved = Math.hypot(p.wx - this.lastSleepCheckPos.wx, p.wz - this.lastSleepCheckPos.wz);

    if (this.sleepClearingActive) {
      const movedFromAnchor = this.sleepClearAnchor
        ? Math.hypot(p.wx - this.sleepClearAnchor.wx, p.wz - this.sleepClearAnchor.wz)
        : 0;
      const blockersNow = this._countNearbyBlockers(pg);
      const freedBlocker = blockersNow < this.sleepClearBlockerCount;

      if (movedFromAnchor >= 0.25 || (freedBlocker && this._canMoveTowardCabin(pg))) {
        this._resetSleepStuck();
        this.lastSleepCheckPos = { wx: p.wx, wz: p.wz };
        this.status = 'Path cleared — returning to cabin';
        this.actionCooldown = 0.05;
        return;
      }

      // Still stuck after clearing — keep timing up to the 15s A* reroute
      this.sleepStuckTimer += dt;
      if (this.sleepStuckTimer >= 15 && !this.sleepRerouteDone) {
        this.sleepRerouteDone = true;
        this._tryRerouteHome(pg);
      }
      return;
    }

    if (moved >= 0.15) {
      this.lastSleepCheckPos = { wx: p.wx, wz: p.wz };
      this.sleepStuckTimer = 0;
      this.sleepRerouteDone = false;
      return;
    }

    this.sleepStuckTimer += dt;

    if (this.sleepStuckTimer >= 15 && !this.sleepRerouteDone) {
      this.sleepRerouteDone = true;
      this._tryRerouteHome(pg);
      return;
    }

    if (this.sleepStuckTimer >= 10) {
      if (this._findNearbyBreakable(pg)) {
        this.sleepClearingActive = true;
        this.sleepClearAnchor = { wx: p.wx, wz: p.wz };
        this.sleepClearBlockerCount = this._countNearbyBlockers(pg);
        p.path = [];
        p.moveTarget = null;
        this.sceneWorld.setWalkMarker(0, 0, false);
        this.status = 'Stuck returning home (10s) — clearing nearby obstacles';
      } else {
        this.status = `Stuck returning home (${Math.floor(this.sleepStuckTimer)}s) — waiting to reroute`;
      }
      return;
    }

    if (this.sleepStuckTimer >= 3) {
      this.status = `Stuck returning home (${Math.floor(this.sleepStuckTimer)}s) — checking path`;
    }
  }

  findReachablePondRoute(pg, now) {
    const hasSkips = this.skipTiles.size > 0;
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

      if (hasSkips) {
        const key = `${tile.gx},${tile.gz}`;
        const skipUntil = this.skipTiles.get(key);
        if (skipUntil && skipUntil > now) continue;
        if (skipUntil) this.skipTiles.delete(key);
      }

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

  _hasNearbyFallingTree(pg) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const t = this.world.getTile(pg.gx + dx, pg.gz + dz);
        if (t?.tree?.falling && this.sceneWorld.activeTrees.has(t)) {
          return true;
        }
      }
    }
    return false;
  }

  _findTreeOrBlockerForDrop(pg, dropGx, dropGz, now) {
    let bestTree = null;
    let bestScore = Infinity;

    for (const radius of [1, 2]) {
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const tx = dropGx + dx;
          const tz = dropGz + dz;
          const tile = this.world.getTile(tx, tz);
          if (!tile?.tree) continue;
          if (tile.tree.falling && this.sceneWorld.activeTrees.has(tile)) continue;

          const skipUntil = this.skipTiles.get(`${tx},${tz}`);
          if (skipUntil && skipUntil > now) continue;

          const pathToTree = this.world.findPathAStar(pg.gx, pg.gz, tx, tz, true);
          if (!pathToTree) continue;

          const distDrop = Math.hypot(dx, dz);
          const score = distDrop * 100 + pathToTree.length;
          if (score < bestScore) {
            bestScore = score;
            bestTree = tile;
          }
        }
      }
      if (bestTree) return bestTree;
    }

    const blocker = this._findBlockerTask(pg, dropGx, dropGz, 'Clearing path to drop');
    if (blocker) {
      return this.world.getTile(blocker.gx, blocker.gz);
    }

    return null;
  }

  onDropPickupFailed(dropUid, dropGx, dropGz) {
    if (dropUid === undefined || dropUid === null) return false;
    const now = performance.now();
    const drop = this.world.droppedItems.find((d) => d.uid === dropUid);
    if (!drop || !this._canFitItem(drop.itemId)) {
      this.dropRetries.delete(dropUid);
      if (this.dropClearTask?.dropUid === dropUid) this.dropClearTask = null;
      return false;
    }

    const tries = (this.dropRetries.get(dropUid) || 0) + 1;
    this.dropRetries.set(dropUid, tries);

    if (tries <= 3) {
      const pg = this.player.getGridPos();
      const targetTile = this._findTreeOrBlockerForDrop(pg, dropGx, dropGz, now);
      if (targetTile) {
        this.dropClearTask = {
          dropUid,
          dropGx,
          dropGz,
          treeGx: targetTile.gx,
          treeGz: targetTile.gz,
        };
        this.status = `Clearing near drop (${targetTile.gx},${targetTile.gz})`;
        this.actionCooldown = 0.05;
        return true;
      }
    }

    if (this.dropClearTask?.dropUid === dropUid) {
      this.dropClearTask = null;
    }
    this.dropRetries.delete(dropUid);
    this.skipTiles.set(`drop_${dropUid}`, now + 10000);
    return false;
  }

  findNearestDrop(center, maxRadius, pg, now) {
    const maxR2 = Number.isFinite(maxRadius) ? maxRadius * maxRadius : Infinity;
    const hasSkips = this.skipTiles.size > 0;
    const maxCoord = this.world.size - 1;
    let bestDrop = null;
    let bestDist = Infinity;

    for (const drop of this.world.droppedItems) {
      if (!this._canFitItem(drop.itemId)) continue;
      const gx = Math.max(0, Math.min(maxCoord, Math.floor(drop.gx + 0.5)));
      const gz = Math.max(0, Math.min(maxCoord, Math.floor(drop.gz + 0.5)));
      const dx = gx - center.gx;
      const dz = gz - center.gz;
      if (dx * dx + dz * dz > maxR2) continue;

      if (hasSkips) {
        const skipKey = `drop_${drop.uid}`;
        const skipUntil = this.skipTiles.get(skipKey);
        if (skipUntil && skipUntil > now) continue;
        if (skipUntil) this.skipTiles.delete(skipKey);
      }

      const d = Math.hypot(drop.gx - pg.gx, drop.gz - pg.gz);
      if (d < bestDist) {
        bestDist = d;
        bestDrop = {
          gx,
          gz,
          dropGx: drop.gx,
          dropGz: drop.gz,
          dropUid: drop.uid,
          action: 'collect',
          label: `Collecting ${ITEMS[drop.itemId]?.name || drop.itemId}`,
        };
      }
    }

    return bestDrop;
  }

  _buildMaskPrefixSum(pred, now) {
    const worldSize = this.world.size;
    const stride = worldSize + 1;
    const sat = new Int32Array(stride * stride);
    const hasSkips = this.skipTiles.size > 0;

    for (let z = 0; z < worldSize; z++) {
      const row = (z + 1) * stride;
      const prevRow = z * stride;
      for (let x = 0; x < worldSize; x++) {
        let val = 0;
        const t = this.world.getTile(x, z);
        if (t && !t.isPond && !t.isCabin && !t.isShippingBin && pred(t)) {
          if (!hasSkips) {
            val = 1;
          } else {
            const skip = this.skipTiles.get(`${x},${z}`);
            if (!(skip && skip > now)) val = 1;
          }
        }
        sat[row + x + 1] = val + sat[prevRow + x + 1] + sat[row + x] - sat[prevRow + x];
      }
    }
    return sat;
  }

  _hasFullPatchCoveringTile(sat, tx, tz, size) {
    const worldSize = this.world.size;
    const stride = worldSize + 1;
    const target = size * size;
    const minX0 = Math.max(0, tx - size + 1);
    const maxX0 = Math.min(worldSize - size, tx);
    const minZ0 = Math.max(0, tz - size + 1);
    const maxZ0 = Math.min(worldSize - size, tz);

    for (let z0 = minZ0; z0 <= maxZ0; z0++) {
      const r0 = z0 * stride;
      const r1 = (z0 + size) * stride;
      for (let x0 = minX0; x0 <= maxX0; x0++) {
        if (sat[r1 + x0 + size] - sat[r0 + x0 + size] - sat[r1 + x0] + sat[r0 + x0] === target) {
          return true;
        }
      }
    }
    return false;
  }

  _getPatchStats(cx, cz, size, pred, now) {
    const coords = this.actions.getPatchCoords(cx, cz, size, pred);
    const hasSkips = this.skipTiles.size > 0;
    let matchCount = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const [x, z] of coords) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;

      const t = this.world.getTile(x, z);
      if (t && pred(t)) {
        if (!hasSkips) {
          matchCount++;
        } else {
          const skip = this.skipTiles.get(`${x},${z}`);
          if (!(skip && skip > now)) matchCount++;
        }
      }
    }

    let edgeFlush = 0;
    if (size > 1 && coords.length > 0) {
      for (let z = minZ - 1; z <= maxZ + 1; z++) {
        for (let x = minX - 1; x <= maxX + 1; x++) {
          if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) continue;
          const t = this.world.getTile(x, z);
          if (!t || !pred(t)) edgeFlush++;
        }
      }
    }

    return { coords, matchCount, edgeFlush };
  }

  _findBestPatchCenterForTile(tx, tz, size, pred, pg, now) {
    if (size <= 1) {
      return { gx: tx, gz: tz, matchCount: 1, coords: [[tx, tz]] };
    }

    const r = size === 3 ? 1 : Math.ceil(size / 2);
    const hasSkips = this.skipTiles.size > 0;
    let best = null;

    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const cx = tx + dx;
        const cz = tz + dz;
        if (!this.world.inBounds(cx, cz) || !this.world.isWalkable(cx, cz)) continue;

        if (hasSkips) {
          const skipUntil = this.skipTiles.get(`${cx},${cz}`);
          if (skipUntil && skipUntil > now) continue;
        }

        const { coords, matchCount, edgeFlush } = this._getPatchStats(cx, cz, size, pred, now);
        if (matchCount === 0) continue;
        if (!coords.some(([x, z]) => x === tx && z === tz)) continue;

        const centerTile = this.world.getTile(cx, cz);
        const centerMatch = centerTile && pred(centerTile) ? 1 : 0;
        const dist = Math.hypot(cx - pg.gx, cz - pg.gz);

        if (
          !best ||
          matchCount > best.matchCount ||
          (matchCount === best.matchCount && centerMatch > best.centerMatch) ||
          (matchCount === best.matchCount && centerMatch === best.centerMatch && edgeFlush > best.edgeFlush) ||
          (matchCount === best.matchCount && centerMatch === best.centerMatch && edgeFlush === best.edgeFlush && dist < best.dist)
        ) {
          best = { gx: cx, gz: cz, matchCount, centerMatch, edgeFlush, dist, coords };
        }
      }
    }

    return best || { gx: tx, gz: tz, matchCount: 1, coords: [[tx, tz]] };
  }

  _hasPendingWorkInLocalBox(cx, cz, radius) {
    const cfg = this.settings;
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const t = this.world.getTile(cx + dx, cz + dz);
        if (!t || t.isPond || t.isCabin || t.isShippingBin) continue;
        if (cfg.chopTrees && t.tree) return true;
        if (cfg.mineRocks && t.rock) {
          const reqTier = ROCK_TYPES[t.rock.type].minTier;
          if (this.systems.toolTiers.pickaxe >= reqTier || this.player.options.devFreeMoney) return true;
        }
        if (cfg.clearProps && t.prop) return true;
        if (
          cfg.tillSoil &&
          !t.tree && !t.rock && !t.crop && !t.decor &&
          (t.state === TILE_STATE.UNTOUCHED || t.state === TILE_STATE.CLEARED || t.state === TILE_STATE.HARVESTED)
        ) {
          return true;
        }
      }
    }
    return false;
  }

  evaluateTile(tile, seedId, now, allowPartialFarm = false, fullChecks = null) {
    if (!tile || tile.isCabin || tile.isShippingBin || tile.isPond) return null;
    if (this.skipTiles.size > 0) {
      const key = `${tile.gx},${tile.gz}`;
      const skipUntil = this.skipTiles.get(key);
      if (skipUntil && skipUntil > now) return null;
      if (skipUntil) this.skipTiles.delete(key);
    }

    const cfg = this.settings;

    if (cfg.autoHarvest && tile.crop && tile.crop.stage >= 4) {
      return { gx: tile.gx, gz: tile.gz, action: 'harvest', label: 'Harvesting crop' };
    }

    // Plant dry/unseeded tiles before watering them so 3x3/6x6 areas are planted then watered
    if (cfg.autoPlant && seedId && this.actions.isSeedTilePlantable(tile)) {
      const size = fullChecks?.plantSize ?? this.actions.getPlantGridSize(true);
      const isDryUnseeded = tile.state === TILE_STATE.HOED || tile.state === TILE_STATE.HARVESTED;
      if (
        allowPartialFarm ||
        size <= 1 ||
        !cfg.tillSoil ||
        !isDryUnseeded ||
        (fullChecks?.plantSat && this._hasFullPatchCoveringTile(fullChecks.plantSat, tile.gx, tile.gz, size)) ||
        !this._hasPendingWorkInLocalBox(tile.gx, tile.gz, 1)
      ) {
        return { gx: tile.gx, gz: tile.gz, action: 'tool', tool: seedId, label: 'Planting seeds', patchSize: size, isPlant: true };
      }
    }

    if (cfg.autoWater && !this.systems.isRaining && this.actions.isTileWaterable(tile)) {
      const size = fullChecks?.waterSize ?? this.actions.getWaterGridSize(true);
      const waitingForSeed = cfg.autoPlant && seedId && this.actions.isSeedTilePlantable(tile);
      if (!waitingForSeed) {
        if (
          allowPartialFarm ||
          size <= 1 ||
          !cfg.tillSoil ||
          (fullChecks?.waterSat && this._hasFullPatchCoveringTile(fullChecks.waterSat, tile.gx, tile.gz, size)) ||
          !this._hasPendingWorkInLocalBox(tile.gx, tile.gz, 1)
        ) {
          return { gx: tile.gx, gz: tile.gz, action: 'tool', tool: 'watering_can', label: 'Watering soil', patchSize: size, isWater: true };
        }
      }
    }

    if (cfg.chopTrees && tile.tree && !(tile.tree.falling && this.sceneWorld.activeTrees.has(tile))) {
      return {
        gx: tile.gx,
        gz: tile.gz,
        action: 'tool',
        tool: 'axe',
        label: tile.tree.isStump ? 'Clearing stump' : 'Chopping tree',
      };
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
    if (
      cfg.tillSoil &&
      !tile.tree && !tile.rock && !tile.crop && !tile.decor &&
      (tile.state === TILE_STATE.UNTOUCHED || tile.state === TILE_STATE.CLEARED || tile.state === TILE_STATE.HARVESTED)
    ) {
      return { gx: tile.gx, gz: tile.gz, action: 'tool', tool: 'hoe', label: 'Tilling farmland' };
    }

    if (allowPartialFarm) {
      if (cfg.autoPlant && seedId && this.actions.isSeedTilePlantable(tile)) {
        return { gx: tile.gx, gz: tile.gz, action: 'tool', tool: seedId, label: 'Planting seeds', patchSize: this.actions.getPlantGridSize(true), isPlant: true };
      }
      if (cfg.autoWater && !this.systems.isRaining && this.actions.isTileWaterable(tile)) {
        return { gx: tile.gx, gz: tile.gz, action: 'tool', tool: 'watering_can', label: 'Watering soil', patchSize: this.actions.getWaterGridSize(true), isWater: true };
      }
    }

    return null;
  }

  scanCircle(center, maxRadius, pg, seedId, now, allowPartialFarm = false) {
    const worldSize = this.world.size;
    const bounded = Number.isFinite(maxRadius);
    const rCeil = bounded ? Math.ceil(maxRadius) : worldSize;
    const minX = Math.max(0, Math.floor(center.gx - rCeil));
    const maxX = Math.min(worldSize - 1, Math.ceil(center.gx + rCeil));
    const minZ = Math.max(0, Math.floor(center.gz - rCeil));
    const maxZ = Math.min(worldSize - 1, Math.ceil(center.gz + rCeil));
    const maxR2 = bounded ? maxRadius * maxRadius : Infinity;

    const cfg = this.settings;
    const plantSize = this.actions.getPlantGridSize(true);
    const waterSize = this.actions.getWaterGridSize(true);
    const fullChecks = !allowPartialFarm && cfg.tillSoil
      ? {
          plantSize,
          waterSize,
          plantSat: cfg.autoPlant && seedId && plantSize > 1
            ? this._buildMaskPrefixSum((t) => this.actions.isSeedTilePlantable(t), now)
            : null,
          waterSat: cfg.autoWater && !this.systems.isRaining && waterSize > 1
            ? this._buildMaskPrefixSum((t) => this.actions.isTileWaterable(t), now)
            : null,
        }
      : null;

    let bestTask = null;
    let bestScore = Infinity;

    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const dx = tx - center.gx;
        const dz = tz - center.gz;
        const d2 = dx * dx + dz * dz;
        if (d2 > maxR2) continue;

        const tile = this.world.getTile(tx, tz);
        const task = this.evaluateTile(tile, seedId, now, allowPartialFarm, fullChecks);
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

    if (!bestTask && !allowPartialFarm) {
      return this.scanCircle(center, maxRadius, pg, seedId, now, true);
    }

    // Center 3x3/6x6 planting & watering on the middle of the area so full patches are covered cleanly
    if (bestTask && bestTask.patchSize > 1) {
      const pred = bestTask.isPlant
        ? (t) => this.actions.isSeedTilePlantable(t)
        : (t) => this.actions.isTileWaterable(t);
      const patch = this._findBestPatchCenterForTile(bestTask.gx, bestTask.gz, bestTask.patchSize, pred, pg, now);
      bestTask.gx = patch.gx;
      bestTask.gz = patch.gz;
      bestTask.requireCenter = true;
      bestTask.neededWater = bestTask.isWater ? patch.matchCount : 0;
    }

    return bestTask;
  }

  executeArrival(t) {
    if (t.isBotSleep) {
      const pg = this.player.getGridPos();
      if (this.world.isNearCabin(pg.gx, pg.gz)) {
        this._enterHouseToSleep();
      } else {
        this.actionCooldown = 0.1;
      }
      return;
    }

    if (t.isBotReturn) {
      this.returnPos = null;
      const patchNeedsWater = this.actions
        .getWaterPatchCoords(t.gx, t.gz, true)
        .some(([tx, tz]) => this.actions.isTileWaterable(this.world.getTile(tx, tz)));
      if (t.resumeWater && !this.systems.isRaining && patchNeedsWater && this.systems.waterLevel > 0) {
        this.selectTool('watering_can');
        this.player.hoveredTile = { gx: t.gx, gz: t.gz };
        this.actions.performPrimaryAction(true, true);
      }
      this.actionCooldown = 0.08;
      return;
    }

    if (t.isBotCollect) {
      this.player.collectNearbyDrops(2.0);
      if (t.dropUid !== undefined) {
        const drop = this.world.droppedItems.find((d) => d.uid === t.dropUid);
        if (drop && this._canFitItem(drop.itemId)) {
          this.onDropPickupFailed(t.dropUid, t.gx, t.gz);
        } else {
          this.dropRetries.delete(t.dropUid);
        }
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

    if (this.sleepClearingActive) {
      const pg = p.getGridPos();
      if (this._stepSleepClearing(pg)) {
        return;
      }
    }

    if (p.path.length > 0 || p.moveTarget) return;

    const now = performance.now();
    const pg = p.getGridPos();
    const cfg = this.settings;

    if (this._tryNightSleep(pg)) {
      return;
    }

    const seedId = cfg.autoPlant ? this.findInSeasonSeedId() : null;

    // After refilling water, walk back to the exact patch center to water it
    if (this.returnPos && this.systems.waterLevel > 0) {
      const ret = this.returnPos;
      const patchNeedsWater = this.actions
        .getWaterPatchCoords(ret.targetGx, ret.targetGz, true)
        .some(([tx, tz]) => this.actions.isTileWaterable(this.world.getTile(tx, tz)));
      const canResumeWater = !this.systems.isRaining && patchNeedsWater;
      let returnGx = canResumeWater ? ret.targetGx : ret.gx;
      let returnGz = canResumeWater ? ret.targetGz : ret.gz;
      let resumeWater = canResumeWater;
      const requireCenter = canResumeWater && Boolean(ret.requireCenter);

      const returnWorld = this.sceneWorld.gridToWorld(returnGx, returnGz);
      const distReturn = Math.hypot(returnWorld.x - p.wx, returnWorld.z - p.wz);

      if (distReturn <= (requireCenter ? 0.28 : 2.1)) {
        this.executeArrival({
          gx: returnGx,
          gz: returnGz,
          isBotReturn: true,
          resumeWater,
        });
        return;
      }

      const allowAdj = requireCenter ? !this.world.isWalkable(returnGx, returnGz) : true;
      let path = this.world.findPathAStar(pg.gx, pg.gz, returnGx, returnGz, allowAdj);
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
          requireCenter,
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

    if (this.dropClearTask) {
      const ct = this.dropClearTask;
      const dropStillThere = this.world.droppedItems.some((d) => d.uid === ct.dropUid);
      const targetTile = this.world.getTile(ct.treeGx, ct.treeGz);
      const skipUntil = this.skipTiles.get(`${ct.treeGx},${ct.treeGz}`);

      if (!dropStillThere || (skipUntil && skipUntil > now)) {
        this.dropClearTask = null;
        if (!dropStillThere) this.dropRetries.delete(ct.dropUid);
      } else if (targetTile && (targetTile.tree || targetTile.rock || targetTile.prop)) {
        if (targetTile.tree?.falling && this.sceneWorld.activeTrees.has(targetTile)) {
          this.status = 'Waiting for falling tree';
          this.actionCooldown = 0.15;
          return;
        }
        const clearTask = this._makeBreakTask(targetTile, 'Clearing near drop');
        this._dispatchTask(clearTask, seedId, pg, p, now);
        return;
      } else {
        this.dropClearTask = null;
      }
    }

    const maxRadius = cfg.gridSize > 0 ? cfg.gridSize / 2 : Infinity;

    let bestTask = null;

    if (cfg.autoCollect) {
      bestTask = this.findNearestDrop(this.center, maxRadius, pg, now);
    }
    if (!bestTask && cfg.autoCollect && this._hasNearbyFallingTree(pg)) {
      this.status = 'Waiting for falling tree';
      this.actionCooldown = 0.15;
      return;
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
    if (bestTask.tool === 'watering_can') {
      const canTier = this.systems.toolTiers.watering_can || 1;
      const waterCap = TOOL_TIERS[canTier].waterCap;
      const minNeeded = Math.min(bestTask.neededWater || 1, waterCap);

      if (this.systems.waterLevel < minNeeded) {
        if (!this.returnPos) {
          this.returnPos = {
            gx: bestTask.gx,
            gz: bestTask.gz,
            targetGx: bestTask.gx,
            targetGz: bestTask.gz,
            requireCenter: Boolean(bestTask.requireCenter),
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

    const isCollect = bestTask.action === 'collect';
    const walkableDrop = isCollect && this.world.isWalkable(bestTask.gx, bestTask.gz);
    const targetWorld = isCollect && walkableDrop && bestTask.dropGx !== undefined
      ? this.sceneWorld.gridToWorld(bestTask.dropGx, bestTask.dropGz)
      : this.sceneWorld.gridToWorld(bestTask.gx, bestTask.gz);
    const distWorld = Math.hypot(targetWorld.x - p.wx, targetWorld.z - p.wz);
    const arriveReach = bestTask.requireCenter
      ? 0.28
      : isCollect
        ? (walkableDrop ? 0.85 : 1.45)
        : 2.1;

    if (distWorld <= arriveReach) {
      p.hoveredTile = { gx: bestTask.gx, gz: bestTask.gz };
      this.executeArrival({
        gx: bestTask.gx,
        gz: bestTask.gz,
        botAction: bestTask.action,
        botTool: bestTask.tool,
        isBotCollect: isCollect,
        dropUid: bestTask.dropUid,
      });
    } else {
      let path = precomputedPath;
      if (!path) {
        if (isCollect) {
          path = walkableDrop
            ? this.world.findPathAStar(pg.gx, pg.gz, bestTask.gx, bestTask.gz, false)
            : null;
          if (!path) {
            path = this.world.findPathAStar(pg.gx, pg.gz, bestTask.gx, bestTask.gz, true);
          }
        } else {
          const allowAdj = bestTask.requireCenter ? !this.world.isWalkable(bestTask.gx, bestTask.gz) : true;
          path = this.world.findPathAStar(pg.gx, pg.gz, bestTask.gx, bestTask.gz, allowAdj);
        }
      }

      if (path && path.length > 0) {
        p.path = path;
      } else if (path && path.length === 0) {
        p.hoveredTile = { gx: bestTask.gx, gz: bestTask.gz };
        this.executeArrival({
          gx: bestTask.gx,
          gz: bestTask.gz,
          botAction: bestTask.action,
          botTool: bestTask.tool,
          isBotCollect: isCollect,
          dropUid: bestTask.dropUid,
        });
        return;
      } else {
        if (isCollect && bestTask.dropUid !== undefined) {
          this.onDropPickupFailed(bestTask.dropUid, bestTask.gx, bestTask.gz);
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
        requireCenter: Boolean(bestTask.requireCenter),
        isBotCollect: isCollect,
        dropUid: bestTask.dropUid,
        botAction: bestTask.action,
        botTool: bestTask.tool,
        stuckTimer: 0,
      };
    }
  }
}
