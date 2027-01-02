import * as THREE from 'three';
import { CROPS, ITEMS, SEASONS, TOOL_TIERS } from './Config.js';

export const PLAYER_COLS = 18; // frames across all actions
export const PLAYER_ROWS = 4;  // 0: Front-SE, 1: Left-SW, 2: Back-NW, 3: Right-NE

export const PLAYER_ANIM_MAP = {
  idle:    { start: 0,  frames: 2, fps: 2.5 },
  walk:    { start: 2,  frames: 4, fps: 7 },
  run:     { start: 2,  frames: 4, fps: 12 },
  chop:    { start: 6,  frames: 2, fps: 8 },
  mine:    { start: 8,  frames: 2, fps: 8 },
  dig:     { start: 10, frames: 2, fps: 8 },
  plant:   { start: 12, frames: 1, fps: 4 },
  water:   { start: 13, frames: 2, fps: 7 },
  harvest: { start: 15, frames: 1, fps: 4 },
  carry:   { start: 16, frames: 2, fps: 6 },
};

export class TextureAtlas {
  constructor() {
    this.textures = new Map();
    this.icons = new Map();
    this.playerTexture = null;
  }

  _makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  _toTexture(canvas, repeatX = 1, repeatY = 1) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    if (repeatX !== 1 || repeatY !== 1) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
    }
    tex.needsUpdate = true;
    return tex;
  }

  _px(ctx, x, y, color, w = 1, h = 1) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }

  _hash(x, y, seed = 13) {
    const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
    return n - Math.floor(n);
  }

  getTerrainTexture(kind, seasonId = 'spring') {
    const key = `terrain_${kind}_${seasonId}`;
    if (this.textures.has(key)) return this.textures.get(key);

    const c = this._makeCanvas(16, 16);
    const ctx = c.getContext('2d');
    const season = SEASONS.find((s) => s.id === seasonId) || SEASONS[0];

    if (kind === 'untouched') {
      ctx.fillStyle = season.groundHex;
      ctx.fillRect(0, 0, 16, 16);
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const r = this._hash(x, y, seasonId.charCodeAt(0));
          if (seasonId === 'winter') {
            if (r > 0.82) this._px(ctx, x, y, '#eef6fa');
            else if (r < 0.14) this._px(ctx, x, y, '#b8ced9');
          } else {
            if (r > 0.82) this._px(ctx, x, y, season.foliageTint);
            else if (r < 0.12) this._px(ctx, x, y, '#35662a');
          }
        }
      }
    } else if (kind === 'cleared') {
      const base = seasonId === 'winter' ? '#b8b6ad' : '#856442';
      const dark = seasonId === 'winter' ? '#9c9b92' : '#735435';
      const light = seasonId === 'winter' ? '#cfcdc4' : '#96724c';
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, 16, 16);
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const r = this._hash(x, y, 31);
          if (r > 0.84) this._px(ctx, x, y, light);
          else if (r < 0.16) this._px(ctx, x, y, dark);
        }
      }
    } else if (kind === 'hoed') {
      ctx.fillStyle = '#6c492a';
      ctx.fillRect(0, 0, 16, 16);
      for (let y = 1; y < 16; y += 3) {
        this._px(ctx, 1, y, '#52351c', 14, 1);
        this._px(ctx, 1, y + 1, '#825a36', 14, 1);
      }
    } else if (kind === 'watered') {
      ctx.fillStyle = '#3d2614';
      ctx.fillRect(0, 0, 16, 16);
      for (let y = 1; y < 16; y += 3) {
        this._px(ctx, 1, y, '#29180b', 14, 1);
        this._px(ctx, 1, y + 1, '#4f321c', 14, 1);
      }
    } else if (kind === 'pond_bank') {
      ctx.fillStyle = '#3e543a';
      ctx.fillRect(0, 0, 16, 16);
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const r = this._hash(x, y, 77);
          if (r > 0.8) this._px(ctx, x, y, '#526658');
          else if (r < 0.18) this._px(ctx, x, y, '#29382b');
        }
      }
    } else if (kind === 'pond_water') {
      ctx.fillStyle = '#091521';
      ctx.fillRect(0, 0, 16, 16);
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const r = this._hash(x, y, 99);
          if (r > 0.88) this._px(ctx, x, y, '#142c42');
          else if (r < 0.15) this._px(ctx, x, y, '#040a12');
        }
      }
    }

    const tex = this._toTexture(c);
    this.textures.set(key, tex);
    return tex;
  }

  getMaterialTexture(kind, primaryHex, secondaryHex = null) {
    const key = `mat_${kind}_${primaryHex}_${secondaryHex || ''}`;
    if (this.textures.has(key)) return this.textures.get(key);

    const c = this._makeCanvas(16, 16);
    const ctx = c.getContext('2d');
    ctx.fillStyle = primaryHex;
    ctx.fillRect(0, 0, 16, 16);

    if (kind === 'bark_pixel') {
      for (let x = 0; x < 16; x += 2) {
        for (let y = 0; y < 16; y += 2) {
          const r = this._hash(x, y, 5);
          if ((x % 4 === 0 && r > 0.3) || r < 0.18) this._px(ctx, x, y, 'rgba(0,0,0,0.3)', 2, 2);
          else if (r > 0.82) this._px(ctx, x, y, 'rgba(255,255,255,0.16)', 2, 2);
        }
      }
    } else if (kind === 'foliage_pixel') {
      for (let y = 0; y < 16; y += 2) {
        for (let x = 0; x < 16; x += 2) {
          const r = this._hash(x, y, 19);
          if (r > 0.68) this._px(ctx, x, y, 'rgba(255,255,255,0.22)', 2, 2);
          else if (r < 0.28) this._px(ctx, x, y, 'rgba(0,0,0,0.26)', 2, 2);
        }
      }
    } else if (kind === 'bark') {
      for (let x = 0; x < 16; x++) {
        for (let y = 0; y < 16; y++) {
          const r = this._hash(x, y, 5);
          if (x % 4 === 0 && r > 0.35) this._px(ctx, x, y, 'rgba(0,0,0,0.22)');
          else if (r > 0.84) this._px(ctx, x, y, 'rgba(255,255,255,0.12)');
        }
      }
    } else if (kind === 'foliage') {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const r = this._hash(x, y, 19);
          if (r > 0.72) this._px(ctx, x, y, 'rgba(255,255,255,0.16)');
          else if (r < 0.25) this._px(ctx, x, y, 'rgba(0,0,0,0.2)');
        }
      }
    } else if (kind === 'rock') {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const r = this._hash(x, y, 42);
          if (r > 0.8) this._px(ctx, x, y, 'rgba(255,255,255,0.16)');
          else if (r < 0.2) this._px(ctx, x, y, 'rgba(0,0,0,0.22)');
        }
      }
      if (secondaryHex) {
        this._px(ctx, 3, 4, secondaryHex, 3, 2);
        this._px(ctx, 5, 6, secondaryHex, 2, 3);
        this._px(ctx, 10, 9, secondaryHex, 3, 2);
        this._px(ctx, 11, 11, secondaryHex, 2, 2);
      }
    } else if (kind === 'cabin_wall') {
      for (let y = 0; y < 16; y += 4) {
        this._px(ctx, 0, y, 'rgba(0,0,0,0.28)', 16, 1);
        this._px(ctx, 0, y + 1, 'rgba(255,255,255,0.1)', 16, 1);
      }
    } else if (kind === 'cabin_roof') {
      for (let y = 0; y < 16; y += 3) {
        this._px(ctx, 0, y, 'rgba(0,0,0,0.24)', 16, 1);
        for (let x = (y % 6 === 0 ? 0 : 2); x < 16; x += 4) {
          this._px(ctx, x, y + 1, 'rgba(0,0,0,0.15)', 1, 2);
        }
      }
    }

    const tex = this._toTexture(c);
    this.textures.set(key, tex);
    return tex;
  }

  getCropTexture(cropId, stage) {
    const key = `crop_${cropId}_${stage}`;
    if (this.textures.has(key)) return this.textures.get(key);

    const crop = CROPS[cropId];
    const c = this._makeCanvas(16, 16);
    const ctx = c.getContext('2d');
    const leaf = crop.leafColor;
    const fruit = crop.color;

    if (stage === 0) {
      // Bright yellow seeds clearly scattered on the soil surface
      this._px(ctx, 3, 4, '#ffe44d', 2, 2);
      this._px(ctx, 9, 3, '#f5c227', 2, 2);
      this._px(ctx, 6, 7, '#fff080', 2, 2);
      this._px(ctx, 11, 8, '#ffe44d', 2, 2);
      this._px(ctx, 4, 11, '#f5c227', 2, 2);
      this._px(ctx, 9, 12, '#ffe44d', 2, 2);
    } else if (stage === 1) {
      // Small sprout
      this._px(ctx, 7, 11, '#3d7d34', 2, 4);
      this._px(ctx, 5, 10, leaf, 3, 2);
      this._px(ctx, 8, 9, leaf, 3, 2);
    } else if (stage === 2) {
      // Young plant
      this._px(ctx, 7, 8, '#326b2b', 2, 7);
      this._px(ctx, 4, 9, leaf, 4, 3);
      this._px(ctx, 8, 8, leaf, 4, 3);
      this._px(ctx, 6, 6, leaf, 4, 3);
    } else if (stage === 3) {
      if (cropId === 'strawberry') {
        // Full strawberry bush without ripe red berries
        this._px(ctx, 4, 5, leaf, 8, 9);
        this._px(ctx, 5, 3, leaf, 6, 3);
      } else {
        // Growing bushy plant
        this._px(ctx, 7, 6, '#2b5e25', 2, 9);
        this._px(ctx, 3, 7, leaf, 10, 6);
        this._px(ctx, 5, 4, leaf, 6, 4);
        this._px(ctx, 6, 6, '#87d46c', 3, 2);
      }
    } else {
      // Mature crop (stage 4)
      if (cropId === 'corn') {
        this._px(ctx, 6, 2, leaf, 4, 13);
        this._px(ctx, 3, 5, leaf, 3, 4);
        this._px(ctx, 10, 6, leaf, 3, 4);
        this._px(ctx, 4, 6, fruit, 3, 4);
        this._px(ctx, 9, 4, fruit, 3, 4);
      } else if (cropId === 'pumpkin' || cropId === 'cabbage') {
        this._px(ctx, 3, 10, leaf, 10, 4);
        this._px(ctx, 7, 5, '#3b6629', 2, 3);
        this._px(ctx, 4, 7, fruit, 8, 7);
        this._px(ctx, 5, 8, 'rgba(255,255,255,0.22)', 2, 4);
      } else if (cropId === 'tomato' || cropId === 'strawberry') {
        this._px(ctx, 4, 5, leaf, 8, 9);
        this._px(ctx, 5, 3, leaf, 6, 3);
        this._px(ctx, 4, 7, fruit, 3, 3);
        this._px(ctx, 9, 6, fruit, 3, 3);
        this._px(ctx, 7, 10, fruit, 3, 3);
      } else {
        // Root / Carrot / Turnip / Potato
        this._px(ctx, 4, 4, leaf, 8, 6);
        this._px(ctx, 6, 2, '#6ed15c', 4, 3);
        this._px(ctx, 5, 9, fruit, 6, 5);
        this._px(ctx, 6, 14, fruit, 4, 1);
      }
    }

    const tex = this._toTexture(c);
    this.textures.set(key, tex);
    return tex;
  }

  getPlayerSpriteSheet() {
    if (this.playerTexture) return this.playerTexture;

    const fw = 16;
    const fh = 20;
    const c = this._makeCanvas(fw * PLAYER_COLS, fh * PLAYER_ROWS);
    const ctx = c.getContext('2d');

    for (let dir = 0; dir < PLAYER_ROWS; dir++) {
      for (let col = 0; col < PLAYER_COLS; col++) {
        this._drawPlayerFrame(ctx, col * fw, dir * fh, dir, col);
      }
    }

    const tex = this._toTexture(c, 1 / PLAYER_COLS, 1 / PLAYER_ROWS);
    this.playerTexture = tex;
    return tex;
  }

  getPlayerOutlineSpriteSheet(colorHex = '#ffe44d') {
    const key = `player_outline_${colorHex}`;
    if (this.textures.has(key)) return this.textures.get(key);

    const srcCanvas = this.getPlayerSpriteSheet().image;
    const fw = 16;
    const fh = 20;
    const w = srcCanvas.width;
    const h = srcCanvas.height;

    const srcData = srcCanvas.getContext('2d').getImageData(0, 0, w, h).data;
    const outCanvas = this._makeCanvas(w, h);
    const outCtx = outCanvas.getContext('2d');
    outCtx.fillStyle = colorHex;

    const isOpaque = (fx, fy, x, y) => {
      if (x < 0 || y < 0 || x >= fw || y >= fh) return false;
      return srcData[((fy + y) * w + (fx + x)) * 4 + 3] > 100;
    };

    for (let dir = 0; dir < PLAYER_ROWS; dir++) {
      for (let col = 0; col < PLAYER_COLS; col++) {
        const fx = col * fw;
        const fy = dir * fh;
        for (let y = 0; y < fh; y++) {
          for (let x = 0; x < fw; x++) {
            if (!isOpaque(fx, fy, x, y)) continue;
            if (
              !isOpaque(fx, fy, x - 1, y) ||
              !isOpaque(fx, fy, x + 1, y) ||
              !isOpaque(fx, fy, x, y - 1) ||
              !isOpaque(fx, fy, x, y + 1)
            ) {
              outCtx.fillRect(fx + x, fy + y, 1, 1);
            }
          }
        }
      }
    }

    const tex = this._toTexture(outCanvas, 1 / PLAYER_COLS, 1 / PLAYER_ROWS);
    this.textures.set(key, tex);
    return tex;
  }

  _drawPlayerFrame(ctx, ox, oy, dir, col) {
    // Determine action & sub-frame
    let action = 'idle';
    let sub = 0;
    for (const [name, info] of Object.entries(PLAYER_ANIM_MAP)) {
      if (col >= info.start && col < info.start + info.frames) {
        action = name;
        sub = col - info.start;
        break;
      }
    }

    const bob = (action === 'walk' && sub % 2 === 1) || (action === 'idle' && sub === 1) ? 1 : 0;
    const legA = action === 'walk' ? (sub === 0 ? -1 : sub === 2 ? 1 : 0) : 0;
    const legB = -legA;

    const skin = '#f2c197';
    const hair = '#5c361e';
    const hat = '#c98e46';
    const hatBand = '#8f3428';
    const shirt = '#4c8848';
    const overalls = '#3b5d8f';
    const boots = '#3d2516';
    const outline = '#1b1410';

    const p = (x, y, color, w = 1, h = 1) => {
      ctx.fillStyle = color;
      ctx.fillRect(ox + x, oy + y, w, h);
    };

    // Soft outline silhouette backing
    p(5, 3 + bob, outline, 6, 6);  // head outline
    p(4, 9 + bob, outline, 8, 6);  // torso outline

    // Straw Ranger Hat
    p(4, 2 + bob, hat, 8, 2);
    p(5, 1 + bob, hat, 6, 1);
    p(5, 3 + bob, hatBand, 6, 1);

    // Head & Face by direction (0: Front-SE, 1: Left-SW, 2: Back-NW, 3: Right-NE)
    if (dir === 2) {
      p(5, 4 + bob, hair, 6, 5);
    } else {
      p(5, 4 + bob, skin, 6, 5);
      p(5, 4 + bob, hair, 6, 1);
      if (dir === 0) {
        p(6, 6 + bob, '#201814', 1, 1);
        p(9, 6 + bob, '#201814', 1, 1);
      } else if (dir === 1) {
        p(9, 5 + bob, hair, 2, 3);
        p(6, 6 + bob, '#201814', 1, 1);
      } else if (dir === 3) {
        p(5, 5 + bob, hair, 2, 3);
        p(9, 6 + bob, '#201814', 1, 1);
      }
    }

    // Torso (shirt + overalls)
    p(5, 9 + bob, shirt, 6, 3);
    p(5, 11 + bob, overalls, 6, 4);
    p(6, 9 + bob, overalls, 1, 2);
    p(9, 9 + bob, overalls, 1, 2);

    // Legs & Boots
    p(5, 15 + legA, overalls, 2, 2);
    p(5, 17 + legA, boots, 2, 2);
    p(9, 15 + legB, overalls, 2, 2);
    p(9, 17 + legB, boots, 2, 2);

    // Arms & Tools
    if (action === 'carry') {
      p(4, 5 + bob, skin, 2, 4);
      p(10, 5 + bob, skin, 2, 4);
      // Carried stone above head
      p(5, 0, '#7e8488', 6, 4);
      p(6, 1, '#a0a6ab', 3, 2);
    } else if (action === 'chop' || action === 'mine' || action === 'dig') {
      const swing = sub === 1 ? 3 : 0;
      p(3, 9 + bob, skin, 2, 3);
      p(11, 8 + bob + swing, skin, 2, 3);
      // Tool handle & head
      p(12, 4 + swing, '#7d4d27', 1, 7);
      const headColor = action === 'chop' ? '#b8c3cc' : action === 'mine' ? '#8ea0ad' : '#967b5c';
      p(11, 3 + swing, headColor, 4, 2);
    } else if (action === 'water') {
      p(3, 10 + bob, skin, 2, 3);
      p(11, 10 + bob, skin, 2, 3);
      p(12, 11 + bob, '#5a99c9', 3, 3);
      if (sub === 1) {
        p(14, 15, '#7ad4ff', 1, 2);
        p(13, 17, '#7ad4ff', 1, 1);
      }
    } else if (action === 'plant' || action === 'harvest') {
      p(4, 11 + bob, skin, 2, 4);
      p(10, 11 + bob, skin, 2, 4);
    } else {
      const armSwing = action === 'walk' ? legB : 0;
      p(3, 10 + bob + armSwing, shirt, 2, 2);
      p(3, 12 + bob + armSwing, skin, 2, 2);
      p(11, 10 + bob - armSwing, shirt, 2, 2);
      p(11, 12 + bob - armSwing, skin, 2, 2);
    }
  }

  getItemIcon(itemId, tier = 1) {
    const key = `${itemId}_t${tier}`;
    if (this.icons.has(key)) return this.icons.get(key);

    const c = this._makeCanvas(16, 16);
    const ctx = c.getContext('2d');
    const item = ITEMS[itemId];
    const p = (x, y, col, w = 1, h = 1) => {
      ctx.fillStyle = col;
      ctx.fillRect(x, y, w, h);
    };

    if (!item) return c.toDataURL();

    if (item.type === 'tool') {
      const head = (TOOL_TIERS[tier] || TOOL_TIERS[1]).color;
      if (item.toolKind === 'axe') {
        p(3, 12, '#7d4b26', 2, 2); p(5, 10, '#7d4b26', 2, 2); p(7, 8, '#7d4b26', 2, 2); p(9, 6, '#7d4b26', 2, 2);
        p(9, 3, head, 4, 4); p(11, 2, head, 3, 2); p(12, 6, '#e6eef5', 2, 2);
      } else if (item.toolKind === 'pickaxe') {
        p(3, 12, '#7d4b26', 2, 2); p(5, 10, '#7d4b26', 2, 2); p(7, 8, '#7d4b26', 2, 2); p(9, 6, '#7d4b26', 2, 2);
        p(6, 3, head, 7, 2); p(11, 4, head, 2, 6); p(5, 4, head, 2, 2);
      } else if (item.toolKind === 'hoe') {
        p(3, 12, '#7d4b26', 2, 2); p(5, 10, '#7d4b26', 2, 2); p(7, 8, '#7d4b26', 2, 2); p(9, 6, '#7d4b26', 2, 2);
        p(9, 3, head, 5, 2); p(12, 5, head, 2, 3);
      } else if (item.toolKind === 'watering_can') {
        p(5, 6, head, 7, 7); p(6, 4, head, 5, 2);
        p(2, 7, head, 3, 2); p(1, 6, '#7ad4ff', 2, 2);
        p(12, 7, head, 2, 4);
      }
    } else if (item.type === 'seed') {
      const crop = CROPS[item.cropId];
      p(3, 3, '#d6b682', 10, 11);
      p(4, 2, '#bfa06b', 8, 2);
      p(5, 6, crop.color, 6, 5);
      p(6, 5, crop.leafColor, 4, 2);
    } else if (item.type === 'crop') {
      const crop = CROPS[item.cropId];
      p(4, 3, crop.leafColor, 8, 4);
      p(4, 6, crop.color, 8, 7);
      p(5, 7, 'rgba(255,255,255,0.28)', 2, 3);
    } else if (itemId === 'wood' || itemId === 'hardwood') {
      const bark = itemId === 'hardwood' ? '#422818' : '#734829';
      const core = itemId === 'hardwood' ? '#7a4d2c' : '#c99863';
      p(2, 6, bark, 10, 5);
      p(11, 6, core, 3, 5);
      p(4, 4, bark, 8, 3);
    } else if (itemId === 'stone') {
      p(3, 6, '#6d7378', 10, 7);
      p(4, 4, '#8d9499', 7, 6);
      p(5, 5, '#b2b9bf', 3, 2);
    } else if (itemId === 'ore_chunk') {
      p(3, 5, '#4c545e', 10, 8);
      p(5, 6, '#48d3e3', 3, 3);
      p(9, 8, '#73efff', 3, 2);
    } else if (itemId === 'amber_resin') {
      p(5, 3, '#eb9b23', 6, 9);
      p(6, 4, '#ffe169', 3, 4);
    } else if (item.type === 'sapling') {
      p(7, 8, '#6b4426', 2, 6);
      p(4, 3, itemId === 'sapling_pine' ? '#2c6b3a' : '#5ab34a', 8, 6);
    } else if (itemId === 'ration') {
      p(3, 7, '#c78c48', 10, 6);
      p(4, 5, '#992d41', 8, 3);
      p(6, 4, '#f2d9a0', 4, 2);
    } else if (itemId === 'decor_lantern') {
      p(6, 2, '#3d3834', 4, 2);
      p(5, 4, '#ffe47a', 6, 7);
      p(4, 11, '#3d3834', 8, 3);
    } else if (itemId === 'decor_fence') {
      p(3, 3, '#8c5a30', 3, 11);
      p(10, 3, '#8c5a30', 3, 11);
      p(2, 6, '#a66d3c', 12, 2);
      p(2, 10, '#a66d3c', 12, 2);
    }

    const url = c.toDataURL();
    this.icons.set(key, url);
    return url;
  }
}
