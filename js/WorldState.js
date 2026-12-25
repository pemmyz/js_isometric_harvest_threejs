// --- WorldState.js ---

import {
  BASE_WORLD_SIZE,
  CROPS,
  ROCK_TYPES,
  TILE_STATE,
  TREE_TYPES,
  WORLD_SIZE,
} from './Config.js';

export const SAVE_SLOTS_COUNT = 5;
const LEGACY_SAVE_KEY = 'forest_furrows_save_v1';
const GZIP_PREFIX = 'gz1:';

const V3_TREE_TO_CHAR = {
  small: 's',
  birch: 'b',
  pine: 'p',
  oak: 'o',
  ancient: 'a',
  golden: 'g',
};
const V3_CHAR_TO_TREE = Object.fromEntries(
  Object.entries(V3_TREE_TO_CHAR).map(([k, v]) => [v, k])
);

const V3_ROCK_TO_CHAR = {
  small: 'k',
  medium: 'm',
  boulder: 'd',
  mineral: 'n',
};
const V3_CHAR_TO_ROCK = Object.fromEntries(
  Object.entries(V3_ROCK_TO_CHAR).map(([k, v]) => [v, k])
);

const V3_PROP_TO_CHAR = {
  grass: ['q', 'r', 't'],
  flower: ['f', 'y', 'z'],
  bush: ['u', 'i', 'j'],
};
const V3_CHAR_TO_PROP = {
  q: { kind: 'grass', variant: 0 },
  r: { kind: 'grass', variant: 1 },
  t: { kind: 'grass', variant: 2 },
  f: { kind: 'flower', variant: 0 },
  y: { kind: 'flower', variant: 1 },
  z: { kind: 'flower', variant: 2 },
  u: { kind: 'bush', variant: 0 },
  i: { kind: 'bush', variant: 1 },
  j: { kind: 'bush', variant: 2 },
};

const V3_EMPTY_RUN_CHARS = {
  [TILE_STATE.UNTOUCHED]: '.',
  [TILE_STATE.CLEARED]: 'c',
  [TILE_STATE.HOED]: 'h',
  [TILE_STATE.WATERED]: 'w',
  [TILE_STATE.HARVESTED]: 'v',
};
const V3_CHAR_TO_EMPTY_STATE = {
  '.': TILE_STATE.UNTOUCHED,
  c: TILE_STATE.CLEARED,
  h: TILE_STATE.HOED,
  w: TILE_STATE.WATERED,
  v: TILE_STATE.HARVESTED,
};

const V3_CROP_TO_CODE = {
  turnip: 0,
  carrot: 1,
  potato: 2,
  strawberry: 3,
  tomato: 4,
  corn: 5,
  cabbage: 6,
  pumpkin: 7,
};
const V3_CODE_TO_CROP = Object.fromEntries(
  Object.entries(V3_CROP_TO_CODE).map(([k, v]) => [v, k])
);

export class WorldState {
  constructor(size = WORLD_SIZE) {
    this.tiles = [];
    this.droppedItems = [];
    this.nextUid = 1;
    this.activeSlot = 0;
    this._saveQueue = Promise.resolve();
    this.setSize(size);
  }

  setSize(size = BASE_WORLD_SIZE) {
    this.size = size;
    const cx = Math.floor(this.size / 2);
    const cz = Math.floor(this.size / 2);
    this.cabinOrigin = { gx: cx - 2, gz: cz - 4 }; // 2x2 footprint: 34..35, 32..33 at 72x72
    this.binPos = { gx: cx + 1, gz: cz - 3 };      // 37, 33 at 72x72
    this.pondCenter = { gx: cx + 8, gz: cz + 2 };  // 44, 38 at 72x72
    this.spawnPos = { gx: cx, gz: cz - 1 };        // 36, 35 at 72x72
  }

  _idx(gx, gz) {
    return gz * this.size + gx;
  }

  inBounds(gx, gz) {
    return gx >= 0 && gz >= 0 && gx < this.size && gz < this.size;
  }

  getTile(gx, gz) {
    if (!this.inBounds(gx, gz)) return null;
    return this.tiles[this._idx(gx, gz)];
  }

  _hash2(x, z, seed = 409) {
    const s = Math.sin(x * 127.1 + z * 311.7 + seed * 17.3) * 43758.5453123;
    return s - Math.floor(s);
  }

  _noise(x, z, scale, seed) {
    const sx = x / scale;
    const sz = z / scale;
    const ix = Math.floor(sx);
    const iz = Math.floor(sz);
    const fx = sx - ix;
    const fz = sz - iz;
    const u = fx * fx * (3 - 2 * fx);
    const v = fz * fz * (3 - 2 * fz);
    const a = this._hash2(ix, iz, seed);
    const b = this._hash2(ix + 1, iz, seed);
    const c = this._hash2(ix, iz + 1, seed);
    const d = this._hash2(ix + 1, iz + 1, seed);
    return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
  }

  generateNewWorld(seed = Math.floor(Math.random() * 100000), size = this.size) {
    this.setSize(size);
    this.tiles = new Array(this.size * this.size);
    this.droppedItems = [];
    this.nextUid = 1;

    const cx = Math.floor(this.size / 2);
    const cz = Math.floor(this.size / 2);
    const isOriginal = this.size === BASE_WORLD_SIZE;

    // 1. Initialize base tiles
    for (let z = 0; z < this.size; z++) {
      for (let x = 0; x < this.size; x++) {
        this.tiles[this._idx(x, z)] = {
          gx: x,
          gz: z,
          state: TILE_STATE.UNTOUCHED,
          isPond: false,
          isPondBank: false,
          isCabin: false,
          isShippingBin: false,
          tree: null,
          rock: null,
          crop: null,
          prop: null,
          decor: null,
        };
      }
    }

    // 2. Carve Bottomless Pond (organic 5x5 oval around pondCenter)
    for (let z = this.pondCenter.gz - 3; z <= this.pondCenter.gz + 3; z++) {
      for (let x = this.pondCenter.gx - 3; x <= this.pondCenter.gx + 3; x++) {
        const tile = this.getTile(x, z);
        if (!tile) continue;
        const dx = (x - this.pondCenter.gx) / 2.45;
        const dz = (z - this.pondCenter.gz) / 2.15;
        const dist = dx * dx + dz * dz + (this._hash2(x, z, seed + 5) - 0.5) * 0.22;
        if (dist <= 1.0) {
          tile.isPond = true;
          tile.state = TILE_STATE.UNTOUCHED;
        }
      }
    }

    // Mark pond banks
    for (let z = this.pondCenter.gz - 4; z <= this.pondCenter.gz + 4; z++) {
      for (let x = this.pondCenter.gx - 4; x <= this.pondCenter.gx + 4; x++) {
        const tile = this.getTile(x, z);
        if (!tile || tile.isPond) continue;
        if (this.isNearPond(x, z)) {
          tile.isPondBank = true;
        }
      }
    }

    // 3. Place Cabin (2x2) & Shipping Bin
    for (let dz = 0; dz < 2; dz++) {
      for (let dx = 0; dx < 2; dx++) {
        const t = this.getTile(this.cabinOrigin.gx + dx, this.cabinOrigin.gz + dz);
        if (t) {
          t.isCabin = true;
          t.state = TILE_STATE.CLEARED;
        }
      }
    }
    const binTile = this.getTile(this.binPos.gx, this.binPos.gz);
    if (binTile) {
      binTile.isShippingBin = true;
      binTile.state = TILE_STATE.CLEARED;
    }

    // 4. Starting Clearing, pond path & forest corridors
    for (let z = 0; z < this.size; z++) {
      for (let x = 0; x < this.size; x++) {
        const tile = this.getTile(x, z);
        if (tile.isPond || tile.isCabin || tile.isShippingBin) continue;

        const distCenter = Math.hypot(x - cx, z - cz);
        const distPond = Math.hypot(x - this.pondCenter.gx, z - this.pondCenter.gz);

        if (distCenter < 4.3) {
          tile.state = distCenter < 2.8 ? TILE_STATE.CLEARED : TILE_STATE.UNTOUCHED;
          if (tile.state === TILE_STATE.UNTOUCHED && this._hash2(x, z, seed + 22) > 0.65) {
            tile.prop = { kind: 'flower', variant: Math.floor(this._hash2(x, z, seed + 33) * 3) };
          }
          continue;
        }

        const onPondPath =
          x >= cx + 1 &&
          x <= cx + 6 &&
          Math.abs(z - (cz + (x - (cx + 1)) * 0.35)) < 1.3;
        if (onPondPath) {
          tile.state = TILE_STATE.UNTOUCHED;
          if (this._hash2(x, z, seed + 44) > 0.7) {
            tile.prop = { kind: 'grass', variant: 0 };
          }
          continue;
        }

        // Carve navigable corridors through the dense forest (N/S/E/W trails from middle cabin area to edges)
        const onWestCorridor = x < cx - 3 && x >= 4 && Math.abs(z - (cz + Math.sin(x * 0.25) * 1.6)) < 1.35;
        const onEastCorridor = x > this.pondCenter.gx + 2 && x < this.size - 4 && Math.abs(z - (this.pondCenter.gz + Math.sin(x * 0.2) * 1.4)) < 1.35;
        const onNorthCorridor = z < this.cabinOrigin.gz - 1 && z >= 4 && Math.abs(x - (cx + Math.cos(z * 0.24) * 1.6)) < 1.35;
        const onSouthCorridor = z > cz + 3 && z < this.size - 4 && Math.abs(x - (cx + Math.sin(z * 0.22) * 1.6)) < 1.35;

        if (onWestCorridor || onEastCorridor || onNorthCorridor || onSouthCorridor) {
          tile.state = TILE_STATE.CLEARED;
          tile.tree = null;
          tile.rock = null;
          tile.prop = null;
          continue;
        }

        if (tile.isPondBank) {
          const r = this._hash2(x, z, seed + 51);
          if (r > 0.74) {
            this._placeRock(tile, 'small');
          } else if (r < 0.25) {
            tile.prop = { kind: 'flower', variant: 1 };
          }
          continue;
        }

        const forestNoise = this._noise(x, z, 6.5, seed + 101);
        const groveNoise = this._noise(x, z, 14, seed + 202);
        const rand = this._hash2(x, z, seed + 303);
        const rand2 = this._hash2(x, z, seed + 404);

        // On bigger maps (>1x), preserve the exact template while sprinkling natural outer glades in deep forest
        if (!isOriginal && distCenter > 30 && forestNoise < 0.22 && groveNoise > 0.55) {
          tile.state = TILE_STATE.UNTOUCHED;
          if (rand > 0.76) {
            tile.prop = { kind: rand2 > 0.5 ? 'flower' : 'grass', variant: Math.floor(rand2 * 3) };
          } else if (rand < 0.06) {
            this._placeRock(tile, 'small');
          }
          continue;
        }

        const density = Math.min(0.68, 0.28 + forestNoise * 0.25 + (distCenter > 14 ? 0.14 : 0));

        if (rand < density && distPond > 3.8) {
          let treeType = 'pine';
          if (distCenter > 24 && rand2 > 0.965) {
            treeType = 'golden';
          } else if (distCenter > 16 && rand2 > 0.86) {
            treeType = 'ancient';
          } else if (groveNoise > 0.62) {
            treeType = rand2 > 0.45 ? 'birch' : 'small';
          } else if (groveNoise > 0.42) {
            treeType = rand2 > 0.4 ? 'oak' : 'pine';
          } else {
            treeType = rand2 > 0.25 ? 'pine' : 'small';
          }
          this._placeTree(tile, treeType);
        } else if (rand > 0.86) {
          let rockType = 'small';
          if (distCenter > 18 && rand2 > 0.91) rockType = 'mineral';
          else if (distCenter > 11 && rand2 > 0.72) rockType = 'boulder';
          else if (rand2 > 0.42) rockType = 'medium';
          this._placeRock(tile, rockType);
        } else if (rand > 0.74) {
          const k = rand2 > 0.68 ? 'bush' : rand2 > 0.34 ? 'flower' : 'grass';
          tile.prop = { kind: k, variant: Math.floor(rand2 * 3) };
        }
      }
    }

    const spawnTile = this.getTile(this.spawnPos.gx, this.spawnPos.gz);
    if (spawnTile) {
      spawnTile.tree = null;
      spawnTile.rock = null;
      spawnTile.prop = null;
      spawnTile.state = TILE_STATE.CLEARED;
    }
  }

  _placeTree(tile, type) {
    const def = TREE_TYPES[type];
    tile.tree = {
      type,
      hp: def.hp,
      maxHp: def.hp,
      isStump: false,
      stumpHp: Math.max(2, Math.ceil(def.hp * 0.4)),
      hitFlash: 0,
      falling: false,
      fallAngle: 0,
      fallDir: Math.random() > 0.5 ? 1 : -1,
    };
    tile.prop = null;
  }

  _placeRock(tile, type) {
    const def = ROCK_TYPES[type];
    tile.rock = {
      type,
      hp: def.hp,
      maxHp: def.hp,
      hitFlash: 0,
    };
    tile.prop = null;
  }

  plantSapling(gx, gz, treeType) {
    const tile = this.getTile(gx, gz);
    if (!tile || tile.isPond || tile.isCabin || tile.isShippingBin) return false;
    if (tile.tree || tile.rock || tile.crop || tile.decor) return false;
    this._placeTree(tile, treeType === 'oak' ? 'small' : 'pine');
    if (treeType === 'oak') {
      tile.tree.targetType = 'oak';
      tile.tree.saplingDays = 0;
    }
    tile.state = TILE_STATE.UNTOUCHED;
    return true;
  }

  spawnDrop(itemId, qty, gx, gz) {
    const jitterX = (Math.random() - 0.5) * 0.45;
    const jitterZ = (Math.random() - 0.5) * 0.45;
    this.droppedItems.push({
      uid: this.nextUid++,
      itemId,
      qty,
      gx: gx + jitterX,
      gz: gz + jitterZ,
      bobPhase: Math.random() * Math.PI * 2,
    });
  }

  isWalkable(gx, gz) {
    const tile = this.getTile(gx, gz);
    if (!tile) return false;
    if (tile.isPond || tile.isCabin || tile.isShippingBin) return false;
    if (tile.tree) return false; // includes stumps & falling trees
    if (tile.rock) return false;
    if (tile.decor && tile.decor.kind === 'fence') return false;
    return true;
  }

  findPathAStar(
    startGx,
    startGz,
    goalGx,
    goalGz,
    allowAdjacentGoal = false,
    maxNodes = this.size * this.size,
    isPassableFn = null,
    stepCostFn = null
  ) {
    if (!this.inBounds(startGx, startGz) || !this.inBounds(goalGx, goalGz)) return null;

    const passable = isPassableFn || ((x, z) => this.isWalkable(x, z));
    const goalTilePassable = passable(goalGx, goalGz);
    const goalIsAnyAdjacent = !goalTilePassable && allowAdjacentGoal;
    if (!goalTilePassable && !allowAdjacentGoal) return null;

    if (goalIsAnyAdjacent) {
      let hasAnyNeighbor = false;
      for (let dz = -1; dz <= 1 && !hasAnyNeighbor; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          if (passable(goalGx + dx, goalGz + dz)) {
            hasAnyNeighbor = true;
            break;
          }
        }
      }
      if (!hasAnyNeighbor) return null;
    }

    const isGoal = (x, z) =>
      goalIsAnyAdjacent
        ? (Math.abs(x - goalGx) <= 1 && Math.abs(z - goalGz) <= 1 && (x !== goalGx || z !== goalGz))
        : (x === goalGx && z === goalGz);

    if (isGoal(startGx, startGz)) return [];

    const size = this.size;
    const key = (x, z) => z * size + x;
    const startKey = key(startGx, startGz);

    const open = [];
    const closed = new Uint8Array(size * size);
    const cameFrom = new Int32Array(size * size).fill(-1);
    const gScore = new Float32Array(size * size).fill(Infinity);
    const fScore = new Float32Array(size * size).fill(Infinity);

    const heapPush = (node) => {
      open.push(node);
      let i = open.length - 1;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (fScore[open[i]] >= fScore[open[parent]]) break;
        const tmp = open[i];
        open[i] = open[parent];
        open[parent] = tmp;
        i = parent;
      }
    };

    const heapPop = () => {
      const top = open[0];
      const last = open.pop();
      if (open.length > 0) {
        open[0] = last;
        let i = 0;
        const n = open.length;
        while (true) {
          const left = (i << 1) + 1;
          const right = left + 1;
          let smallest = i;
          if (left < n && fScore[open[left]] < fScore[open[smallest]]) smallest = left;
          if (right < n && fScore[open[right]] < fScore[open[smallest]]) smallest = right;
          if (smallest === i) break;
          const tmp = open[i];
          open[i] = open[smallest];
          open[smallest] = tmp;
          i = smallest;
        }
      }
      return top;
    };

    const h = (x, z) => Math.hypot(goalGx - x, goalGz - z);

    gScore[startKey] = 0;
    fScore[startKey] = h(startGx, startGz);
    heapPush(startKey);

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414], [-1, -1, 1.414],
    ];

    let visited = 0;
    while (open.length > 0 && visited < maxNodes) {
      const current = heapPop();
      if (closed[current]) continue;

      const cx = current % size;
      const cz = Math.floor(current / size);

      if (isGoal(cx, cz)) {
        const path = [];
        let cur = current;
        while (cur !== startKey && cur !== -1) {
          path.push({ gx: cur % size, gz: Math.floor(cur / size) });
          cur = cameFrom[cur];
        }
        path.reverse();
        return path;
      }

      closed[current] = 1;
      visited++;

      for (const [dx, dz, baseCost] of dirs) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (!passable(nx, nz)) continue;

        if (dx !== 0 && dz !== 0) {
          if (!passable(cx + dx, cz) || !passable(cx, cz + dz)) continue;
        }

        const nKey = key(nx, nz);
        if (closed[nKey]) continue;

        const extra = stepCostFn ? stepCostFn(nx, nz) : 0;
        const tentativeG = gScore[current] + baseCost + extra;
        if (tentativeG < gScore[nKey]) {
          cameFrom[nKey] = current;
          gScore[nKey] = tentativeG;
          fScore[nKey] = tentativeG + h(nx, nz);
          heapPush(nKey);
        }
      }
    }

    return null;
  }

  isNearPond(gx, gz) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const t = this.getTile(gx + dx, gz + dz);
        if (t && t.isPond) return true;
      }
    }
    return false;
  }

  isNearCabin(gx, gz) {
    return (
      gx >= this.cabinOrigin.gx - 1 &&
      gx <= this.cabinOrigin.gx + 2 &&
      gz >= this.cabinOrigin.gz - 1 &&
      gz <= this.cabinOrigin.gz + 2
    );
  }

  isNearBin(gx, gz) {
    return Math.abs(gx - this.binPos.gx) <= 1 && Math.abs(gz - this.binPos.gz) <= 1;
  }

  advanceDailyCrops(season) {
    let plantedCount = 0;
    let wateredCount = 0;
    let grownCount = 0;
    let matureCount = 0;
    let totalMatureCount = 0;

    for (const tile of this.tiles) {
      if (!tile.crop) continue;
      const def = CROPS[tile.crop.cropId];
      if (!def) continue;

      if (tile.crop.cropUid === undefined) {
        tile.crop.cropUid = this.nextUid++;
      }

      plantedCount++;
      tile.crop.daysPlanted = (tile.crop.daysPlanted || 0) + 1;

      const inSeason = def.seasons.includes(season.id) && season.id !== 'winter';
      if (!inSeason && !tile.crop.outOfSeasonExtra) {
        tile.crop.outOfSeasonExtra = 1;
      }

      const wasWatered = Boolean(tile.crop.wateredToday || tile.state === TILE_STATE.WATERED);
      if (wasWatered) {
        wateredCount++;
        tile.crop.wateredDays = (tile.crop.wateredDays || 0) + 1;
      }

      if (tile.crop.stage < 4 && !tile.crop.fullyGrown) {
        const prevProgress = tile.crop.progressDays || 0;

        if (wasWatered) {
          // Watered crops grow even out of season (including winter), with +1 extra day required
          const gain = inSeason ? season.growthMult : 1.0;
          tile.crop.progressDays = prevProgress + gain;
        } else if (inSeason) {
          tile.crop.progressDays = prevProgress + 0.2;
        }

        const requiredDays = def.growthDays + (tile.crop.outOfSeasonExtra || 0);
        const ratio = Math.min(1, (tile.crop.progressDays || 0) / requiredDays);
        const newStage = ratio >= 1
          ? 4
          : Math.max(
              tile.crop.stage,
              tile.crop.progressDays > 0 ? 1 : 0,
              Math.min(3, Math.floor(ratio * 4))
            );

        if ((tile.crop.progressDays || 0) > prevProgress || newStage > tile.crop.stage) {
          grownCount++;
        }
        tile.crop.stage = newStage;

        if (newStage >= 4) {
          tile.crop.fullyGrown = true;
          matureCount++;
        } else {
          tile.crop.fullyGrown = false;
        }
      } else {
        tile.crop.stage = 4;
        tile.crop.fullyGrown = true;
      }

      if (tile.crop.fullyGrown) {
        totalMatureCount++;
      }

      tile.crop.wateredToday = false;
      if (tile.crop.fullyGrown) {
        tile.state = TILE_STATE.MATURE;
      } else {
        tile.state = tile.crop.stage === 0 ? TILE_STATE.PLANTED : TILE_STATE.GROWING;
      }
    }

    for (const tile of this.tiles) {
      if (!tile.crop && tile.state === TILE_STATE.WATERED) {
        tile.state = TILE_STATE.HOED;
      }
      if (tile.tree && tile.tree.targetType && tile.tree.saplingDays !== undefined) {
        tile.tree.saplingDays++;
        if (tile.tree.saplingDays >= 2) {
          this._placeTree(tile, tile.tree.targetType);
        }
      }
    }

    return { plantedCount, wateredCount, grownCount, matureCount, totalMatureCount };
  }

  updateWateredSeeds(dt, seasonId, onSprout) {
    let sproutedThisTick = 0;
    for (const tile of this.tiles) {
      if (!tile.crop || tile.crop.stage !== 0) continue;
      if (!tile.crop.wateredToday && tile.state !== TILE_STATE.WATERED) continue;

      const def = CROPS[tile.crop.cropId];
      if (!def) continue;

      const inSeason = def.seasons.includes(seasonId) && seasonId !== 'winter';
      if (!inSeason && !tile.crop.outOfSeasonExtra) {
        tile.crop.outOfSeasonExtra = 1;
      }

      tile.crop.wateredToday = true;
      tile.crop.sproutTimer = (tile.crop.sproutTimer || 0) + dt;
      if (sproutedThisTick < 4 && tile.crop.sproutTimer >= 10) {
        tile.crop.stage = 1;
        tile.crop.sproutTimer = 0;
        sproutedThisTick++;
        if (onSprout) onSprout(tile);
      }
    }
  }

  waterAllFarmTiles(onTileWatered) {
    let count = 0;
    for (const tile of this.tiles) {
      if (tile.isPond || tile.isCabin || tile.isShippingBin) continue;
      if (tile.crop && (tile.crop.fullyGrown || tile.crop.stage >= 4)) continue;

      const needsWater =
        tile.state === TILE_STATE.HOED ||
        tile.state === TILE_STATE.HARVESTED ||
        tile.state === TILE_STATE.PLANTED ||
        tile.state === TILE_STATE.GROWING ||
        Boolean(tile.crop && !tile.crop.wateredToday && tile.state !== TILE_STATE.WATERED);

      if (!needsWater) continue;

      tile.state = TILE_STATE.WATERED;
      if (tile.crop) {
        tile.crop.wateredToday = true;
        if (tile.crop.sproutTimer === undefined) {
          tile.crop.sproutTimer = 0;
        }
      }
      count++;
      if (onTileWatered) onTileWatered(tile);
    }
    return count;
  }

  /* ========================================================================
     PeerJS P2P Co-op Snapshot & Incremental Tile Sync
     ======================================================================== */

  _packTile(t) {
    const entry = [t.state];
    if (t.isPond) entry.push('P');
    else if (t.isPondBank) entry.push('B');
    else if (t.isCabin) entry.push('C');
    else if (t.isShippingBin) entry.push('S');
    else entry.push(0);

    if (t.tree) {
      const treePack = { t: t.tree.type, h: t.tree.hp };
      if (t.tree.isStump) {
        treePack.s = 1;
        treePack.sh = t.tree.stumpHp;
      }
      if (t.tree.targetType) treePack.tt = t.tree.targetType;
      if (t.tree.saplingDays) treePack.sd = t.tree.saplingDays;
      entry.push(treePack);
    } else {
      entry.push(0);
    }

    entry.push(t.rock ? { t: t.rock.type, h: t.rock.hp } : 0);
    entry.push(t.crop ? { ...t.crop } : 0);
    entry.push(t.prop ? { ...t.prop } : 0);
    entry.push(t.decor ? { ...t.decor } : 0);

    while (entry.length > 1 && entry[entry.length - 1] === 0) {
      entry.pop();
    }
    return entry;
  }

  _unpackTile(entry, gx, gz) {
    const flag = entry[1] || 0;
    const treeRaw = entry[2] || 0;
    const rockRaw = entry[3] || 0;

    return {
      gx,
      gz,
      state: entry[0],
      isPond: flag === 'P',
      isPondBank: flag === 'B',
      isCabin: flag === 'C',
      isShippingBin: flag === 'S',
      tree: treeRaw ? {
        type: treeRaw.t,
        hp: Number.isFinite(treeRaw.h) ? treeRaw.h : (TREE_TYPES[treeRaw.t]?.hp ?? 5),
        maxHp: TREE_TYPES[treeRaw.t]?.hp ?? 5,
        isStump: !!treeRaw.s,
        stumpHp: Number.isFinite(treeRaw.sh) ? treeRaw.sh : Math.max(2, Math.ceil((TREE_TYPES[treeRaw.t]?.hp ?? 5) * 0.4)),
        targetType: treeRaw.tt || undefined,
        saplingDays: treeRaw.sd || 0,
        hitFlash: 0,
        falling: false,
        fallAngle: 0,
        fallDir: 1,
      } : null,
      rock: rockRaw ? {
        type: rockRaw.t,
        hp: rockRaw.h,
        maxHp: ROCK_TYPES[rockRaw.t].hp,
        hitFlash: 0,
      } : null,
      crop: entry[4] || null,
      prop: entry[5] || null,
      decor: entry[6] || null,
    };
  }

  _packCropCompact(crop) {
    const stage = crop.stage || 0;
    const code = Object.prototype.hasOwnProperty.call(V3_CROP_TO_CODE, crop.cropId)
      ? V3_CROP_TO_CODE[crop.cropId]
      : crop.cropId;
    const arr = [
      code,
      stage,
      crop.progressDays ? Math.round(crop.progressDays * 100) / 100 : 0,
      crop.wateredToday ? 1 : 0,
      crop.daysPlanted || 0,
      crop.wateredDays || 0,
      crop.outOfSeasonExtra || 0,
      crop.cropUid || 0,
      crop.sproutTimer ? Math.round(crop.sproutTimer * 100) / 100 : 0,
    ];

    if (crop.fullyGrown !== undefined && Boolean(crop.fullyGrown) !== (stage >= 4)) {
      arr.push(crop.fullyGrown ? 1 : 0);
    }

    while (arr.length > 1 && arr[arr.length - 1] === 0) {
      arr.pop();
    }
    return arr;
  }

  _unpackCropCompact(raw) {
    if (!Array.isArray(raw)) return { ...raw };
    const stage = raw[1] || 0;
    const cropId = typeof raw[0] === 'number' ? (V3_CODE_TO_CROP[raw[0]] ?? 'turnip') : raw[0];
    const crop = {
      cropId,
      stage,
      progressDays: raw[2] || 0,
      wateredToday: Boolean(raw[3]),
      daysPlanted: raw[4] || 0,
      wateredDays: raw[5] || 0,
      outOfSeasonExtra: raw[6] || 0,
      sproutTimer: raw[8] || 0,
      fullyGrown: raw[9] !== undefined ? Boolean(raw[9]) : stage >= 4,
    };
    if (raw[7]) crop.cropUid = raw[7];
    return crop;
  }

  _encodeTilesV3() {
    let stream = '';
    const extra = [];
    let runChar = '';
    let runCount = 0;

    const flushRun = () => {
      if (runCount <= 0) return;
      stream += runCount === 1 ? runChar : `${runChar}${runCount}`;
      runChar = '';
      runCount = 0;
    };

    for (let i = 0; i < this.tiles.length; i++) {
      const t = this.tiles[i];
      const hasFlag = t.isPond || t.isPondBank || t.isCabin || t.isShippingBin;
      const hasObj = t.tree || t.rock || t.crop || t.prop || t.decor;

      if (!hasFlag && !hasObj) {
        const ch = V3_EMPTY_RUN_CHARS[t.state];
        if (ch) {
          if (ch === runChar) {
            runCount++;
          } else {
            flushRun();
            runChar = ch;
            runCount = 1;
          }
          continue;
        }
      }

      flushRun();

      if (hasFlag && !hasObj) {
        if (t.isPond && t.state === TILE_STATE.UNTOUCHED) { stream += 'P'; continue; }
        if (t.isPondBank && t.state === TILE_STATE.UNTOUCHED) { stream += 'B'; continue; }
        if (t.isCabin && t.state === TILE_STATE.CLEARED) { stream += 'C'; continue; }
        if (t.isShippingBin && t.state === TILE_STATE.CLEARED) { stream += 'S'; continue; }
      }

      if (!hasFlag && t.state === TILE_STATE.UNTOUCHED) {
        if (t.tree && !t.rock && !t.crop && !t.prop && !t.decor) {
          const def = TREE_TYPES[t.tree.type];
          const ch = V3_TREE_TO_CHAR[t.tree.type];
          if (
            ch &&
            def &&
            !t.tree.isStump &&
            !t.tree.targetType &&
            !t.tree.saplingDays &&
            t.tree.hp === def.hp
          ) {
            stream += ch;
            continue;
          }
        } else if (t.rock && !t.tree && !t.crop && !t.prop && !t.decor) {
          const def = ROCK_TYPES[t.rock.type];
          const ch = V3_ROCK_TO_CHAR[t.rock.type];
          if (ch && def && t.rock.hp === def.hp) {
            stream += ch;
            continue;
          }
        } else if (t.prop && !t.tree && !t.rock && !t.crop && !t.decor) {
          const chars = V3_PROP_TO_CHAR[t.prop.kind];
          const ch = chars ? chars[t.prop.variant] : null;
          if (ch) {
            stream += ch;
            continue;
          }
        }
      }

      const packed = this._packTile(t);
      if (t.crop && packed[4]) {
        packed[4] = this._packCropCompact(t.crop);
      }
      stream += 'x';
      extra.push(packed);
    }

    flushRun();
    return { stream, extra };
  }

  _decodeTilesV3(stream, extra, size) {
    const total = size * size;
    const tiles = new Array(total);
    const extraArr = Array.isArray(extra) ? extra : [];
    let extraIdx = 0;
    let tileIdx = 0;
    let pos = 0;
    const len = stream.length;

    const makeBase = (gx, gz, state) => ({
      gx,
      gz,
      state,
      isPond: false,
      isPondBank: false,
      isCabin: false,
      isShippingBin: false,
      tree: null,
      rock: null,
      crop: null,
      prop: null,
      decor: null,
    });

    while (pos < len && tileIdx < total) {
      const ch = stream[pos++];

      const emptyState = V3_CHAR_TO_EMPTY_STATE[ch];
      if (emptyState !== undefined) {
        let count = 0;
        while (pos < len) {
          const code = stream.charCodeAt(pos);
          if (code < 48 || code > 57) break;
          count = count * 10 + (code - 48);
          pos++;
        }
        if (count === 0) count = 1;
        for (let k = 0; k < count && tileIdx < total; k++, tileIdx++) {
          tiles[tileIdx] = makeBase(tileIdx % size, Math.floor(tileIdx / size), emptyState);
        }
        continue;
      }

      const gx = tileIdx % size;
      const gz = Math.floor(tileIdx / size);

      if (ch === 'P') {
        const t = makeBase(gx, gz, TILE_STATE.UNTOUCHED);
        t.isPond = true;
        tiles[tileIdx++] = t;
      } else if (ch === 'B') {
        const t = makeBase(gx, gz, TILE_STATE.UNTOUCHED);
        t.isPondBank = true;
        tiles[tileIdx++] = t;
      } else if (ch === 'C') {
        const t = makeBase(gx, gz, TILE_STATE.CLEARED);
        t.isCabin = true;
        tiles[tileIdx++] = t;
      } else if (ch === 'S') {
        const t = makeBase(gx, gz, TILE_STATE.CLEARED);
        t.isShippingBin = true;
        tiles[tileIdx++] = t;
      } else if (V3_CHAR_TO_TREE[ch]) {
        const type = V3_CHAR_TO_TREE[ch];
        const def = TREE_TYPES[type];
        const t = makeBase(gx, gz, TILE_STATE.UNTOUCHED);
        t.tree = {
          type,
          hp: def.hp,
          maxHp: def.hp,
          isStump: false,
          stumpHp: Math.max(2, Math.ceil(def.hp * 0.4)),
          hitFlash: 0,
          falling: false,
          fallAngle: 0,
          fallDir: 1,
        };
        tiles[tileIdx++] = t;
      } else if (V3_CHAR_TO_ROCK[ch]) {
        const type = V3_CHAR_TO_ROCK[ch];
        const def = ROCK_TYPES[type];
        const t = makeBase(gx, gz, TILE_STATE.UNTOUCHED);
        t.rock = {
          type,
          hp: def.hp,
          maxHp: def.hp,
          hitFlash: 0,
        };
        tiles[tileIdx++] = t;
      } else if (V3_CHAR_TO_PROP[ch]) {
        const prop = V3_CHAR_TO_PROP[ch];
        const t = makeBase(gx, gz, TILE_STATE.UNTOUCHED);
        t.prop = { kind: prop.kind, variant: prop.variant };
        tiles[tileIdx++] = t;
      } else if (ch === 'x') {
        const entry = extraArr[extraIdx++];
        if (!Array.isArray(entry)) return null;
        const unpacked = this._unpackTile(entry, gx, gz);
        if (unpacked.crop) {
          unpacked.crop = this._unpackCropCompact(unpacked.crop);
        }
        tiles[tileIdx++] = unpacked;
      } else {
        return null;
      }
    }

    return tileIdx === total ? tiles : null;
  }

  exportTile(tile) {
    return {
      gx: tile.gx,
      gz: tile.gz,
      data: this._packTile(tile),
    };
  }

  applyTileSnapshot(packet) {
    if (!packet || !this.inBounds(packet.gx, packet.gz) || !Array.isArray(packet.data)) {
      return null;
    }
    const unpacked = this._unpackTile(packet.data, packet.gx, packet.gz);
    this.tiles[this._idx(packet.gx, packet.gz)] = unpacked;
    return unpacked;
  }

  exportWorldSnapshot(meta = {}) {
    return {
      version: 2,
      size: this.size,
      tiles: this.tiles.map((t) => this._packTile(t)),
      droppedItems: this.droppedItems.map((d) => ({ ...d })),
      meta,
    };
  }

  importWorldSnapshot(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.tiles)) return null;
    const snapSize = Number.isInteger(snapshot.size)
      ? snapshot.size
      : Math.round(Math.sqrt(snapshot.tiles.length));
    if (snapSize < BASE_WORLD_SIZE || snapSize * snapSize !== snapshot.tiles.length) {
      return null;
    }
    this.setSize(snapSize);
    this.tiles = snapshot.tiles.map((entry, idx) =>
      this._unpackTile(entry, idx % this.size, Math.floor(idx / this.size))
    );
    this.droppedItems = Array.isArray(snapshot.droppedItems)
      ? snapshot.droppedItems.map((d) => ({ ...d }))
      : [];
    this.nextUid = this.droppedItems.reduce((m, d) => Math.max(m, d.uid + 1), 1);
    return snapshot.meta || null;
  }

  static slotKey(slotIdx) {
    return `forest_furrows_slot_${slotIdx}_v1`;
  }

  static metaKey(slotIdx) {
    return `forest_furrows_meta_${slotIdx}_v1`;
  }

  static getSlotSummary(slotIdx) {
    if (slotIdx === 0 && !localStorage.getItem(WorldState.slotKey(0))) {
      const legacy = localStorage.getItem(LEGACY_SAVE_KEY);
      if (legacy) {
        try {
          const parsed = JSON.parse(legacy);
          const gs = parsed?.gameState || {};
          const meta = {
            size: BASE_WORLD_SIZE,
            playtimeSeconds: gs.playtimeSeconds ?? 0,
            totalDaysPassed: gs.totalDaysPassed ?? Math.max(0, (gs.day ?? 1) - 1),
            day: gs.day ?? 1,
            seasonIdx: gs.seasonIdx ?? 0,
            gold: gs.gold ?? 150,
            level: gs.level ?? 1,
          };
          localStorage.setItem(WorldState.slotKey(0), legacy);
          localStorage.setItem(WorldState.metaKey(0), JSON.stringify(meta));
          localStorage.removeItem(LEGACY_SAVE_KEY);
        } catch {
          // Ignore unreadable legacy save
        }
      }
    }

    const rawMeta = localStorage.getItem(WorldState.metaKey(slotIdx));
    if (rawMeta) {
      try {
        const parsed = JSON.parse(rawMeta);
        return { size: BASE_WORLD_SIZE, ...parsed };
      } catch {
        // Fallback to full save parse
      }
    }

    const rawSave = localStorage.getItem(WorldState.slotKey(slotIdx));
    if (!rawSave || rawSave.startsWith(GZIP_PREFIX)) return null;
    try {
      const data = JSON.parse(rawSave);
      const gs = data?.gameState || {};
      const inferredSize = Number.isInteger(data?.size)
        ? data.size
        : Array.isArray(data?.tiles)
          ? Math.round(Math.sqrt(data.tiles.length))
          : BASE_WORLD_SIZE;
      return {
        size: inferredSize || BASE_WORLD_SIZE,
        playtimeSeconds: gs.playtimeSeconds ?? 0,
        totalDaysPassed: gs.totalDaysPassed ?? 0,
        day: gs.day ?? 1,
        seasonIdx: gs.seasonIdx ?? 0,
        gold: gs.gold ?? 150,
        level: gs.level ?? 1,
      };
    } catch {
      return null;
    }
  }

  static clearSlot(slotIdx) {
    localStorage.removeItem(WorldState.slotKey(slotIdx));
    localStorage.removeItem(WorldState.metaKey(slotIdx));
  }

  static clearAllSaves() {
    for (let i = 0; i < SAVE_SLOTS_COUNT; i++) {
      WorldState.clearSlot(i);
    }
    localStorage.removeItem(LEGACY_SAVE_KEY);
  }

  static getStorageUsage() {
    let savesBytes = 0;
    let settingsBytes = 0;

    try {
      const saveKeys = new Set([LEGACY_SAVE_KEY]);
      for (let i = 0; i < SAVE_SLOTS_COUNT; i++) {
        saveKeys.add(WorldState.slotKey(i));
        saveKeys.add(WorldState.metaKey(i));
      }

      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith('forest_furrows_')) continue;
        const val = localStorage.getItem(key) || '';
        const bytes = (key.length + val.length) * 2; // UTF-16 storage size
        if (saveKeys.has(key)) {
          savesBytes += bytes;
        } else {
          settingsBytes += bytes;
        }
      }
    } catch {
      // Ignore storage access errors
    }

    return {
      savesBytes,
      settingsBytes,
      totalBytes: savesBytes + settingsBytes,
    };
  }

  static _bytesToBase64(bytes) {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  static _base64ToBytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  static async _gzipToBase64(text) {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
    const buffer = await new Response(stream).arrayBuffer();
    return GZIP_PREFIX + WorldState._bytesToBase64(new Uint8Array(buffer));
  }

  static async _gunzipFromBase64(raw) {
    const bytes = WorldState._base64ToBytes(raw.slice(GZIP_PREFIX.length));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream).text();
  }

  saveToStorage(gameState, slotIdx = this.activeSlot) {
    if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx >= SAVE_SLOTS_COUNT) {
      return Promise.resolve(false);
    }

    const slotKey = WorldState.slotKey(slotIdx);
    const metaKey = WorldState.metaKey(slotIdx);

    // Snapshot synchronously so mutations during async compression cannot corrupt the save
    const { stream, extra } = this._encodeTilesV3();
    const payload = {
      version: 3,
      size: this.size,
      stream,
      extra,
      droppedItems: this.droppedItems,
      gameState,
    };

    const meta = {
      size: this.size,
      playtimeSeconds: gameState.playtimeSeconds ?? 0,
      totalDaysPassed: gameState.totalDaysPassed ?? 0,
      day: gameState.day ?? 1,
      seasonIdx: gameState.seasonIdx ?? 0,
      gold: gameState.gold ?? 150,
      level: gameState.level ?? 1,
    };

    const serializedPayload = JSON.stringify(payload);
    const serializedMeta = JSON.stringify(meta);

    const runSave = async () => {
      let dataToStore = serializedPayload;
      if (typeof CompressionStream === 'function') {
        try {
          const compressed = await WorldState._gzipToBase64(serializedPayload);
          if (compressed.length < serializedPayload.length) {
            dataToStore = compressed;
          }
        } catch (err) {
          console.warn('Gzip compression failed, falling back to plain v3 JSON:', err);
        }
      }

      // Read rollback snapshot inside the queue so it reflects the latest committed save
      const prevPayload = localStorage.getItem(slotKey);
      const prevMeta = localStorage.getItem(metaKey);

      try {
        localStorage.removeItem(slotKey);
        localStorage.removeItem(metaKey);

        localStorage.setItem(slotKey, dataToStore);
        localStorage.setItem(metaKey, serializedMeta);
        return true;
      } catch (err) {
        try {
          localStorage.removeItem(slotKey);
          localStorage.removeItem(metaKey);
          if (prevPayload !== null) localStorage.setItem(slotKey, prevPayload);
          if (prevMeta !== null) localStorage.setItem(metaKey, prevMeta);
        } catch {
          // Ignore rollback errors
        }
        console.warn(
          `Failed to save slot ${slotIdx + 1} (${dataToStore.length} chars, raw ${serializedPayload.length} chars) to localStorage:`,
          err
        );
        return false;
      }
    };

    // Serialize async writes so auto-saves and manual saves never race
    const promise = this._saveQueue.then(runSave, runSave);
    this._saveQueue = promise.catch(() => false);
    return promise;
  }

  async loadFromStorage(slotIdx = this.activeSlot) {
    if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx >= SAVE_SLOTS_COUNT) {
      return null;
    }
    this.activeSlot = slotIdx;
    await this._saveQueue;

    const raw = localStorage.getItem(WorldState.slotKey(slotIdx));
    if (!raw) return null;
    try {
      let jsonText = raw;
      if (raw.startsWith(GZIP_PREFIX)) {
        if (typeof DecompressionStream !== 'function') {
          console.warn('Browser does not support DecompressionStream to read gzipped save.');
          return null;
        }
        jsonText = await WorldState._gunzipFromBase64(raw);
      }

      const data = JSON.parse(jsonText);
      if (!data) return null;

      let loadedTiles = null;
      let savedSize = BASE_WORLD_SIZE;

      if (data.version === 3 && typeof data.stream === 'string') {
        savedSize = data.size;
        if (!Number.isInteger(savedSize) || savedSize < BASE_WORLD_SIZE) return null;
        loadedTiles = this._decodeTilesV3(data.stream, data.extra, savedSize);
      } else if (Array.isArray(data.tiles)) {
        savedSize = Number.isInteger(data.size)
          ? data.size
          : Math.round(Math.sqrt(data.tiles.length));
        if (savedSize < BASE_WORLD_SIZE || savedSize * savedSize !== data.tiles.length) {
          return null;
        }
        loadedTiles = data.tiles.map((entry, idx) =>
          this._unpackTile(entry, idx % savedSize, Math.floor(idx / savedSize))
        );
      }

      if (!loadedTiles) return null;

      this.setSize(savedSize);
      this.tiles = loadedTiles;
      this.droppedItems = data.droppedItems || [];
      let maxUid = this.droppedItems.reduce((m, d) => Math.max(m, d.uid), 0);
      for (const t of loadedTiles) {
        if (t.crop?.cropUid > maxUid) maxUid = t.crop.cropUid;
      }
      this.nextUid = maxUid + 1;
      return data.gameState || null;
    } catch (err) {
      console.warn(`Failed to load slot ${slotIdx + 1}:`, err);
      return null;
    }
  }
}
