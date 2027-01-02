// --- SceneWorld.js ---

import * as THREE from 'three';
import {
  BASE_WORLD_SIZE,
  DEFAULT_OPTIONS,
  ITEMS,
  ROCK_TYPES,
  TILE_STATE,
  TREE_TYPES,
} from './Config.js';
import { PLAYER_ANIM_MAP, PLAYER_COLS, PLAYER_ROWS } from './TextureAtlas.js';

export class SceneWorld {
  constructor(scene, worldState, atlas, options = DEFAULT_OPTIONS) {
    this.scene = scene;
    this.world = worldState;
    this.atlas = atlas;
    this.options = { ...DEFAULT_OPTIONS, ...options };

    this.currentSeasonId = 'spring';
    this.isRaining = false;

    // Shared geometries/materials cache
    this.tileGeo = new THREE.BoxGeometry(1, 1, 1);
    this.planeGeo = new THREE.PlaneGeometry(1, 1);
    this.rockGeo = new THREE.DodecahedronGeometry(0.45, 0);
    this.matCache = new Map();
    this.geoCache = new Map();

    // Spatial chunks (4x4 tiles)
    this.chunkSize = 4;
    this.chunkGroups = new Map();
    this.builtChunks = new Set();
    this.visibleChunks = new Set();
    this.activeTrees = new Set();

    // Tiled 72x72 ground sectors (16px per tile -> 1152x1152 px per sector)
    this.groundSectorSize = BASE_WORLD_SIZE;
    this.groundGroup = new THREE.Group();
    this.groundSectors = [];
    this.groundSectorsPerSide = 0;
    this._groundWorldSize = 0;

    this.pondShimmerMesh = null;
    this.tileObjects = new Map(); // idx -> THREE.Object3D
    this.fadedTreeObjs = new Set();
    this.dropMeshes = new Map();  // uid -> THREE.Mesh
    this.lanternLights = new Map();

    // Cabin interior
    this.inInterior = false;
    this.interiorGroup = null;
    this.interiorFireLight = null;
    this.outdoorCabinGroup = null;
    this.outdoorBinGroup = null;

    // Player 1, cursor, focus & walk-destination ring
    this.playerGroup = null;
    this.playerSprite = null;
    this.playerOutlineSprite = null;
    this.playerShadow = null;
    this.playerTex = null;
    this.playerOutlineTex = null;
    this.hoverMarkers = [];
    this.focusMarker = null;
    this.walkMarker = null;

    // Co-op Player 2
    this.player2Group = null;
    this.player2Sprite = null;
    this.player2OutlineSprite = null;
    this.player2Shadow = null;
    this.player2Tex = null;
    this.player2OutlineTex = null;

    // Lighting
    this.hemiLight = null;
    this.sunLight = null;
    this.cabinLight = null;

    // Particles & transient effects
    this.particles = [];
    this.particlePool = [];
    this.ripples = [];
    this.thrownStones = [];
    this.chimneyTimer = 0;

    this.onTreeFallComplete = null;
  }

  setRaining(active) {
    this.isRaining = Boolean(active);
  }

  init() {
    this._setupLights();
    this._buildGround();
    this._buildCabinAndBin();
    this._buildInterior();
    this._buildPlayer();
    this._buildPlayer2();
    this._buildHoverMarkers();
    this.rebuildAllObjects('spring');
  }

  applyOptions(newOptions) {
    const needsRebuild =
      this.options.lowPolyGeometry !== newOptions.lowPolyGeometry ||
      this.options.staticMatrixCache !== newOptions.staticMatrixCache ||
      this.options.pixelTrees !== newOptions.pixelTrees ||
      this.options.disableShadows !== newOptions.disableShadows;
    const needsShadowUpdate =
      this.options.fastShadowMap !== newOptions.fastShadowMap ||
      this.options.disableShadows !== newOptions.disableShadows;

    this.options = { ...DEFAULT_OPTIONS, ...newOptions };

    if (!this.options.transparentTreesBehindPlayer) {
      this._clearFadedTrees();
    }

    if (needsShadowUpdate && this.sunLight) {
      this.sunLight.castShadow = !this.options.disableShadows;
      const sz = this.options.fastShadowMap ? 1024 : 2048;
      const d = this.options.fastShadowMap ? 13.5 : 24;
      if (this.sunLight.shadow.mapSize.width !== sz) {
        this.sunLight.shadow.mapSize.set(sz, sz);
        if (this.sunLight.shadow.map) {
          this.sunLight.shadow.map.dispose();
          this.sunLight.shadow.map = null;
        }
      }
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.camera.updateProjectionMatrix();
    }

    if (this.playerShadow) this.playerShadow.visible = !this.options.disableShadows;
    if (this.player2Shadow) this.player2Shadow.visible = !this.options.disableShadows;
    if (this.pondShimmerMesh) {
      this.pondShimmerMesh.visible = !this.inInterior && !this.options.disableExtraLights;
    }
    if (this.cabinLight) {
      this.cabinLight.visible = !this.inInterior && !this.options.disableExtraLights;
    }
    for (const light of this.lanternLights.values()) {
      light.visible = !this.inInterior && !this.options.disableExtraLights;
    }

    if (this.options.disableWeatherEffects) {
      for (const p of this.particles) {
        p.mesh.visible = false;
        this.particlePool.push(p.mesh);
      }
      this.particles.length = 0;
    }

    if (!this.options.chunkCulling && !this.inInterior) {
      this._buildAllUnbuiltChunks();
      for (const grp of this.chunkGroups.values()) {
        grp.visible = true;
      }
    }

    if (needsRebuild) {
      this.rebuildAllObjects(this.currentSeasonId);
    }
  }

  _setupLights() {
    this.hemiLight = new THREE.HemisphereLight(0xdff4ff, 0x3b4d2b, 0.85);
    this.scene.add(this.hemiLight);

    const sz = this.options.fastShadowMap ? 1024 : 2048;
    const d = this.options.fastShadowMap ? 13.5 : 24;

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.45);
    this.sunLight.position.set(22, 34, 18);
    this.sunLight.castShadow = !this.options.disableShadows;
    this.sunLight.shadow.mapSize.set(sz, sz);
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 90;
    this.sunLight.shadow.bias = -0.0008;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
  }

  gridToWorld(gx, gz) {
    const half = this.world.size / 2;
    return {
      x: gx - half + 0.5,
      z: gz - half + 0.5,
    };
  }

  worldToGrid(wx, wz) {
    const half = this.world.size / 2;
    return {
      gx: Math.floor(wx + half),
      gz: Math.floor(wz + half),
    };
  }

  _getMat(key, factory) {
    if (!this.matCache.has(key)) {
      this.matCache.set(key, factory());
    }
    return this.matCache.get(key);
  }

  _getGeo(key, factory) {
    if (!this.geoCache.has(key)) {
      this.geoCache.set(key, factory());
    }
    return this.geoCache.get(key);
  }

  _getChunkGroup(gx, gz) {
    const cx = Math.floor(gx / this.chunkSize);
    const cz = Math.floor(gz / this.chunkSize);
    const key = `${cx},${cz}`;
    let grp = this.chunkGroups.get(key);
    if (!grp) {
      grp = new THREE.Group();
      grp.userData.cx = cx;
      grp.userData.cz = cz;
      grp.visible = !this.inInterior;
      this.scene.add(grp);
      this.chunkGroups.set(key, grp);
    }
    return grp;
  }

  _freezeMatrix(obj) {
    if (!this.options.staticMatrixCache) return;
    obj.traverse((child) => {
      child.updateMatrix();
      child.matrixAutoUpdate = false;
    });
  }

  _applyStencil(mat, ref) {
    mat.stencilWrite = true;
    mat.stencilRef = ref;
    mat.stencilFunc = THREE.AlwaysStencilFunc;
    mat.stencilFail = THREE.KeepStencilOp;
    mat.stencilZFail = THREE.KeepStencilOp;
    mat.stencilZPass = THREE.ReplaceStencilOp;
    return mat;
  }

  markTreeActive(tile) {
    this.activeTrees.add(tile);
  }

  _rebuildGroundLayout() {
    for (const sec of this.groundSectors) {
      this.groundGroup.remove(sec.mesh);
      sec.mesh.geometry.dispose();
      sec.mesh.material.dispose();
      sec.tex.dispose();
    }
    this.groundSectors = [];

    const size = this.world.size;
    const secSize = this.groundSectorSize;
    const perSide = Math.ceil(size / secSize);
    this.groundSectorsPerSide = perSide;
    this._groundWorldSize = size;
    const halfWorld = size / 2;

    for (let sz = 0; sz < perSide; sz++) {
      for (let sx = 0; sx < perSide; sx++) {
        const tileW = Math.min(secSize, size - sx * secSize);
        const tileH = Math.min(secSize, size - sz * secSize);

        const canvas = document.createElement('canvas');
        canvas.width = tileW * 16;
        canvas.height = tileH * 16;
        const ctx = canvas.getContext('2d');

        const tex = new THREE.CanvasTexture(canvas);
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.NearestFilter;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = false;

        const geo = new THREE.PlaneGeometry(tileW, tileH);
        geo.rotateX(-Math.PI / 2);
        const mat = this._applyStencil(new THREE.MeshLambertMaterial({ map: tex }), 0);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(
          sx * secSize + tileW / 2 - halfWorld,
          0,
          sz * secSize + tileH / 2 - halfWorld
        );
        mesh.receiveShadow = true;
        mesh.updateMatrix();
        mesh.matrixAutoUpdate = false;
        this.groundGroup.add(mesh);

        this.groundSectors.push({
          sx,
          sz,
          tileW,
          tileH,
          canvas,
          ctx,
          tex,
          mesh,
          keys: new Array(tileW * tileH).fill(''),
        });
      }
    }
  }

  _buildGround() {
    this.scene.add(this.groundGroup);
    this._rebuildGroundLayout();

    const pondWorld = this.gridToWorld(this.world.pondCenter.gx, this.world.pondCenter.gz);
    const ringGeo = new THREE.CircleGeometry(2.5, 20);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x050b14,
      transparent: true,
      opacity: 0.45,
    });
    this.pondShimmerMesh = new THREE.Mesh(ringGeo, ringMat);
    this.pondShimmerMesh.position.set(pondWorld.x, 0.012, pondWorld.z);
    this.pondShimmerMesh.visible = !this.options.disableExtraLights;
    this.pondShimmerMesh.updateMatrix();
    this.pondShimmerMesh.matrixAutoUpdate = false;
    this.scene.add(this.pondShimmerMesh);
  }

  _syncWorldLandmarks() {
    if (this.outdoorCabinGroup) {
      const cPos = this.gridToWorld(this.world.cabinOrigin.gx + 0.5, this.world.cabinOrigin.gz + 0.5);
      this.outdoorCabinGroup.position.set(cPos.x, 0, cPos.z);
      this.outdoorCabinGroup.updateMatrix();
      this.outdoorCabinGroup.matrixWorldNeedsUpdate = true;
      if (this.cabinLight) {
        this.cabinLight.position.set(cPos.x + 0.5, 1.4, cPos.z + 1.5);
      }
    }
    if (this.outdoorBinGroup) {
      const bPos = this.gridToWorld(this.world.binPos.gx, this.world.binPos.gz);
      this.outdoorBinGroup.position.set(bPos.x, 0, bPos.z);
      this.outdoorBinGroup.updateMatrix();
      this.outdoorBinGroup.matrixWorldNeedsUpdate = true;
    }
    if (this.pondShimmerMesh) {
      const pPos = this.gridToWorld(this.world.pondCenter.gx, this.world.pondCenter.gz);
      this.pondShimmerMesh.position.set(pPos.x, 0.012, pPos.z);
      this.pondShimmerMesh.updateMatrix();
      this.pondShimmerMesh.matrixWorldNeedsUpdate = true;
    }
  }

  _getTileGroundKind(tile) {
    if (tile.isPond) return 'pond_water';
    if (tile.isPondBank && tile.state === TILE_STATE.UNTOUCHED) return 'pond_bank';
    if (tile.state === TILE_STATE.CLEARED) return 'cleared';
    if (tile.state === TILE_STATE.WATERED) return 'watered';
    if (tile.state >= TILE_STATE.HOED) return 'hoed';
    return 'untouched';
  }

  paintTile(tile, seasonId = this.currentSeasonId) {
    const secSize = this.groundSectorSize;
    const sx = Math.floor(tile.gx / secSize);
    const sz = Math.floor(tile.gz / secSize);
    const sec = this.groundSectors[sz * this.groundSectorsPerSide + sx];
    if (!sec) return;

    const lx = tile.gx - sx * secSize;
    const lz = tile.gz - sz * secSize;
    const idx = lz * sec.tileW + lx;
    const kind = this._getTileGroundKind(tile);
    const key = `${kind}_${seasonId}`;
    if (sec.keys[idx] === key) return;
    sec.keys[idx] = key;

    const tex = this.atlas.getTerrainTexture(kind, seasonId);
    sec.ctx.drawImage(tex.image, lx * 16, lz * 16);
    sec.tex.needsUpdate = true;
  }

  paintAllGround(seasonId = this.currentSeasonId) {
    this.currentSeasonId = seasonId;
    if (this._groundWorldSize !== this.world.size) {
      this._rebuildGroundLayout();
    }
    const secSize = this.groundSectorSize;
    const perSide = this.groundSectorsPerSide;

    for (const tile of this.world.tiles) {
      const sx = Math.floor(tile.gx / secSize);
      const sz = Math.floor(tile.gz / secSize);
      const sec = this.groundSectors[sz * perSide + sx];
      if (!sec) continue;

      const lx = tile.gx - sx * secSize;
      const lz = tile.gz - sz * secSize;
      const kind = this._getTileGroundKind(tile);
      sec.keys[lz * sec.tileW + lx] = `${kind}_${seasonId}`;
      const tex = this.atlas.getTerrainTexture(kind, seasonId);
      sec.ctx.drawImage(tex.image, lx * 16, lz * 16);
    }

    for (const sec of this.groundSectors) {
      sec.tex.needsUpdate = true;
    }
  }

  _buildCabinAndBin() {
    const { gx, gz } = this.world.cabinOrigin;
    const pos = this.gridToWorld(gx + 0.5, gz + 0.5);

    const cabin = new THREE.Group();
    cabin.position.set(pos.x, 0, pos.z);

    const wallMat = this._applyStencil(new THREE.MeshLambertMaterial({
      map: this.atlas.getMaterialTexture('cabin_wall', '#7d4f2b'),
    }), 1);
    const roofMat = this._applyStencil(new THREE.MeshLambertMaterial({
      map: this.atlas.getMaterialTexture('cabin_roof', '#873627'),
    }), 1);

    const body = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.35, 1.85), wallMat);
    body.position.y = 0.675;
    body.castShadow = true;
    body.receiveShadow = true;
    cabin.add(body);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.68, 1.1, 4), roofMat);
    roof.position.y = 1.9;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    cabin.add(roof);

    const chimney = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.75, 0.32),
      this._applyStencil(new THREE.MeshLambertMaterial({ color: '#5c5856' }), 1)
    );
    chimney.position.set(-0.5, 2.0, -0.4);
    chimney.castShadow = true;
    cabin.add(chimney);

    const door = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.85, 0.08),
      this._applyStencil(new THREE.MeshLambertMaterial({ color: '#452814' }), 1)
    );
    door.position.set(0, 0.425, 0.94);
    cabin.add(door);

    this.windowMat = this._applyStencil(new THREE.MeshBasicMaterial({ color: '#ffcf66' }), 1);
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.4, 0.08), this.windowMat);
    win.position.set(0.55, 0.75, 0.94);
    cabin.add(win);

    this.cabinLight = new THREE.PointLight(0xffb44d, 0, 8);
    this.cabinLight.position.set(pos.x + 0.5, 1.4, pos.z + 1.5);
    this.cabinLight.visible = !this.options.disableExtraLights;
    this.scene.add(this.cabinLight);
    this.scene.add(cabin);
    this._freezeMatrix(cabin);
    this.outdoorCabinGroup = cabin;

    // Shipping / Merchant Bin
    const binPos = this.gridToWorld(this.world.binPos.gx, this.world.binPos.gz);
    const bin = new THREE.Group();
    bin.position.set(binPos.x, 0, binPos.z);

    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(0.82, 0.62, 0.72),
      this._applyStencil(new THREE.MeshLambertMaterial({ map: this.atlas.getMaterialTexture('cabin_wall', '#9c6635') }), 1)
    );
    crate.position.y = 0.31;
    crate.castShadow = true;
    crate.receiveShadow = true;
    bin.add(crate);

    const lid = new THREE.Mesh(
      new THREE.BoxGeometry(0.88, 0.14, 0.78),
      this._applyStencil(new THREE.MeshLambertMaterial({ color: '#5c381c' }), 1)
    );
    lid.position.y = 0.66;
    lid.castShadow = true;
    bin.add(lid);
    this.scene.add(bin);
    this._freezeMatrix(bin);
    this.outdoorBinGroup = bin;
  }

  _buildInterior() {
    this.interiorGroup = new THREE.Group();
    this.interiorGroup.visible = false;

    const wallMat = new THREE.MeshLambertMaterial({
      map: this.atlas.getMaterialTexture('cabin_wall', '#6e4526'),
    });
    const floorMat = new THREE.MeshLambertMaterial({
      map: this.atlas.getMaterialTexture('cabin_wall', '#9c6c41'),
    });

    // Wooden floor (8 x 6)
    const floor = new THREE.Mesh(new THREE.BoxGeometry(8, 0.25, 6), floorMat);
    floor.position.y = -0.125;
    floor.receiveShadow = true;
    floor.userData.interiorKind = 'floor';
    this.interiorGroup.add(floor);

    // Back-left (-X) and back-right (-Z) walls facing the isometric camera
    const backWallZ = new THREE.Mesh(new THREE.BoxGeometry(8.2, 3.2, 0.28), wallMat);
    backWallZ.position.set(0, 1.6, -3.0);
    backWallZ.receiveShadow = true;
    backWallZ.userData.interiorKind = 'wall';
    this.interiorGroup.add(backWallZ);

    const backWallX = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.2, 6.2), wallMat);
    backWallX.position.set(-4.0, 1.6, 0);
    backWallX.receiveShadow = true;
    backWallX.userData.interiorKind = 'wall';
    this.interiorGroup.add(backWallX);

    // Woven rug
    const rug = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.04, 2.2),
      new THREE.MeshLambertMaterial({ color: '#9c3a2d' })
    );
    rug.position.set(0.2, 0.02, 0.2);
    rug.receiveShadow = true;
    rug.userData.interiorKind = 'floor';
    this.interiorGroup.add(rug);

    // Cozy Bed (-2.5, -1.55)
    const bed = new THREE.Group();
    bed.position.set(-2.5, 0, -1.55);
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.35, 2.2),
      new THREE.MeshLambertMaterial({ color: '#523118' })
    );
    frame.position.y = 0.18;
    frame.castShadow = true;
    const mattress = new THREE.Mesh(
      new THREE.BoxGeometry(1.58, 0.2, 2.02),
      new THREE.MeshLambertMaterial({ color: '#f2e8d5' })
    );
    mattress.position.y = 0.42;
    const blanket = new THREE.Mesh(
      new THREE.BoxGeometry(1.62, 0.23, 1.38),
      new THREE.MeshLambertMaterial({ color: '#b83c32' })
    );
    blanket.position.set(0, 0.45, 0.32);
    const pillow = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, 0.18, 0.42),
      new THREE.MeshLambertMaterial({ color: '#fff8eb' })
    );
    pillow.position.set(0, 0.56, -0.7);
    bed.add(frame, mattress, blanket, pillow);
    bed.traverse((child) => { child.userData.interiorKind = 'bed'; });
    this.interiorGroup.add(bed);

    // Stone Fireplace (0.4, -2.58)
    const fp = new THREE.Group();
    fp.position.set(0.4, 0, -2.58);
    const fpBody = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 2.0, 0.65),
      new THREE.MeshLambertMaterial({ color: '#5c5b59' })
    );
    fpBody.position.y = 1.0;
    const fpFire = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 0.42, 0.25),
      new THREE.MeshBasicMaterial({ color: '#ff9233' })
    );
    fpFire.position.set(0, 0.25, 0.26);
    fp.add(fpBody, fpFire);
    fp.traverse((child) => { child.userData.interiorKind = 'wall'; });
    this.interiorGroup.add(fp);

    this.interiorFireLight = new THREE.PointLight(0xffaa44, 2.2, 12);
    this.interiorFireLight.position.set(0.4, 1.2, -1.8);
    this.interiorGroup.add(this.interiorFireLight);

    // Merchant / Ledger Desk (2.5, -1.7)
    const desk = new THREE.Mesh(
      new THREE.BoxGeometry(1.7, 0.72, 1.0),
      new THREE.MeshLambertMaterial({ color: '#6b4223' })
    );
    desk.position.set(2.5, 0.36, -1.7);
    desk.castShadow = true;
    desk.userData.interiorKind = 'desk';
    this.interiorGroup.add(desk);

    const lamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.32, 0.24),
      new THREE.MeshBasicMaterial({ color: '#ffe47a' })
    );
    lamp.position.set(2.5, 0.88, -1.7);
    lamp.userData.interiorKind = 'desk';
    this.interiorGroup.add(lamp);

    // Exit Doormat (0, 2.25)
    const matExit = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, 0.04, 0.75),
      new THREE.MeshLambertMaterial({ color: '#c9a66b' })
    );
    matExit.position.set(0, 0.02, 2.25);
    matExit.userData.interiorKind = 'exit';
    this.interiorGroup.add(matExit);

    this.scene.add(this.interiorGroup);
  }

  setInteriorMode(active) {
    this.inInterior = active;
    this.interiorGroup.visible = active;
    this.groundGroup.visible = !active;
    this.pondShimmerMesh.visible = !active && !this.options.disableExtraLights;
    if (this.outdoorCabinGroup) this.outdoorCabinGroup.visible = !active;
    if (this.outdoorBinGroup) this.outdoorBinGroup.visible = !active;
    this.cabinLight.visible = !active && !this.options.disableExtraLights;

    for (const grp of this.chunkGroups.values()) {
      grp.visible = !active;
    }
    for (const mesh of this.dropMeshes.values()) {
      mesh.visible = !active;
    }
    for (const light of this.lanternLights.values()) {
      light.visible = !active && !this.options.disableExtraLights;
    }
    if (active) {
      this._clearFadedTrees();
      this.setHoverTiles([]);
      this.setFocusTile(0, 0, false);
      this.setWalkMarker(0, 0, false);
      this.scene.background = new THREE.Color(0x160f0a);
    }
  }

  _buildPlayer() {
    this.playerGroup = new THREE.Group();

    const shadowGeo = new THREE.CircleGeometry(0.32, 12);
    shadowGeo.rotateX(-Math.PI / 2);
    this.playerShadow = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32 })
    );
    this.playerShadow.position.y = 0.02;
    this.playerShadow.visible = !this.options.disableShadows;
    this.playerGroup.add(this.playerShadow);

    this.playerTex = this.atlas.getPlayerSpriteSheet();
    const spriteMat = this._applyStencil(new THREE.SpriteMaterial({
      map: this.playerTex,
      transparent: true,
      alphaTest: 0.4,
    }), 0);
    this.playerSprite = new THREE.Sprite(spriteMat);
    this.playerSprite.scale.set(0.95, 1.18, 1);
    this.playerSprite.position.y = 0.58;
    this.playerGroup.add(this.playerSprite);

    this.playerOutlineTex = this.atlas.getPlayerOutlineSpriteSheet();
    const outlineMat = new THREE.SpriteMaterial({
      map: this.playerOutlineTex,
      transparent: true,
      alphaTest: 0.4,
      depthTest: true,
      depthFunc: THREE.GreaterDepth,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.EqualStencilFunc,
      stencilFail: THREE.KeepStencilOp,
      stencilZFail: THREE.KeepStencilOp,
      stencilZPass: THREE.KeepStencilOp,
    });
    this.playerOutlineSprite = new THREE.Sprite(outlineMat);
    this.playerOutlineSprite.scale.set(0.95, 1.18, 1);
    this.playerOutlineSprite.position.y = 0.58;
    this.playerOutlineSprite.renderOrder = 20;
    this.playerGroup.add(this.playerOutlineSprite);

    const spawnW = this.gridToWorld(this.world.spawnPos.gx, this.world.spawnPos.gz);
    this.playerGroup.position.set(spawnW.x, 0, spawnW.z);
    this.scene.add(this.playerGroup);
  }

  updatePlayerVisual(wx, wz, dir, animName, animTime) {
    this.playerGroup.position.set(wx, 0, wz);
    const info = PLAYER_ANIM_MAP[animName] || PLAYER_ANIM_MAP.idle;
    const frame = Math.floor(animTime * info.fps) % info.frames;
    const col = info.start + frame;

    this.playerTex.offset.set(
      col / PLAYER_COLS,
      1 - (dir + 1) / PLAYER_ROWS
    );
    this.playerOutlineTex.offset.set(
      col / PLAYER_COLS,
      1 - (dir + 1) / PLAYER_ROWS
    );
  }

  _buildPlayer2() {
    this.player2Group = new THREE.Group();
    this.player2Group.visible = false;

    const shadowGeo = new THREE.CircleGeometry(0.32, 12);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadow = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32 })
    );
    shadow.position.y = 0.02;
    shadow.visible = !this.options.disableShadows;
    this.player2Shadow = shadow;
    this.player2Group.add(shadow);

    this.player2Tex = this.atlas.getPlayerSpriteSheet().clone();
    this.player2Tex.needsUpdate = true;
    const spriteMat = this._applyStencil(new THREE.SpriteMaterial({
      map: this.player2Tex,
      color: 0x99d9ff, // Crisp blue tint to distinguish Player 2
      transparent: true,
      alphaTest: 0.4,
    }), 0);
    this.player2Sprite = new THREE.Sprite(spriteMat);
    this.player2Sprite.scale.set(0.95, 1.18, 1);
    this.player2Sprite.position.y = 0.58;
    this.player2Group.add(this.player2Sprite);

    this.player2OutlineTex = this.atlas.getPlayerOutlineSpriteSheet().clone();
    this.player2OutlineTex.needsUpdate = true;
    const outlineMat = new THREE.SpriteMaterial({
      map: this.player2OutlineTex,
      transparent: true,
      alphaTest: 0.4,
      depthTest: true,
      depthFunc: THREE.GreaterDepth,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.EqualStencilFunc,
      stencilFail: THREE.KeepStencilOp,
      stencilZFail: THREE.KeepStencilOp,
      stencilZPass: THREE.KeepStencilOp,
    });
    this.player2OutlineSprite = new THREE.Sprite(outlineMat);
    this.player2OutlineSprite.scale.set(0.95, 1.18, 1);
    this.player2OutlineSprite.position.y = 0.58;
    this.player2OutlineSprite.renderOrder = 20;
    this.player2Group.add(this.player2OutlineSprite);

    this.scene.add(this.player2Group);
  }

  updatePlayer2Visual(visible, wx, wz, dir, animName, animTime) {
    if (!this.player2Group) return;
    this.player2Group.visible = visible && !this.inInterior;
    if (!visible) return;
    this.player2Group.position.set(wx, 0, wz);
    const info = PLAYER_ANIM_MAP[animName] || PLAYER_ANIM_MAP.idle;
    const frame = Math.floor(animTime * info.fps) % info.frames;
    const col = info.start + frame;
    this.player2Tex.offset.set(
      col / PLAYER_COLS,
      1 - (dir + 1) / PLAYER_ROWS
    );
    this.player2OutlineTex.offset.set(
      col / PLAYER_COLS,
      1 - (dir + 1) / PLAYER_ROWS
    );
  }

  _buildHoverMarkers() {
    const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.96, 0.06, 0.96));
    for (let i = 0; i < 36; i++) {
      const mat = new THREE.LineBasicMaterial({ color: 0xffe46b, transparent: true, opacity: 0.9 });
      const marker = new THREE.LineSegments(geo, mat);
      marker.position.y = 0.04;
      marker.visible = false;
      this.scene.add(marker);
      this.hoverMarkers.push(marker);
    }

    const wGeo = new THREE.RingGeometry(0.22, 0.34, 18);
    wGeo.rotateX(-Math.PI / 2);
    const wMat = new THREE.MeshBasicMaterial({
      color: 0x7bffa8,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.walkMarker = new THREE.Mesh(wGeo, wMat);
    this.walkMarker.position.y = 0.035;
    this.walkMarker.visible = false;
    this.scene.add(this.walkMarker);

    const fGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.02, 0.1, 1.02));
    const fMat = new THREE.LineBasicMaterial({ color: 0xff8c2b, transparent: true, opacity: 0.95 });
    this.focusMarker = new THREE.LineSegments(fGeo, fMat);
    this.focusMarker.position.y = 0.055;
    this.focusMarker.visible = false;
    this.scene.add(this.focusMarker);
  }

  setWalkMarker(wx, wz, visible) {
    if (!this.walkMarker) return;
    this.walkMarker.visible = visible;
    if (visible) {
      this.walkMarker.position.set(wx, 0.035, wz);
    }
  }

  setHoverTiles(coords, colorHex = 0xffe46b) {
    for (let i = 0; i < this.hoverMarkers.length; i++) {
      const m = this.hoverMarkers[i];
      if (i < coords.length) {
        const p = this.gridToWorld(coords[i][0], coords[i][1]);
        m.position.set(p.x, 0.04, p.z);
        m.material.color.setHex(coords[i][2] ?? colorHex);
        m.visible = true;
      } else {
        m.visible = false;
      }
    }
  }

  setFocusTile(gx, gz, visible) {
    if (!this.focusMarker) return;
    this.focusMarker.visible = visible;
    if (visible) {
      const p = this.gridToWorld(gx, gz);
      this.focusMarker.position.set(p.x, 0.055, p.z);
    }
  }

  _buildChunk(cx, cz) {
    const key = `${cx},${cz}`;
    if (this.builtChunks.has(key)) return;
    this.builtChunks.add(key);

    const startX = cx * this.chunkSize;
    const startZ = cz * this.chunkSize;
    const endX = Math.min(this.world.size, startX + this.chunkSize);
    const endZ = Math.min(this.world.size, startZ + this.chunkSize);

    for (let z = startZ; z < endZ; z++) {
      for (let x = startX; x < endX; x++) {
        const tile = this.world.getTile(x, z);
        if (tile) this.syncTileObject(tile, false);
      }
    }
  }

  _buildAllUnbuiltChunks() {
    const chunksPerSide = Math.ceil(this.world.size / this.chunkSize);
    for (let cz = 0; cz < chunksPerSide; cz++) {
      for (let cx = 0; cx < chunksPerSide; cx++) {
        this._buildChunk(cx, cz);
      }
    }
  }

  rebuildAllObjects(seasonId, focusWx = null, focusWz = null) {
    this._syncWorldLandmarks();
    this.paintAllGround(seasonId);

    for (const grp of this.chunkGroups.values()) {
      this.scene.remove(grp);
    }
    this.chunkGroups.clear();
    this.tileObjects.clear();
    this.fadedTreeObjs.clear();
    this.builtChunks.clear();
    this.visibleChunks.clear();
    this.activeTrees.clear();

    for (const light of this.lanternLights.values()) {
      this.scene.remove(light);
    }
    this.lanternLights.clear();

    const finishedTrees = [];
    for (const tile of this.world.tiles) {
      if (tile.tree && tile.tree.falling) {
        tile.tree.falling = false;
        tile.tree.fallAngle = 0;
        if (!tile.tree.isStump) {
          tile.tree.isStump = true;
          finishedTrees.push(tile);
        }
      }
    }

    if (this.options.chunkCulling) {
      const fx = focusWx ?? this.playerGroup?.position.x ?? 0;
      const fz = focusWz ?? this.playerGroup?.position.z ?? 0;
      const fg = this.worldToGrid(fx, fz);
      const pcx = Math.floor(fg.gx / this.chunkSize);
      const pcz = Math.floor(fg.gz / this.chunkSize);
      const maxC = Math.ceil(this.world.size / this.chunkSize) - 1;
      const r = this.options.reduceViewDistance ? 5 : 8;
      for (let cz = Math.max(0, pcz - r); cz <= Math.min(maxC, pcz + r); cz++) {
        for (let cx = Math.max(0, pcx - r); cx <= Math.min(maxC, pcx + r); cx++) {
          this._buildChunk(cx, cz);
        }
      }
    } else {
      this._buildAllUnbuiltChunks();
    }

    this.syncDrops();

    for (const tile of finishedTrees) {
      if (this.onTreeFallComplete) this.onTreeFallComplete(tile);
    }

    if (this.inInterior) {
      for (const grp of this.chunkGroups.values()) grp.visible = false;
      for (const mesh of this.dropMeshes.values()) mesh.visible = false;
      for (const light of this.lanternLights.values()) light.visible = false;
    }
  }

  syncTileObject(tile, repaint = true) {
    const idx = tile.gz * this.world.size + tile.gx;
    const prev = this.tileObjects.get(idx);
    if (prev) {
      if (prev.parent) prev.parent.remove(prev);
      this.tileObjects.delete(idx);
      this.fadedTreeObjs.delete(prev);
    }
    const prevLight = this.lanternLights.get(idx);
    if (prevLight) {
      this.scene.remove(prevLight);
      this.lanternLights.delete(idx);
    }

    if (repaint) {
      this.paintTile(tile, this.currentSeasonId);
    }

    const cx = Math.floor(tile.gx / this.chunkSize);
    const cz = Math.floor(tile.gz / this.chunkSize);
    if (this.options.chunkCulling && !this.builtChunks.has(`${cx},${cz}`)) {
      return;
    }

    if (tile.isCabin || tile.isShippingBin || tile.isPond) return;

    const pos = this.gridToWorld(tile.gx, tile.gz);
    let obj = null;

    if (tile.tree) {
      obj = this._createTreeObject(tile.tree);
    } else if (tile.rock) {
      obj = this._createRockObject(tile.rock);
    } else if (tile.crop) {
      obj = this._createCropObject(tile.crop);
    } else if (tile.decor) {
      obj = this._createDecorObject(tile.decor, idx, pos);
    } else if (tile.prop) {
      obj = this._createPropObject(tile.prop);
    }

    if (obj) {
      obj.position.set(pos.x, obj.position.y, pos.z);
      obj.userData.tile = tile;
      this._getChunkGroup(tile.gx, tile.gz).add(obj);
      this._freezeMatrix(obj);
      this.tileObjects.set(idx, obj);
      if (tile.tree && (tile.tree.falling || tile.tree.hitFlash > 0)) {
        this.markTreeActive(tile);
      }
    }
  }

  _setTreeFaded(obj, faded) {
    if (!obj || Boolean(obj.userData.isFaded) === faded) return;
    obj.userData.isFaded = faded;
    for (const child of obj.children) {
      if (!child.isMesh) continue;
      const mat = faded ? child.userData.fadeMat : child.userData.opaqueMat;
      if (mat) {
        child.material = mat;
        child.renderOrder = faded ? 1 : 0;
      }
    }
  }

  _clearFadedTrees() {
    if (this.fadedTreeObjs.size === 0) return;
    for (const obj of this.fadedTreeObjs) {
      this._setTreeFaded(obj, false);
    }
    this.fadedTreeObjs.clear();
  }

  _isPlayerBehindTree(px, pz, tx, tz, treeScale) {
    const dx = tx - px;
    const dz = tz - pz;
    const sum = dx + dz;
    if (sum <= 0.05) return false;
    const sx = Math.abs(dx - dz) * 0.7071;
    if (sx > 0.68 * treeScale + 0.42) return false;
    const syTop = 2.05 * treeScale * 0.804 - sum * 0.4204;
    return syTop > -0.15;
  }

  _updateTransparentTrees(playerWx, playerWz) {
    if (!this.options.transparentTreesBehindPlayer || this.inInterior) {
      this._clearFadedTrees();
      return;
    }

    const checkers = [[playerWx, playerWz]];
    if (this.player2Group?.visible) {
      checkers.push([this.player2Group.position.x, this.player2Group.position.z]);
    }

    const nextFaded = new Set();
    for (const [px, pz] of checkers) {
      const pg = this.worldToGrid(px, pz);
      for (let dz = -1; dz <= 4; dz++) {
        for (let dx = -1; dx <= 4; dx++) {
          const tile = this.world.getTile(pg.gx + dx, pg.gz + dz);
          if (!tile?.tree || tile.tree.isStump) continue;
          const obj = this.tileObjects.get(tile.gz * this.world.size + tile.gx);
          if (!obj) continue;
          const scale = TREE_TYPES[tile.tree.type]?.scale ?? 1.0;
          if (this._isPlayerBehindTree(px, pz, obj.position.x, obj.position.z, scale)) {
            nextFaded.add(obj);
            this._setTreeFaded(obj, true);
          }
        }
      }
    }

    for (const obj of this.fadedTreeObjs) {
      if (!nextFaded.has(obj)) {
        this._setTreeFaded(obj, false);
      }
    }
    this.fadedTreeObjs = nextFaded;
  }

  _createTreeObject(tree) {
    const def = TREE_TYPES[tree.type];
    const group = new THREE.Group();
    const s = def.scale;
    const pix = Boolean(this.options.pixelTrees);
    const castSh = !this.options.disableShadows && !this.options.lowPolyGeometry;
    const segs = this.options.lowPolyGeometry ? 5 : 7;

    if (tree.isStump) {
      const stumpMat = this._getMat(`${pix ? 'stump_pix_' : 'stump_bark_'}${def.bark}`, () =>
        this._applyStencil(new THREE.MeshLambertMaterial({
          map: this.atlas.getMaterialTexture(pix ? 'bark_pixel' : 'bark', def.bark),
        }), 1)
      );
      const stumpGeo = pix
        ? this._getGeo('stump_pix_geo', () => new THREE.BoxGeometry(0.42, 0.42, 0.42))
        : this._getGeo(`stump_${segs}`, () => new THREE.CylinderGeometry(0.2, 0.28, 0.42, segs));
      const stump = new THREE.Mesh(stumpGeo, stumpMat);
      stump.scale.set(s, 1, s);
      stump.position.y = 0.21;
      stump.castShadow = castSh;
      stump.receiveShadow = !this.options.disableShadows;
      group.add(stump);
      return group;
    }

    const barkKey = `${pix ? 'bark_pix_' : 'bark_'}${def.bark}`;
    const barkMat = this._getMat(barkKey, () =>
      this._applyStencil(new THREE.MeshLambertMaterial({
        map: this.atlas.getMaterialTexture(pix ? 'bark_pixel' : 'bark', def.bark),
      }), 1)
    );
    const barkFadeMat = this._getMat(`fade_${barkKey}`, () =>
      this._applyStencil(new THREE.MeshLambertMaterial({
        map: this.atlas.getMaterialTexture(pix ? 'bark_pixel' : 'bark', def.bark),
        transparent: true,
        opacity: 0.58,
      }), 1)
    );

    let leafColor = def.leaf;
    if (!def.evergreen) {
      if (this.currentSeasonId === 'autumn') leafColor = tree.type === 'birch' ? '#e8b638' : '#c95c24';
      else if (this.currentSeasonId === 'winter') leafColor = '#c9dce3';
    } else if (this.currentSeasonId === 'winter') {
      leafColor = tree.type === 'golden' ? '#e6c665' : '#4a7a68';
    }

    const leafKey = `${pix ? 'leaf_pix_' : 'leaf_'}${leafColor}`;
    const leafMat = this._getMat(leafKey, () =>
      this._applyStencil(new THREE.MeshLambertMaterial({
        map: this.atlas.getMaterialTexture(pix ? 'foliage_pixel' : 'foliage', leafColor),
      }), 1)
    );
    const leafFadeMat = this._getMat(`fade_${leafKey}`, () =>
      this._applyStencil(new THREE.MeshLambertMaterial({
        map: this.atlas.getMaterialTexture(pix ? 'foliage_pixel' : 'foliage', leafColor),
        transparent: true,
        opacity: 0.58,
      }), 1)
    );

    const trunkH = 0.9 * s;
    const trunkGeo = pix
      ? this._getGeo('trunk_pix_geo', () => new THREE.BoxGeometry(0.32, 0.9, 0.32))
      : this._getGeo(`trunk_${segs}`, () => new THREE.CylinderGeometry(0.14, 0.22, 0.9, segs));
    const trunk = new THREE.Mesh(trunkGeo, barkMat);
    trunk.scale.set(s, s, s);
    trunk.position.y = trunkH / 2;
    trunk.castShadow = !this.options.disableShadows;
    trunk.receiveShadow = !this.options.disableShadows;
    trunk.userData.opaqueMat = barkMat;
    trunk.userData.fadeMat = barkFadeMat;
    group.add(trunk);

    if (pix) {
      if (tree.type === 'pine') {
        const tiers = [
          [1.22, 0.56, 1.22, trunkH * 0.78],
          [0.86, 0.54, 0.86, trunkH * 1.28],
          [0.48, 0.48, 0.48, trunkH * 1.72],
        ];
        for (let i = 0; i < tiers.length; i++) {
          const [w, h, d, y] = tiers[i];
          const b = new THREE.Mesh(
            this._getGeo(`pix_pine_${i}`, () => new THREE.BoxGeometry(w, h, d)),
            leafMat
          );
          b.scale.set(s, s, s);
          b.position.y = y;
          b.castShadow = !this.options.disableShadows;
          b.userData.opaqueMat = leafMat;
          b.userData.fadeMat = leafFadeMat;
          group.add(b);
        }
      } else {
        const base = new THREE.Mesh(
          this._getGeo('pix_crown_1', () => new THREE.BoxGeometry(1.16, 0.78, 1.16)),
          leafMat
        );
        base.scale.set(s, s, s);
        base.position.y = trunkH + 0.36 * s;
        base.castShadow = !this.options.disableShadows;
        base.userData.opaqueMat = leafMat;
        base.userData.fadeMat = leafFadeMat;
        const top = new THREE.Mesh(
          this._getGeo('pix_crown_2', () => new THREE.BoxGeometry(0.76, 0.42, 0.76)),
          leafMat
        );
        top.scale.set(s, s, s);
        top.position.y = trunkH + 0.86 * s;
        top.castShadow = castSh;
        top.userData.opaqueMat = leafMat;
        top.userData.fadeMat = leafFadeMat;
        group.add(base, top);
      }
      return group;
    }

    if (tree.type === 'pine') {
      const cones = this.options.lowPolyGeometry ? 2 : 3;
      for (let i = 0; i < cones; i++) {
        const cone = new THREE.Mesh(
          this._getGeo(`cone_${i}_${segs}`, () => new THREE.ConeGeometry(0.76 - i * 0.2, 1.05, segs)),
          leafMat
        );
        cone.scale.set(s, s, s);
        cone.position.y = trunkH * 0.8 + i * (this.options.lowPolyGeometry ? 0.72 : 0.55) * s;
        cone.castShadow = !this.options.disableShadows;
        cone.userData.opaqueMat = leafMat;
        cone.userData.fadeMat = leafFadeMat;
        group.add(cone);
      }
    } else {
      const crown1 = new THREE.Mesh(
        this._getGeo('crown1', () => new THREE.DodecahedronGeometry(0.68, 0)),
        leafMat
      );
      crown1.scale.set(s, s, s);
      crown1.position.y = trunkH + 0.45 * s;
      crown1.castShadow = !this.options.disableShadows;
      crown1.userData.opaqueMat = leafMat;
      crown1.userData.fadeMat = leafFadeMat;
      group.add(crown1);

      if (!this.options.lowPolyGeometry) {
        const crown2 = new THREE.Mesh(
          this._getGeo('crown2', () => new THREE.DodecahedronGeometry(0.46, 0)),
          leafMat
        );
        crown2.scale.set(s, s, s);
        crown2.position.set(0.24 * s, trunkH + 0.72 * s, -0.15 * s);
        crown2.castShadow = !this.options.disableShadows;
        crown2.userData.opaqueMat = leafMat;
        crown2.userData.fadeMat = leafFadeMat;
        group.add(crown2);
      }
    }

    return group;
  }

  _createRockObject(rock) {
    const def = ROCK_TYPES[rock.type];
    const mat = this._getMat(`rock_${def.color}_${def.veinColor || ''}`, () =>
      this._applyStencil(new THREE.MeshLambertMaterial({
        map: this.atlas.getMaterialTexture('rock', def.color, def.veinColor),
      }), 1)
    );
    const mesh = new THREE.Mesh(this.rockGeo, mat);
    mesh.scale.set(def.scale * 1.1, def.scale * 0.82, def.scale);
    mesh.position.y = def.scale * 0.34;
    mesh.rotation.y = (rock.hp * 1.7) % (Math.PI * 2);
    mesh.castShadow = !this.options.disableShadows;
    mesh.receiveShadow = !this.options.disableShadows;
    return mesh;
  }

  _createCropObject(crop) {
    if (crop.stage === 0) {
      const mat = this._getMat(`cropseedmat_${crop.cropId}`, () => {
        const tex = this.atlas.getCropTexture(crop.cropId, 0);
        return this._applyStencil(new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          alphaTest: 0.4,
        }), 0);
      });
      const mesh = new THREE.Mesh(
        this._getGeo('crop_seed_plane', () => {
          const g = new THREE.PlaneGeometry(0.82, 0.82);
          g.rotateX(-Math.PI / 2);
          return g;
        }),
        mat
      );
      mesh.position.y = 0.03;
      return mesh;
    }

    const mat = this._getMat(`cropmat_${crop.cropId}_${crop.stage}`, () => {
      const tex = this.atlas.getCropTexture(crop.cropId, crop.stage);
      return this._applyStencil(new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.4,
      }), 1);
    });
    const sprite = new THREE.Sprite(mat);
    const size = crop.stage === 4 || (crop.cropId === 'strawberry' && crop.stage === 3) ? 0.88 : 0.72;
    sprite.scale.set(size, size, 1);
    sprite.position.y = size * 0.5;
    return sprite;
  }

  _createPropObject(prop) {
    if (prop.kind === 'bush') {
      const col = this.currentSeasonId === 'autumn' ? '#a66d2e'
        : this.currentSeasonId === 'winter' ? '#b8cfd9'
        : '#3d8534';
      const mat = this._getMat(`bush_${col}`, () =>
        this._applyStencil(new THREE.MeshLambertMaterial({ map: this.atlas.getMaterialTexture('foliage', col) }), 1)
      );
      const mesh = new THREE.Mesh(
        this._getGeo('bush_geo', () => new THREE.DodecahedronGeometry(0.32, 0)),
        mat
      );
      mesh.scale.set(1.15, 0.78, 1.15);
      mesh.position.y = 0.22;
      mesh.castShadow = !this.options.disableShadows && !this.options.lowPolyGeometry;
      return mesh;
    }

    if (prop.kind === 'flower') {
      if (this.currentSeasonId === 'winter') return null;
      const colors = ['#f7df52', '#f279a7', '#89c4ff'];
      const group = new THREE.Group();
      const stemMat = this._getMat('flower_stem', () => new THREE.MeshLambertMaterial({ color: '#3b8233' }));
      const petalMat = this._getMat(`flower_${prop.variant}`, () =>
        new THREE.MeshLambertMaterial({ color: colors[prop.variant % colors.length] })
      );
      const stemGeo = this._getGeo('fl_stem', () => new THREE.BoxGeometry(0.05, 0.18, 0.05));
      const headGeo = this._getGeo('fl_head', () => new THREE.BoxGeometry(0.12, 0.07, 0.12));

      const count = this.options.lowPolyGeometry ? 1 : 3;
      for (let i = 0; i < count; i++) {
        const ox = count === 1 ? 0 : (i - 1) * 0.16;
        const oz = count === 1 ? 0 : ((i % 2) - 0.5) * 0.18;
        const stem = new THREE.Mesh(stemGeo, stemMat);
        stem.position.set(ox, 0.09, oz);
        const head = new THREE.Mesh(headGeo, petalMat);
        head.position.set(ox, 0.2, oz);
        group.add(stem, head);
      }
      return group;
    }

    const gCol = this.currentSeasonId === 'autumn' ? '#9c8338'
      : this.currentSeasonId === 'winter' ? '#cbe0e8'
      : '#4d9e40';
    const mat = this._getMat(`grass_${gCol}`, () => new THREE.MeshLambertMaterial({ color: gCol }));
    const tuft = new THREE.Mesh(
      this._getGeo('grass_geo', () => new THREE.ConeGeometry(0.18, 0.24, 4)),
      mat
    );
    tuft.position.y = 0.12;
    return tuft;
  }

  _createDecorObject(decor, idx, pos) {
    if (decor.kind === 'fence') {
      const mat = this._getMat('fence_wood', () =>
        this._applyStencil(new THREE.MeshLambertMaterial({ map: this.atlas.getMaterialTexture('cabin_wall', '#8c5a30') }), 1)
      );
      const group = new THREE.Group();
      const postGeo = this._getGeo('f_post', () => new THREE.BoxGeometry(0.16, 0.72, 0.16));
      const railGeo = this._getGeo('f_rail', () => new THREE.BoxGeometry(0.96, 0.11, 0.08));
      const p1 = new THREE.Mesh(postGeo, mat);
      p1.position.set(-0.32, 0.36, 0);
      p1.castShadow = !this.options.disableShadows;
      const p2 = new THREE.Mesh(postGeo, mat);
      p2.position.set(0.32, 0.36, 0);
      p2.castShadow = !this.options.disableShadows;
      const rail1 = new THREE.Mesh(railGeo, mat);
      rail1.position.set(0, 0.52, 0);
      const rail2 = new THREE.Mesh(railGeo, mat);
      rail2.position.set(0, 0.26, 0);
      group.add(p1, p2, rail1, rail2);
      return group;
    }

    if (decor.kind === 'lantern') {
      const group = new THREE.Group();
      const post = new THREE.Mesh(
        this._getGeo('l_post', () => new THREE.BoxGeometry(0.14, 0.85, 0.14)),
        this._getMat('l_post_mat', () => this._applyStencil(new THREE.MeshLambertMaterial({ color: '#453224' }), 1))
      );
      post.position.y = 0.425;
      post.castShadow = !this.options.disableShadows;
      const lamp = new THREE.Mesh(
        this._getGeo('l_lamp', () => new THREE.BoxGeometry(0.24, 0.28, 0.24)),
        this._getMat('l_lamp_mat', () => this._applyStencil(new THREE.MeshBasicMaterial({ color: '#ffdf75' }), 1))
      );
      lamp.position.y = 0.92;
      group.add(post, lamp);

      const light = new THREE.PointLight(0xffba52, 1.4, 7.5);
      light.position.set(pos.x, 1.1, pos.z);
      light.visible = !this.inInterior && !this.options.disableExtraLights;
      this.scene.add(light);
      this.lanternLights.set(idx, light);
      return group;
    }

    return null;
  }

  syncDrops() {
    const activeIds = new Set(this.world.droppedItems.map((d) => d.uid));
    for (const [uid, mesh] of this.dropMeshes.entries()) {
      if (!activeIds.has(uid)) {
        this.scene.remove(mesh);
        this.dropMeshes.delete(uid);
      }
    }

    for (const drop of this.world.droppedItems) {
      if (this.dropMeshes.has(drop.uid)) continue;
      const item = ITEMS[drop.itemId];
      let color = '#c49052';
      let scale = [0.34, 0.22, 0.22];
      if (drop.itemId === 'stone') {
        color = '#878e94';
        scale = [0.28, 0.24, 0.28];
      } else if (drop.itemId === 'ore_chunk') {
        color = '#48c9d6';
        scale = [0.28, 0.24, 0.28];
      } else if (drop.itemId === 'hardwood') {
        color = '#59341d';
      } else if (drop.itemId === 'amber_resin') {
        color = '#ffbe30';
        scale = [0.24, 0.28, 0.24];
      } else if (item && item.type === 'crop') {
        color = '#eb8d36';
      }

      const mat = this._getMat(`drop_${color}`, () => new THREE.MeshLambertMaterial({ color }));
      const mesh = new THREE.Mesh(this.tileGeo, mat);
      mesh.scale.set(...scale);
      mesh.castShadow = !this.options.disableShadows && !this.options.lowPolyGeometry;
      mesh.visible = !this.inInterior;
      const wp = this.gridToWorld(drop.gx, drop.gz);
      mesh.position.set(wp.x, 0.22, wp.z);
      this.scene.add(mesh);
      this.dropMeshes.set(drop.uid, mesh);
    }
  }

  spawnParticles(gx, gz, colorHex, count = 8, speed = 2.5, yStart = 0.45) {
    if (this.options.disableWeatherEffects) return;
    if (this.options.particleLimitOpt && this.particles.length >= 55) return;

    const p = this.gridToWorld(gx, gz);
    const mat = this._getMat(`part_${colorHex}`, () => new THREE.MeshBasicMaterial({ color: colorHex }));
    const actualCount = this.options.particleLimitOpt ? Math.min(count, 6) : count;

    for (let i = 0; i < actualCount; i++) {
      let mesh = this.particlePool.pop();
      if (!mesh) {
        mesh = new THREE.Mesh(this.tileGeo, mat);
        this.scene.add(mesh);
      } else {
        mesh.material = mat;
        mesh.visible = true;
      }

      const sz = 0.08 + Math.random() * 0.07;
      mesh.scale.set(sz, sz, sz);
      mesh.position.set(
        p.x + (Math.random() - 0.5) * 0.25,
        yStart + Math.random() * 0.2,
        p.z + (Math.random() - 0.5) * 0.25
      );
      const angle = Math.random() * Math.PI * 2;
      const spd = (0.4 + Math.random() * 0.6) * speed;
      this.particles.push({
        mesh,
        vx: Math.cos(angle) * spd,
        vy: 1.6 + Math.random() * 2.4,
        vz: Math.sin(angle) * spd,
        life: 0.45 + Math.random() * 0.3,
        gravity: 9.5,
      });
    }
  }

  spawnPondRipple(wx, wz) {
    const geo = new THREE.RingGeometry(0.12, 0.2, 16);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x7bc8f5,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(wx, 0.025, wz);
    this.scene.add(mesh);
    this.ripples.push({ mesh, life: 0.9, maxLife: 0.9 });
  }

  throwStoneIntoPond(startWx, startWz, targetGx, targetGz, onSplash) {
    const target = this.gridToWorld(targetGx, targetGz);
    const mat = this._getMat('thrown_stone', () => new THREE.MeshLambertMaterial({ color: '#868d94' }));
    const mesh = new THREE.Mesh(this.rockGeo, mat);
    mesh.scale.set(0.28, 0.24, 0.28);
    mesh.position.set(startWx, 1.05, startWz);
    this.scene.add(mesh);

    this.thrownStones.push({
      mesh,
      sx: startWx,
      sz: startWz,
      tx: target.x,
      tz: target.z,
      t: 0,
      duration: 0.48,
      onSplash,
    });
  }

  updateLighting(minutesOfDay, seasonId) {
    if (this.inInterior) {
      this.sunLight.color.setHex(0xffe0b5);
      this.sunLight.intensity = 0.85;
      this.hemiLight.color.setHex(0xffdfc2);
      this.hemiLight.intensity = 0.72;
      if (!this.scene.background || this.scene.background.getHex() !== 0x160f0a) {
        this.scene.background = new THREE.Color(0x160f0a);
      }
      return;
    }

    const h = minutesOfDay / 60;

    let sunColor = 0xfff3d9;
    let sunIntensity = 1.45;
    let hemiSky = 0xdff4ff;
    let hemiIntensity = 0.85;
    let bgHex = 0x1e2e1f;
    let nightFactor = 0;

    if (h < 7.5) {
      const k = Math.max(0, (h - 6) / 1.5);
      sunColor = 0xffb878;
      sunIntensity = 0.75 + k * 0.65;
      hemiIntensity = 0.55 + k * 0.3;
      nightFactor = (1 - k) * 0.45;
      bgHex = 0x24332a;
    } else if (h < 16.5) {
      sunColor = seasonId === 'winter' ? 0xeaf6ff : 0xfff4d6;
      sunIntensity = seasonId === 'summer' ? 1.6 : 1.4;
      bgHex = seasonId === 'winter' ? 0x627c8c : 0x243b24;
    } else if (h < 19.5) {
      const k = (h - 16.5) / 3.0;
      sunColor = k < 0.5 ? 0xffa452 : 0xd66b49;
      sunIntensity = 1.4 - k * 0.9;
      hemiIntensity = 0.85 - k * 0.45;
      nightFactor = k * 0.75;
      bgHex = 0x29211d;
    } else {
      sunColor = 0x6d8fd1;
      sunIntensity = 0.42;
      hemiSky = 0x2c3c61;
      hemiIntensity = 0.38;
      nightFactor = 1;
      bgHex = 0x0b121c;
    }

    if (this.isRaining && seasonId !== 'winter') {
      sunColor = 0x9ab2cc;
      sunIntensity *= 0.68;
      hemiSky = 0x6f8499;
      hemiIntensity *= 0.8;
      bgHex = 0x1b2630;
    }

    this.sunLight.color.setHex(sunColor);
    this.sunLight.intensity = sunIntensity;
    this.hemiLight.color.setHex(hemiSky);
    this.hemiLight.intensity = hemiIntensity;
    if (!this.scene.background || this.scene.background.getHex() !== bgHex) {
      this.scene.background = new THREE.Color(bgHex);
    }

    this.windowMat.color.setHex(nightFactor > 0.25 ? 0xffcf66 : 0x455a64);
    if (!this.options.disableExtraLights) {
      const lampGlow = nightFactor > 0.25 ? nightFactor * 1.8 : 0;
      this.cabinLight.intensity = lampGlow;
      for (const light of this.lanternLights.values()) {
        light.intensity = nightFactor > 0.25 ? 1.7 : 0.2;
      }
    }
  }

  update(dt, elapsed, playerWx, playerWz) {
    this.sunLight.position.set(playerWx + 20, 32, playerWz + 16);
    this.sunLight.target.position.set(playerWx, 0, playerWz);

    if (this.inInterior) {
      if (this.interiorFireLight) {
        this.interiorFireLight.intensity = 2.0 + Math.sin(elapsed * 9) * 0.25;
      }
      if (this.walkMarker && this.walkMarker.visible) {
        const pulse = 1 + Math.sin(elapsed * 7) * 0.14;
        this.walkMarker.scale.set(pulse, 1, pulse);
      }
      return;
    }

    if (this.walkMarker && this.walkMarker.visible) {
      const pulse = 1 + Math.sin(elapsed * 7) * 0.14;
      this.walkMarker.scale.set(pulse, 1, pulse);
    }

    // 1. Spatial Chunk Distance Culling (isometric screen-aligned with lazy chunk building)
    if (this.options.chunkCulling) {
      const halfSpan = this.chunkSize * 0.5;
      const halfWorld = this.world.size / 2;
      const aspect = window.innerWidth / Math.max(1, window.innerHeight);
      const viewSize = this.options.reduceViewDistance ? 5.2 : 7.8;
      const maxCamX = viewSize * aspect + halfSpan * 1.42 + 2.5;
      const minCamY = -(viewSize + halfSpan * 0.85 + 5.1); // extra bottom margin for tall tree crowns
      const maxCamY = viewSize + halfSpan * 0.85 + 2.5;

      const isChunkVisible = (cx, cz) => {
        const dx = cx * this.chunkSize + halfSpan - halfWorld - playerWx;
        const dz = cz * this.chunkSize + halfSpan - halfWorld - playerWz;
        const camX = (dx - dz) * 0.7071;
        const camY = -(dx + dz) * 0.4204;
        return Math.abs(camX) <= maxCamX && camY >= minCamY && camY <= maxCamY;
      };

      for (const key of this.visibleChunks) {
        const grp = this.chunkGroups.get(key);
        if (!grp || !isChunkVisible(grp.userData.cx, grp.userData.cz)) {
          if (grp) grp.visible = false;
          this.visibleChunks.delete(key);
        }
      }

      const pgVis = this.worldToGrid(playerWx, playerWz);
      const pcx = Math.floor(pgVis.gx / this.chunkSize);
      const pcz = Math.floor(pgVis.gz / this.chunkSize);
      const maxChunk = Math.ceil(this.world.size / this.chunkSize) - 1;
      const maxGridRadius = Math.ceil(
        (maxCamX / 1.4142 + Math.max(Math.abs(minCamY), maxCamY) / 0.8408) / this.chunkSize
      ) + 1;

      const minCx = Math.max(0, pcx - maxGridRadius);
      const maxCx = Math.min(maxChunk, pcx + maxGridRadius);
      const minCz = Math.max(0, pcz - maxGridRadius);
      const maxCz = Math.min(maxChunk, pcz + maxGridRadius);

      for (let cz = minCz; cz <= maxCz; cz++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          if (!isChunkVisible(cx, cz)) continue;
          const key = `${cx},${cz}`;
          if (!this.builtChunks.has(key)) {
            this._buildChunk(cx, cz);
          }
          const grp = this.chunkGroups.get(key);
          if (grp) {
            grp.visible = true;
            this.visibleChunks.add(key);
          }
        }
      }
    }

    this._updateTransparentTrees(playerWx, playerWz);

    // 2. Active Tree Hit-Flash & Falling Animations
    for (const tile of this.activeTrees) {
      if (!tile.tree) {
        this.activeTrees.delete(tile);
        continue;
      }
      const idx = tile.gz * this.world.size + tile.gx;
      const obj = this.tileObjects.get(idx);
      if (!obj) {
        tile.tree.falling = false;
        tile.tree.fallAngle = 0;
        tile.tree.hitFlash = 0;
        if (!tile.tree.isStump && tile.tree.hp <= 0) {
          tile.tree.isStump = true;
          this.syncTileObject(tile);
          if (this.onTreeFallComplete) this.onTreeFallComplete(tile);
        }
        this.activeTrees.delete(tile);
        continue;
      }

      if (tile.tree.hitFlash > 0) {
        tile.tree.hitFlash = Math.max(0, tile.tree.hitFlash - dt * 5);
        obj.rotation.z = Math.sin(tile.tree.hitFlash * 28) * 0.09;
        obj.updateMatrix();
        obj.matrixWorldNeedsUpdate = true;
        if (tile.tree.hitFlash === 0 && !tile.tree.falling) {
          obj.rotation.z = 0;
          obj.updateMatrix();
          obj.matrixWorldNeedsUpdate = true;
          this.activeTrees.delete(tile);
        }
      } else if (tile.tree.falling) {
        tile.tree.fallAngle += dt * 3.1;
        obj.rotation.z = tile.tree.fallDir * Math.min(Math.PI / 2, tile.tree.fallAngle);
        obj.updateMatrix();
        obj.matrixWorldNeedsUpdate = true;
        if (tile.tree.fallAngle >= Math.PI / 2) {
          tile.tree.falling = false;
          tile.tree.isStump = true;
          this.activeTrees.delete(tile);
          this.syncTileObject(tile);
          if (this.onTreeFallComplete) this.onTreeFallComplete(tile);
        }
      }
    }

    // 3. Local-only gentle wind sway
    const pg = this.worldToGrid(playerWx, playerWz);
    const swayR = this.options.skipDistantSway ? 6 : 15;
    for (let dz = -swayR; dz <= swayR; dz++) {
      for (let dx = -swayR; dx <= swayR; dx++) {
        const tile = this.world.getTile(pg.gx + dx, pg.gz + dz);
        if (!tile?.tree || tile.tree.isStump || this.activeTrees.has(tile)) continue;
        const obj = this.tileObjects.get(tile.gz * this.world.size + tile.gx);
        if (!obj) continue;
        obj.rotation.z = Math.sin(elapsed * 1.3 + tile.gx * 0.7 + tile.gz * 0.5) * 0.036;
        if (this.options.staticMatrixCache) {
          obj.updateMatrix();
          obj.matrixWorldNeedsUpdate = true;
        }
      }
    }

    // Bobbing dropped items
    for (const drop of this.world.droppedItems) {
      const mesh = this.dropMeshes.get(drop.uid);
      if (mesh) {
        mesh.position.y = 0.2 + Math.sin(elapsed * 3.5 + drop.bobPhase) * 0.05;
        mesh.rotation.y += dt * 1.4;
      }
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      if (p.mesh.position.y < 0.04) {
        p.mesh.position.y = 0.04;
        p.vy *= -0.3;
      }
      if (p.life <= 0) {
        p.mesh.visible = false;
        this.particlePool.push(p.mesh);
        this.particles.splice(i, 1);
      }
    }

    // Pond ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.life -= dt;
      const prog = 1 - r.life / r.maxLife;
      const s = 1 + prog * 4.5;
      r.mesh.scale.set(s, 1, s);
      r.mesh.material.opacity = Math.max(0, 0.85 * (1 - prog));
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mesh.material.dispose();
        this.ripples.splice(i, 1);
      }
    }

    // Thrown stones arcing into pond
    for (let i = this.thrownStones.length - 1; i >= 0; i--) {
      const s = this.thrownStones[i];
      s.t += dt;
      const p = Math.min(1, s.t / s.duration);
      const x = THREE.MathUtils.lerp(s.sx, s.tx, p);
      const z = THREE.MathUtils.lerp(s.sz, s.tz, p);
      const y = (1 - p) * 1.05 + Math.sin(p * Math.PI) * 1.45 - p * 0.4;
      s.mesh.position.set(x, y, z);
      s.mesh.rotation.x += dt * 9;
      if (p >= 1) {
        this.scene.remove(s.mesh);
        this.spawnPondRipple(s.tx, s.tz);
        this.spawnParticles(
          this.worldToGrid(s.tx, s.tz).gx,
          this.worldToGrid(s.tx, s.tz).gz,
          0x7bc8f5,
          12,
          2.2,
          0.1
        );
        if (s.onSplash) s.onSplash();
        this.thrownStones.splice(i, 1);
      }
    }

    if (this.options.disableWeatherEffects) return;

    // Chimney smoke & seasonal weather flakes/leaves
    this.chimneyTimer -= dt;
    if (this.chimneyTimer <= 0) {
      this.chimneyTimer = 0.65;
      const cPos = this.world.cabinOrigin;
      this.spawnParticles(cPos.gx, cPos.gz, 0xc7c7c7, 1, 0.35, 2.35);
      const last = this.particles[this.particles.length - 1];
      if (last) {
        last.gravity = -0.8;
        last.vy = 0.45;
        last.life = 1.2;
      }
    }

    if (
      (this.currentSeasonId === 'winter' || this.currentSeasonId === 'autumn') &&
      Math.random() < (this.options.particleLimitOpt ? 0.12 : 0.25)
    ) {
      const col = this.currentSeasonId === 'winter' ? 0xffffff : 0xd96b27;
      const spread = this.options.particleLimitOpt ? 11 : 18;
      const rx = playerWx + (Math.random() - 0.5) * spread;
      const rz = playerWz + (Math.random() - 0.5) * spread;
      const g = this.worldToGrid(rx, rz);
      this.spawnParticles(g.gx, g.gz, col, 1, 0.5, 4.5);
      const last = this.particles[this.particles.length - 1];
      if (last) {
        last.gravity = 0.35;
        last.vy = -0.7;
        last.life = 2.2;
      }
    }

    if (this.isRaining && this.currentSeasonId !== 'winter') {
      const dropsPerFrame = this.options.particleLimitOpt ? 2 : 5;
      const spread = this.options.particleLimitOpt ? 13 : 20;
      for (let i = 0; i < dropsPerFrame; i++) {
        if (this.options.particleLimitOpt && this.particles.length >= 55) break;
        const rx = playerWx + (Math.random() - 0.5) * spread;
        const rz = playerWz + (Math.random() - 0.5) * spread;
        const g = this.worldToGrid(rx, rz);
        this.spawnParticles(g.gx, g.gz, 0x7bc8ff, 1, 0.25, 5.2);
        const last = this.particles[this.particles.length - 1];
        if (last) {
          last.mesh.scale.set(0.035, 0.36, 0.035);
          last.vx = -0.35;
          last.vz = 0.2;
          last.vy = -12.5;
          last.gravity = 0;
          last.life = 0.45;
        }
      }
    }
  }
}
