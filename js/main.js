import * as THREE from 'three';
import { AudioManager } from './AudioManager.js';
import { DEFAULT_OPTIONS } from './Config.js';
import { GameSystems } from './GameSystems.js';
import { PlayerController } from './PlayerController.js';
import { SceneWorld } from './SceneWorld.js';
import { TextureAtlas } from './TextureAtlas.js';
import { UIManager } from './UIManager.js';
import { WorldState } from './WorldState.js';

const OPTIONS_KEY = 'forest_furrows_options_v1';

function loadOptions() {
  try {
    const raw = localStorage.getItem(OPTIONS_KEY);
    return raw ? { ...DEFAULT_OPTIONS, ...JSON.parse(raw) } : { ...DEFAULT_OPTIONS };
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}

let gameOptions = loadOptions();

const container = document.getElementById('game-container');

// 1. Three.js Renderer, Scene & Isometric Orthographic Camera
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
const CAM_OFFSET = new THREE.Vector3(22, 23, 22);

function updateCameraProjection() {
  const a = window.innerWidth / window.innerHeight;
  camera.left = -VIEW_SIZE * a;
  camera.right = VIEW_SIZE * a;
  camera.top = VIEW_SIZE;
  camera.bottom = -VIEW_SIZE;
  camera.updateProjectionMatrix();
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

ui.onOptionsChange = (newOpts) => {
  gameOptions = { ...newOpts };
  localStorage.setItem(OPTIONS_KEY, JSON.stringify(gameOptions));
  applyRendererQuality();
  sceneWorld.applyOptions(gameOptions);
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

let gameStarted = false;
const camTarget = new THREE.Vector3(player.wx, 0, player.wz);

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
  gameStarted = true;
  ui.showHUD();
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
    gameStarted = true;
    ui.showHUD();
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
    }
  }

  // Smooth isometric camera follow
  camTarget.x = THREE.MathUtils.lerp(camTarget.x, player.wx, 1 - Math.exp(-8 * dt));
  camTarget.z = THREE.MathUtils.lerp(camTarget.z, player.wz, 1 - Math.exp(-8 * dt));
  camera.position.copy(camTarget).add(CAM_OFFSET);
  camera.lookAt(camTarget);

  // Update lighting, particles, pond ripples, trees & crops
  sceneWorld.updateLighting(systems.minutesOfDay, systems.getCurrentSeason().id);
  sceneWorld.update(dt, elapsed, player.wx, player.wz);

  renderer.render(scene, camera);
});
