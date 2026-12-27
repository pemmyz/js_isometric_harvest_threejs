import {
  DAY_END_MIN,
  DAY_START_MIN,
  DAYS_PER_SEASON,
  ITEMS,
  REAL_SEC_PER_GAME_MIN,
  SEASONS,
  SHOP_STOCK,
  TOOL_TIERS,
  TOTAL_BAG_SLOTS,
  UPGRADE_RECIPES,
} from './Config.js';

export class GameSystems {
  constructor(worldState) {
    this.world = worldState;
    this.options = {};
    this.getPlayerState = null;
    this.resetNewGame();
  }

  createEmptySessionStats() {
    return {
      fallenTrees: 0,
      collectedTrees: 0,
      destroyedRocks: 0,
      harvestedPlants: 0,
      plantedPlants: 0,
      distanceTravelled: 0,
      travelTimeSeconds: 0,
    };
  }

  resetSessionStats() {
    this.sessionStats = this.createEmptySessionStats();
  }

  resetNewGame() {
    this.hp = 100;
    this.maxHp = 100;
    this.energy = 100;
    this.maxEnergy = 100;
    this.gold = 150;
    this.xp = 0;
    this.level = 1;

    this.day = 1;
    this.seasonIdx = 0;
    this.minutesOfDay = DAY_START_MIN;
    this.playtimeSeconds = 0;
    this.totalDaysPassed = 0;
    this._secAccum = 0;
    this.isRaining = false;
    this._weatherCheckTimer = 0;

    this.backpackLevel = 5;
    this.slots = new Array(TOTAL_BAG_SLOTS).fill(null);
    this.selectedQuickIdx = 0;

    this.toolTiers = {
      axe: 1,
      pickaxe: 1,
      hoe: 1,
      watering_can: 1,
    };
    this.waterLevel = TOOL_TIERS[1].waterCap;
    this.playerPos = null;
    this.resetSessionStats();

    // Starting equipment & seeds
    this.slots[0] = { itemId: 'axe', qty: 1 };
    this.slots[1] = { itemId: 'pickaxe', qty: 1 };
    this.slots[2] = { itemId: 'hoe', qty: 1 };
    this.slots[3] = { itemId: 'watering_can', qty: 1 };
    this.slots[4] = { itemId: 'seed_turnip', qty: 6 };
    this.slots[5] = { itemId: 'seed_carrot', qty: 4 };
    this.slots[6] = { itemId: 'ration', qty: 2 };
  }

  exportState() {
    return {
      hp: this.hp,
      maxHp: this.maxHp,
      energy: this.energy,
      maxEnergy: this.maxEnergy,
      gold: this.gold,
      xp: this.xp,
      level: this.level,
      day: this.day,
      seasonIdx: this.seasonIdx,
      minutesOfDay: this.minutesOfDay,
      playtimeSeconds: this.playtimeSeconds,
      totalDaysPassed: this.totalDaysPassed,
      isRaining: this.isRaining,
      backpackLevel: this.backpackLevel,
      slots: this.slots,
      selectedQuickIdx: this.selectedQuickIdx,
      toolTiers: this.toolTiers,
      waterLevel: this.waterLevel,
      playerPos: this.getPlayerState ? this.getPlayerState() : this.playerPos,
    };
  }

  importState(data) {
    if (!data) return;
    this.hp = data.hp ?? 100;
    this.maxHp = data.maxHp ?? 100;
    this.energy = data.energy ?? 100;
    this.maxEnergy = data.maxEnergy ?? 100;
    this.gold = data.gold ?? 150;
    this.xp = data.xp ?? 0;
    this.level = data.level ?? 1;
    this.day = data.day ?? 1;
    this.seasonIdx = data.seasonIdx ?? 0;
    this.minutesOfDay = data.minutesOfDay ?? DAY_START_MIN;
    this.playtimeSeconds = data.playtimeSeconds ?? 0;
    this.totalDaysPassed = data.totalDaysPassed ?? 0;
    this.isRaining = Boolean(data.isRaining);
    this._weatherCheckTimer = 0;
    this.backpackLevel = 5;
    this.slots = Array.isArray(data.slots) ? data.slots.slice(0, TOTAL_BAG_SLOTS) : [];
    while (this.slots.length < TOTAL_BAG_SLOTS) {
      this.slots.push(null);
    }
    this.selectedQuickIdx = data.selectedQuickIdx ?? 0;
    this.toolTiers = data.toolTiers || { axe: 1, pickaxe: 1, hoe: 1, watering_can: 1 };
    this.waterLevel = data.waterLevel ?? TOOL_TIERS[this.toolTiers.watering_can || 1].waterCap;
    this.playerPos = data.playerPos || null;
    this.resetSessionStats();
  }

  getCurrentSeason() {
    return SEASONS[this.seasonIdx % SEASONS.length];
  }

  getFormattedTime() {
    const total = Math.floor(this.minutesOfDay);
    const h24 = Math.floor(total / 60) % 24;
    const m = total % 60;
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    const mm = String(Math.floor(m / 5) * 5).padStart(2, '0');
    return `${String(h12).padStart(2, '0')}:${mm} ${ampm}`;
  }

  updateTime(dt, onMidnight) {
    this._secAccum += dt;
    while (this._secAccum >= REAL_SEC_PER_GAME_MIN) {
      this._secAccum -= REAL_SEC_PER_GAME_MIN;
      this.minutesOfDay += 1;
      if (this.minutesOfDay >= DAY_END_MIN) {
        if (onMidnight) onMidnight();
        break;
      }
    }
  }

  rollDailyWeather(season) {
    if (!season || season.id === 'winter') {
      this.isRaining = false;
      return false;
    }
    const chance = season.id === 'autumn' ? 0.35 : season.id === 'spring' ? 0.3 : 0.18;
    this.isRaining = Math.random() < chance;
    this._weatherCheckTimer = 0;
    return this.isRaining;
  }

  updateWeather(dt, season, onChange) {
    if (!season || season.id === 'winter') {
      if (this.isRaining) {
        this.isRaining = false;
        if (onChange) onChange(false);
      }
      return;
    }

    this._weatherCheckTimer += dt;
    if (this._weatherCheckTimer < 45) return;
    this._weatherCheckTimer = 0;

    const prev = this.isRaining;
    if (this.isRaining) {
      if (Math.random() < 0.4) this.isRaining = false;
    } else {
      const startChance = season.id === 'autumn' ? 0.22 : season.id === 'spring' ? 0.18 : 0.1;
      if (Math.random() < startChance) this.isRaining = true;
    }

    if (this.isRaining !== prev && onChange) {
      onChange(this.isRaining);
    }
  }

  sleepAndAdvanceDay(fainted = false) {
    const prevSeason = this.seasonIdx;
    this.day += 1;
    this.totalDaysPassed += 1;
    if (this.day > DAYS_PER_SEASON) {
      this.day = 1;
      this.seasonIdx = (this.seasonIdx + 1) % SEASONS.length;
    }
    const seasonChanged = this.seasonIdx !== prevSeason;
    const season = this.getCurrentSeason();

    const cropRes = this.world.advanceDailyCrops(season);
    const planted = cropRes?.plantedCount ?? 0;
    const watered = cropRes?.wateredCount ?? 0;
    const grown = cropRes?.grownCount ?? 0;
    const mature = cropRes?.matureCount ?? 0;
    const totalMature = cropRes?.totalMatureCount ?? mature;
    this.minutesOfDay = DAY_START_MIN;
    this._secAccum = 0;

    if (fainted) {
      this.energy = Math.floor(this.maxEnergy * 0.65);
      this.hp = Math.floor(this.maxHp * 0.8);
    } else {
      this.energy = this.maxEnergy;
      this.hp = this.maxHp;
    }

    const isRaining = this.rollDailyWeather(season);
    const rainWatered = isRaining ? this.world.waterAllFarmTiles() : 0;

    const savePromise = this.world.saveToStorage(this.exportState(), this.world.activeSlot);
    return { seasonChanged, season, planted, watered, grown, mature, totalMature, isRaining, rainWatered, savePromise };
  }

  hasEnergy(amount) {
    if (this.options?.devNoTired) return true;
    return this.energy >= amount;
  }

  consumeEnergy(amount) {
    if (this.options?.devNoTired) {
      this.energy = this.maxEnergy;
      return;
    }
    this.energy = Math.max(0, this.energy - amount);
  }

  addXp(amount) {
    this.xp += amount;
    const needed = this.level * 100;
    if (this.xp >= needed) {
      this.xp -= needed;
      this.level += 1;
      this.maxEnergy += 5;
      this.maxHp += 5;
      this.energy = Math.min(this.maxEnergy, this.energy + 25);
      this.hp = Math.min(this.maxHp, this.hp + 25);
      return true;
    }
    return false;
  }

  getSelectedItem() {
    const slot = this.slots[this.selectedQuickIdx];
    return slot ? ITEMS[slot.itemId] : null;
  }

  getItemCount(itemId) {
    let total = 0;
    for (const s of this.slots) {
      if (s && s.itemId === itemId) total += s.qty;
    }
    return total;
  }

  getUsedSlotsCount() {
    return this.slots.filter(Boolean).length;
  }

  addItem(itemId, qty = 1) {
    const def = ITEMS[itemId];
    if (!def || qty <= 0) return 0;

    const maxStack = def.type === 'tool' ? 1 : Infinity;
    let remaining = qty;

    // 1. Stack onto existing slots without limitation
    if (maxStack > 1) {
      for (let i = 0; i < this.slots.length && remaining > 0; i++) {
        const s = this.slots[i];
        if (s && s.itemId === itemId && s.qty < maxStack) {
          s.qty += remaining;
          remaining = 0;
        }
      }
    }

    // 2. Fill empty slots
    for (let i = 0; i < this.slots.length && remaining > 0; i++) {
      if (!this.slots[i]) {
        const take = maxStack === Infinity ? remaining : Math.min(remaining, maxStack);
        this.slots[i] = { itemId, qty: take };
        remaining -= take;
      }
    }

    return qty - remaining;
  }

  consumeItem(itemId, qty = 1) {
    if (this.getItemCount(itemId) < qty) return false;
    let left = qty;
    for (let i = this.slots.length - 1; i >= 0 && left > 0; i--) {
      const s = this.slots[i];
      if (s && s.itemId === itemId) {
        const take = Math.min(left, s.qty);
        s.qty -= take;
        left -= take;
        if (s.qty <= 0) this.slots[i] = null;
      }
    }
    return true;
  }

  swapSlots(idxA, idxB) {
    if (
      idxA < 0 ||
      idxB < 0 ||
      idxA >= this.slots.length ||
      idxB >= this.slots.length ||
      idxA === idxB
    ) {
      return;
    }
    const tmp = this.slots[idxA];
    this.slots[idxA] = this.slots[idxB];
    this.slots[idxB] = tmp;
  }

  eatItem(itemId) {
    const def = ITEMS[itemId];
    if (!def || (!def.energyGain && !def.hpGain)) return false;
    if (!this.consumeItem(itemId, 1)) return false;
    this.energy = Math.min(this.maxEnergy, this.energy + (def.energyGain || 0));
    this.hp = Math.min(this.maxHp, this.hp + (def.hpGain || 0));
    return true;
  }

  buyItem(itemId, qty = 1) {
    const def = ITEMS[itemId];
    if (!def || !def.buyPrice) return { ok: false, msg: 'Item not for sale.' };
    const free = !!this.options?.devFreeMoney;
    const cost = def.buyPrice * qty;
    if (!free && this.gold < cost) return { ok: false, msg: 'Not enough Gold!' };
    const added = this.addItem(itemId, qty);
    if (added === 0) return { ok: false, msg: 'Backpack is full!' };
    if (!free) this.gold -= def.buyPrice * added;
    return { ok: true, msg: `Bought ${added}x ${def.name}${free ? ' (Free)' : ''}` };
  }

  sellFromSlot(slotIdx, qty = 1) {
    const s = this.slots[slotIdx];
    if (!s) return { ok: false, msg: 'Empty slot.' };
    const def = ITEMS[s.itemId];
    if (!def || def.type === 'tool' || !def.sellPrice) {
      return { ok: false, msg: 'Cannot sell this item.' };
    }
    const amount = Math.min(qty, s.qty);
    const earned = def.sellPrice * amount;
    s.qty -= amount;
    if (s.qty <= 0) this.slots[slotIdx] = null;
    this.gold += earned;
    return { ok: true, earned, msg: `Sold ${amount}x ${def.name} for ${earned}G` };
  }

  upgradeTool(toolId) {
    const currentTier = this.toolTiers[toolId];
    const maxTier = toolId === 'watering_can' ? 5 : 4;
    if (!currentTier || currentTier >= maxTier) {
      return { ok: false, msg: `Already at max ${TOOL_TIERS[maxTier].name} tier!` };
    }
    const nextTier = currentTier + 1;
    const recipe = UPGRADE_RECIPES[nextTier];
    const free = !!this.options?.devFreeMoney;

    if (!free) {
      if (this.gold < recipe.gold) return { ok: false, msg: `Need ${recipe.gold}G.` };
      if (this.getItemCount('wood') < recipe.wood) return { ok: false, msg: `Need ${recipe.wood} Wood.` };
      if (this.getItemCount('stone') < recipe.stone) return { ok: false, msg: `Need ${recipe.stone} Stone.` };
      if (this.getItemCount('ore_chunk') < recipe.ore) return { ok: false, msg: `Need ${recipe.ore} Ore.` };

      this.gold -= recipe.gold;
      if (recipe.wood > 0) this.consumeItem('wood', recipe.wood);
      if (recipe.stone > 0) this.consumeItem('stone', recipe.stone);
      if (recipe.ore > 0) this.consumeItem('ore_chunk', recipe.ore);
    }

    this.toolTiers[toolId] = nextTier;
    if (toolId === 'watering_can') {
      this.waterLevel = TOOL_TIERS[nextTier].waterCap;
    }

    return {
      ok: true,
      msg: `Upgraded ${ITEMS[toolId].name} to ${TOOL_TIERS[nextTier].name}!${free ? ' (Free)' : ''}`,
    };
  }

  upgradeAllToolsToMax() {
    let upgraded = 0;
    for (const toolId of ['axe', 'pickaxe', 'hoe', 'watering_can']) {
      while (this.upgradeTool(toolId).ok) {
        upgraded++;
      }
    }
    return upgraded;
  }

  buyAllStoreItems(targetQty = 10) {
    let boughtTypes = 0;
    for (const itemId of SHOP_STOCK) {
      const current = this.getItemCount(itemId);
      const needed = targetQty - current;
      if (needed > 0) {
        const res = this.buyItem(itemId, needed);
        if (res.ok) boughtTypes++;
      }
    }
    return boughtTypes;
  }
}
