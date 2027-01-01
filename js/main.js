// --- main.js ---

import * as THREE from 'three';
import { AudioManager } from './AudioManager.js';
import { BASE_WORLD_SIZE, DEFAULT_BOT_SETTINGS, DEFAULT_OPTIONS, TOOL_TIERS } from './Config.js';
import { GameSystems } from './GameSystems.js';
import { NetworkClient } from './NetworkClient.js';
import { PlayerController } from './PlayerController.js';
import { SceneWorld } from './SceneWorld.js';
import { TextureAtlas } from './TextureAtlas.js';
import { UIManager } from './UIManager.js';
import { WorldState } from './WorldState.js';

const OPTIONS_KEY = 'forest_furrows_options_v1';
const BOT_SETTINGS_KEY = 'forest_furrows_bot_settings_v1';
const P2_BOT_SETTINGS_KEY = 'forest_furrows_p2_bot_settings_v1';

const CACHED_ASSET_PATHS = [
  './',
  './index.html',
  './styles/main.css',
  './styles/modals.css',
  './js/main.js',
  './js/AudioManager.js',
  './js/Clipboard.js',
  './js/Config.js',
  './js/GameSystems.js',
  './js/NetworkClient.js',
  './js/PlayerActions.js',
  './js/PlayerBot.js',
  './js/PlayerController.js',
  './js/QrCode.js',
  './js/SceneWorld.js',
  './js/TextureAtlas.js',
  './js/UIManager.js',
  './js/UIModals.js',
  './js/WorldState.js',
];

function loadOptions() {
  try {
    const raw = localStorage.getItem(OPTIONS_KEY);
    return raw ? { ...DEFAULT_OPTIONS, ...JSON.parse(raw), botMode: false } : { ...DEFAULT_OPTIONS };
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}

function loadBotSettings() {
  try {
    const raw = localStorage.getItem(BOT_SETTINGS_KEY);
    return raw ? { ...DEFAULT_BOT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_BOT_SETTINGS };
  } catch {
    return { ...DEFAULT_BOT_SETTINGS };
  }
}

function loadP2BotSettings() {
  try {
    const raw = localStorage.getItem(P2_BOT_SETTINGS_KEY);
    return raw ? { ...DEFAULT_BOT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_BOT_SETTINGS };
  } catch {
    return { ...DEFAULT_BOT_SETTINGS };
  }
}

function isDevModeActive(opts = gameOptions) {
  return Boolean(opts?.devFreeMoney && opts?.devNoTired && opts?.devUnlimitedSeeds);
}

let gameOptions = loadOptions();
let botSettings = loadBotSettings();
let p2BotSettings = loadP2BotSettings();

const container = document.getElementById('game-container');

// 1. Three.js Renderer, Scene & Isometric Orthographic Cameras
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: true });
renderer.shadowMap.enabled = !gameOptions.disableShadows;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

function applyRendererQuality() {
  const dpr = gameOptions.retroPixelRender
    ? 0.55
    : gameOptions.pixelScaleOpt
      ? 1
      : Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight);

  const shadowsOn = !gameOptions.disableShadows;
  if (renderer.shadowMap.enabled !== shadowsOn) {
    renderer.shadowMap.enabled = shadowsOn;
    renderer.shadowMap.needsUpdate = true;
  }
}
applyRendererQuality();

const scene = new THREE.Scene();

const VIEW_SIZE = 7.8;
const aspect = window.innerWidth / window.innerHeight;
const camera = new THREE.OrthographicCamera(
  -VIEW_SIZE * aspect,
  VIEW_SIZE * aspect,
  VIEW_SIZE,
  -VIEW_SIZE,
  0.1,
  120
);
const camera2 = new THREE.OrthographicCamera(
  -VIEW_SIZE * aspect,
  VIEW_SIZE * aspect,
  VIEW_SIZE,
  -VIEW_SIZE,
  0.1,
  120
);
const CAM_OFFSET = new THREE.Vector3(22, 23, 22);
const splitDivider = document.getElementById('splitscreen-divider');

function updateCameraProjection() {
  const a = window.innerWidth / window.innerHeight;
  camera.left = -VIEW_SIZE * a;
  camera.right = VIEW_SIZE * a;
  camera.top = VIEW_SIZE;
  camera.bottom = -VIEW_SIZE;
  camera.updateProjectionMatrix();

  camera2.left = -VIEW_SIZE * a;
  camera2.right = VIEW_SIZE * a;
  camera2.top = VIEW_SIZE;
  camera2.bottom = -VIEW_SIZE;
  camera2.updateProjectionMatrix();
  applyRendererQuality();
}
window.addEventListener('resize', updateCameraProjection);

// 2. Core Game Modules & PeerJS P2P Client
const audio = new AudioManager();
const atlas = new TextureAtlas();
const worldState = new WorldState();
worldState.generateNewWorld();

const systems = new GameSystems(worldState);
const sceneWorld = new SceneWorld(scene, worldState, atlas, gameOptions);
sceneWorld.init();

const ui = new UIManager(systems, atlas, audio, gameOptions);
const player = new PlayerController(worldState, sceneWorld, systems, audio, ui);
const net = new NetworkClient();

systems.options = gameOptions;
systems.getPlayerState = () => player.exportLocation();
player.setOptions(gameOptions);
player.setBotSettings(botSettings);
player.setP2BotSettings(p2BotSettings);

function syncLayoutClasses() {
  const theme = gameOptions.uiTheme === 'minimal' ? 'minimal' : 'legacy';
  document.body.classList.toggle('ui-minimal', theme === 'minimal');
  document.body.classList.toggle('ui-legacy', theme !== 'minimal');
  const localCoop = Boolean(gameOptions.coopMode && !net.connected);
  document.body.classList.toggle('coop-active', localCoop);
  document.getElementById('p2-hud-stack')?.classList.toggle('hidden', !localCoop);
}
syncLayoutClasses();

function syncAudioUI() {
  const btn = document.getElementById('btn-audio');
  if (btn) btn.textContent = audio.muted ? '🔇' : '🔊';
}
audio.setMuted(Boolean(gameOptions.soundMuted));
audio.setFocusMuted(document.hidden || !document.hasFocus());
syncAudioUI();

ui.setCoopName(net.getUsername());
ui.setPeerInfo(net.peer?.id || '--', net.rtt, net.serverRtt);
ui.onChatFocus = () => player.keys.clear();

let statsPingTimer = null;
function updateStatsPingDisplay() {
  if (net.connected && typeof net.rtt === 'number') {
    ui.setStatsPing(net.rtt, true);
  } else {
    ui.setStatsPing(net.serverRtt, false);
  }
}

ui.onStatsToggle = (isOpen) => {
  if (statsPingTimer) {
    clearInterval(statsPingTimer);
    statsPingTimer = null;
  }
  if (isOpen) {
    updateStatsPingDisplay();
    net.measurePingOnce().then(updateStatsPingDisplay);
    statsPingTimer = setInterval(() => {
      net.measurePingOnce().then(updateStatsPingDisplay);
    }, 2000);
  }
};

ui.onOptionsChange = (newOpts) => {
  const wasDev = isDevModeActive(gameOptions);
  gameOptions = { ...newOpts };
  if (!wasDev && isDevModeActive(gameOptions)) {
    gameOptions.runToggle = true;
    botSettings = {
      ...botSettings,
      autoHarvest: false,
      autoWater: false,
    };
    localStorage.setItem(BOT_SETTINGS_KEY, JSON.stringify(botSettings));
    player.setBotSettings(botSettings);
    systems.upgradeAllToolsToMax();
    systems.buyAllStoreItems(10);
  }
  ui.options = { ...gameOptions };
  localStorage.setItem(OPTIONS_KEY, JSON.stringify(gameOptions));
  audio.setMuted(Boolean(gameOptions.soundMuted));
  syncAudioUI();
  applyRendererQuality();
  sceneWorld.applyOptions(gameOptions);
  player.setOptions(gameOptions);
  syncLayoutClasses();
  syncBotMenuUI();
  syncP2BotMenuUI();
  ui.refreshAll();
  ui.refreshP2HUD(player.p2);
  if (!document.getElementById('dev-modal')?.classList.contains('hidden')) {
    ui.renderDevModal();
  }
};

ui.onDevModeToggle = (enable) => {
  audio.unlock();
  if (enable) {
    gameOptions = {
      ...gameOptions,
      devFreeMoney: true,
      devNoTired: true,
      devUnlimitedSeeds: true,
      botMode: true,
      runToggle: true,
    };
    botSettings = {
      ...botSettings,
      chopTrees: true,
      mineRocks: true,
      clearProps: true,
      tillSoil: true,
      autoHarvest: false,
      autoPlant: true,
      autoWater: false,
      autoCollect: true,
      autoSleep: true,
      continuousMode: true,
      gridSize: 6,
      plantGridSize: 6,
      waterGridSize: 6,
    };
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(gameOptions));
    localStorage.setItem(BOT_SETTINGS_KEY, JSON.stringify(botSettings));
    ui.options = { ...gameOptions };
    player.setOptions(gameOptions);
    player.setBotSettings(botSettings);
    systems.upgradeAllToolsToMax();
    systems.buyAllStoreItems(10);
    sceneWorld.applyOptions(gameOptions);
    syncLayoutClasses();
    syncBotMenuUI();
    syncP2BotMenuUI();
    ui.refreshAll();
    ui.refreshP2HUD(player.p2);
    ui.toast('DEV Mode enabled! Tools maxed, all store items & seeds stocked, Run & 6×6 Bot Mode active.', 'good');
  } else {
    gameOptions = {
      ...gameOptions,
      devFreeMoney: false,
      devNoTired: false,
      devUnlimitedSeeds: false,
      botMode: false,
      runToggle: false,
    };
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(gameOptions));
    ui.options = { ...gameOptions };
    player.setOptions(gameOptions);
    sceneWorld.applyOptions(gameOptions);
    syncLayoutClasses();
    syncBotMenuUI();
    syncP2BotMenuUI();
    ui.refreshAll();
    ui.refreshP2HUD(player.p2);
    ui.toast('DEV Mode disabled.');
  }
};

ui.onDevTeleport = (gx, gz) => {
  audio.unlock();
  const res = player.teleportToGrid(gx, gz);
  if (!res.ok) {
    audio.play('error');
    ui.toast('No walkable tile found near that grid address!', 'warn');
    return;
  }
  camTarget.set(player.wx, 0, player.wz);
  audio.play('pickup');
  ui.closeAllModals();
  ui.refreshHUD();
  ui.toast(
    res.adjusted
      ? `Target blocked — teleported to nearest open tile (${res.gx}, ${res.gz}).`
      : `Teleported to grid (${res.gx}, ${res.gz})!`,
    'good'
  );
};

ui.onDevAction = (action) => {
  audio.unlock();
  if (action === 'gold') {
    systems.gold += 1000;
    audio.play('coin');
    ui.refreshAll();
    ui.toast('+1,000 G added!', 'good');
  } else if (action === 'maxTools') {
    const count = systems.upgradeAllToolsToMax();
    audio.play('coin');
    ui.refreshAll();
    ui.toast(count > 0 ? 'All tools upgraded to max!' : 'Tools are already maxed!', 'good');
  } else if (action === 'refill') {
    systems.hp = systems.maxHp;
    systems.energy = systems.maxEnergy;
    systems.waterLevel = TOOL_TIERS[systems.toolTiers.watering_can || 1].waterCap;
    audio.play('water');
    ui.refreshHUD();
    ui.toast('HP, Energy, and Watering Can refilled!', 'good');
  } else if (action === 'rain') {
    systems.isRaining = !systems.isRaining;
    const season = systems.getCurrentSeason();
    sceneWorld.setRaining(systems.isRaining && season.id !== 'winter');
    if (systems.isRaining && season.id !== 'winter') {
      worldState.waterAllFarmTiles((t) => {
        sceneWorld.paintTile(t);
        if (net.connected) {
          net.sendWorldEvent({ kind: 'tile_update', tile: worldState.exportTile(t) });
        }
      });
    }
    ui.refreshHUD();
    ui.toast(systems.isRaining ? '🌧️ Rain enabled!' : '☀️ Rain cleared!', 'good');
  } else if (action === 'tpP2') {
    player.p2.wx = player.wx + 1;
    player.p2.wz = player.wz;
    player.p2.path = [];
    player.p2.moveTarget = null;
    camTarget2.set(player.p2.wx, 0, player.p2.wz);
    ui.toast('Teleported Player 2 to Player 1!', 'good');
  }
};

function clearStoredSettings() {
  localStorage.removeItem(OPTIONS_KEY);
  localStorage.removeItem(BOT_SETTINGS_KEY);
  localStorage.removeItem(P2_BOT_SETTINGS_KEY);
  net.setUsername('');
}

function resetAllSettingsToDefault(removeStorage = false) {
  gameOptions = { ...DEFAULT_OPTIONS };
  botSettings = { ...DEFAULT_BOT_SETTINGS };
  p2BotSettings = { ...DEFAULT_BOT_SETTINGS };
  ui.options = { ...gameOptions };
  player.mobileRun = false;

  if (removeStorage) {
    clearStoredSettings();
  } else {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(gameOptions));
    localStorage.setItem(BOT_SETTINGS_KEY, JSON.stringify(botSettings));
    localStorage.setItem(P2_BOT_SETTINGS_KEY, JSON.stringify(p2BotSettings));
    net.setUsername('');
  }

  audio.setMuted(Boolean(gameOptions.soundMuted));
  syncAudioUI();
  applyRendererQuality();
  sceneWorld.applyOptions(gameOptions);
  player.setOptions(gameOptions);
  player.setBotSettings(botSettings);
  player.setP2BotSettings(p2BotSettings);
  player.setP2BotEnabled(false);
  ui.setCoopName(net.getUsername());
  syncLayoutClasses();
  syncBotMenuUI();
  syncP2BotMenuUI();
  ui.renderOptions();
  ui.refreshHUD();
  ui.refreshP2HUD(player.p2);
}

async function clearLocallyCachedFiles() {
  const targets = new Set(CACHED_ASSET_PATHS);
  document.querySelectorAll('script[src], link[rel="stylesheet"][href]').forEach((el) => {
    const attr = el.getAttribute('src') || el.getAttribute('href');
    if (attr && !attr.startsWith('http://') && !attr.startsWith('https://')) {
      targets.add(attr);
    }
  });

  if ('caches' in window) {
    try {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames.map(async (name) => {
          const cache = await caches.open(name);
          const keys = await cache.keys();
          await Promise.all(keys.map((req) => cache.delete(req)));
          return caches.delete(name);
        })
      );
    } catch {
      // Ignore Cache API errors
    }
  }

  if ('serviceWorker' in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    } catch {
      // Ignore Service Worker errors
    }
  }

  await Promise.allSettled(
    Array.from(targets).map((url) => fetch(url, { cache: 'reload' }).catch(() => {}))
  );
}

ui.onResetAllSettings = () => {
  resetAllSettingsToDefault(false);
};

ui.onDeleteSavesAndSettings = () => {
  WorldState.clearAllSaves();
  resetAllSettingsToDefault(true);
  ui.renderSaveSlots();
  ui.toast('All save games and locally stored settings deleted!', 'warn');
};

ui.onDeleteFilesAndSettings = async () => {
  resetAllSettingsToDefault(true);
  await clearLocallyCachedFiles();
  ui.toast('Locally cached files and settings removed! Reloading...', 'warn');
  setTimeout(() => window.location.reload(), 400);
};

ui.onDeleteSavesAndFiles = async () => {
  WorldState.clearAllSaves();
  resetAllSettingsToDefault(true);
  await clearLocallyCachedFiles();
  ui.renderSaveSlots();
  ui.toast('All saves and locally stored files removed! Reloading...', 'warn');
  setTimeout(() => window.location.reload(), 400);
};

ui.onMobileUse = () => {
  audio.unlock();
  if (gameStarted && !ui.isAnyModalOpen()) {
    player.performPrimaryAction(false);
  }
};

ui.onMobileAct = () => {
  audio.unlock();
  if (gameStarted && !ui.isAnyModalOpen()) {
    player.performContextAction();
  }
};

ui.onMobileRunToggle = () => {
  const next = !gameOptions.runToggle;
  gameOptions = { ...gameOptions, runToggle: next };
  ui.options = { ...gameOptions };
  localStorage.setItem(OPTIONS_KEY, JSON.stringify(gameOptions));
  player.setOptions(gameOptions);
  ui.refreshHUD();
  return next;
};

ui.onQuickSlotClick = (slotIdx) => {
  audio.unlock();
  systems.selectedQuickIdx = slotIdx;
  ui.refreshQuickbar();
  ui.refreshHUD();
  if (!gameStarted || ui.isAnyModalOpen()) return;

  player.triggerWorldButtonClick(camera);
};

const mb1Btn = document.getElementById('btn-mob-mb1');

['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend'].forEach((evt) => {
  mb1Btn.addEventListener(evt, (e) => {
    e.stopPropagation();
  });
});

mb1Btn.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  audio.unlock();
  if (!gameStarted || ui.isAnyModalOpen()) return;

  player.triggerWorldButtonClick(camera);
});

let wakeLock = null;
let wakeLockPending = false;
let fallbackVideo = null;
let fallbackInterval = null;

function startVideoWakeFallback() {
  if (fallbackVideo) {
    fallbackVideo.play().catch(() => {});
    return;
  }
  const c = document.createElement('canvas');
  c.width = 2;
  c.height = 2;
  const ctx = c.getContext('2d');
  let flip = false;
  fallbackInterval = setInterval(() => {
    flip = !flip;
    ctx.fillStyle = flip ? '#000000' : '#010101';
    ctx.fillRect(0, 0, 2, 2);
  }, 1000);

  if (typeof c.captureStream !== 'function') return;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('muted', '');
  video.srcObject = c.captureStream(1);
  video.style.cssText =
    'position:fixed;width:2px;height:2px;opacity:0.01;pointer-events:none;bottom:0;left:0;z-index:-1;';
  document.body.appendChild(video);
  fallbackVideo = video;
  video.play().catch((err) => {
    console.warn('Video wake fallback failed:', err);
  });
}

function stopVideoWakeFallback() {
  if (fallbackInterval) {
    clearInterval(fallbackInterval);
    fallbackInterval = null;
  }
  if (fallbackVideo) {
    fallbackVideo.pause();
    const stream = fallbackVideo.srcObject;
    if (stream && typeof stream.getTracks === 'function') {
      stream.getTracks().forEach((t) => t.stop());
    }
    fallbackVideo.srcObject = null;
    fallbackVideo.remove();
    fallbackVideo = null;
  }
}

async function requestWakeLock() {
  if (wakeLock || wakeLockPending || document.visibilityState !== 'visible') return;

  if (!('wakeLock' in navigator)) {
    ui.toast('WakeLock unavailable (needs HTTPS). Using fallback.', 'warn');
    startVideoWakeFallback();
    return;
  }

  wakeLockPending = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    wakeLock = lock;
    stopVideoWakeFallback();
    lock.addEventListener('release', () => {
      if (wakeLock === lock) wakeLock = null;
    });
  } catch (err) {
    wakeLock = null;
    ui.toast(`WakeLock blocked: ${err.name || err.message}`, 'warn');
    console.warn('WakeLock failed:', err);
    startVideoWakeFallback();
  } finally {
    wakeLockPending = false;
  }
}

async function releaseWakeLock() {
  stopVideoWakeFallback();
  if (!wakeLock) return;
  const lock = wakeLock;
  wakeLock = null;
  try {
    await lock.release();
  } catch {
    // Already released
  }
}

// Also trigger inside the user click gesture on the fullscreen button
document.getElementById('btn-fullscreen')?.addEventListener('click', () => {
  if (!document.fullscreenElement) requestWakeLock();
});

document.addEventListener('fullscreenchange', () => {
  const isFs = !!document.fullscreenElement;
  document.body.classList.toggle('is-fullscreen', isFs);
  if (isFs) requestWakeLock();
  else releaseWakeLock();
});

// 3. PeerJS Online Co-op Bindings
player.onLocalWorldEvent = (event) => {
  if (net.connected) {
    net.sendWorldEvent(event);
  }
};

ui.onCoopSaveName = (name) => {
  const updated = net.setUsername(name);
  ui.setCoopName(updated);
  ui.setCoopStatus(`Farmer name set to "${updated}".`);
};

ui.onCoopCreate = () => {
  audio.unlock();
  ui.setCoopStatus('Starting PeerJS room...');
  net.createRoom();
};

ui.onCoopJoin = (code) => {
  audio.unlock();
  if (!code) {
    ui.setCoopStatus('Please enter a room code or Peer ID.');
    return;
  }
  ui.setCoopStatus(`Connecting to room ${code}...`);
  net.joinRoom(code);
};

ui.onCoopDisconnect = () => {
  net.disconnect();
  player.setOnlineMode(false);
  ui.setCoopConnectedState(false);
  ui.hideCoopInviteQR();
  ui.setCoopStatus('Disconnected from room.');
  syncLayoutClasses();
  updateStatsPingDisplay();
  ui.toast('Disconnected from online co-op session.');
};

ui.onCoopSendChat = (message) => {
  if (net.connected || net.room) {
    const msgId = net.sendChat(message);
    if (msgId) {
      ui.appendCoopChat({
        id: msgId,
        fromSelf: true,
        senderName: `${net.getUsername()} (You)`,
        message,
        timestamp: Date.now(),
        status: net.connected ? 'delivered' : 'queued',
      });
    }
  } else {
    ui.appendCoopChat({
      fromSelf: true,
      senderName: net.getUsername(),
      message,
      timestamp: Date.now(),
      status: '',
    });
  }
};

net.on('peer_status', (msg) => {
  ui.setPeerInfo(msg.peerId, net.rtt, net.serverRtt);
});

net.on('ping', (msg) => {
  ui.setPeerInfo(net.peer?.id || '--', msg.rtt, net.serverRtt);
  updateStatsPingDisplay();
});

net.on('server_ping', (msg) => {
  ui.setPeerInfo(net.peer?.id || '--', net.rtt, msg.rtt);
  updateStatsPingDisplay();
});

net.on('room_created', (msg) => {
  player.setOnlineMode(true);
  ui.setCoopConnectedState(true);
  ui.setPeerInfo(msg.peerId, net.rtt, net.serverRtt);
  ui.setCoopStatus(`Room ${msg.room} ready. Share link or QR with your partner!`);

  const shareUrl = `${window.location.origin}${window.location.pathname}?join=${encodeURIComponent(msg.room)}`;
  ui.showCoopInviteQR(msg.room, shareUrl);
  syncLayoutClasses();
  ui.toast(`Co-op Room ${msg.room} created!`, 'good');
});

net.on('room_joined', (msg) => {
  player.setOnlineMode(true);
  ui.setCoopConnectedState(true);
  ui.hideCoopInviteQR();
  ui.setCoopStatus(`Connected to ${msg.hostName || 'Host'} in room ${msg.room}.`);

  if (!net.isHost) {
    net.requestWorldSnapshot();
  }
  syncLayoutClasses();
  ui.toast(`Joined co-op session with ${net.opponentName}!`, 'good');
});

net.on('opponent_joined', (msg) => {
  ui.setCoopStatus(`${msg.opponentName} joined! Synchronizing world...`);
  if (net.isHost) {
    const snapshot = worldState.exportWorldSnapshot({
      day: systems.day,
      seasonIdx: systems.seasonIdx,
      minutesOfDay: systems.minutesOfDay,
      totalDaysPassed: systems.totalDaysPassed,
    });
    net.sendWorldSnapshot(snapshot);
  }
  ui.toast(`${msg.opponentName} joined your homestead!`, 'good');
});

net.on('opponent_reconnected', () => {
  ui.setCoopStatus(`${net.opponentName} reconnected.`);
  if (net.isHost) {
    const snapshot = worldState.exportWorldSnapshot({
      day: systems.day,
      seasonIdx: systems.seasonIdx,
      minutesOfDay: systems.minutesOfDay,
      totalDaysPassed: systems.totalDaysPassed,
    });
    net.sendWorldSnapshot(snapshot);
  }
  ui.toast(`${net.opponentName} reconnected.`, 'good');
});

net.on('opponent_left', () => {
  ui.setCoopStatus('Partner disconnected.');
  player.remoteP2.active = false;
  sceneWorld.updatePlayer2Visual(false);
  ui.toast(`${net.opponentName || 'Partner'} left the co-op session.`, 'warn');
});

net.on('request_snapshot', () => {
  if (net.isHost) {
    const snapshot = worldState.exportWorldSnapshot({
      day: systems.day,
      seasonIdx: systems.seasonIdx,
      minutesOfDay: systems.minutesOfDay,
      totalDaysPassed: systems.totalDaysPassed,
    });
    net.sendWorldSnapshot(snapshot);
  }
});

net.on('world_snapshot', (msg) => {
  const prevSize = worldState.size;
  const meta = worldState.importWorldSnapshot(msg.snapshot);
  if (meta) {
    systems.day = meta.day ?? systems.day;
    systems.seasonIdx = meta.seasonIdx ?? systems.seasonIdx;
    systems.minutesOfDay = meta.minutesOfDay ?? systems.minutesOfDay;
    systems.totalDaysPassed = meta.totalDaysPassed ?? systems.totalDaysPassed;
  }
  if (worldState.size !== prevSize) {
    player.resetToSpawn();
    camTarget.set(player.wx, 0, player.wz);
    camTarget2.set(player.p2.wx, 0, player.p2.wz);
  }
  sceneWorld.rebuildAllObjects(systems.getCurrentSeason().id, player.wx, player.wz);
  ui.refreshAll();
  ui.toast('World synchronized with host!', 'good');
});

net.on('world_event', (msg) => {
  if (!msg.event) return;
  if (msg.event.kind === 'tile_update') {
    const tile = worldState.applyTileSnapshot(msg.event.tile);
    if (tile) {
      sceneWorld.syncTileObject(tile);
    }
  } else if (msg.event.kind === 'tiles_batch' && Array.isArray(msg.event.tiles)) {
    for (const packet of msg.event.tiles) {
      const tile = worldState.applyTileSnapshot(packet);
      if (tile) {
        sceneWorld.syncTileObject(tile);
      }
    }
  } else if (msg.event.kind === 'drops_sync') {
    worldState.droppedItems = Array.isArray(msg.event.droppedItems) ? msg.event.droppedItems : [];
    sceneWorld.syncDrops();
  }
});

net.on('sleep_advance', (msg) => {
  systems.day = msg.day ?? systems.day;
  systems.seasonIdx = msg.seasonIdx ?? systems.seasonIdx;
  systems.minutesOfDay = msg.minutesOfDay ?? systems.minutesOfDay;
  if (typeof msg.isRaining === 'boolean') systems.isRaining = msg.isRaining;
  systems.energy = systems.maxEnergy;
  systems.hp = systems.maxHp;
  sceneWorld.rebuildAllObjects(systems.getCurrentSeason().id, player.wx, player.wz);
  audio.play('sleep');
  ui.refreshAll();
  ui.toast(`Homestead rested! Advanced to ${systems.getCurrentSeason().name} Day ${systems.day}.`, 'good');
});

net.on('chat', (msg) => {
  ui.appendCoopChat({
    id: msg.id,
    fromSelf: false,
    senderName: msg.senderName || net.opponentName || 'Partner',
    message: msg.message,
    timestamp: msg.timestamp || Date.now(),
  });
});

net.on('message_ack', (msg) => {
  ui.markCoopChatDelivered(msg.id);
});

net.on('player_state', (msg) => {
  player.applyRemotePlayerState(msg);
});

net.on('error', (msg) => {
  ui.setCoopStatus(msg.message || 'PeerJS network error.');
  ui.toast(msg.message || 'Multiplayer error.', 'warn');
});

// 4. Collapsible Top-Left Bot Menu (Player 1)
const botMenuEl = document.getElementById('bot-menu');
const botTabBtn = document.getElementById('btn-bot-tab');
const botPanel = document.getElementById('bot-panel');
const botTabArrow = document.getElementById('bot-tab-arrow');
const botStatusPill = document.getElementById('bot-status-pill');
const botToggleBtn = document.getElementById('btn-bot-toggle');
const botHomeBtn = document.getElementById('btn-bot-home');
const botRecenterBtn = document.getElementById('btn-bot-recenter');
const botGridSelect = document.getElementById('bot-grid-size');
const botPlantGridSelect = document.getElementById('bot-plant-grid-size');
const botWaterGridSelect = document.getElementById('bot-water-grid-size');
const botPlantCropSelect = document.getElementById('bot-plant-crop');
const botStatusText = document.getElementById('bot-status-text');
const botSettingChecks = document.querySelectorAll('[data-bot-setting]');

['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend'].forEach((evt) => {
  botMenuEl.addEventListener(evt, (e) => e.stopPropagation());
});

function syncBotMenuUI() {
  const active = !!gameOptions.botMode;
  botStatusPill.textContent = active ? 'ON' : 'OFF';
  botStatusPill.classList.toggle('on', active);
  botToggleBtn.textContent = active ? '⏹ Stop Bot' : '▶ Start Bot';
  botToggleBtn.classList.toggle('danger', active);
  botToggleBtn.classList.toggle('primary', !active);
  botStatusText.textContent = `Status: ${player.botStatus}`;
  botGridSelect.value = String(botSettings.gridSize);
  botPlantGridSelect.value = String(botSettings.plantGridSize ?? 3);
  botWaterGridSelect.value = String(botSettings.waterGridSize ?? 3);
  if (botPlantCropSelect) botPlantCropSelect.value = botSettings.plantCrop || 'auto';
  botSettingChecks.forEach((cb) => {
    cb.checked = !!botSettings[cb.dataset.botSetting];
  });
}

function saveBotSettings() {
  localStorage.setItem(BOT_SETTINGS_KEY, JSON.stringify(botSettings));
  player.setBotSettings(botSettings);
  syncBotMenuUI();
}

function setBotModeEnabled(enabled) {
  gameOptions.botMode = enabled;
  ui.options.botMode = enabled;
  localStorage.setItem(OPTIONS_KEY, JSON.stringify(gameOptions));
  player.setOptions(gameOptions);
  syncBotMenuUI();
}

botTabBtn.addEventListener('click', () => {
  const opening = botPanel.classList.contains('hidden');
  botPanel.classList.toggle('hidden', !opening);
  botTabBtn.setAttribute('aria-expanded', String(opening));
  botTabArrow.textContent = opening ? '▴' : '▾';
  if (opening) {
    ui.bringFloatingPanelToTop(document.querySelector('.hud-top-left-stack'));
  }
});

botToggleBtn.addEventListener('click', () => {
  audio.unlock();
  setBotModeEnabled(!gameOptions.botMode);
});

botHomeBtn?.addEventListener('click', () => {
  audio.unlock();
  player.goHomeP1();
  syncBotMenuUI();
});

botRecenterBtn.addEventListener('click', () => {
  audio.unlock();
  player.recenterBotOrigin(true);
  syncBotMenuUI();
});

botSettingChecks.forEach((cb) => {
  cb.addEventListener('change', (e) => {
    botSettings[cb.dataset.botSetting] = e.target.checked;
    saveBotSettings();
  });
});

botGridSelect.addEventListener('change', (e) => {
  botSettings.gridSize = parseInt(e.target.value, 10) || 0;
  saveBotSettings();
});

botPlantGridSelect.addEventListener('change', (e) => {
  botSettings.plantGridSize = parseInt(e.target.value, 10) || 3;
  saveBotSettings();
});

botWaterGridSelect.addEventListener('change', (e) => {
  botSettings.waterGridSize = parseInt(e.target.value, 10) || 3;
  saveBotSettings();
});

botPlantCropSelect?.addEventListener('change', (e) => {
  botSettings.plantCrop = e.target.value || 'auto';
  saveBotSettings();
});

syncBotMenuUI();

// 4b. Collapsible Top-Right Bot Menu (Player 2 — Splitscreen Co-op)
const p2BotMenuEl = document.getElementById('p2-bot-menu');
const p2BotTabBtn = document.getElementById('btn-p2-bot-tab');
const p2BotPanel = document.getElementById('p2-bot-panel');
const p2BotTabArrow = document.getElementById('p2-bot-tab-arrow');
const p2BotStatusPill = document.getElementById('p2-bot-status-pill');
const p2BotToggleBtn = document.getElementById('btn-p2-bot-toggle');
const p2BotHomeBtn = document.getElementById('btn-p2-bot-home');
const p2BotRecenterBtn = document.getElementById('btn-p2-bot-recenter');
const p2BotGridSelect = document.getElementById('p2-bot-grid-size');
const p2BotPlantGridSelect = document.getElementById('p2-bot-plant-grid-size');
const p2BotWaterGridSelect = document.getElementById('p2-bot-water-grid-size');
const p2BotPlantCropSelect = document.getElementById('p2-bot-plant-crop');
const p2BotStatusText = document.getElementById('p2-bot-status-text');
const p2BotSettingChecks = document.querySelectorAll('[data-p2-bot-setting]');

if (p2BotMenuEl) {
  ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend'].forEach((evt) => {
    p2BotMenuEl.addEventListener(evt, (e) => e.stopPropagation());
  });
}

function syncP2BotMenuUI() {
  if (!p2BotMenuEl) return;
  const active = Boolean(player.p2Options?.botMode);
  p2BotStatusPill.textContent = active ? 'ON' : 'OFF';
  p2BotStatusPill.classList.toggle('on', active);
  p2BotToggleBtn.textContent = active ? '⏹ Stop Bot' : '▶ Start Bot';
  p2BotToggleBtn.classList.toggle('danger', active);
  p2BotToggleBtn.classList.toggle('primary', !active);
  p2BotStatusText.textContent = `Status: ${player.p2BotStatus}`;
  p2BotGridSelect.value = String(p2BotSettings.gridSize);
  p2BotPlantGridSelect.value = String(p2BotSettings.plantGridSize ?? 3);
  p2BotWaterGridSelect.value = String(p2BotSettings.waterGridSize ?? 3);
  if (p2BotPlantCropSelect) p2BotPlantCropSelect.value = p2BotSettings.plantCrop || 'auto';
  p2BotSettingChecks.forEach((cb) => {
    cb.checked = !!p2BotSettings[cb.dataset.p2BotSetting];
  });
}

function saveP2BotSettings() {
  localStorage.setItem(P2_BOT_SETTINGS_KEY, JSON.stringify(p2BotSettings));
  player.setP2BotSettings(p2BotSettings);
  syncP2BotMenuUI();
}

function setP2BotModeEnabled(enabled) {
  player.setP2BotEnabled(enabled);
  syncP2BotMenuUI();
}

p2BotTabBtn?.addEventListener('click', () => {
  const opening = p2BotPanel.classList.contains('hidden');
  p2BotPanel.classList.toggle('hidden', !opening);
  p2BotTabBtn.setAttribute('aria-expanded', String(opening));
  p2BotTabArrow.textContent = opening ? '▴' : '▾';
  if (opening) {
    ui.bringFloatingPanelToTop(document.getElementById('p2-hud-stack'));
  }
});

p2BotToggleBtn?.addEventListener('click', () => {
  audio.unlock();
  setP2BotModeEnabled(!player.p2Options?.botMode);
});

p2BotHomeBtn?.addEventListener('click', () => {
  audio.unlock();
  player.goHomeP2();
  syncP2BotMenuUI();
});

p2BotRecenterBtn?.addEventListener('click', () => {
  audio.unlock();
  player.recenterP2BotOrigin(true);
  syncP2BotMenuUI();
});

p2BotSettingChecks.forEach((cb) => {
  cb.addEventListener('change', (e) => {
    p2BotSettings[cb.dataset.p2BotSetting] = e.target.checked;
    saveP2BotSettings();
  });
});

p2BotGridSelect?.addEventListener('change', (e) => {
  p2BotSettings.gridSize = parseInt(e.target.value, 10) || 0;
  saveP2BotSettings();
});

p2BotPlantGridSelect?.addEventListener('change', (e) => {
  p2BotSettings.plantGridSize = parseInt(e.target.value, 10) || 3;
  saveP2BotSettings();
});

p2BotWaterGridSelect?.addEventListener('change', (e) => {
  p2BotSettings.waterGridSize = parseInt(e.target.value, 10) || 3;
  saveP2BotSettings();
});

p2BotPlantCropSelect?.addEventListener('change', (e) => {
  p2BotSettings.plantCrop = e.target.value || 'auto';
  saveP2BotSettings();
});

syncP2BotMenuUI();

let gameStarted = false;
const camTarget = new THREE.Vector3(player.wx, 0, player.wz);
const camTarget2 = new THREE.Vector3(player.p2.wx, 0, player.p2.wz);

// 5. Sleep, Season Transition & Save Hooks
function handleSleep(fainted = false) {
  const res = systems.sleepAndAdvanceDay(fainted);
  player.p2.energy = fainted ? Math.floor(player.p2.maxEnergy * 0.65) : player.p2.maxEnergy;
  player.p2.hp = fainted ? Math.floor(player.p2.maxHp * 0.8) : player.p2.maxHp;
  sceneWorld.rebuildAllObjects(res.season.id, player.wx, player.wz);
  audio.play('sleep');
  ui.refreshAll();
  ui.refreshP2HUD(player.p2);

  if (net.connected && net.isHost) {
    net.sendSleepAdvance({
      day: systems.day,
      seasonIdx: systems.seasonIdx,
      minutesOfDay: systems.minutesOfDay,
      isRaining: systems.isRaining,
    });
  }

  if (fainted) {
    ui.toast(`Passed out past midnight! Woke up on ${res.season.name} Day ${systems.day}.`, 'warn');
  } else if (res.seasonChanged) {
    ui.toast(`A new season has arrived: ${res.season.icon} ${res.season.name}!`, 'good');
  } else if (res.isRaining) {
    ui.toast(
      `🌧️ Rainy morning! ${res.rainWatered} tile(s) watered • ${res.planted} planted • ${res.grown} grew • ${res.mature} newly ripe.`,
      'good'
    );
  } else if (res.planted > 0) {
    ui.toast(
      `Good morning! ${res.planted} planted • ${res.watered} watered • ${res.grown} grew • ${res.mature} newly ripe (${res.totalMature} ready).`,
      'good'
    );
  } else {
    ui.toast(`Morning of ${res.season.name} Day ${systems.day}. Saving to Slot ${worldState.activeSlot + 1}...`);
  }

  res.savePromise?.then((savedOk) => {
    ui.refreshStatsPanel();
    if (!savedOk) {
      audio.play('error');
      ui.toast('Save failed: browser storage full. Clear an old slot in Main Menu or Options.', 'warn');
    } else if (!fainted && !res.seasonChanged && !res.isRaining && res.planted === 0) {
      ui.toast(`Saved to Slot ${worldState.activeSlot + 1}!`, 'good');
    }
  });
}

ui.onSleepConfirm = () => handleSleep(false);
ui.onManualSave = async () => {
  const savedOk = await worldState.saveToStorage(systems.exportState(), worldState.activeSlot);
  ui.refreshStatsPanel();
  if (savedOk) {
    audio.play('pickup');
    ui.toast(`Saved to Slot ${worldState.activeSlot + 1}!`, 'good');
  } else {
    audio.play('error');
    ui.toast('Save failed: browser storage full. Clear an old slot in Main Menu or Options.', 'warn');
  }
};

// 6. Title Screen Save Slots (5 Local Slots)
ui.onSelectNewSlot = (slotIdx, mapSizeOrScale = ui.selectedMapSize || BASE_WORLD_SIZE) => {
  audio.unlock();
  setBotModeEnabled(false);
  setP2BotModeEnabled(false);
  gameOptions = { ...gameOptions, transparentTreesBehindPlayer: true };
  ui.options = { ...gameOptions };
  localStorage.setItem(OPTIONS_KEY, JSON.stringify(gameOptions));
  sceneWorld.applyOptions(gameOptions);
  player.setOptions(gameOptions);
  const raw = Number(mapSizeOrScale || ui.selectedMapSize) || BASE_WORLD_SIZE;
  const size = Math.max(
    BASE_WORLD_SIZE,
    raw >= BASE_WORLD_SIZE ? Math.floor(raw) : Math.floor(BASE_WORLD_SIZE * raw)
  );
  const rawScale = size / BASE_WORLD_SIZE;
  const scaleStr = Number.isInteger(rawScale) ? `${rawScale}x` : `${rawScale.toFixed(1)}x`;
  worldState.activeSlot = slotIdx;
  worldState.generateNewWorld(undefined, size);
  systems.resetNewGame();
  if (isDevModeActive()) {
    systems.upgradeAllToolsToMax();
    systems.buyAllStoreItems(10);
  }
  player.resetToSpawn();
  sceneWorld.rebuildAllObjects(systems.getCurrentSeason().id, player.wx, player.wz);
  camTarget.set(player.wx, 0, player.wz);
  camTarget2.set(player.p2.wx, 0, player.p2.wz);
  fpsHistory.length = 0;
  gameStarted = true;
  syncLayoutClasses();
  ui.showHUD();
  ui.refreshP2HUD(player.p2);
  syncBotMenuUI();
  syncP2BotMenuUI();
  worldState.saveToStorage(systems.exportState(), slotIdx).then((savedOk) => {
    ui.refreshStatsPanel();
    if (!savedOk) {
      ui.toast(`Started ${scaleStr} (${size}×${size}), but storage is full — clear another slot to save.`, 'warn');
    } else {
      ui.toast(`Slot ${slotIdx + 1}: New ${scaleStr} Homestead (${size}×${size}) started!`, 'good');
    }
  });
};

let isLoadingSlot = false;
ui.onSelectLoadSlot = async (slotIdx) => {
  if (isLoadingSlot) return;
  isLoadingSlot = true;
  audio.unlock();
  try {
    const saved = await worldState.loadFromStorage(slotIdx);
    if (saved) {
      systems.importState(saved);
      if (isDevModeActive()) {
        systems.upgradeAllToolsToMax();
      }
      player.resetToSpawn();
      if (saved.playerPos) {
        player.importLocation(saved.playerPos);
      }
      sceneWorld.rebuildAllObjects(systems.getCurrentSeason().id, player.wx, player.wz);
      camTarget.set(player.wx, 0, player.wz);
      camTarget2.set(player.p2.wx, 0, player.p2.wz);
      fpsHistory.length = 0;
      gameStarted = true;
      syncLayoutClasses();
      ui.showHUD();
      ui.refreshP2HUD(player.p2);
      syncBotMenuUI();
      syncP2BotMenuUI();
      ui.toast(`Slot ${slotIdx + 1}: Loaded ${systems.getCurrentSeason().name} Day ${systems.day}.`, 'good');
    } else {
      ui.toast('Save data was unreadable. Starting a new homestead.', 'warn');
      ui.onSelectNewSlot(slotIdx, ui.selectedMapSize || BASE_WORLD_SIZE);
    }
  } finally {
    isLoadingSlot = false;
  }
};

ui.renderSaveSlots();

// 7. Auto-Join Co-op from URL parameter (?join=CODE or ?room=CODE)
const urlParams = new URLSearchParams(window.location.search);
const autoJoinCode = urlParams.get('join') || urlParams.get('room');
if (autoJoinCode) {
  ui.onSelectLoadSlot(0).then(() => {
    ui.openCoopModal();
    ui.setCoopStatus(`Auto-connecting to room ${autoJoinCode}...`);
    net.joinRoom(autoJoinCode);
  });
} else {
  WorldState.compactExistingSlots(() => gameStarted).then((changed) => {
    if (changed && !gameStarted) {
      ui.renderSaveSlots();
    }
  });
}

// 8. Input Listeners (Keyboard, Mouse & Touch)
window.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    if (e.code === 'Escape') {
      e.target.blur();
    }
    return;
  }

  audio.unlock();
  if (e.code === 'KeyF') {
    ui.toggleFullscreen();
    return;
  }
  if (!gameStarted) return;

  if (e.code === 'Escape') {
    if (ui.isAnyModalOpen()) {
      ui.closeAllModals();
    } else {
      ui.openPauseModal();
    }
    return;
  }
  if (e.code === 'KeyI' || e.code === 'Tab') {
    e.preventDefault();
    ui.toggleInventory();
    return;
  }
  if (e.code === 'KeyB') {
    ui.toggleShop();
    return;
  }
  if (e.code === 'KeyO') {
    ui.toggleOptions();
    return;
  }
  if (e.code === 'KeyC' && !ui.isAnyModalOpen()) {
    ui.toggleSilkroadChat();
    return;
  }
  if (e.code === 'KeyG') {
    setBotModeEnabled(!gameOptions.botMode);
    return;
  }
  if (e.code === 'KeyM') {
    const muted = audio.toggleMute();
    gameOptions.soundMuted = muted;
    ui.options.soundMuted = muted;
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(gameOptions));
    syncAudioUI();
    return;
  }

  if (ui.isAnyModalOpen()) return;

  // Quickbar 1-9, 0
  if (e.code.startsWith('Digit')) {
    const num = parseInt(e.code.replace('Digit', ''), 10);
    if (num >= 0 && num <= 9) {
      const slotIdx = num === 0 ? 9 : num - 1;
      ui.onQuickSlotClick(slotIdx);
      return;
    }
  }

  if (e.code === 'Space') {
    e.preventDefault();
    player.performPrimaryAction(false);
    return;
  }

  if (e.code === 'KeyE') {
    player.performContextAction();
    return;
  }

  player.keys.add(e.code);
});

window.addEventListener('keyup', (e) => {
  player.keys.delete(e.code);
});

renderer.domElement.addEventListener('pointermove', (e) => {
  const rect = renderer.domElement.getBoundingClientRect();
  player.mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  player.mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  if (player.gamepadCursorActive) {
    player.gamepadCursorActive = false;
    player.gamepadCursorEl?.classList.add('hidden');
  }
});

let pointerDownPos = null;
renderer.domElement.addEventListener('pointerdown', (e) => {
  audio.unlock();
  if (!gameStarted || ui.isAnyModalOpen()) return;
  if (e.button === 2) {
    player.performContextAction();
    return;
  }
  pointerDownPos = { x: e.clientX, y: e.clientY };
});

renderer.domElement.addEventListener('pointerup', (e) => {
  if (!pointerDownPos || !gameStarted || ui.isAnyModalOpen()) return;
  if (e.button === 2) return;
  const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  pointerDownPos = null;
  if (moved <= 14) {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    player.handleTapOrClick(ndcX, ndcY, camera);
  }
});

renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('wheel', (e) => {
  if (!gameStarted || ui.isAnyModalOpen()) return;
  const dir = e.deltaY > 0 ? 1 : -1;
  systems.selectedQuickIdx = (systems.selectedQuickIdx + dir + 10) % 10;
  ui.refreshQuickbar();
  ui.refreshHUD();
});

// 9. Simulation Step, Background Ticker & Main Animation Loop
const timer = new THREE.Timer();
timer.connect(document);

let hudTick = 0;
let fpsFrames = 0;
let fpsTimer = 0;
const fpsHistory = [];
let netSyncTimer = 0;
let rainWaterTimer = 0;

let bgWorker = null;
let bgInterval = null;
let lastBgTick = performance.now();
let bgElapsed = 0;

function stepSimulation(dt, elapsed, updateWorldVisuals = false) {
  const modalsOpen = !gameStarted || ui.isAnyModalOpen();
  if (!gameStarted) return;

  player.update(dt, elapsed, camera, modalsOpen);

  // Fast unreliable P2P position/animation broadcast (~14 Hz)
  if (net.connected) {
    netSyncTimer += dt;
    if (netSyncTimer >= 0.07) {
      netSyncTimer = 0;
      net.sendPlayerState({
        wx: player.wx,
        wz: player.wz,
        dir: player.dir,
        animName: player.animName,
        inInterior: player.inInterior,
      });
    }
  }

  if (!modalsOpen) {
    systems.playtimeSeconds += dt;
    systems.updateTime(dt, () => handleSleep(true));

    const season = systems.getCurrentSeason();
    systems.updateWeather(dt, season, (raining) => {
      if (raining) {
        const watered = worldState.waterAllFarmTiles((tile) => {
          sceneWorld.paintTile(tile);
          if (net.connected) {
            net.sendWorldEvent({
              kind: 'tile_update',
              tile: worldState.exportTile(tile),
            });
          }
        });
        ui.toast(`🌧️ It started raining! ${watered > 0 ? `${watered} field(s) watered.` : 'Your fields will be watered.'}`, 'good');
      } else {
        ui.toast('☀️ The rain has cleared.');
      }
      ui.refreshHUD();
    });

    sceneWorld.setRaining(systems.isRaining && season.id !== 'winter');
    if (systems.isRaining && season.id !== 'winter') {
      rainWaterTimer += dt;
      if (rainWaterTimer >= 1.5) {
        rainWaterTimer = 0;
        worldState.waterAllFarmTiles((tile) => {
          sceneWorld.paintTile(tile);
          if (net.connected) {
            net.sendWorldEvent({
              kind: 'tile_update',
              tile: worldState.exportTile(tile),
            });
          }
        });
      }
    }

    worldState.updateWateredSeeds(dt, season.id, (tile) => {
      sceneWorld.syncTileObject(tile);
      sceneWorld.spawnParticles(tile.gx, tile.gz, 0x6ed15c, 4, 1.2, 0.2);
      if (net.connected) {
        net.sendWorldEvent({
          kind: 'tile_update',
          tile: worldState.exportTile(tile),
        });
      }
    });
    audio.updateAmbience(dt, systems.minutesOfDay / 60, season.id);
  }

  if (updateWorldVisuals) {
    sceneWorld.update(dt, elapsed, player.wx, player.wz);
  }

  hudTick += dt;
  if (hudTick >= 0.25) {
    hudTick = 0;
    ui.refreshHUD();
    ui.refreshP2HUD(player.p2);
    syncBotMenuUI();
    syncP2BotMenuUI();
  }
}

function runBackgroundStep() {
  if (!document.hidden || !gameStarted || !gameOptions.runInBackground) return;
  const now = performance.now();
  let rem = Math.min(1.0, Math.max(0, (now - lastBgTick) / 1000));
  lastBgTick = now;
  while (rem > 0.001) {
    const step = Math.min(0.05, rem);
    bgElapsed += step;
    stepSimulation(step, bgElapsed, true);
    rem -= step;
  }
}

function startBackgroundTicker() {
  if (bgWorker || bgInterval) return;
  lastBgTick = performance.now();
  bgElapsed = timer.getElapsed();
  try {
    const blob = new Blob(['setInterval(() => postMessage(0), 50);'], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    bgWorker = new Worker(url);
    URL.revokeObjectURL(url);
    bgWorker.onmessage = runBackgroundStep;
  } catch {
    bgInterval = setInterval(runBackgroundStep, 50);
  }
}

function stopBackgroundTicker() {
  if (bgWorker) {
    bgWorker.terminate();
    bgWorker = null;
  }
  if (bgInterval) {
    clearInterval(bgInterval);
    bgInterval = null;
  }
}

window.addEventListener('blur', () => {
  player.keys.clear();
  audio.setFocusMuted(true);
  if (gameStarted && !gameOptions.runInBackground && !ui.isAnyModalOpen()) {
    ui.openPauseModal();
  }
});

window.addEventListener('focus', () => {
  if (!document.hidden) {
    audio.setFocusMuted(false);
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    player.keys.clear();
    audio.setFocusMuted(true);
    if (gameStarted) {
      if (gameOptions.runInBackground) {
        startBackgroundTicker();
      } else if (!ui.isAnyModalOpen()) {
        ui.openPauseModal();
      }
    }
  } else {
    audio.setFocusMuted(!document.hasFocus());
    stopBackgroundTicker();
    if (document.fullscreenElement) {
      requestWakeLock();
    }
  }
});

renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(0.05, timer.getDelta());
  const elapsed = timer.getElapsed();

  fpsFrames++;
  fpsTimer += dt;
  if (fpsTimer >= 0.5) {
    const currentFps = Math.round(fpsFrames / fpsTimer);
    if (gameStarted) {
      fpsHistory.push(currentFps);
      if (fpsHistory.length > 10) {
        fpsHistory.shift();
      }
    }
    const avgFps = fpsHistory.length > 0
      ? Math.round(fpsHistory.reduce((sum, v) => sum + v, 0) / fpsHistory.length)
      : currentFps;
    ui.updateFps(currentFps, avgFps);
    fpsFrames = 0;
    fpsTimer = 0;
  }

  if (gameStarted) {
    stepSimulation(dt, elapsed, false);
  }

  const w = window.innerWidth;
  const h = window.innerHeight;

  // Local splitscreen active only when not connected to remote peer
  const localSplitscreenActive = gameStarted && !net.connected && gameOptions.coopMode && !player.inInterior;
  const playersDist = localSplitscreenActive
    ? Math.hypot(player.wx - player.p2.wx, player.wz - player.p2.wz)
    : 0;
  const useSplit = localSplitscreenActive && playersDist > 8.5;

  if (useSplit) {
    splitDivider.classList.remove('hidden');
    const halfW = Math.floor(w / 2);
    const halfAspect = halfW / h;

    camera.left = -VIEW_SIZE * halfAspect;
    camera.right = VIEW_SIZE * halfAspect;
    camera.updateProjectionMatrix();

    camera2.left = -VIEW_SIZE * halfAspect;
    camera2.right = VIEW_SIZE * halfAspect;
    camera2.updateProjectionMatrix();

    camTarget.x = THREE.MathUtils.lerp(camTarget.x, player.wx, 1 - Math.exp(-8 * dt));
    camTarget.z = THREE.MathUtils.lerp(camTarget.z, player.wz, 1 - Math.exp(-8 * dt));
    camera.position.copy(camTarget).add(CAM_OFFSET);
    camera.lookAt(camTarget);

    camTarget2.x = THREE.MathUtils.lerp(camTarget2.x, player.p2.wx, 1 - Math.exp(-8 * dt));
    camTarget2.z = THREE.MathUtils.lerp(camTarget2.z, player.p2.wz, 1 - Math.exp(-8 * dt));
    camera2.position.copy(camTarget2).add(CAM_OFFSET);
    camera2.lookAt(camTarget2);

    sceneWorld.updateLighting(systems.minutesOfDay, systems.getCurrentSeason().id);
    sceneWorld.update(dt, elapsed, player.wx, player.wz);

    renderer.setScissorTest(true);

    // Left viewport: Player 1
    renderer.setViewport(0, 0, halfW, h);
    renderer.setScissor(0, 0, halfW, h);
    renderer.render(scene, camera);

    // Right viewport: Player 2
    renderer.setViewport(halfW, 0, w - halfW, h);
    renderer.setScissor(halfW, 0, w - halfW, h);
    renderer.render(scene, camera2);

    renderer.setScissorTest(false);
  } else {
    splitDivider.classList.add('hidden');
    const fullAspect = w / h;
    camera.left = -VIEW_SIZE * fullAspect;
    camera.right = VIEW_SIZE * fullAspect;
    camera.updateProjectionMatrix();

    const targetX = localSplitscreenActive ? (player.wx + player.p2.wx) * 0.5 : player.wx;
    const targetZ = localSplitscreenActive ? (player.wz + player.p2.wz) * 0.5 : player.wz;
    camTarget.x = THREE.MathUtils.lerp(camTarget.x, targetX, 1 - Math.exp(-8 * dt));
    camTarget.z = THREE.MathUtils.lerp(camTarget.z, targetZ, 1 - Math.exp(-8 * dt));
    camera.position.copy(camTarget).add(CAM_OFFSET);
    camera.lookAt(camTarget);

    sceneWorld.updateLighting(systems.minutesOfDay, systems.getCurrentSeason().id);
    sceneWorld.update(dt, elapsed, player.wx, player.wz);

    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);
    renderer.render(scene, camera);
  }
});
