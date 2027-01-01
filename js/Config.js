export const BASE_WORLD_SIZE = 72;
export const WORLD_SIZE = 72; // 72x72 = 5,184 tiles (default 1x)
export const TILE_SIZE = 1;
export const HALF_WORLD = WORLD_SIZE / 2;

export const STORAGE_QUOTA_BYTES = 5 * 1024 * 1024; // 5 MB localStorage quota
export const MIN_CUSTOM_MAP_SIZE = BASE_WORLD_SIZE;
export const MAX_CUSTOM_MAP_SIZE = 1200;

export const MAP_SIZES = [
  { scale: 1, label: 'Original (1x)', size: 72 },
  { scale: 2, label: 'Big (2x)', size: 144 },
  { scale: 3, label: 'Bigger (3x)', size: 216 },
  { scale: 4, label: 'Biggest (4x)', size: 288 },
  { scale: 6, label: 'Huge (6x)', size: 432 },
  { scale: 8, label: 'Giant (8x)', size: 576 },
];

export const BACKPACK_PAGES = 5;
export const SLOTS_PER_PAGE = 24;
export const TOTAL_BAG_SLOTS = BACKPACK_PAGES * SLOTS_PER_PAGE; // 120 slots

export const DAYS_PER_SEASON = 12;
export const DAY_START_MIN = 6 * 60; // 06:00 AM
export const DAY_END_MIN = 24 * 60;  // 12:00 AM
export const REAL_SEC_PER_GAME_MIN = 0.55; // ~10 in-game mins every 5.5s

export const TILE_STATE = {
  UNTOUCHED: 0,
  CLEARED: 1,
  HOED: 2,
  PLANTED: 3,
  WATERED: 4,
  GROWING: 5,
  MATURE: 6,
  HARVESTED: 7,
};

export const TILE_STATE_NAMES = [
  'Untouched Ground',
  'Cleared Ground',
  'Hoed Soil',
  'Planted Soil',
  'Watered Soil',
  'Growing Crop',
  'Mature Crop',
  'Harvested Soil',
];

export const SEASONS = [
  { id: 'spring', name: 'Spring', icon: '🌸', groundHex: '#4f8f41', foliageTint: '#59a645', growthMult: 1.0, dryChance: 0.75 },
  { id: 'summer', name: 'Summer', icon: '☀️', groundHex: '#448236', foliageTint: '#3e8c33', growthMult: 1.25, dryChance: 1.0 },
  { id: 'autumn', name: 'Autumn', icon: '🍂', groundHex: '#7d7a39', foliageTint: '#cc6f29', growthMult: 1.0, dryChance: 0.75 },
  { id: 'winter', name: 'Winter', icon: '❄️', groundHex: '#d9e6ec', foliageTint: '#9cb8c4', growthMult: 0.0, dryChance: 0.35 },
];

export const TREE_TYPES = {
  small: {
    id: 'small',
    name: 'Young Sapling Tree',
    hp: 3,
    woodMin: 2,
    woodMax: 3,
    xp: 5,
    scale: 0.72,
    bark: '#6b472b',
    leaf: '#5ab34a',
    evergreen: false,
    minStumpTier: 1,
  },
  birch: {
    id: 'birch',
    name: 'Birch Tree',
    hp: 5,
    woodMin: 4,
    woodMax: 6,
    xp: 10,
    scale: 1.0,
    bark: '#e5e0d4',
    leaf: '#78bd4e',
    evergreen: false,
    minStumpTier: 1,
  },
  pine: {
    id: 'pine',
    name: 'Nordic Pine',
    hp: 6,
    woodMin: 5,
    woodMax: 7,
    xp: 12,
    scale: 1.15,
    bark: '#563621',
    leaf: '#2c6b3a',
    evergreen: true,
    minStumpTier: 1,
  },
  oak: {
    id: 'oak',
    name: 'Oak Tree',
    hp: 8,
    woodMin: 7,
    woodMax: 10,
    xp: 16,
    scale: 1.28,
    bark: '#593b25',
    leaf: '#3f8a36',
    evergreen: false,
    minStumpTier: 1,
  },
  ancient: {
    id: 'ancient',
    name: 'Large Old Tree',
    hp: 14,
    woodMin: 12,
    woodMax: 16,
    bonusItem: 'hardwood',
    xp: 28,
    scale: 1.55,
    bark: '#422a1b',
    leaf: '#2c6831',
    evergreen: false,
    minStumpTier: 1,
  },
  golden: {
    id: 'golden',
    name: 'Rare Elderwood',
    hp: 16,
    woodMin: 10,
    woodMax: 14,
    bonusItem: 'amber_resin',
    xp: 45,
    scale: 1.45,
    bark: '#7a5228',
    leaf: '#e6b83c',
    evergreen: true,
    minStumpTier: 1,
  },
};

export const ROCK_TYPES = {
  small: {
    id: 'small',
    name: 'Small Stone',
    hp: 2,
    stoneMin: 1,
    stoneMax: 2,
    xp: 4,
    scale: 0.42,
    color: '#8e9396',
    canCarry: true,
    minTier: 1,
  },
  medium: {
    id: 'medium',
    name: 'Field Rock',
    hp: 5,
    stoneMin: 3,
    stoneMax: 5,
    xp: 9,
    scale: 0.68,
    color: '#767c80',
    canCarry: false,
    minTier: 1,
  },
  boulder: {
    id: 'boulder',
    name: 'Forest Boulder',
    hp: 10,
    stoneMin: 7,
    stoneMax: 10,
    xp: 20,
    scale: 1.05,
    color: '#5f656a',
    canCarry: false,
    minTier: 2,
  },
  mineral: {
    id: 'mineral',
    name: 'Mineral Deposit',
    hp: 12,
    stoneMin: 4,
    stoneMax: 6,
    bonusItem: 'ore_chunk',
    bonusQty: 2,
    xp: 30,
    scale: 0.85,
    color: '#515a66',
    veinColor: '#48c9d6',
    canCarry: false,
    minTier: 2,
  },
};

export const TOOL_TIERS = {
  1: { name: 'Wooden', color: '#a07246', power: 1, actionLock: 0.36, aoe: [[0, 0]], waterCap: 12, energyCost: 3 },
  2: { name: 'Copper', color: '#d47f45', power: 3, actionLock: 0.25, aoe: [[0, 0], [1, 0]], waterCap: 24, energyCost: 3 },
  3: { name: 'Iron',   color: '#b4c0cc', power: 6, actionLock: 0.18, aoe: [[0, 0], [1, 0], [-1, 0]], waterCap: 40, energyCost: 2 },
  4: { name: 'Steel',  color: '#78b8e6', power: 12, actionLock: 0.12, aoe: [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]], waterCap: 64, energyCost: 2 },
  5: { name: 'Crystal', color: '#4ee6f5', power: 16, actionLock: 0.1, aoe: [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]], waterCap: 256, energyCost: 1 },
};

export const UPGRADE_RECIPES = {
  2: { gold: 180, wood: 25, stone: 15, ore: 0, label: 'Copper Upgrade' },
  3: { gold: 450, wood: 45, stone: 35, ore: 5, label: 'Iron Upgrade' },
  4: { gold: 950, wood: 75, stone: 60, ore: 14, label: 'Steel Upgrade' },
  5: { gold: 1800, wood: 100, stone: 80, ore: 25, label: 'Crystal Upgrade' },
};

export const BACKPACK_UPGRADES = [
  { level: 1, slots: TOTAL_BAG_SLOTS, gold: 0, wood: 0, label: '5-Page Homesteader Bag (120 slots)' },
];

export const CROPS = {
  turnip: {
    id: 'turnip',
    name: 'Turnip',
    seasons: ['spring'],
    growthDays: 3,
    regrowDays: 0,
    seedPrice: 20,
    sellPrice: 55,
    energyGain: 14,
    xp: 10,
    color: '#d8b4e2',
    leafColor: '#4fa846',
  },
  carrot: {
    id: 'carrot',
    name: 'Carrot',
    seasons: ['spring', 'autumn'],
    growthDays: 4,
    regrowDays: 0,
    seedPrice: 30,
    sellPrice: 80,
    energyGain: 18,
    xp: 14,
    color: '#eb7d23',
    leafColor: '#43963c',
  },
  potato: {
    id: 'potato',
    name: 'Potato',
    seasons: ['spring', 'summer'],
    growthDays: 5,
    regrowDays: 0,
    seedPrice: 40,
    sellPrice: 105,
    bonusChance: 0.35,
    energyGain: 22,
    xp: 16,
    color: '#c99b5b',
    leafColor: '#569c3f',
  },
  strawberry: {
    id: 'strawberry',
    name: 'Strawberry',
    seasons: ['spring'],
    growthDays: 6,
    regrowDays: 2,
    seedPrice: 70,
    sellPrice: 95,
    energyGain: 24,
    xp: 20,
    color: '#e03c49',
    leafColor: '#3f8c3a',
  },
  tomato: {
    id: 'tomato',
    name: 'Tomato',
    seasons: ['summer'],
    growthDays: 6,
    regrowDays: 2,
    seedPrice: 65,
    sellPrice: 90,
    energyGain: 20,
    xp: 18,
    color: '#de3128',
    leafColor: '#3a7d34',
  },
  corn: {
    id: 'corn',
    name: 'Corn',
    seasons: ['summer', 'autumn'],
    growthDays: 7,
    regrowDays: 3,
    seedPrice: 80,
    sellPrice: 115,
    energyGain: 26,
    xp: 22,
    color: '#f2c938',
    leafColor: '#5ea13b',
  },
  cabbage: {
    id: 'cabbage',
    name: 'Cabbage',
    seasons: ['autumn'],
    growthDays: 6,
    regrowDays: 0,
    seedPrice: 60,
    sellPrice: 165,
    energyGain: 28,
    xp: 24,
    color: '#7cd16b',
    leafColor: '#489941',
  },
  pumpkin: {
    id: 'pumpkin',
    name: 'Pumpkin',
    seasons: ['autumn'],
    growthDays: 8,
    regrowDays: 0,
    seedPrice: 100,
    sellPrice: 280,
    energyGain: 38,
    xp: 35,
    color: '#e86e1c',
    leafColor: '#3f732d',
  },
};

export const ITEMS = {
  // Tools
  axe: { id: 'axe', name: 'Forest Axe', type: 'tool', toolKind: 'axe', stack: 1, desc: 'Chops any tree or stump. Upgrades fall trees much faster.' },
  pickaxe: { id: 'pickaxe', name: 'Miner Pickaxe', type: 'tool', toolKind: 'pickaxe', stack: 1, desc: 'Breaks rocks, boulders, and mineral deposits.' },
  hoe: { id: 'hoe', name: 'Iron-Shod Hoe', type: 'tool', toolKind: 'hoe', stack: 1, desc: 'Tills cleared ground into farmable soil.' },
  watering_can: { id: 'watering_can', name: 'Watering Can', type: 'tool', toolKind: 'watering_can', stack: 1, desc: 'Waters tilled soil. Refill at the bottomless pond.' },

  // Resources (unlimited stack)
  wood: { id: 'wood', name: 'Pine & Timber Logs', type: 'resource', stack: Infinity, sellPrice: 6, desc: 'Freshly chopped timber. Sell or use for upgrades.' },
  hardwood: { id: 'hardwood', name: 'Ancient Hardwood', type: 'resource', stack: Infinity, sellPrice: 22, desc: 'Dense timber from old-growth trees.' },
  amber_resin: { id: 'amber_resin', name: 'Golden Resin', type: 'resource', stack: Infinity, sellPrice: 65, desc: 'Rare glowing sap prized by forest merchants.' },
  stone: { id: 'stone', name: 'Stone', type: 'resource', stack: Infinity, sellPrice: 5, desc: 'Cleared field stone. Sell or toss into the bottomless pond.' },
  ore_chunk: { id: 'ore_chunk', name: 'Raw Mineral Ore', type: 'resource', stack: Infinity, sellPrice: 35, desc: 'Valuable ore used for Iron and Steel tool upgrades.' },

  // Saplings & Decor & Food (unlimited stack)
  sapling_oak: { id: 'sapling_oak', name: 'Oak Sapling', type: 'sapling', treeType: 'oak', stack: Infinity, buyPrice: 25, sellPrice: 10, desc: 'Plant on cleared ground to grow a new Oak tree.' },
  sapling_pine: { id: 'sapling_pine', name: 'Pine Sapling', type: 'sapling', treeType: 'pine', stack: Infinity, buyPrice: 20, sellPrice: 8, desc: 'Plant on cleared ground to grow an evergreen Pine.' },
  ration: { id: 'ration', name: 'Forest Berry Pie', type: 'food', stack: Infinity, buyPrice: 45, sellPrice: 18, energyGain: 45, hpGain: 20, desc: 'Hearty meal that restores +45 Energy and +20 HP.' },
  decor_lantern: { id: 'decor_lantern', name: 'Farm Lantern', type: 'decor', decorKind: 'lantern', stack: Infinity, buyPrice: 85, sellPrice: 35, desc: 'Place on cleared ground to cast warm light at night.' },
  decor_fence: { id: 'decor_fence', name: 'Wooden Fence', type: 'decor', decorKind: 'fence', stack: Infinity, buyPrice: 15, sellPrice: 5, desc: 'Rustic timber fence to border your furrows.' },
};

// Auto-generate seed & crop entries into ITEMS (unlimited stack)
for (const crop of Object.values(CROPS)) {
  ITEMS[`seed_${crop.id}`] = {
    id: `seed_${crop.id}`,
    name: `${crop.name} Seeds`,
    type: 'seed',
    cropId: crop.id,
    stack: Infinity,
    buyPrice: crop.seedPrice,
    sellPrice: Math.floor(crop.seedPrice * 0.4),
    desc: `Plant in hoed soil. Seasons: ${crop.seasons.join(', ')}. Grows in ${crop.growthDays} days.${crop.regrowDays ? ` Regrows every ${crop.regrowDays}d.` : ''}`,
  };
  ITEMS[crop.id] = {
    id: crop.id,
    name: crop.name,
    type: 'crop',
    cropId: crop.id,
    stack: Infinity,
    sellPrice: crop.sellPrice,
    energyGain: crop.energyGain,
    hpGain: Math.ceil(crop.energyGain * 0.35),
    desc: `Freshly harvested ${crop.name}. Sell for ${crop.sellPrice}G or eat (+${crop.energyGain} Energy).`,
  };
}

export const SHOP_STOCK = [
  'seed_turnip',
  'seed_carrot',
  'seed_potato',
  'seed_strawberry',
  'seed_tomato',
  'seed_corn',
  'seed_cabbage',
  'seed_pumpkin',
  'sapling_pine',
  'sapling_oak',
  'ration',
  'decor_lantern',
  'decor_fence',
];

export const DEFAULT_OPTIONS = {
  chunkCulling: true,
  lowPolyGeometry: true,
  staticMatrixCache: true,
  pixelScaleOpt: true,
  fastShadowMap: true,
  skipDistantSway: true,
  particleLimitOpt: true,
  disableShadows: false,
  pixelTrees: false,
  retroPixelRender: false,
  disableWeatherEffects: false,
  reduceViewDistance: false,
  disableExtraLights: false,
  transparentTreesBehindPlayer: false,
  runToggle: false,
  runInBackground: true,
  soundMuted: false,
  devFreeMoney: false,
  devNoTired: false,
  devUnlimitedSeeds: false,
  botMode: false,
  coopMode: false,
  uiTheme: 'legacy',
};

export const DEFAULT_BOT_SETTINGS = {
  chopTrees: true,
  mineRocks: true,
  clearProps: true,
  tillSoil: true,
  autoHarvest: true,
  autoPlant: true,
  autoWater: true,
  autoCollect: true,
  autoSleep: true,
  continuousMode: true,
  gridSize: 6, // 4, 6, 8, 12, or 0 for Full Map
  plantGridSize: 3, // 1, 3, or 6
  waterGridSize: 3, // 1, 3, or 6
  plantCrop: 'auto', // 'auto' or crop id from CROPS
};

export const OPTION_META = [
  { key: 'chunkCulling', label: 'Chunk Distance Culling', desc: 'Hides off-screen forest chunks outside camera view (huge FPS boost).' },
  { key: 'lowPolyGeometry', label: 'Optimized Geometry & Shared Materials', desc: 'Uses low-poly meshes and cached crop/foliage materials.' },
  { key: 'staticMatrixCache', label: 'Static Matrix Freezing', desc: 'Skips per-frame matrix math on stationary trees, rocks, and crops.' },
  { key: 'pixelScaleOpt', label: 'Crisp 1× Pixel Resolution', desc: 'Caps HiDPI scaling to 1.0× for sharp pixel art & 4× lower GPU load.' },
  { key: 'fastShadowMap', label: 'Tight Fast Shadow Map', desc: 'Uses a viewport-fitted 1024px shadow map instead of 2048px.' },
  { key: 'skipDistantSway', label: 'Local-Only Tree Sway', desc: 'Only sways trees close to the player instead of all 800+ trees.' },
  { key: 'particleLimitOpt', label: 'Particle Cap & Weather Optimization', desc: 'Caps active particles to 55 and skips off-screen weather flakes.' },
  { key: 'disableShadows', label: 'Disable Shadows Completely', desc: 'Turns off real-time sun shadow maps and character drop shadows (major GPU/CPU boost).' },
  { key: 'pixelTrees', label: 'Chunky Pixel Trees', desc: 'Uses blocky low-poly pixel-art trees and coarse 8×8 bark/foliage textures.' },
  { key: 'retroPixelRender', label: 'Low-Res Retro Pixel Scaling (0.55×)', desc: 'Renders 3D at 0.55× resolution with crisp nearest-neighbor upscaling for much higher FPS.' },
  { key: 'disableWeatherEffects', label: 'Disable Particles & Weather Flakes', desc: 'Turns off rain, snow, autumn leaves, chimney smoke, and chop/mine particles.' },
  { key: 'reduceViewDistance', label: 'Tight Chunk View Distance', desc: 'Loads and draws a smaller radius of forest chunks around the camera.' },
  { key: 'disableExtraLights', label: 'Disable Extra Point Lights & Shimmer', desc: 'Turns off cabin/lantern point lights and pond shimmer for faster shading.' },
  {
    key: 'transparentTreesBehindPlayer',
    label: 'Transparent Trees Behind Player',
    desc: 'Makes trees semi-transparent when the player is behind them (in addition to the yellow outline) so nearby ground remains visible.',
  },
  { key: 'runToggle', label: 'Run Mode (Always Run)', desc: 'Toggles running ON without holding Shift (disabled by default — character walks).' },
  { key: 'runInBackground', label: 'Run in Background (No Focus Needed)', desc: 'When ON, game & bot keep running unfocused/minimized. When OFF, opens Pause Menu when unfocused.' },
  { key: 'soundMuted', label: 'Mute Sound', desc: 'Mutes all game audio and ambience (press M to toggle; auto-mutes when unfocused).' },
  { key: 'devFreeMoney', label: 'Dev Mode: Free Everything', desc: 'Shop purchases and tool upgrades cost no gold or materials.' },
  { key: 'devNoTired', label: 'Dev Mode: Never Tired', desc: 'Infinite energy — running and using tools never exhaust the player.' },
  { key: 'devUnlimitedSeeds', label: 'Dev Mode: Unlimited Seeds', desc: 'Planting never consumes seeds from your backpack (and bot can auto-plant freely).' },
  { key: 'botMode', label: 'Bot Mode (Auto Farm)', desc: 'Runs continuously until turned off. Configure tasks in the top-left Bot menu.' },
  { key: 'coopMode', label: 'Co-op Splitscreen (P2: Arrows/Enter or Pad 2)', desc: 'Single screen when players are close; splits automatically when apart.' },
  {
    key: 'uiTheme',
    type: 'select',
    label: 'UI Theme & Layout',
    desc: 'Legacy keeps classic full panels; Minimal is compact, semi-transparent, and split-screen co-op friendly.',
    choices: [
      { value: 'legacy', label: 'Legacy (Classic)' },
      { value: 'minimal', label: 'Minimal (Compact Co-op)' },
    ],
  },
];
