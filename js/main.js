import * as THREE from 'three';
import { AudioManager } from './AudioManager.js';
import { DEFAULT_BOT_SETTINGS, DEFAULT_OPTIONS } from './Config.js';
import { GameSystems } from './GameSystems.js';
import { PlayerController } from './PlayerController.js';
import { SceneWorld } from './SceneWorld.js';
import { TextureAtlas } from './TextureAtlas.js';
import { UIManager } from './UIManager.js';
import { WorldState } from './WorldState.js';

const OPTIONS_KEY = 'forest_furrows_options_v1';
const BOT_SETTINGS_KEY = 'forest_furrows_bot_settings_v1';

function loadOptions() {
  try {
    const raw = localStorage.getItem(OPTIONS_KEY);
    return raw ? { ...DEFAULT_OPTIONS, ...JSON.parse(raw) } : { ...DEFAULT_OPTIONS };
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

let gameOptions = loadOptions();
let botSettings = loadBotSettings();

const container = document.getElementById('game-container');

// 1. Three.js Renderer, Scene & Isometric Orthographic Cameras
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

function applyRendererQuality() {
  renderer.setPixelRatio(gameOptions.pixelScaleOpt ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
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

// 2. Core Game Modules
const audio = new AudioManager();
const atlas = new TextureAtlas();
const worldState = new WorldState();
worldState.generateNewWorld();

const systems = new GameSystems(worldState);
const sceneWorld = new SceneWorld(scene, worldState, atlas, gameOptions);
sceneWorld.init();

const ui = new UIManager(systems, atlas, audio, gameOptions);
const player = new PlayerController(worldState, sceneWorld, systems, audio, ui);

systems.options = gameOptions;
player.setOptions(gameOptions);
player.setBotSettings(botSettings);

ui.onOptionsChange = (newOpts) => {
  gameOptions = { ...newOpts };
  localStorage.setItem(OPTIONS_KEY, JSON.stringify(gameOptions));
  applyRendererQuality();
  sceneWorld.applyOptions(gameOptions);
  player.setOptions(gameOptions);
  syncBotMenuUI();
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
  player.mobileRun = !player.mobileRun;
  return player.mobileRun;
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

document.addEventListener('fullscreenchange', () => {
  document.body.classList.toggle('is-fullscreen', !!document.fullscreenElement);
});

// Collapsible Top-Left Bot Menu
const botMenuEl = document.getElementById('bot-menu');
const botTabBtn = document.getElementById('btn-bot-tab');
const botPanel = document.getElementById('bot-panel');
const botTabArrow = document.getElementById('bot-tab-arrow');
const botStatusPill = document.getElementById('bot-status-pill');
const botToggleBtn = document.getElementById('btn-bot-toggle');
const botRecenterBtn = document.getElementById('btn-bot-recenter');
const botGridSelect = document.getElementById('bot-grid-size');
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
});

botToggleBtn.addEventListener('click', () => {
  audio.unlock();
  setBotModeEnabled(!gameOptions.botMode);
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

syncBotMenuUI();

let gameStarted = false;
const camTarget = new THREE.Vector3(player.wx, 0, player.wz);
const camTarget2 = new THREE.Vector3(player.p2.wx, 0, player.p2.wz);

// 3. Sleep, Season Transition & Save Hooks
function handleSleep(fainted = false) {
  const res = systems.sleepAndAdvanceDay(fainted);
  sceneWorld.rebuildAllObjects(res.season.id);
  audio.play('sleep');
  ui.refreshAll();

  if (fainted) {
    ui.toast(`Passed out past midnight! Woke up on ${res.season.name} Day ${systems.day}.`, 'warn');
  } else if (res.seasonChanged) {
    ui.toast(`A new season has arrived: ${res.season.icon} ${res.season.name}!`, 'good');
  } else if (res.grown > 0) {
    ui.toast(`Good morning! ${res.grown} crop(s) grew overnight.`, 'good');
  } else {
    ui.toast(`Morning of ${res.season.name} Day ${systems.day}. Saved to Slot ${worldState.activeSlot + 1}.`, 'good');
  }
}

ui.onSleepConfirm = () => handleSleep(false);
ui.onManualSave = () => {
  worldState.saveToStorage(systems.exportState(), worldState.activeSlot);
  audio.play('pickup');
  ui.toast(`Saved to Slot ${worldState.activeSlot + 1}!`, 'good');
};

// 4. Title Screen Save Slots (5 Local Slots)
ui.onSelectNewSlot = (slotIdx) => {
  audio.unlock();
  worldState.activeSlot = slotIdx;
  worldState.generateNewWorld();
  systems.resetNewGame();
  player.resetToSpawn();
  sceneWorld.rebuildAllObjects(systems.getCurrentSeason().id);
  camTarget.set(player.wx, 0, player.wz);
  camTarget2.set(player.p2.wx, 0, player.p2.wz);
  gameStarted = true;
  ui.showHUD();
  syncBotMenuUI();
  worldState.saveToStorage(systems.exportState(), slotIdx);
  ui.toast(`Slot ${slotIdx + 1}: New Homestead started!`, 'good');
};

ui.onSelectLoadSlot = (slotIdx) => {
  audio.unlock();
  const saved = worldState.loadFromStorage(slotIdx);
  if (saved) {
    systems.importState(saved);
    player.resetToSpawn();
    sceneWorld.rebuildAllObjects(systems.getCurrentSeason().id);
    camTarget.set(player.wx, 0, player.wz);
    camTarget2.set(player.p2.wx, 0, player.p2.wz);
    gameStarted = true;
    ui.showHUD();
    syncBotMenuUI();
    ui.toast(`Slot ${slotIdx + 1}: Loaded ${systems.getCurrentSeason().name} Day ${systems.day}.`, 'good');
  } else {
    ui.toast('Save data was unreadable. Starting a new homestead.', 'warn');
    ui.onSelectNewSlot(slotIdx);
  }
};

ui.renderSaveSlots();

// 5. Input Listeners (Keyboard, Mouse & Touch)
window.addEventListener('keydown', (e) => {
  audio.unlock();
  if (e.code === 'KeyF') {
    ui.toggleFullscreen();
    return;
  }
  if (!gameStarted) return;

  if (e.code === 'Escape') {
    ui.closeAllModals();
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
  if (e.code === 'KeyG') {
    setBotModeEnabled(!gameOptions.botMode);
    return;
  }
  if (e.code === 'KeyM') {
    const muted = audio.toggleMute();
    document.getElementById('btn-audio').textContent = muted ? '🔇' : '🔊';
    return;
  }

  if (ui.isAnyModalOpen()) return;

  // Quickbar 1-9
  if (e.code.startsWith('Digit')) {
    const num = parseInt(e.code.replace('Digit', ''), 10);
    if (num >= 1 && num <= 9) {
      systems.selectedQuickIdx = num - 1;
      ui.refreshQuickbar();
      ui.refreshHUD();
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

window.addEventListener('blur', () => {
  player.keys.clear();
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
  systems.selectedQuickIdx = (systems.selectedQuickIdx + dir + 9) % 9;
  ui.refreshQuickbar();
  ui.refreshHUD();
});

// 6. Main Animation Loop (THREE.Timer)
const timer = new THREE.Timer();
timer.connect(document);

let hudTick = 0;
let fpsFrames = 0;
let fpsTimer = 0;

renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(0.05, timer.getDelta());
  const elapsed = timer.getElapsed();

  fpsFrames++;
  fpsTimer += dt;
  if (fpsTimer >= 0.5) {
    ui.updateFps(Math.round(fpsFrames / fpsTimer));
    fpsFrames = 0;
    fpsTimer = 0;
  }

  const modalsOpen = !gameStarted || ui.isAnyModalOpen();

  if (gameStarted) {
    player.update(dt, elapsed, camera, modalsOpen);

    if (!modalsOpen) {
      systems.playtimeSeconds += dt;
      systems.updateTime(dt, () => handleSleep(true));
      audio.updateAmbience(dt, systems.minutesOfDay / 60, systems.getCurrentSeason().id);
    }

    hudTick += dt;
    if (hudTick >= 0.25) {
      hudTick = 0;
      ui.refreshHUD();
      syncBotMenuUI();
    }
  }

  const w = window.innerWidth;
  const h = window.innerHeight;
  const coopActive = gameStarted && gameOptions.coopMode && !player.inInterior;
  const playersDist = coopActive
    ? Math.hypot(player.wx - player.p2.wx, player.wz - player.p2.wz)
    : 0;
  const useSplit = coopActive && playersDist > 8.5;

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

    const targetX = coopActive ? (player.wx + player.p2.wx) * 0.5 : player.wx;
    const targetZ = coopActive ? (player.wz + player.p2.wz) * 0.5 : player.wz;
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
