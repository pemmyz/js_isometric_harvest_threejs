import {
  BACKPACK_PAGES,
  BASE_WORLD_SIZE,
  CROPS,
  ITEMS,
  MAP_SIZES,
  MAX_CUSTOM_MAP_SIZE,
  MIN_CUSTOM_MAP_SIZE,
  OPTION_META,
  ROCK_TYPES,
  SEASONS,
  SHOP_STOCK,
  SLOTS_PER_PAGE,
  TILE_STATE,
  TOOL_TIERS,
  TREE_TYPES,
  UPGRADE_RECIPES,
} from './Config.js';
import { SAVE_SLOTS_COUNT, WorldState } from './WorldState.js';

export class UIModals {
  constructor(ui) {
    this.ui = ui;
    this.inspectedSlot = null;
    this.currentBagPage = 0;
    this.shopTab = 'buy';
    this.selectedMapSize = BASE_WORLD_SIZE;
    this.isCustomMapSize = false;
    this._customMapBound = false;
    this._confirmAction = null;
    this._rateTracker = {
      lastSampleT: -Infinity,
      samples: [],
    };
  }

  formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  _formatShortDuration(seconds) {
    const s = Math.max(0, Math.floor(seconds || 0));
    const hh = Math.floor(s / 3600);
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return hh > 0 ? `${String(hh).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  _formatEtaDuration(hours) {
    if (!Number.isFinite(hours) || hours < 0) return '—';
    const totalSec = Math.round(hours * 3600);
    if (totalSec < 60) return `${totalSec}s`;
    if (totalSec < 3600) {
      const m = Math.floor(totalSec / 60);
      const s = totalSec % 60;
      return `${m}m ${String(s).padStart(2, '0')}s`;
    }
    if (totalSec < 86400) {
      const h = Math.floor(totalSec / 3600);
      const m = Math.floor((totalSec % 3600) / 60);
      return `${h}h ${String(m).padStart(2, '0')}m`;
    }
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    return `${d}d ${h}h ${String(m).padStart(2, '0')}m`;
  }

  _formatScaleText(mapSize) {
    const rawScale = mapSize / BASE_WORLD_SIZE;
    return Number.isInteger(rawScale) ? `${rawScale}x` : `${rawScale.toFixed(1)}x`;
  }

  _countMapClearedAndPlanted() {
    const tiles = this.ui.systems.world?.tiles || [];
    let landTiles = 0;
    let cleared = 0;
    let planted = 0;
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      if (tile.isPond || tile.isCabin || tile.isShippingBin) continue;
      landTiles++;
      if (tile.state !== TILE_STATE.UNTOUCHED && !tile.tree && !tile.rock && !tile.prop) {
        cleared++;
      }
      if (tile.crop) {
        planted++;
      }
    }
    return { landTiles, cleared, planted };
  }

  resetMapRateTracker() {
    const { cleared, planted } = this._countMapClearedAndPlanted();
    const t = this.ui.systems.playtimeSeconds || 0;
    this._rateTracker = {
      lastSampleT: t,
      samples: [{ t, cleared, planted }],
    };
  }

  _recordMapRateSample(clearedCount = null, plantedCount = null) {
    const t = this.ui.systems.playtimeSeconds || 0;
    if (t < this._rateTracker.lastSampleT) {
      this._rateTracker = { lastSampleT: t, samples: [] };
    }
    let cleared = clearedCount;
    let planted = plantedCount;
    if (cleared === null || planted === null) {
      const counts = this._countMapClearedAndPlanted();
      cleared = counts.cleared;
      planted = counts.planted;
    }
    const samples = this._rateTracker.samples;
    const last = samples[samples.length - 1];
    if (!last || t - last.t >= 2) {
      samples.push({ t, cleared, planted });
      this._rateTracker.lastSampleT = t;
      const cutoff = t - 360;
      while (samples.length > 2 && samples[1].t < cutoff) {
        samples.shift();
      }
    }
  }

  tickRateTracker(playtimeSeconds) {
    if (playtimeSeconds < this._rateTracker.lastSampleT) {
      this.resetMapRateTracker();
    } else if (playtimeSeconds - this._rateTracker.lastSampleT >= 2) {
      this._recordMapRateSample();
    }
  }

  _computeMapPaceStats(landTiles, clearedCount, plantedCount) {
    const t = this.ui.systems.playtimeSeconds || 0;
    const samples = this._rateTracker.samples;
    if (samples.length === 0 || t - this._rateTracker.lastSampleT >= 1) {
      this._recordMapRateSample(clearedCount, plantedCount);
    }

    const windowCutoff = t - 300;
    let ref = samples[0] || { t, cleared: clearedCount, planted: plantedCount };
    for (let i = 0; i < samples.length; i++) {
      if (samples[i].t >= windowCutoff) {
        ref = samples[i];
        break;
      }
    }

    const dtSec = t - ref.t;
    const dtHours = dtSec / 3600;
    const clearedPct = landTiles > 0 ? (clearedCount / landTiles) * 100 : 0;
    const plantedPct = landTiles > 0 ? (plantedCount / landTiles) * 100 : 0;

    const buildMetric = (currentCount, refCount, currentPct) => {
      const remainingTiles = Math.max(0, landTiles - currentCount);
      const remainingPct = Math.max(0, 100 - currentPct);
      const deltaTiles = currentCount - refCount;

      if (remainingTiles === 0 && landTiles > 0) {
        return { pct: 100, pctPerHourText: 'Complete', etaText: 'Done! (100%)' };
      }
      if (dtSec < 5) {
        return {
          pct: currentPct,
          pctPerHourText: deltaTiles > 0 ? 'Measuring...' : '0.00 %/hr (0 tiles/hr)',
          etaText: deltaTiles > 0 ? 'Measuring...' : '— (no recent progress)',
        };
      }
      if (deltaTiles <= 0) {
        return {
          pct: currentPct,
          pctPerHourText: '0.00 %/hr (0 tiles/hr)',
          etaText: '— (no recent progress)',
        };
      }

      const tilesPerHour = deltaTiles / dtHours;
      const pctPerHour = landTiles > 0 ? (tilesPerHour / landTiles) * 100 : 0;
      const etaHours = pctPerHour > 0 ? remainingPct / pctPerHour : Infinity;

      return {
        pct: currentPct,
        pctPerHourText: `${pctPerHour.toFixed(2)} %/hr (${Math.round(tilesPerHour).toLocaleString()} tiles/hr)`,
        etaText: this._formatEtaDuration(etaHours),
      };
    };

    return {
      landTiles,
      clearedCount,
      plantedCount,
      cleared: buildMetric(clearedCount, ref.cleared, clearedPct),
      planted: buildMetric(plantedCount, ref.planted, plantedPct),
    };
  }

  isStatsOpen() {
    const panel = document.getElementById('stats-panel');
    return Boolean(panel && !panel.classList.contains('hidden'));
  }

  toggleStatsPanel(force = null) {
    const panel = document.getElementById('stats-panel');
    const btn = document.getElementById('btn-stats');
    if (!panel) return;
    const willOpen = force !== null ? Boolean(force) : panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !willOpen);
    btn?.classList.toggle('active', willOpen);
    btn?.setAttribute('aria-expanded', String(willOpen));
    if (willOpen) {
      this.refreshStatsPanel();
    }
    if (this.ui.onStatsToggle) {
      this.ui.onStatsToggle(willOpen);
    }
  }

  setStatsPing(ms, isP2P = false) {
    const el = document.getElementById('stat-ping');
    if (!el) return;
    el.classList.remove('ping-good', 'ping-medium', 'ping-bad');
    if (typeof ms !== 'number' || Number.isNaN(ms)) {
      el.textContent = navigator.onLine === false ? 'Offline' : '-- ms';
      return;
    }
    el.textContent = isP2P ? `${ms} ms (P2P)` : `${ms} ms`;
    if (ms < 80) el.classList.add('ping-good');
    else if (ms <= 180) el.classList.add('ping-medium');
    else el.classList.add('ping-bad');
  }

  refreshStatsPanel() {
    if (!this.isStatsOpen()) return;
    const stats = this.ui.systems.sessionStats || {};
    const slotBytes = WorldState.getSlotSize(this.ui.systems.world?.activeSlot ?? 0);

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };

    setTxt('stat-fps', this.ui.currentFps ? `${this.ui.currentFps} / ${this.ui.avgFps}` : '-- / --');
    setTxt('stat-save-size', this.formatBytes(slotBytes));
    setTxt('stat-fallen-trees', stats.fallenTrees || 0);
    setTxt('stat-collected-trees', stats.collectedTrees || 0);
    setTxt('stat-destroyed-rocks', stats.destroyedRocks || 0);
    setTxt('stat-harvested-plants', stats.harvestedPlants || 0);
    setTxt('stat-planted-plants', stats.plantedPlants || 0);
    setTxt(
      'stat-travelled',
      `${(stats.distanceTravelled || 0).toFixed(1)} m (${this._formatShortDuration(stats.travelTimeSeconds || 0)})`
    );
  }

  isExpandedStatsOpen() {
    const modal = document.getElementById('expanded-stats-modal');
    return Boolean(modal && !modal.classList.contains('hidden'));
  }

  openExpandedStatsModal() {
    this.toggleStatsPanel(false);
    this.ui.closeAllModals();
    document.getElementById('expanded-stats-modal')?.classList.remove('hidden');
    this.renderExpandedStats();
  }

  _collectExpandedStats() {
    const s = this.ui.systems;
    const w = s.world;
    const tiles = w?.tiles || [];
    const size = w?.size || BASE_WORLD_SIZE;
    const rawScale = size / BASE_WORLD_SIZE;
    const scale = Number.isInteger(rawScale) ? rawScale : Number(rawScale.toFixed(1));
    const slotIdx = w?.activeSlot ?? 0;
    const slotBytes = WorldState.getSlotSize(slotIdx);
    const storage = WorldState.getStorageUsage();
    const season = s.getCurrentSeason();
    const session = s.sessionStats || {};

    const soil = {
      untouched: 0,
      cleared: 0,
      hoed: 0,
      planted: 0,
      watered: 0,
      growing: 0,
      mature: 0,
      harvested: 0,
      pond: 0,
      cabin: 0,
      bin: 0,
    };

    const crops = {
      totalPlanted: 0,
      wateredToday: 0,
      seeds: 0,
      growing: 0,
      ripe: 0,
      outOfSeason: 0,
      byType: {},
    };

    const trees = { totalStanding: 0, totalStumps: 0, byType: {} };
    const rocks = { total: 0, byType: {} };
    const props = { grass: 0, flower: 0, bush: 0, total: 0 };
    const decor = { fence: 0, lantern: 0, total: 0 };

    let landTiles = 0;
    let mapClearedCount = 0;

    for (const tile of tiles) {
      if (tile.isPond) soil.pond++;
      else if (tile.isCabin) soil.cabin++;
      else if (tile.isShippingBin) soil.bin++;
      else {
        landTiles++;
        if (tile.state !== TILE_STATE.UNTOUCHED && !tile.tree && !tile.rock && !tile.prop) {
          mapClearedCount++;
        }

        if (tile.state === TILE_STATE.UNTOUCHED) soil.untouched++;
        else if (tile.state === TILE_STATE.CLEARED) soil.cleared++;
        else if (tile.state === TILE_STATE.HOED) soil.hoed++;
        else if (tile.state === TILE_STATE.PLANTED) soil.planted++;
        else if (tile.state === TILE_STATE.WATERED) soil.watered++;
        else if (tile.state === TILE_STATE.GROWING) soil.growing++;
        else if (tile.state === TILE_STATE.MATURE) soil.mature++;
        else if (tile.state === TILE_STATE.HARVESTED) soil.harvested++;
      }

      if (tile.crop) {
        const c = tile.crop;
        const def = CROPS[c.cropId];
        const inSeason = def ? def.seasons.includes(season.id) && season.id !== 'winter' : false;
        const isRipe = Boolean(c.fullyGrown || c.stage >= 4);
        const isWatered = Boolean(c.wateredToday || tile.state === TILE_STATE.WATERED);

        crops.totalPlanted++;
        if (isWatered) crops.wateredToday++;
        if (!inSeason) crops.outOfSeason++;
        if (isRipe) crops.ripe++;
        else if (c.stage === 0) crops.seeds++;
        else crops.growing++;

        if (!crops.byType[c.cropId]) {
          crops.byType[c.cropId] = {
            cropId: c.cropId,
            name: def?.name || c.cropId,
            total: 0,
            seeds: 0,
            growing: 0,
            ripe: 0,
            watered: 0,
            inSeason,
          };
        }
        const entry = crops.byType[c.cropId];
        entry.total++;
        if (isWatered) entry.watered++;
        if (isRipe) entry.ripe++;
        else if (c.stage === 0) entry.seeds++;
        else entry.growing++;
      }

      if (tile.tree) {
        const tType = tile.tree.type;
        const tName = TREE_TYPES[tType]?.name || tType;
        if (!trees.byType[tType]) {
          trees.byType[tType] = { name: tName, standing: 0, stumps: 0 };
        }
        if (tile.tree.isStump) {
          trees.totalStumps++;
          trees.byType[tType].stumps++;
        } else {
          trees.totalStanding++;
          trees.byType[tType].standing++;
        }
      }

      if (tile.rock) {
        const rType = tile.rock.type;
        const rName = ROCK_TYPES[rType]?.name || rType;
        if (!rocks.byType[rType]) {
          rocks.byType[rType] = { name: rName, count: 0 };
        }
        rocks.total++;
        rocks.byType[rType].count++;
      }

      if (tile.prop) {
        if (tile.prop.kind === 'grass') props.grass++;
        else if (tile.prop.kind === 'flower') props.flower++;
        else if (tile.prop.kind === 'bush') props.bush++;
        props.total++;
      }

      if (tile.decor) {
        if (tile.decor.kind === 'fence') decor.fence++;
        else if (tile.decor.kind === 'lantern') decor.lantern++;
        decor.total++;
      }
    }

    const drops = { stacks: 0, totalQty: 0, byItem: {} };
    for (const d of w?.droppedItems || []) {
      drops.stacks++;
      drops.totalQty += d.qty || 1;
      const name = ITEMS[d.itemId]?.name || d.itemId;
      drops.byItem[name] = (drops.byItem[name] || 0) + (d.qty || 1);
    }

    const bag = {
      usedSlots: s.getUsedSlotsCount(),
      totalSlots: s.slots.length,
      resources: {},
      seeds: {},
      harvestedCrops: {},
      supplies: {},
    };
    for (const slot of s.slots) {
      if (!slot) continue;
      const def = ITEMS[slot.itemId];
      if (!def || def.type === 'tool') continue;
      if (def.type === 'resource') {
        bag.resources[def.name] = (bag.resources[def.name] || 0) + slot.qty;
      } else if (def.type === 'seed') {
        bag.seeds[def.name] = (bag.seeds[def.name] || 0) + slot.qty;
      } else if (def.type === 'crop') {
        bag.harvestedCrops[def.name] = (bag.harvestedCrops[def.name] || 0) + slot.qty;
      } else {
        bag.supplies[def.name] = (bag.supplies[def.name] || 0) + slot.qty;
      }
    }

    const pState = s.getPlayerState ? s.getPlayerState() : s.playerPos;
    let playerLocText = 'Unknown';
    if (pState && Number.isFinite(pState.wx) && Number.isFinite(pState.wz)) {
      if (pState.inInterior) {
        playerLocText = 'Inside Cozy Cabin';
      } else {
        const half = size / 2;
        playerLocText = `Grid (${Math.floor(pState.wx + half)}, ${Math.floor(pState.wz + half)})`;
      }
    }

    const mapPace = this._computeMapPaceStats(landTiles, mapClearedCount, crops.totalPlanted);

    return {
      slotIdx,
      slotBytes,
      storage,
      size,
      scale,
      totalTiles: tiles.length,
      mapPace,
      season,
      day: s.day,
      totalDaysPassed: s.totalDaysPassed,
      playtime: this.ui.formatPlaytime(s.playtimeSeconds),
      time: s.getFormattedTime(),
      weather: season.id === 'winter' ? 'Frosty' : s.isRaining ? '🌧️ Rain' : 'Clear',
      player: {
        hp: Math.ceil(s.hp),
        maxHp: s.maxHp,
        energy: Math.ceil(s.energy),
        maxEnergy: s.maxEnergy,
        gold: s.gold,
        level: s.level,
        xp: s.xp,
        xpNeeded: s.level * 100,
        location: playerLocText,
      },
      tools: {
        axe: s.toolTiers.axe || 1,
        pickaxe: s.toolTiers.pickaxe || 1,
        hoe: s.toolTiers.hoe || 1,
        watering_can: s.toolTiers.watering_can || 1,
        waterLevel: s.waterLevel,
        waterCap: (TOOL_TIERS[s.toolTiers.watering_can || 1] || TOOL_TIERS[1]).waterCap,
      },
      soil,
      crops,
      trees,
      rocks,
      props,
      decor,
      drops,
      bag,
      session,
    };
  }

  _buildStatsCard(title, rows, fullSpan = false, subNote = '') {
    const card = document.createElement('div');
    card.className = `expanded-stats-card${fullSpan ? ' full-span' : ''}`;

    const head = document.createElement('div');
    head.className = 'expanded-stats-card-title';
    head.textContent = title;
    card.appendChild(head);

    if (subNote) {
      const sub = document.createElement('div');
      sub.className = 'expanded-stats-sub';
      sub.textContent = subNote;
      card.appendChild(sub);
    }

    const list = document.createElement('div');
    list.className = 'expanded-stats-rows';

    if (!rows || rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'expanded-stats-empty';
      empty.textContent = 'None yet.';
      list.appendChild(empty);
    } else {
      for (const [label, value] of rows) {
        const row = document.createElement('div');
        row.className = 'expanded-stats-row';
        const lbl = document.createElement('span');
        lbl.textContent = label;
        const val = document.createElement('strong');
        val.textContent = String(value);
        row.append(lbl, val);
        list.appendChild(row);
      }
    }

    card.appendChild(list);
    return card;
  }

  _renderExpandedStatsInto(container, stats) {
    if (!container) return;
    container.innerHTML = '';

    const grid = document.createElement('div');
    grid.className = 'expanded-stats-grid';

    const pace = stats.mapPace;
    grid.appendChild(
      this._buildStatsCard(
        '🗺️ Map Completion & Pace',
        [
          [
            '🪓 Map Cleared',
            `${pace.cleared.pct.toFixed(2)}% (${pace.clearedCount.toLocaleString()} / ${pace.landTiles.toLocaleString()} tiles)`,
          ],
          ['⚡ Clearing Speed (5m avg)', pace.cleared.pctPerHourText],
          ['⏳ Time Until Whole Map Cleared', pace.cleared.etaText],
          [
            '🌱 Map Planted',
            `${pace.planted.pct.toFixed(2)}% (${pace.plantedCount.toLocaleString()} / ${pace.landTiles.toLocaleString()} tiles)`,
          ],
          ['⚡ Planting Speed (5m avg)', pace.planted.pctPerHourText],
          ['⏳ Time Until Whole Map Planted', pace.planted.etaText],
        ],
        true,
        `Out of ${pace.landTiles.toLocaleString()} clearable/plantable land tiles (excludes pond, cabin & bin).`
      )
    );

    const cropSummaryRows = [
      ['🌱 Total Planted Plants', stats.crops.totalPlanted],
      ['💧 Watered Today', `${stats.crops.wateredToday} / ${stats.crops.totalPlanted}`],
      ['🌾 Ripe (Ready to Harvest)', stats.crops.ripe],
      ['🌿 Growing / Seeds', `${stats.crops.growing} growing • ${stats.crops.seeds} seeds`],
    ];
    const plantEntries = Object.values(stats.crops.byType).sort((a, b) => b.total - a.total);
    for (const c of plantEntries) {
      const seasonTag = c.inSeason ? 'In Season' : 'Out of Season (+1d)';
      cropSummaryRows.push([
        `• ${c.name} (${seasonTag})`,
        `${c.total} planted (${c.ripe} ripe • ${c.watered} watered)`,
      ]);
    }
    grid.appendChild(
      this._buildStatsCard(
        '🌱 Planted Crops & Harvest Status',
        cropSummaryRows,
        true,
        plantEntries.length === 0 ? 'No crops are currently planted in the soil.' : ''
      )
    );

    grid.appendChild(
      this._buildStatsCard('💾 Savegame & Calendar', [
        ['Save Slot', `Slot ${stats.slotIdx + 1} (${this.formatBytes(stats.slotBytes)})`],
        ['Map Size', `${stats.scale}x (${stats.size}×${stats.size} • ${stats.totalTiles} tiles)`],
        ['Season & Day', `${stats.season.icon} ${stats.season.name} Day ${stats.day}`],
        ['Total Days Passed', `${stats.totalDaysPassed} days`],
        ['Playtime', stats.playtime],
        ['Clock & Weather', `${stats.time} • ${stats.weather}`],
      ])
    );

    const axeName = (TOOL_TIERS[stats.tools.axe] || TOOL_TIERS[1]).name;
    const pickName = (TOOL_TIERS[stats.tools.pickaxe] || TOOL_TIERS[1]).name;
    const hoeName = (TOOL_TIERS[stats.tools.hoe] || TOOL_TIERS[1]).name;
    const canName = (TOOL_TIERS[stats.tools.watering_can] || TOOL_TIERS[1]).name;
    grid.appendChild(
      this._buildStatsCard('🧑‍🌾 Farmer & Tools', [
        ['Level & XP', `Lv.${stats.player.level} (${stats.player.xp}/${stats.player.xpNeeded} XP)`],
        ['Health / Energy', `HP ${stats.player.hp}/${stats.player.maxHp} • EN ${stats.player.energy}/${stats.player.maxEnergy}`],
        ['Gold', `${stats.player.gold} G`],
        ['Location', stats.player.location],
        ['Axe / Pickaxe', `${axeName} (T${stats.tools.axe}) / ${pickName} (T${stats.tools.pickaxe})`],
        ['Hoe / Watering Can', `${hoeName} (T${stats.tools.hoe}) / ${canName} (${stats.tools.waterLevel}/${stats.tools.waterCap})`],
      ])
    );

    grid.appendChild(
      this._buildStatsCard('🟫 Land & Soil Tiles', [
        ['Untouched Ground', stats.soil.untouched],
        ['Cleared Ground', stats.soil.cleared],
        ['Hoed / Harvested Soil', `${stats.soil.hoed} hoed • ${stats.soil.harvested} harvested`],
        ['Watered Soil', stats.soil.watered],
        ['Planted / Growing / Mature', `${stats.soil.planted} / ${stats.soil.growing} / ${stats.soil.mature}`],
        ['Pond / Cabin / Bin', `${stats.soil.pond} pond • ${stats.soil.cabin} cabin • ${stats.soil.bin} bin`],
      ])
    );

    const worldRows = [
      ['Standing Trees / Stumps', `${stats.trees.totalStanding} trees • ${stats.trees.totalStumps} stumps`],
    ];
    for (const t of Object.values(stats.trees.byType)) {
      worldRows.push([`• ${t.name}`, `${t.standing} standing${t.stumps ? ` (${t.stumps} stumps)` : ''}`]);
    }
    worldRows.push(['Total Rocks', stats.rocks.total]);
    for (const r of Object.values(stats.rocks.byType)) {
      worldRows.push([`• ${r.name}`, r.count]);
    }
    worldRows.push(['Wild Grass / Flowers / Bushes', `${stats.props.grass} / ${stats.props.flower} / ${stats.props.bush}`]);
    worldRows.push(['Placed Fences / Lanterns', `${stats.decor.fence} / ${stats.decor.lantern}`]);
    worldRows.push(['Dropped Items on Ground', `${stats.drops.totalQty} items (${stats.drops.stacks} piles)`]);
    grid.appendChild(this._buildStatsCard('🌲 Forest, Rocks & World', worldRows));

    const bagRows = [
      ['Bag Slots Used', `${stats.bag.usedSlots} / ${stats.bag.totalSlots}`],
    ];
    for (const [name, qty] of Object.entries(stats.bag.resources)) {
      bagRows.push([`Resource: ${name}`, qty]);
    }
    for (const [name, qty] of Object.entries(stats.bag.seeds)) {
      bagRows.push([`Seeds: ${name}`, qty]);
    }
    for (const [name, qty] of Object.entries(stats.bag.harvestedCrops)) {
      bagRows.push([`Harvested: ${name}`, qty]);
    }
    for (const [name, qty] of Object.entries(stats.bag.supplies)) {
      bagRows.push([`Supply: ${name}`, qty]);
    }
    grid.appendChild(this._buildStatsCard('🎒 Backpack Inventory', bagRows));

    grid.appendChild(
      this._buildStatsCard('📊 Current Session Activity', [
        ['Fallen Trees / Collected Wood', `${stats.session.fallenTrees || 0} / ${stats.session.collectedTrees || 0}`],
        ['Destroyed Rocks', stats.session.destroyedRocks || 0],
        ['Harvested / Planted Plants', `${stats.session.harvestedPlants || 0} / ${stats.session.plantedPlants || 0}`],
        [
          'Travelled',
          `${(stats.session.distanceTravelled || 0).toFixed(1)} m (${this._formatShortDuration(stats.session.travelTimeSeconds || 0)})`,
        ],
      ])
    );

    container.appendChild(grid);
  }

  renderExpandedStats() {
    const stats = this._collectExpandedStats();
    const sub = document.getElementById('expanded-stats-subtitle');
    if (sub) {
      sub.textContent = `Slot ${stats.slotIdx + 1} • ${stats.season.icon} ${stats.season.name} Day ${stats.day} • ${stats.playtime}`;
    }
    this._renderExpandedStatsInto(document.getElementById('expanded-stats-content'), stats);
  }

  renderSleepStats() {
    const container = document.getElementById('sleep-stats-summary');
    if (!container) return;
    const stats = this._collectExpandedStats();
    this._renderExpandedStatsInto(container, stats);
  }

  openConfirm(message, onConfirm, title = '⚠️ Confirm Slot Clear', okLabel = '🗑️ Yes, Clear Slot') {
    const titleEl = document.getElementById('confirm-title');
    if (titleEl) titleEl.textContent = title;
    document.getElementById('confirm-message').textContent = message;
    document.getElementById('btn-confirm-ok').textContent = okLabel;
    this._confirmAction = onConfirm;
    document.getElementById('confirm-modal').classList.remove('hidden');
  }

  executeConfirm() {
    if (this._confirmAction) {
      const fn = this._confirmAction;
      this._confirmAction = null;
      fn();
    }
  }

  _bindCustomMapInput() {
    if (this._customMapBound) return;
    this._customMapBound = true;

    const customBtn = document.getElementById('btn-map-size-custom');
    const input = document.getElementById('custom-map-size-input');
    const mirror = document.getElementById('custom-map-size-mirror');

    customBtn?.addEventListener('click', () => {
      this.isCustomMapSize = true;
      this.renderSaveSlots();
      input?.focus();
      input?.select();
    });

    input?.addEventListener('input', () => {
      const parsed = parseInt(input.value, 10);
      if (!Number.isFinite(parsed)) return;
      const clamped = Math.max(MIN_CUSTOM_MAP_SIZE, Math.min(MAX_CUSTOM_MAP_SIZE, parsed));
      this.isCustomMapSize = true;
      this.selectedMapSize = clamped;
      if (mirror) mirror.textContent = String(clamped);
      this._renderMapSizePicker();
      this._renderSaveSlotCards();
    });

    input?.addEventListener('change', () => {
      const parsed = parseInt(input.value, 10);
      const clamped = Number.isFinite(parsed)
        ? Math.max(MIN_CUSTOM_MAP_SIZE, Math.min(MAX_CUSTOM_MAP_SIZE, parsed))
        : MIN_CUSTOM_MAP_SIZE;
      this.isCustomMapSize = true;
      this.selectedMapSize = clamped;
      input.value = String(clamped);
      if (mirror) mirror.textContent = String(clamped);
      this.renderSaveSlots();
    });
  }

  _renderMapSizePicker() {
    this._bindCustomMapInput();

    const container = document.getElementById('map-size-options');
    if (container) {
      container.innerHTML = '';

      for (const opt of MAP_SIZES) {
        const analysis = WorldState.getSaveSpaceAnalysis(opt.size);
        const isSelected = !this.isCustomMapSize && this.selectedMapSize === opt.size;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `retro-btn small map-size-btn ${analysis.fits ? 'has-space' : 'no-space'} ${isSelected ? 'active' : ''}`;
        btn.textContent = opt.label;
        btn.title = `${opt.size}×${opt.size} tiles • Save ~${this.formatBytes(analysis.target.initialBytes)} (Max ~${this.formatBytes(analysis.target.worstCaseBytes)})`;
        btn.addEventListener('click', () => {
          this.isCustomMapSize = false;
          this.selectedMapSize = opt.size;
          this.renderSaveSlots();
        });
        container.appendChild(btn);
      }
    }

    const customAnalysis = WorldState.getSaveSpaceAnalysis(this.selectedMapSize);
    const customBtn = document.getElementById('btn-map-size-custom');
    const customInput = document.getElementById('custom-map-size-input');
    const customMirror = document.getElementById('custom-map-size-mirror');

    if (customBtn) {
      customBtn.classList.toggle('active', this.isCustomMapSize);
      customBtn.classList.toggle('has-space', customAnalysis.fits);
      customBtn.classList.toggle('no-space', !customAnalysis.fits);
    }
    if (customInput && document.activeElement !== customInput) {
      customInput.value = String(this.selectedMapSize);
    }
    if (customMirror) {
      customMirror.textContent = String(this.selectedMapSize);
    }

    const statusEl = document.getElementById('map-space-status');
    if (statusEl) {
      statusEl.className = `map-space-status ${customAnalysis.fits ? 'has-space' : 'no-space'}`;
      const scaleText = this._formatScaleText(this.selectedMapSize);
      const leftText = customAnalysis.remainingSafeBytes >= 0
        ? this.formatBytes(customAnalysis.remainingSafeBytes)
        : `0 B (over by ${this.formatBytes(Math.abs(customAnalysis.remainingSafeBytes))})`;

      statusEl.innerHTML = `
        <span>
          ${this.selectedMapSize}×${this.selectedMapSize} (${scaleText}) •
          Save takes: <strong>~${this.formatBytes(customAnalysis.target.initialBytes)}</strong>
          (Max ~${this.formatBytes(customAnalysis.target.worstCaseBytes)})
        </span>
        <span>
          Space left: <strong>${leftText}</strong> / ${this.formatBytes(customAnalysis.quotaBytes)} •
          ${customAnalysis.fits ? '✅ Fits' : '❌ No space left'}
        </span>
      `;
    }
  }

  _renderSaveSlotCards() {
    const list = document.getElementById('save-slots-list');
    if (!list) return;
    list.innerHTML = '';

    const analysis = WorldState.getSaveSpaceAnalysis(this.selectedMapSize);
    const scaleText = this._formatScaleText(this.selectedMapSize);

    for (let i = 0; i < SAVE_SLOTS_COUNT; i++) {
      const summary = WorldState.getSlotSummary(i);
      const card = document.createElement('div');

      if (!summary) {
        const spaceClass = analysis.fits ? 'has-space' : 'no-space';
        const leftText = analysis.remainingSafeBytes >= 0
          ? this.formatBytes(analysis.remainingSafeBytes)
          : '0 B';

        card.className = 'save-slot-card empty';
        card.innerHTML = `
          <div>
            <div class="save-slot-title">Save Slot ${i + 1} — Empty</div>
            <div class="save-slot-stats">
              New map: 🗺️ ${scaleText} (${this.selectedMapSize}×${this.selectedMapSize}) •
              Est. Save: ~${this.formatBytes(analysis.target.initialBytes)} (Max ~${this.formatBytes(analysis.target.worstCaseBytes)})
            </div>
            <div class="save-slot-space ${spaceClass}">
              ${analysis.fits
                ? `🟢 Space available (${leftText} left)`
                : `🔴 No space left (needs ~${this.formatBytes(analysis.target.worstCaseBytes)} max, ${leftText} left)`}
            </div>
          </div>
          <div class="save-slot-actions">
            <button class="retro-btn ${analysis.fits ? 'primary' : 'danger'}" data-new ${!analysis.fits ? 'disabled' : ''}>
              🌱 New ${scaleText} Game
            </button>
          </div>
        `;
        card.querySelector('[data-new]').addEventListener('click', () => {
          if (this.ui.onSelectNewSlot) this.ui.onSelectNewSlot(i, this.selectedMapSize);
        });
      } else {
        const season = SEASONS[(summary.seasonIdx || 0) % SEASONS.length];
        const timeStr = this.ui.formatPlaytime(summary.playtimeSeconds);
        const mapSize = summary.size || BASE_WORLD_SIZE;
        const slotScaleText = this._formatScaleText(mapSize);
        const slotBytes = WorldState.getSlotSize(i);
        const slotMaxBytes = WorldState.estimateMapSaveSize(mapSize).worstCaseBytes;
        card.className = 'save-slot-card';
        card.innerHTML = `
          <div>
            <div class="save-slot-title">Save Slot ${i + 1} — ${season.icon} ${season.name} Day ${summary.day}</div>
            <div class="save-slot-stats">
              <span>🗺️ ${slotScaleText} (${mapSize}×${mapSize})</span>
              <span>💾 ${this.formatBytes(slotBytes)} (Max ~${this.formatBytes(slotMaxBytes)})</span>
              <span>⏱ ${timeStr}</span>
              <span>📅 ${summary.totalDaysPassed} Days Past</span>
              <span>🪙 ${summary.gold} G</span>
              <span>⭐ Lv.${summary.level}</span>
            </div>
          </div>
          <div class="save-slot-actions">
            <button class="retro-btn primary" data-load>📂 Play</button>
            <button class="retro-btn danger small" data-clear>🗑️ Clear</button>
          </div>
        `;
        card.querySelector('[data-load]').addEventListener('click', () => {
          if (this.ui.onSelectLoadSlot) this.ui.onSelectLoadSlot(i);
        });
        card.querySelector('[data-clear]').addEventListener('click', () => {
          this.openConfirm(
            `Clear Save Slot ${i + 1} (${season.name} Day ${summary.day}, ${summary.gold}G, Lv.${summary.level})? This cannot be undone.`,
            () => {
              WorldState.clearSlot(i);
              this.renderSaveSlots();
              this.ui.toast(`Save Slot ${i + 1} cleared.`, 'warn');
            }
          );
        });
      }

      list.appendChild(card);
    }

    this._renderStorageUsage();
  }

  renderSaveSlots() {
    this._renderMapSizePicker();
    this._renderSaveSlotCards();
  }

  _renderStorageUsage() {
    const el = document.getElementById('storage-usage');
    if (!el) return;
    const { savesBytes, settingsBytes, totalBytes } = WorldState.getStorageUsage();
    el.innerHTML = `
      <span>💾 Saves: <strong>${this.formatBytes(savesBytes)}</strong></span>
      <span>⚙️ Settings: <strong>${this.formatBytes(settingsBytes)}</strong></span>
      <span>📦 Total: <strong>${this.formatBytes(totalBytes)}</strong></span>
    `;
  }

  renderDevModal() {
    const maxCoord = (this.ui.systems.world?.size || BASE_WORLD_SIZE) - 1;
    const devActive = Boolean(
      this.ui.options?.devFreeMoney &&
      this.ui.options?.devNoTired &&
      this.ui.options?.devUnlimitedSeeds
    );
    const statusEl = document.getElementById('dev-modal-status');
    if (statusEl) {
      statusEl.textContent = devActive ? 'DEV ON' : 'DEV OFF';
    }

    document.querySelectorAll('[data-dev-opt]').forEach((cb) => {
      cb.checked = Boolean(this.ui.options[cb.dataset.devOpt]);
    });

    const gxInput = document.getElementById('dev-tp-gx');
    const gzInput = document.getElementById('dev-tp-gz');
    if (gxInput) gxInput.max = String(maxCoord);
    if (gzInput) gzInput.max = String(maxCoord);

    const pos = this.ui.systems.getPlayerState ? this.ui.systems.getPlayerState() : null;
    if (pos) {
      const half = (this.ui.systems.world?.size || BASE_WORLD_SIZE) / 2;
      const curGx = Math.floor(pos.wx + half);
      const curGz = Math.floor(pos.wz + half);
      const posEl = document.getElementById('dev-current-pos');
      if (posEl) posEl.textContent = `Current: (${curGx}, ${curGz}) • Max: ${maxCoord}`;
      if (gxInput && document.activeElement !== gxInput) gxInput.value = String(curGx);
      if (gzInput && document.activeElement !== gzInput) gzInput.value = String(curGz);
    }

    const p2Btn = document.getElementById('btn-dev-tp-p2');
    if (p2Btn) p2Btn.classList.toggle('hidden', !this.ui.options.coopMode);
  }

  renderOptions() {
    const list = document.getElementById('options-list');
    list.innerHTML = '';
    for (const meta of OPTION_META) {
      const row = document.createElement('label');
      row.className = 'option-row';
      if (meta.type === 'select') {
        const currentVal = this.ui.options[meta.key];
        const isNumeric = typeof meta.choices[0]?.value === 'number';
        const optsHtml = meta.choices
          .map((c) => `<option value="${c.value}" ${String(currentVal) === String(c.value) ? 'selected' : ''}>${c.label}</option>`)
          .join('');
        row.innerHTML = `
          <div class="option-info">
            <div class="option-title">${meta.label}</div>
            <div class="option-desc">${meta.desc}</div>
          </div>
          <select class="bot-select">${optsHtml}</select>
        `;
        row.querySelector('select').addEventListener('change', (e) => {
          this.ui.options[meta.key] = isNumeric ? Number(e.target.value) : e.target.value;
          if (this.ui.onOptionsChange) this.ui.onOptionsChange(this.ui.options);
        });
      } else {
        row.innerHTML = `
          <div class="option-info">
            <div class="option-title">${meta.label}</div>
            <div class="option-desc">${meta.desc}</div>
          </div>
          <input class="option-toggle" type="checkbox" ${this.ui.options[meta.key] ? 'checked' : ''} />
        `;
        row.querySelector('input').addEventListener('change', (e) => {
          this.ui.options[meta.key] = e.target.checked;
          if (this.ui.onOptionsChange) this.ui.onOptionsChange(this.ui.options);
        });
      }
      list.appendChild(row);
    }
  }

  renderInventory() {
    const s = this.ui.systems;
    document.getElementById('bag-capacity-text').textContent =
      `${s.getUsedSlotsCount()} / ${s.slots.length} slots (5 Pages)`;

    const pagesEl = document.getElementById('inventory-pages');
    pagesEl.innerHTML = '';
    for (let p = 0; p < BACKPACK_PAGES; p++) {
      const btn = document.createElement('button');
      btn.className = `bag-page-btn ${p === this.currentBagPage ? 'active' : ''}`;
      btn.textContent = `Page ${p + 1}`;
      btn.addEventListener('click', () => {
        this.currentBagPage = p;
        this.renderInventory();
      });
      pagesEl.appendChild(btn);
    }

    const grid = document.getElementById('inventory-grid');
    grid.innerHTML = '';

    const start = this.currentBagPage * SLOTS_PER_PAGE;
    const end = Math.min(s.slots.length, start + SLOTS_PER_PAGE);

    for (let idx = start; idx < end; idx++) {
      const slot = s.slots[idx];
      const cell = document.createElement('div');
      cell.className = `item-slot ${!slot ? 'empty' : ''} ${this.inspectedSlot === idx ? 'selected' : ''}`;
      if (idx < 10) {
        cell.innerHTML = `<span class="slot-key">${idx === 9 ? 0 : idx + 1}</span>`;
      }

      if (slot) {
        const def = ITEMS[slot.itemId];
        const tier = def?.type === 'tool' ? s.toolTiers[slot.itemId] || 1 : 1;
        const img = document.createElement('img');
        img.className = 'slot-icon';
        img.src = this.ui.atlas.getItemIcon(slot.itemId, tier);
        cell.appendChild(img);

        if (def?.type === 'tool') {
          const badge = document.createElement('span');
          badge.className = 'slot-badge';
          badge.textContent = `T${tier}`;
          cell.appendChild(badge);
        } else if (slot.qty > 1) {
          const qty = document.createElement('span');
          qty.className = 'slot-qty';
          qty.textContent = slot.qty;
          cell.appendChild(qty);
        }
      }

      cell.addEventListener('click', () => {
        this.inspectedSlot = idx;
        this.renderInventory();
      });
      grid.appendChild(cell);
    }

    this._renderInspector();
  }

  _renderInspector() {
    const panel = document.getElementById('item-inspector');
    const idx = this.inspectedSlot;
    const slot = idx !== null ? this.ui.systems.slots[idx] : null;
    if (!slot) {
      panel.innerHTML =
        '<div class="inspector-empty">Select an item to inspect, equip to quickbar, eat, or discard.</div>';
      return;
    }

    const def = ITEMS[slot.itemId];
    const tier = def.type === 'tool' ? this.ui.systems.toolTiers[slot.itemId] || 1 : 1;
    const icon = this.ui.atlas.getItemIcon(slot.itemId, tier);

    const statsParts = [`Qty: ${slot.qty}`];
    if (def.type === 'tool') statsParts.push(`Tier: ${TOOL_TIERS[tier].name} (Lv.${tier})`);
    else statsParts.push('Stack: Unlimited');
    if (def.sellPrice) statsParts.push(`Sell: ${def.sellPrice}G`);
    if (def.energyGain) statsParts.push(`Energy: +${def.energyGain}`);

    panel.innerHTML = `
      <div class="inspector-header">
        <img src="${icon}" alt="${def.name}" />
        <div>
          <div class="inspector-title">${def.name}</div>
          <div class="shop-item-desc">${def.type.toUpperCase()}</div>
        </div>
      </div>
      <div class="inspector-desc">${def.desc}</div>
      <div class="inspector-stats">${statsParts.join(' • ')}</div>
      <div class="inspector-actions" id="inspector-actions"></div>
    `;

    const actions = document.getElementById('inspector-actions');

    if (idx >= 10) {
      const equipBtn = document.createElement('button');
      equipBtn.className = 'retro-btn small primary';
      equipBtn.textContent = `Swap to Slot ${this.ui.systems.selectedQuickIdx === 9 ? 0 : this.ui.systems.selectedQuickIdx + 1}`;
      equipBtn.addEventListener('click', () => {
        this.ui.systems.swapSlots(idx, this.ui.systems.selectedQuickIdx);
        this.inspectedSlot = this.ui.systems.selectedQuickIdx;
        this.ui.refreshAll();
      });
      actions.appendChild(equipBtn);
    } else {
      const selBtn = document.createElement('button');
      selBtn.className = 'retro-btn small primary';
      selBtn.textContent = 'Equip Active';
      selBtn.addEventListener('click', () => {
        this.ui.systems.selectedQuickIdx = idx;
        this.ui.refreshAll();
      });
      actions.appendChild(selBtn);
    }

    if (def.energyGain || def.hpGain) {
      const eatBtn = document.createElement('button');
      eatBtn.className = 'retro-btn small';
      eatBtn.textContent = 'Eat (+Energy)';
      eatBtn.addEventListener('click', () => {
        this.ui.systems.eatItem(slot.itemId);
        this.ui.audio.play('eat');
        this.ui.refreshAll();
      });
      actions.appendChild(eatBtn);
    }

    if (def.type !== 'tool') {
      const dropBtn = document.createElement('button');
      dropBtn.className = 'retro-btn small';
      dropBtn.textContent = 'Discard 1';
      dropBtn.addEventListener('click', () => {
        slot.qty -= 1;
        if (slot.qty <= 0) {
          this.ui.systems.slots[idx] = null;
          this.inspectedSlot = null;
        }
        this.ui.refreshAll();
      });
      actions.appendChild(dropBtn);
    }
  }

  renderShop() {
    document.getElementById('shop-gold-text').textContent = this.ui.systems.gold;
    const container = document.getElementById('shop-content');
    container.innerHTML = '';

    const season = this.ui.systems.getCurrentSeason();

    if (this.shopTab === 'buy') {
      for (const itemId of SHOP_STOCK) {
        const def = ITEMS[itemId];
        const crop = def.cropId ? CROPS[def.cropId] : null;
        const inSeason = crop ? (crop.seasons.includes(season.id) && season.id !== 'winter') : true;
        const seasonTag = crop
          ? inSeason
            ? ` ✅ In Season`
            : ` ⚠️ (${crop.seasons.join('/')} • +1d out of season)`
          : '';

        const row = document.createElement('div');
        row.className = 'shop-row';
        row.innerHTML = `
          <div class="shop-item-info">
            <img src="${this.ui.atlas.getItemIcon(itemId)}" alt="${def.name}" />
            <div>
              <div class="shop-item-title">${def.name}${seasonTag}</div>
              <div class="shop-item-desc">${def.desc}</div>
            </div>
          </div>
          <div class="shop-item-actions">
            <strong>${def.buyPrice}G</strong>
            <button class="retro-btn small primary" data-buy="1">Buy 1</button>
            <button class="retro-btn small" data-buy="5">Buy 5</button>
          </div>
        `;
        row.querySelector('[data-buy="1"]').addEventListener('click', () => {
          const res = this.ui.systems.buyItem(itemId, 1);
          this.ui.audio.play(res.ok ? 'coin' : 'error');
          this.ui.toast(res.msg, res.ok ? 'good' : 'warn');
          this.ui.refreshAll();
        });
        row.querySelector('[data-buy="5"]').addEventListener('click', () => {
          const res = this.ui.systems.buyItem(itemId, 5);
          this.ui.audio.play(res.ok ? 'coin' : 'error');
          this.ui.toast(res.msg, res.ok ? 'good' : 'warn');
          this.ui.refreshAll();
        });
        container.appendChild(row);
      }
    } else if (this.shopTab === 'sell') {
      let hasSellable = false;
      this.ui.systems.slots.forEach((slot, idx) => {
        if (!slot) return;
        const def = ITEMS[slot.itemId];
        if (!def || def.type === 'tool' || !def.sellPrice) return;
        hasSellable = true;

        const row = document.createElement('div');
        row.className = 'shop-row';
        row.innerHTML = `
          <div class="shop-item-info">
            <img src="${this.ui.atlas.getItemIcon(slot.itemId)}" alt="${def.name}" />
            <div>
              <div class="shop-item-title">${def.name} ×${slot.qty}</div>
              <div class="shop-item-desc">Unit Value: ${def.sellPrice}G • Stack: ${def.sellPrice * slot.qty}G</div>
            </div>
          </div>
          <div class="shop-item-actions">
            <button class="retro-btn small primary" data-sell="1">Sell 1</button>
            <button class="retro-btn small" data-sell="all">Sell All</button>
          </div>
        `;
        row.querySelector('[data-sell="1"]').addEventListener('click', () => {
          const res = this.ui.systems.sellFromSlot(idx, 1);
          this.ui.audio.play(res.ok ? 'coin' : 'error');
          this.ui.toast(res.msg, 'good');
          this.ui.refreshAll();
        });
        row.querySelector('[data-sell="all"]').addEventListener('click', () => {
          const res = this.ui.systems.sellFromSlot(idx, slot.qty);
          this.ui.audio.play(res.ok ? 'coin' : 'error');
          this.ui.toast(res.msg, 'good');
          this.ui.refreshAll();
        });
        container.appendChild(row);
      });

      if (!hasSellable) {
        container.innerHTML =
          '<div class="inspector-empty">You have no crops, logs, or stones to sell yet.</div>';
      }
    } else if (this.shopTab === 'upgrades') {
      for (const toolId of ['axe', 'pickaxe', 'hoe', 'watering_can']) {
        const curTier = this.ui.systems.toolTiers[toolId];
        const def = ITEMS[toolId];
        const maxTier = toolId === 'watering_can' ? 5 : 4;
        const nextTier = curTier < maxTier ? curTier + 1 : null;
        const recipe = nextTier ? UPGRADE_RECIPES[nextTier] : null;

        const row = document.createElement('div');
        row.className = 'shop-row';
        row.innerHTML = `
          <div class="shop-item-info">
            <img src="${this.ui.atlas.getItemIcon(toolId, curTier)}" alt="${def.name}" />
            <div>
              <div class="shop-item-title">${def.name} (${TOOL_TIERS[curTier].name} Lv.${curTier})</div>
              <div class="shop-item-desc">${
                recipe
                  ? `Next: ${TOOL_TIERS[nextTier].name} — ${recipe.gold}G, ${recipe.wood} Wood, ${recipe.stone} Stone${recipe.ore ? `, ${recipe.ore} Ore` : ''}`
                  : `Maximum ${TOOL_TIERS[curTier].name} Tier Reached!`
              }</div>
            </div>
          </div>
          <div class="shop-item-actions">
            <button class="retro-btn small primary" ${!recipe ? 'disabled' : ''}>${recipe ? 'Upgrade' : 'Maxed'}</button>
          </div>
        `;
        if (recipe) {
          row.querySelector('button').addEventListener('click', () => {
            const res = this.ui.systems.upgradeTool(toolId);
            this.ui.audio.play(res.ok ? 'coin' : 'error');
            this.ui.toast(res.msg, res.ok ? 'good' : 'warn');
            this.ui.refreshAll();
          });
        }
        container.appendChild(row);
      }

      const bpRow = document.createElement('div');
      bpRow.className = 'shop-row';
      bpRow.innerHTML = `
        <div class="shop-item-info">
          <div style="font-size:28px;width:38px;text-align:center;">🎒</div>
          <div>
            <div class="shop-item-title">5-Page Homesteader Bag (${this.ui.systems.slots.length} slots)</div>
            <div class="shop-item-desc">All 5 pages (24 slots each) &amp; unlimited item stacking unlocked!</div>
          </div>
        </div>
        <div class="shop-item-actions">
          <button class="retro-btn small primary" disabled>Maxed</button>
        </div>
      `;
      container.appendChild(bpRow);
    }
  }
}
