// --- WorldState.js ---

import {
  BASE_WORLD_SIZE,
  CROPS,
  ROCK_TYPES,
  STORAGE_QUOTA_BYTES,
  TILE_STATE,
  TOTAL_BAG_SLOTS,
  TREE_TYPES,
  WORLD_SIZE,
} from './Config.js';

export const SAVE_SLOTS_COUNT = 5;
const LEGACY_SAVE_KEY = 'forest_furrows_save_v1';
const GZIP_PREFIX = 'gz1:';
const GZIP2_PREFIX = 'gz2:';
const GZIP3_PREFIX = 'gz3:';
const BIN1_PREFIX = 'bin1:';
let activeMigrationPromise = null;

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

const V3_TREE_TO_CODE = {
  small: 1,
  birch: 2,
  pine: 3,
  oak: 4,
  ancient: 5,
  golden: 6,
};
const V3_CODE_TO_TREE = Object.fromEntries(
  Object.entries(V3_TREE_TO_CODE).map(([k, v]) => [v, k])
);

const V3_ROCK_TO_CODE = {
  small: 0,
  medium: 1,
  boulder: 2,
  mineral: 3,
};
const V3_CODE_TO_ROCK = Object.fromEntries(
  Object.entries(V3_ROCK_TO_CODE).map(([k, v]) => [v, k])
);

const V3_PROP_KIND_TO_CODE = {
  grass: 0,
  flower: 1,
  bush: 2,
};
const V3_CODE_TO_PROP_KIND = Object.fromEntries(
  Object.entries(V3_PROP_KIND_TO_CODE).map(([k, v]) => [v, k])
);

const V3_DECOR_TO_CODE = {
  fence: 1,
  lantern: 2,
};
const V3_CODE_TO_DECOR = Object.fromEntries(
  Object.entries(V3_DECOR_TO_CODE).map(([k, v]) => [v, k])
);

const V3_ITEM_TO_CODE = {
  axe: 0,
  pickaxe: 1,
  hoe: 2,
  watering_can: 3,
  wood: 4,
  hardwood: 5,
  amber_resin: 6,
  stone: 7,
  ore_chunk: 8,
  sapling_oak: 9,
  sapling_pine: 10,
  ration: 11,
  decor_lantern: 12,
  decor_fence: 13,
  seed_turnip: 14,
  seed_carrot: 15,
  seed_potato: 16,
  seed_strawberry: 17,
  seed_tomato: 18,
  seed_corn: 19,
  seed_cabbage: 20,
  seed_pumpkin: 21,
  turnip: 22,
  carrot: 23,
  potato: 24,
  strawberry: 25,
  tomato: 26,
  corn: 27,
  cabbage: 28,
  pumpkin: 29,
};
const V3_CODE_TO_ITEM = Object.fromEntries(
  Object.entries(V3_ITEM_TO_CODE).map(([k, v]) => [v, k])
);

const V5_EMPTY_STATES = [
  TILE_STATE.UNTOUCHED,
  TILE_STATE.CLEARED,
  TILE_STATE.HOED,
  TILE_STATE.WATERED,
  TILE_STATE.HARVESTED,
];
const V5_STATE_TO_EMPTY_OP = {
  [TILE_STATE.UNTOUCHED]: 0,
  [TILE_STATE.CLEARED]: 1,
  [TILE_STATE.HOED]: 2,
  [TILE_STATE.WATERED]: 3,
  [TILE_STATE.HARVESTED]: 4,
};
const V5_TREE_LIST = ['small', 'birch', 'pine', 'oak', 'ancient', 'golden'];
const V5_ROCK_LIST = ['small', 'medium', 'boulder', 'mineral'];
const V5_PROP_LIST = [
  { kind: 'grass', variant: 0 },
  { kind: 'grass', variant: 1 },
  { kind: 'grass', variant: 2 },
  { kind: 'flower', variant: 0 },
  { kind: 'flower', variant: 1 },
  { kind: 'flower', variant: 2 },
  { kind: 'bush', variant: 0 },
  { kind: 'bush', variant: 1 },
  { kind: 'bush', variant: 2 },
];

class BinaryWriter {
  constructor(initialSize = 2048) {
    this.buf = new Uint8Array(initialSize);
    this.len = 0;
  }

  _grow(need) {
    if (this.len + need <= this.buf.length) return;
    let nextCap = this.buf.length * 2;
    while (nextCap < this.len + need) nextCap *= 2;
    const next = new Uint8Array(nextCap);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }

  u8(v) {
    this._grow(1);
    this.buf[this.len++] = v & 0xff;
  }

  varint(n) {
    let v = Math.max(0, Math.floor(n)) >>> 0;
    this._grow(5);
    while (v >= 0x80) {
      this.buf[this.len++] = (v & 0x7f) | 0x80;
      v >>>= 7;
    }
    this.buf[this.len++] = v;
  }

  svarint(n) {
    const i = Math.round(n) | 0;
    const zz = ((i << 1) ^ (i >> 31)) >>> 0;
    this.varint(zz);
  }

  toUint8Array() {
    return this.buf.subarray(0, this.len);
  }
}

class BinaryReader {
  constructor(bytes) {
    this.buf = bytes;
    this.pos = 0;
  }

  u8() {
    if (this.pos >= this.buf.length) throw new Error('Unexpected EOF');
    return this.buf[this.pos++];
  }

  varint() {
    let res = 0;
    let shift = 0;
    while (true) {
      const b = this.u8();
      res |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) return res >>> 0;
      shift += 7;
    }
  }

  svarint() {
    const zz = this.varint();
    return (zz >>> 1) ^ -(zz & 1);
  }
}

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

  /* ========================================================================
     Compact v5 Binary & Legacy v3/v4 Storage Packers / Unpackers
     ======================================================================== */

  _encodeWorldBinaryV5(gameState) {
    const w = new BinaryWriter(Math.max(2048, this.tiles.length));
    w.u8(5); // Binary format v5
    w.varint(this.size);

    let runOp = -1;
    let runCount = 0;
    const flushRun = () => {
      if (runCount <= 0) return;
      if (runCount === 1) {
        w.u8(runOp); // 0..4
      } else {
        w.u8(5 + runOp); // 5..9 + varint count
        w.varint(runCount);
      }
      runOp = -1;
      runCount = 0;
    };

    for (let i = 0; i < this.tiles.length; i++) {
      const t = this.tiles[i];
      const hasFlag = t.isPond || t.isPondBank || t.isCabin || t.isShippingBin;
      const hasObj = t.tree || t.rock || t.crop || t.prop || t.decor;

      if (!hasFlag && !hasObj) {
        const op = V5_STATE_TO_EMPTY_OP[t.state];
        if (op !== undefined) {
          if (op === runOp) {
            runCount++;
          } else {
            flushRun();
            runOp = op;
            runCount = 1;
          }
          continue;
        }
      }

      flushRun();

      if (hasFlag && !hasObj) {
        if (t.isPond && t.state === TILE_STATE.UNTOUCHED) { w.u8(10); continue; }
        if (t.isPondBank && t.state === TILE_STATE.UNTOUCHED) { w.u8(11); continue; }
        if (t.isCabin && t.state === TILE_STATE.CLEARED) { w.u8(12); continue; }
        if (t.isShippingBin && t.state === TILE_STATE.CLEARED) { w.u8(13); continue; }
      }

      if (!hasFlag && t.state === TILE_STATE.UNTOUCHED) {
        if (t.tree && !t.rock && !t.crop && !t.prop && !t.decor) {
          const idx = V5_TREE_LIST.indexOf(t.tree.type);
          const def = TREE_TYPES[t.tree.type];
          if (idx >= 0 && def && !t.tree.isStump && !t.tree.targetType && !t.tree.saplingDays && t.tree.hp === def.hp) {
            w.u8(14 + idx);
            continue;
          }
        } else if (t.rock && !t.tree && !t.crop && !t.prop && !t.decor) {
          const idx = V5_ROCK_LIST.indexOf(t.rock.type);
          const def = ROCK_TYPES[t.rock.type];
          if (idx >= 0 && def && t.rock.hp === def.hp) {
            w.u8(20 + idx);
            continue;
          }
        } else if (t.prop && !t.tree && !t.rock && !t.crop && !t.decor) {
          const kindCode = V3_PROP_KIND_TO_CODE[t.prop.kind];
          if (kindCode !== undefined && t.prop.variant >= 0 && t.prop.variant <= 2) {
            w.u8(24 + kindCode * 3 + t.prop.variant);
            continue;
          }
        }
      }

      // Complex/modified tile (op 33)
      w.u8(33);
      const special = t.isPond ? 1 : t.isPondBank ? 2 : t.isCabin ? 3 : t.isShippingBin ? 4 : 0;
      const hasOther = Boolean(t.tree || t.rock || t.prop || t.decor);
      w.u8((t.state & 7) | ((special & 7) << 3) | (t.crop ? 64 : 0) | (hasOther ? 128 : 0));

      if (hasOther) {
        w.u8((t.tree ? 1 : 0) | (t.rock ? 2 : 0) | (t.prop ? 4 : 0) | (t.decor ? 8 : 0));
      }

      if (t.tree) {
        const typeCode = V3_TREE_TO_CODE[t.tree.type] || 3;
        const defHp = TREE_TYPES[t.tree.type]?.hp ?? 5;
        const defStumpHp = Math.max(2, Math.ceil(defHp * 0.4));
        const customStump = Number.isFinite(t.tree.stumpHp) && t.tree.stumpHp !== defStumpHp;
        const hasTarget = Boolean(t.tree.targetType);
        w.u8((typeCode & 7) | (t.tree.isStump ? 8 : 0) | (hasTarget ? 16 : 0) | (customStump ? 32 : 0));
        w.svarint(Number.isFinite(t.tree.hp) ? t.tree.hp : defHp);
        if (customStump) w.svarint(t.tree.stumpHp);
        if (hasTarget) {
          w.u8(V3_TREE_TO_CODE[t.tree.targetType] || 4);
          w.varint(t.tree.saplingDays || 0);
        }
      }

      if (t.rock) {
        const typeCode = V3_ROCK_TO_CODE[t.rock.type] ?? 0;
        const defHp = ROCK_TYPES[t.rock.type]?.hp ?? 2;
        const isDef = !Number.isFinite(t.rock.hp) || t.rock.hp === defHp;
        w.u8((typeCode & 3) | (isDef ? 0 : 4));
        if (!isDef) w.svarint(t.rock.hp);
      }

      if (t.crop) {
        const crop = t.crop;
        const cropCode = V3_CROP_TO_CODE[crop.cropId] ?? 0;
        const stage = crop.stage || 0;
        const extra = crop.outOfSeasonExtra || 0;
        // 1 byte: crop(3 bits) | stage(3 bits) | wateredToday(1 bit) | outOfSeasonExtra>0(1 bit)
        w.u8((cropCode & 7) | ((stage & 7) << 3) | (crop.wateredToday ? 64 : 0) | (extra > 0 ? 128 : 0));

        const prog100 = Math.max(0, Math.round((crop.progressDays || 0) * 100));
        const daysP = crop.daysPlanted || 0;
        const waterD = crop.wateredDays || 0;
        const sprout100 = Math.round((crop.sproutTimer || 0) * 100);
        const customGrown = crop.fullyGrown !== undefined && Boolean(crop.fullyGrown) !== (stage >= 4);

        w.u8(
          (prog100 !== 0 ? 1 : 0) |
          (daysP !== 0 ? 2 : 0) |
          (waterD !== 0 ? 4 : 0) |
          (sprout100 !== 0 ? 8 : 0) |
          (customGrown ? 16 : 0) |
          (customGrown && crop.fullyGrown ? 32 : 0) |
          (extra > 1 ? 64 : 0)
        );
        if (prog100 !== 0) w.varint(prog100);
        if (daysP !== 0) w.varint(daysP);
        if (waterD !== 0) w.varint(waterD);
        if (sprout100 !== 0) w.svarint(sprout100);
        if (extra > 1) w.varint(extra);
      }

      if (t.prop) {
        const kindCode = V3_PROP_KIND_TO_CODE[t.prop.kind] ?? 0;
        w.u8((kindCode & 3) | (((t.prop.variant || 0) & 7) << 2));
      }

      if (t.decor) {
        w.u8(V3_DECOR_TO_CODE[t.decor.kind] ?? 1);
      }
    }

    flushRun();

    // Dropped items
    w.varint(this.droppedItems.length);
    for (const d of this.droppedItems) {
      w.u8(V3_ITEM_TO_CODE[d.itemId] ?? 4);
      w.varint(d.qty || 1);
      w.svarint(Math.round(d.gx * 100));
      w.svarint(Math.round(d.gz * 100));
    }

    // GameState
    if (!gameState) {
      w.u8(0);
    } else {
      w.u8(1);
      w.svarint(Math.round((gameState.hp ?? 100) * 100));
      w.varint(gameState.maxHp ?? 100);
      w.svarint(Math.round((gameState.energy ?? 100) * 100));
      w.varint(gameState.maxEnergy ?? 100);
      w.varint(gameState.gold ?? 150);
      w.varint(gameState.xp ?? 0);
      w.varint(gameState.level ?? 1);
      w.varint(gameState.day ?? 1);
      w.u8(gameState.seasonIdx ?? 0);
      w.varint(Math.round((gameState.minutesOfDay ?? 360) * 100));
      w.varint(Math.round((gameState.playtimeSeconds ?? 0) * 100));
      w.varint(gameState.totalDaysPassed ?? 0);

      const pp = gameState.playerPos;
      const hasPos = Boolean(pp && Number.isFinite(pp.wx) && Number.isFinite(pp.wz));
      w.u8((gameState.isRaining ? 1 : 0) | (hasPos ? 2 : 0));
      w.u8(gameState.selectedQuickIdx ?? 0);

      const tt = gameState.toolTiers || {};
      w.u8(tt.axe || 1);
      w.u8(tt.pickaxe || 1);
      w.u8(tt.hoe || 1);
      w.u8(tt.watering_can || 1);
      w.varint(gameState.waterLevel ?? 0);
      w.u8(gameState.backpackLevel ?? 5);

      const occupied = [];
      if (Array.isArray(gameState.slots)) {
        for (let i = 0; i < gameState.slots.length; i++) {
          if (gameState.slots[i]) occupied.push([i, gameState.slots[i]]);
        }
      }
      w.varint(occupied.length);
      for (const [idx, s] of occupied) {
        const qty = s.qty || 1;
        w.u8((idx & 0x7f) | (qty > 1 ? 0x80 : 0));
        w.u8(V3_ITEM_TO_CODE[s.itemId] ?? 4);
        if (qty > 1) w.varint(qty);
      }

      if (hasPos) {
        w.svarint(Math.round(pp.wx * 100));
        w.svarint(Math.round(pp.wz * 100));
        w.u8(pp.dir || 0);
        w.u8(pp.inInterior ? 1 : 0);
        w.svarint(Math.round((pp.outdoorReturn?.wx ?? pp.wx) * 100));
        w.svarint(Math.round((pp.outdoorReturn?.wz ?? pp.wz) * 100));
        const hasP2 = Boolean(pp.p2 && Number.isFinite(pp.p2.wx) && Number.isFinite(pp.p2.wz));
        w.u8(hasP2 ? 1 : 0);
        if (hasP2) {
          w.svarint(Math.round(pp.p2.wx * 100));
          w.svarint(Math.round(pp.p2.wz * 100));
          w.u8(pp.p2.dir || 0);
        }
      }
    }

    return w.toUint8Array();
  }

  _decodeWorldBinaryV5(bytes) {
    const r = new BinaryReader(bytes);
    const ver = r.u8();
    if (ver !== 5) return null;
    const size = r.varint();
    if (!Number.isInteger(size) || size < BASE_WORLD_SIZE) return null;

    const total = size * size;
    const tiles = new Array(total);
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

    let tileIdx = 0;
    while (tileIdx < total) {
      const op = r.u8();
      if (op <= 9) {
        const state = V5_EMPTY_STATES[op % 5];
        const count = op <= 4 ? 1 : r.varint();
        for (let k = 0; k < count && tileIdx < total; k++, tileIdx++) {
          tiles[tileIdx] = makeBase(tileIdx % size, Math.floor(tileIdx / size), state);
        }
        continue;
      }

      const gx = tileIdx % size;
      const gz = Math.floor(tileIdx / size);
      if (op >= 10 && op <= 13) {
        const t = makeBase(gx, gz, op >= 12 ? TILE_STATE.CLEARED : TILE_STATE.UNTOUCHED);
        if (op === 10) t.isPond = true;
        else if (op === 11) t.isPondBank = true;
        else if (op === 12) t.isCabin = true;
        else t.isShippingBin = true;
        tiles[tileIdx++] = t;
      } else if (op >= 14 && op <= 19) {
        const type = V5_TREE_LIST[op - 14];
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
      } else if (op >= 20 && op <= 23) {
        const type = V5_ROCK_LIST[op - 20];
        const def = ROCK_TYPES[type];
        const t = makeBase(gx, gz, TILE_STATE.UNTOUCHED);
        t.rock = { type, hp: def.hp, maxHp: def.hp, hitFlash: 0 };
        tiles[tileIdx++] = t;
      } else if (op >= 24 && op <= 32) {
        const pDef = V5_PROP_LIST[op - 24];
        const t = makeBase(gx, gz, TILE_STATE.UNTOUCHED);
        t.prop = { kind: pDef.kind, variant: pDef.variant };
        tiles[tileIdx++] = t;
      } else if (op === 33) {
        const hdr = r.u8();
        const t = makeBase(gx, gz, hdr & 7);
        const special = (hdr >> 3) & 7;
        if (special === 1) t.isPond = true;
        else if (special === 2) t.isPondBank = true;
        else if (special === 3) t.isCabin = true;
        else if (special === 4) t.isShippingBin = true;

        const hasCrop = Boolean(hdr & 64);
        const mask = hdr & 128 ? r.u8() : 0;

        if (mask & 1) {
          const th = r.u8();
          const type = V3_CODE_TO_TREE[th & 7] ?? 'pine';
          const maxHp = TREE_TYPES[type]?.hp ?? 5;
          const defStumpHp = Math.max(2, Math.ceil(maxHp * 0.4));
          const hp = r.svarint();
          const stumpHp = th & 32 ? r.svarint() : defStumpHp;
          let targetType;
          let saplingDays = 0;
          if (th & 16) {
            targetType = V3_CODE_TO_TREE[r.u8()];
            saplingDays = r.varint();
          }
          t.tree = {
            type,
            hp,
            maxHp,
            isStump: Boolean(th & 8),
            stumpHp,
            targetType,
            saplingDays,
            hitFlash: 0,
            falling: false,
            fallAngle: 0,
            fallDir: 1,
          };
        }

        if (mask & 2) {
          const rh = r.u8();
          const type = V3_CODE_TO_ROCK[rh & 3] ?? 'small';
          const maxHp = ROCK_TYPES[type]?.hp ?? 2;
          const hp = rh & 4 ? r.svarint() : maxHp;
          t.rock = { type, hp, maxHp, hitFlash: 0 };
        }

        if (hasCrop) {
          const cb = r.u8();
          const cf = r.u8();
          const cropId = V3_CODE_TO_CROP[cb & 7] ?? 'turnip';
          const stage = (cb >> 3) & 7;
          const wateredToday = Boolean(cb & 64);
          let outOfSeasonExtra = cb & 128 ? 1 : 0;
          const progressDays = cf & 1 ? r.varint() / 100 : 0;
          const daysPlanted = cf & 2 ? r.varint() : 0;
          const wateredDays = cf & 4 ? r.varint() : 0;
          const sproutTimer = cf & 8 ? r.svarint() / 100 : 0;
          const fullyGrown = cf & 16 ? Boolean(cf & 32) : stage >= 4;
          if (cf & 64) outOfSeasonExtra = r.varint();
          t.crop = {
            cropId,
            stage,
            progressDays,
            wateredToday,
            daysPlanted,
            wateredDays,
            outOfSeasonExtra,
            sproutTimer,
            fullyGrown,
          };
        }

        if (mask & 4) {
          const pb = r.u8();
          t.prop = {
            kind: V3_CODE_TO_PROP_KIND[pb & 3] ?? 'grass',
            variant: (pb >> 2) & 7,
          };
        }

        if (mask & 8) {
          t.decor = { kind: V3_CODE_TO_DECOR[r.u8()] ?? 'fence' };
        }

        tiles[tileIdx++] = t;
      } else {
        return null;
      }
    }

    const dropCount = r.varint();
    const droppedItems = new Array(dropCount);
    for (let i = 0; i < dropCount; i++) {
      const itemId = V3_CODE_TO_ITEM[r.u8()] ?? 'wood';
      const qty = r.varint();
      const gx = r.svarint() / 100;
      const gz = r.svarint() / 100;
      droppedItems[i] = { uid: 0, itemId, qty, gx, gz, bobPhase: Math.random() * Math.PI * 2 };
    }

    let gameState = null;
    if (r.u8() === 1) {
      const hp = r.svarint() / 100;
      const maxHp = r.varint();
      const energy = r.svarint() / 100;
      const maxEnergy = r.varint();
      const gold = r.varint();
      const xp = r.varint();
      const level = r.varint();
      const day = r.varint();
      const seasonIdx = r.u8();
      const minutesOfDay = r.varint() / 100;
      const playtimeSeconds = r.varint() / 100;
      const totalDaysPassed = r.varint();
      const flags = r.u8();
      const selectedQuickIdx = r.u8();
      const toolTiers = {
        axe: r.u8(),
        pickaxe: r.u8(),
        hoe: r.u8(),
        watering_can: r.u8(),
      };
      const waterLevel = r.varint();
      const backpackLevel = r.u8();

      const occupiedCount = r.varint();
      const slots = new Array(TOTAL_BAG_SLOTS).fill(null);
      for (let i = 0; i < occupiedCount; i++) {
        const idxByte = r.u8();
        const slotIdx = idxByte & 0x7f;
        const itemId = V3_CODE_TO_ITEM[r.u8()] ?? 'wood';
        const qty = idxByte & 0x80 ? r.varint() : 1;
        if (slotIdx < slots.length) {
          slots[slotIdx] = { itemId, qty };
        }
      }

      let playerPos = null;
      if (flags & 2) {
        const wx = r.svarint() / 100;
        const wz = r.svarint() / 100;
        const dir = r.u8();
        const inInterior = Boolean(r.u8());
        const retWx = r.svarint() / 100;
        const retWz = r.svarint() / 100;
        const hasP2 = r.u8() === 1;
        const p2 = hasP2
          ? { wx: r.svarint() / 100, wz: r.svarint() / 100, dir: r.u8() }
          : null;
        playerPos = { wx, wz, dir, inInterior, outdoorReturn: { wx: retWx, wz: retWz }, p2 };
      }

      gameState = {
        hp,
        maxHp,
        energy,
        maxEnergy,
        gold,
        xp,
        level,
        day,
        seasonIdx,
        minutesOfDay,
        playtimeSeconds,
        totalDaysPassed,
        isRaining: Boolean(flags & 1),
        backpackLevel,
        slots,
        selectedQuickIdx,
        toolTiers,
        waterLevel,
        playerPos,
      };
    }

    return { size, tiles, droppedItems, gameState };
  }

  _unpackCropCompact(raw, isV4 = false) {
    if (!Array.isArray(raw)) return { ...raw };
    const stage = raw[1] || 0;
    const cropId = typeof raw[0] === 'number' ? (V3_CODE_TO_CROP[raw[0]] ?? 'turnip') : raw[0];
    const sproutIdx = isV4 ? 7 : 8;
    const grownIdx = isV4 ? 8 : 9;
    return {
      cropId,
      stage,
      progressDays: raw[2] || 0,
      wateredToday: Boolean(raw[3]),
      daysPlanted: raw[4] || 0,
      wateredDays: raw[5] || 0,
      outOfSeasonExtra: raw[6] || 0,
      sproutTimer: raw[sproutIdx] || 0,
      fullyGrown: raw[grownIdx] !== undefined ? Boolean(raw[grownIdx]) : stage >= 4,
    };
  }

  _unpackTreeCompact(raw) {
    if (!Array.isArray(raw)) {
      const maxHp = TREE_TYPES[raw.t]?.hp ?? 5;
      return {
        type: raw.t,
        hp: Number.isFinite(raw.h) ? raw.h : maxHp,
        maxHp,
        isStump: !!raw.s,
        stumpHp: Number.isFinite(raw.sh) ? raw.sh : Math.max(2, Math.ceil(maxHp * 0.4)),
        targetType: raw.tt || undefined,
        saplingDays: raw.sd || 0,
        hitFlash: 0,
        falling: false,
        fallAngle: 0,
        fallDir: 1,
      };
    }
    const type = typeof raw[0] === 'number' ? (V3_CODE_TO_TREE[raw[0]] ?? 'pine') : raw[0];
    const maxHp = TREE_TYPES[type]?.hp ?? 5;
    const defStumpHp = Math.max(2, Math.ceil(maxHp * 0.4));
    const targetType = raw[4]
      ? (typeof raw[4] === 'number' ? V3_CODE_TO_TREE[raw[4]] : raw[4])
      : undefined;
    return {
      type,
      hp: Number.isFinite(raw[1]) ? raw[1] : maxHp,
      maxHp,
      isStump: Boolean(raw[2]),
      stumpHp: raw[3] ? raw[3] : defStumpHp,
      targetType,
      saplingDays: raw[5] || 0,
      hitFlash: 0,
      falling: false,
      fallAngle: 0,
      fallDir: 1,
    };
  }

  _unpackRockCompact(raw) {
    if (!Array.isArray(raw)) {
      const maxHp = ROCK_TYPES[raw.t]?.hp ?? 2;
      return {
        type: raw.t,
        hp: Number.isFinite(raw.h) ? raw.h : maxHp,
        maxHp,
        hitFlash: 0,
      };
    }
    const type = typeof raw[0] === 'number' ? (V3_CODE_TO_ROCK[raw[0]] ?? 'small') : raw[0];
    const maxHp = ROCK_TYPES[type]?.hp ?? 2;
    return {
      type,
      hp: Number.isFinite(raw[1]) ? raw[1] : maxHp,
      maxHp,
      hitFlash: 0,
    };
  }

  _unpackPropCompact(raw) {
    if (!Array.isArray(raw)) return { ...raw };
    const kind = typeof raw[0] === 'number' ? (V3_CODE_TO_PROP_KIND[raw[0]] ?? 'grass') : raw[0];
    return { kind, variant: raw[1] || 0 };
  }

  _unpackDecorCompact(raw) {
    if (typeof raw === 'number') {
      return { kind: V3_CODE_TO_DECOR[raw] ?? 'fence' };
    }
    return { ...raw };
  }

  _unpackDroppedItemsCompact(rawItems) {
    if (!Array.isArray(rawItems)) return [];
    return rawItems.map((raw) => {
      if (!Array.isArray(raw)) return { ...raw };
      const itemId = typeof raw[0] === 'number' ? (V3_CODE_TO_ITEM[raw[0]] ?? 'wood') : raw[0];
      return {
        uid: 0,
        itemId,
        qty: raw[1] || 1,
        gx: raw[2] || 0,
        gz: raw[3] || 0,
        bobPhase: Math.random() * Math.PI * 2,
      };
    });
  }

  _unpackGameStateCompact(raw) {
    if (!raw || !Array.isArray(raw)) return raw || null;
    const tt = Array.isArray(raw[14]) ? raw[14] : [];
    const rawSlots = Array.isArray(raw[16]) ? raw[16] : [];
    const maxIdx = rawSlots.reduce((m, e) => (Array.isArray(e) && e[0] > m ? e[0] : m), -1);
    const slots = new Array(Math.max(TOTAL_BAG_SLOTS, maxIdx + 1)).fill(null);
    for (const entry of rawSlots) {
      if (!Array.isArray(entry)) continue;
      const idx = entry[0];
      const itemId = typeof entry[1] === 'number' ? (V3_CODE_TO_ITEM[entry[1]] ?? 'wood') : entry[1];
      slots[idx] = { itemId, qty: entry[2] ?? 1 };
    }
    const rawPos = Array.isArray(raw[18]) ? raw[18] : null;
    const playerPos = rawPos && Number.isFinite(rawPos[0]) && Number.isFinite(rawPos[1])
      ? {
          wx: rawPos[0],
          wz: rawPos[1],
          dir: rawPos[2] ?? 0,
          inInterior: Boolean(rawPos[3]),
          outdoorReturn: {
            wx: rawPos[4] ?? rawPos[0],
            wz: rawPos[5] ?? rawPos[1],
          },
          p2: Number.isFinite(rawPos[6]) && Number.isFinite(rawPos[7])
            ? { wx: rawPos[6], wz: rawPos[7], dir: rawPos[8] ?? 0 }
            : null,
        }
      : null;

    return {
      hp: raw[0] ?? 100,
      maxHp: raw[1] ?? 100,
      energy: raw[2] ?? 100,
      maxEnergy: raw[3] ?? 100,
      gold: raw[4] ?? 150,
      xp: raw[5] ?? 0,
      level: raw[6] ?? 1,
      day: raw[7] ?? 1,
      seasonIdx: raw[8] ?? 0,
      minutesOfDay: raw[9] ?? 360,
      playtimeSeconds: raw[10] ?? 0,
      totalDaysPassed: raw[11] ?? 0,
      isRaining: Boolean(raw[12]),
      backpackLevel: raw[17] ?? 5,
      slots,
      selectedQuickIdx: raw[13] ?? 0,
      toolTiers: {
        axe: tt[0] || 1,
        pickaxe: tt[1] || 1,
        hoe: tt[2] || 1,
        watering_can: tt[3] || 1,
      },
      waterLevel: raw[15] ?? 0,
      playerPos,
    };
  }

  _decodeTilesV3(stream, extra, size, isV4 = false) {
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
        const t = makeBase(gx, gz, entry[0]);
        const flag = entry[1] || 0;
        if (flag === 'P') t.isPond = true;
        else if (flag === 'B') t.isPondBank = true;
        else if (flag === 'C') t.isCabin = true;
        else if (flag === 'S') t.isShippingBin = true;
        if (entry[2]) t.tree = this._unpackTreeCompact(entry[2]);
        if (entry[3]) t.rock = this._unpackRockCompact(entry[3]);
        if (entry[4]) t.crop = this._unpackCropCompact(entry[4], isV4);
        if (entry[5]) t.prop = this._unpackPropCompact(entry[5]);
        if (entry[6]) t.decor = this._unpackDecorCompact(entry[6]);
        tiles[tileIdx++] = t;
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
    if (slotIdx === 0) {
      const hasSlot0 = Boolean(localStorage.getItem(WorldState.slotKey(0)));
      const legacy = localStorage.getItem(LEGACY_SAVE_KEY);
      if (hasSlot0 && legacy) {
        localStorage.removeItem(LEGACY_SAVE_KEY);
      } else if (!hasSlot0 && legacy) {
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
    if (
      !rawSave ||
      rawSave.startsWith(GZIP_PREFIX) ||
      rawSave.startsWith(GZIP2_PREFIX) ||
      rawSave.startsWith(GZIP3_PREFIX) ||
      rawSave.startsWith(BIN1_PREFIX)
    ) return null;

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

  static getSlotSize(slotIdx) {
    try {
      const slotKey = WorldState.slotKey(slotIdx);
      const metaKey = WorldState.metaKey(slotIdx);
      const slotVal = localStorage.getItem(slotKey);
      const metaVal = localStorage.getItem(metaKey);
      if (slotVal === null && metaVal === null) return 0;
      let bytes = 0;
      if (slotVal !== null) bytes += (slotKey.length + slotVal.length) * 2;
      if (metaVal !== null) bytes += (metaKey.length + metaVal.length) * 2;
      return bytes;
    } catch {
      return 0;
    }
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

  static estimateMapSaveSize(mapSize = BASE_WORLD_SIZE) {
    const size = Math.max(BASE_WORLD_SIZE, Math.floor(Number(mapSize) || BASE_WORLD_SIZE));
    const tiles = size * size;
    const usesGzip = typeof CompressionStream === 'function';
    const initialBytes = usesGzip
      ? Math.round(1200 + tiles * 0.42)
      : Math.round(1200 + tiles * 1.15);
    const worstCaseBytes = usesGzip
      ? Math.round(1200 + tiles * 4.5)
      : Math.round(1200 + tiles * 13.8);

    return {
      size,
      tiles,
      usesGzip,
      initialBytes,
      worstCaseBytes,
    };
  }

  static getSaveSpaceAnalysis(targetMapSize = BASE_WORLD_SIZE) {
    const usage = WorldState.getStorageUsage();
    const slots = [];
    let reservedSlotsBytes = 0;

    for (let i = 0; i < SAVE_SLOTS_COUNT; i++) {
      const summary = WorldState.getSlotSummary(i);
      const actualBytes = WorldState.getSlotSize(i);
      if (summary || actualBytes > 0) {
        const mapSize = summary?.size || BASE_WORLD_SIZE;
        const est = WorldState.estimateMapSaveSize(mapSize);
        const reservedBytes = Math.max(actualBytes, est.worstCaseBytes);
        reservedSlotsBytes += reservedBytes;
        slots.push({
          slotIdx: i,
          occupied: true,
          mapSize,
          actualBytes,
          reservedBytes,
        });
      } else {
        slots.push({
          slotIdx: i,
          occupied: false,
          mapSize: 0,
          actualBytes: 0,
          reservedBytes: 0,
        });
      }
    }

    const actualTotalUsed = usage.totalBytes;
    const reservedTotalBytes = reservedSlotsBytes + usage.settingsBytes;
    const remainingActualBytes = Math.max(0, STORAGE_QUOTA_BYTES - actualTotalUsed);
    const remainingSafeBytes = STORAGE_QUOTA_BYTES - reservedTotalBytes;

    const target = WorldState.estimateMapSaveSize(targetMapSize);
    const fits =
      remainingSafeBytes >= target.worstCaseBytes &&
      remainingActualBytes >= target.initialBytes;

    return {
      quotaBytes: STORAGE_QUOTA_BYTES,
      actualTotalUsed,
      reservedSlotsBytes,
      reservedTotalBytes,
      remainingActualBytes,
      remainingSafeBytes,
      remainingAfterTargetBytes: remainingSafeBytes - target.worstCaseBytes,
      target,
      fits,
      slots,
    };
  }

  static _base64ToBytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  static async _gunzipFromBase64(raw) {
    const bytes = WorldState._base64ToBytes(raw.slice(GZIP_PREFIX.length));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream).text();
  }

  static _bytesToUtf16(bytes) {
    let out = '';
    let bitBuf = 0;
    let bitLen = 0;
    const CHUNK = 4096;
    const codes = [];

    for (let i = 0; i < bytes.length; i++) {
      bitBuf = (bitBuf << 8) | bytes[i];
      bitLen += 8;
      if (bitLen >= 15) {
        bitLen -= 15;
        codes.push(0x0100 + ((bitBuf >> bitLen) & 0x7fff));
        bitBuf &= (1 << bitLen) - 1;
        if (codes.length >= CHUNK) {
          out += String.fromCharCode(...codes);
          codes.length = 0;
        }
      }
    }
    if (bitLen > 0) {
      codes.push(0x0100 + ((bitBuf << (15 - bitLen)) & 0x7fff));
    }
    if (codes.length > 0) {
      out += String.fromCharCode(...codes);
    }
    return out;
  }

  static _utf16ToBytes(str, byteLen) {
    const bytes = new Uint8Array(byteLen);
    let bitBuf = 0;
    let bitLen = 0;
    let outIdx = 0;

    for (let i = 0; i < str.length && outIdx < byteLen; i++) {
      const val = str.charCodeAt(i) - 0x0100;
      if (val < 0 || val > 0x7fff) {
        throw new Error('Invalid UTF-16 packed save data');
      }
      bitBuf = (bitBuf << 15) | val;
      bitLen += 15;
      while (bitLen >= 8 && outIdx < byteLen) {
        bitLen -= 8;
        bytes[outIdx++] = (bitBuf >> bitLen) & 0xff;
        bitBuf &= (1 << bitLen) - 1;
      }
    }
    return bytes;
  }

  static async _gunzipFromUtf16(raw) {
    const sep = raw.indexOf(':', GZIP2_PREFIX.length);
    if (sep === -1) throw new Error('Malformed gz2 save header');
    const byteLen = parseInt(raw.slice(GZIP2_PREFIX.length, sep), 10);
    if (!Number.isInteger(byteLen) || byteLen < 0) {
      throw new Error('Invalid gz2 byte length');
    }
    const bytes = WorldState._utf16ToBytes(raw.slice(sep + 1), byteLen);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream).text();
  }

  static async _gzipBytesToUtf16(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    const gzBytes = new Uint8Array(await new Response(stream).arrayBuffer());
    return `${GZIP3_PREFIX}${gzBytes.length}:${WorldState._bytesToUtf16(gzBytes)}`;
  }

  static async _gunzipBytesFromUtf16(raw) {
    const sep = raw.indexOf(':', GZIP3_PREFIX.length);
    if (sep === -1) throw new Error('Malformed gz3 save header');
    const byteLen = parseInt(raw.slice(GZIP3_PREFIX.length, sep), 10);
    if (!Number.isInteger(byteLen) || byteLen < 0) {
      throw new Error('Invalid gz3 byte length');
    }
    const gzBytes = WorldState._utf16ToBytes(raw.slice(sep + 1), byteLen);
    const stream = new Blob([gzBytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  static _decodeBytesFromUtf16(raw) {
    const sep = raw.indexOf(':', BIN1_PREFIX.length);
    if (sep === -1) throw new Error('Malformed bin1 save header');
    const byteLen = parseInt(raw.slice(BIN1_PREFIX.length, sep), 10);
    if (!Number.isInteger(byteLen) || byteLen < 0) {
      throw new Error('Invalid bin1 byte length');
    }
    return WorldState._utf16ToBytes(raw.slice(sep + 1), byteLen);
  }

  static async compactExistingSlots(shouldAbort = null) {
    if (activeMigrationPromise) return false;

    let changed = false;
    const canGzip = typeof CompressionStream === 'function';
    const run = (async () => {
      try {
        if (localStorage.getItem(WorldState.slotKey(0)) && localStorage.getItem(LEGACY_SAVE_KEY)) {
          localStorage.removeItem(LEGACY_SAVE_KEY);
          changed = true;
        }

        for (let i = 0; i < SAVE_SLOTS_COUNT; i++) {
          if (shouldAbort && shouldAbort()) break;
          const raw = localStorage.getItem(WorldState.slotKey(i));
          if (!raw) continue;
          if (raw.startsWith(GZIP3_PREFIX)) continue;
          if (!canGzip && raw.startsWith(BIN1_PREFIX)) continue;

          const scratch = new WorldState();
          const gs = await scratch.loadFromStorage(i, true);
          if (shouldAbort && shouldAbort()) break;
          if (!gs) continue;

          const ok = await scratch.saveToStorage(gs, i, true);
          if (ok) changed = true;
        }
      } catch (err) {
        console.warn('Failed to compact existing save slots:', err);
      }
      return changed;
    })();

    activeMigrationPromise = run;
    try {
      return await run;
    } finally {
      if (activeMigrationPromise === run) {
        activeMigrationPromise = null;
      }
    }
  }

  saveToStorage(gameState, slotIdx = this.activeSlot, bypassMigrationWait = false) {
    if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx >= SAVE_SLOTS_COUNT) {
      return Promise.resolve(false);
    }

    const slotKey = WorldState.slotKey(slotIdx);
    const metaKey = WorldState.metaKey(slotIdx);

    // Snapshot synchronously as compact v5 binary before async gzip compression
    const rawBin = this._encodeWorldBinaryV5(gameState);
    const uncompressedBinStr = `${BIN1_PREFIX}${rawBin.length}:${WorldState._bytesToUtf16(rawBin)}`;

    const meta = {
      size: this.size,
      playtimeSeconds: gameState.playtimeSeconds ?? 0,
      totalDaysPassed: gameState.totalDaysPassed ?? 0,
      day: gameState.day ?? 1,
      seasonIdx: gameState.seasonIdx ?? 0,
      gold: gameState.gold ?? 150,
      level: gameState.level ?? 1,
    };
    const serializedMeta = JSON.stringify(meta);

    const runSave = async () => {
      if (!bypassMigrationWait && activeMigrationPromise) {
        await activeMigrationPromise;
      }

      let dataToStore = uncompressedBinStr;
      if (typeof CompressionStream === 'function') {
        try {
          const compressed = await WorldState._gzipBytesToUtf16(rawBin);
          if (compressed.length < uncompressedBinStr.length) {
            dataToStore = compressed;
          }
        } catch (err) {
          console.warn('Gzip binary compression failed, falling back to uncompressed bin1:', err);
        }
      }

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
          `Failed to save slot ${slotIdx + 1} (${dataToStore.length} chars, raw binary ${rawBin.length} bytes) to localStorage:`,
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

  async loadFromStorage(slotIdx = this.activeSlot, bypassMigrationWait = false) {
    if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx >= SAVE_SLOTS_COUNT) {
      return null;
    }
    this.activeSlot = slotIdx;
    if (!bypassMigrationWait && activeMigrationPromise) {
      await activeMigrationPromise;
    }
    await this._saveQueue;

    const raw = localStorage.getItem(WorldState.slotKey(slotIdx));
    if (!raw) return null;
    try {
      if (raw.startsWith(GZIP3_PREFIX) || raw.startsWith(BIN1_PREFIX)) {
        let binBytes;
        if (raw.startsWith(GZIP3_PREFIX)) {
          if (typeof DecompressionStream !== 'function') {
            console.warn('Browser does not support DecompressionStream to read gzipped save.');
            return null;
          }
          binBytes = await WorldState._gunzipBytesFromUtf16(raw);
        } else {
          binBytes = WorldState._decodeBytesFromUtf16(raw);
        }

        const decoded = this._decodeWorldBinaryV5(binBytes);
        if (!decoded) return null;

        this.setSize(decoded.size);
        this.tiles = decoded.tiles;

        let nextUid = 1;
        this.droppedItems = decoded.droppedItems.map((d) => ({ ...d, uid: nextUid++ }));
        for (const t of decoded.tiles) {
          if (t.crop) t.crop.cropUid = nextUid++;
        }
        this.nextUid = nextUid;
        return decoded.gameState;
      }

      let jsonText = raw;
      if (raw.startsWith(GZIP2_PREFIX)) {
        if (typeof DecompressionStream !== 'function') {
          console.warn('Browser does not support DecompressionStream to read gzipped save.');
          return null;
        }
        jsonText = await WorldState._gunzipFromUtf16(raw);
      } else if (raw.startsWith(GZIP_PREFIX)) {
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

      if ((data.version === 3 || data.version === 4) && typeof data.stream === 'string') {
        savedSize = data.size;
        if (!Number.isInteger(savedSize) || savedSize < BASE_WORLD_SIZE) return null;
        loadedTiles = this._decodeTilesV3(data.stream, data.extra, savedSize, data.version >= 4);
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

      let nextUid = 1;
      this.droppedItems = this._unpackDroppedItemsCompact(data.droppedItems).map((d) => ({
        ...d,
        uid: nextUid++,
      }));
      for (const t of loadedTiles) {
        if (t.crop) t.crop.cropUid = nextUid++;
      }
      this.nextUid = nextUid;
      return this._unpackGameStateCompact(data.gameState);
    } catch (err) {
      console.warn(`Failed to load slot ${slotIdx + 1}:`, err);
      return null;
    }
  }
}
