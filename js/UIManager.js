import { copyToClipboard } from './Clipboard.js';
import {
  BACKPACK_PAGES,
  BASE_WORLD_SIZE,
  CROPS,
  DEFAULT_OPTIONS,
  ITEMS,
  MAP_SIZES,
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
import { drawQrCodeToCanvas } from './QrCode.js';
import { SAVE_SLOTS_COUNT, WorldState } from './WorldState.js';

export class UIManager {
  constructor(systems, atlas, audio, options = DEFAULT_OPTIONS) {
    this.systems = systems;
    this.atlas = atlas;
    this.audio = audio;
    this.options = { ...DEFAULT_OPTIONS, ...options };

    this.inspectedSlot = null;
    this.currentBagPage = 0;
    this.shopTab = 'buy';
    this.selectedMapScale = 1;
    this.onSleepConfirm = null;
    this.onManualSave = null;
    this.onOptionsChange = null;
    this.onDevModeToggle = null;
    this.onDevTeleport = null;
    this.onDevAction = null;
    this.onResetAllSettings = null;
    this.onDeleteSavesAndSettings = null;
    this.onDeleteFilesAndSettings = null;
    this.onDeleteSavesAndFiles = null;
    this.onMobileUse = null;
    this.onMobileAct = null;
    this.onMobileRunToggle = null;
    this.onQuickSlotClick = null;
    this.onSelectNewSlot = null;
    this.onSelectLoadSlot = null;
    this.onStatsToggle = null;

    // Co-op P2P callbacks
    this.onCoopCreate = null;
    this.onCoopJoin = null;
    this.onCoopDisconnect = null;
    this.onCoopSaveName = null;
    this.onCoopSendChat = null;

    this._confirmAction = null;
    this._lastPrompt = null;
    this._chatEntries = new Map(); // msgId -> status span element
    this._srChatStatuses = new Map(); // msgId -> status span element
    this._srChatBatches = {
      notice: [],
      loot: [],
      coop: [],
    };
    this.srChatOpen = true;
    this.srChatMode = 'normal'; // 'normal' | 'large' | 'off'
    this.srEnabledChannels = new Set(['notice', 'loot', 'coop']);
    this.srChatUnread = 0;
    this.onChatFocus = null;
    this.currentFps = 0;
    this.avgFps = 0;

    this._rateTracker = {
      lastSampleT: -Infinity,
      samples: [],
    };

    this._bindEvents();
  }

  _bindEvents() {
    document.getElementById('btn-inventory').addEventListener('click', () => this.toggleInventory());
    document.getElementById('btn-shop').addEventListener('click', () => this.toggleShop());
    document.getElementById('btn-coop')?.addEventListener('click', () => this.toggleCoopModal());
    document.getElementById('btn-stats')?.addEventListener('click', () => this.toggleStatsPanel());
    document.getElementById('btn-stats-close')?.addEventListener('click', () => this.toggleStatsPanel(false));
    document.getElementById('btn-expanded-stats')?.addEventListener('click', () => {
      this.openExpandedStatsModal();
    });
    document.getElementById('btn-options').addEventListener('click', () => this.toggleOptions());

    const statsPanelEl = document.getElementById('stats-panel');
    if (statsPanelEl) {
      ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend'].forEach((evt) => {
        statsPanelEl.addEventListener(evt, (e) => e.stopPropagation());
      });
    }

    document.getElementById('btn-dev-mode')?.addEventListener('click', () => {
      this.toggleDevModal();
    });

    document.getElementById('btn-dev-enable-all')?.addEventListener('click', () => {
      if (this.onDevModeToggle) this.onDevModeToggle(true);
      this.renderDevModal();
    });

    document.getElementById('btn-dev-disable-all')?.addEventListener('click', () => {
      if (this.onDevModeToggle) this.onDevModeToggle(false);
      this.renderDevModal();
    });

    document.querySelectorAll('[data-dev-opt]').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        this.options[cb.dataset.devOpt] = e.target.checked;
        if (this.onOptionsChange) this.onOptionsChange(this.options);
        this.renderDevModal();
      });
    });

    document.getElementById('btn-dev-gold')?.addEventListener('click', () => {
      if (this.onDevAction) this.onDevAction('gold');
    });
    document.getElementById('btn-dev-max-tools')?.addEventListener('click', () => {
      if (this.onDevAction) this.onDevAction('maxTools');
    });
    document.getElementById('btn-dev-refill')?.addEventListener('click', () => {
      if (this.onDevAction) this.onDevAction('refill');
    });
    document.getElementById('btn-dev-rain')?.addEventListener('click', () => {
      if (this.onDevAction) this.onDevAction('rain');
    });
    document.getElementById('btn-dev-tp-p2')?.addEventListener('click', () => {
      if (this.onDevAction) this.onDevAction('tpP2');
    });

    document.querySelectorAll('[data-dev-tp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = this.systems.world;
        const kind = btn.dataset.devTp;
        let gx = w.spawnPos.gx;
        let gz = w.spawnPos.gz;
        if (kind === 'cabin') {
          gx = w.cabinOrigin.gx;
          gz = w.cabinOrigin.gz + 2;
        } else if (kind === 'bin') {
          gx = w.binPos.gx;
          gz = w.binPos.gz + 1;
        } else if (kind === 'pond') {
          gx = Math.max(0, w.pondCenter.gx - 3);
          gz = w.pondCenter.gz;
        }
        if (this.onDevTeleport) this.onDevTeleport(gx, gz);
      });
    });

    const tpGridBtn = document.getElementById('btn-dev-tp-grid');
    const tpGxInput = document.getElementById('dev-tp-gx');
    const tpGzInput = document.getElementById('dev-tp-gz');
    const triggerGridTp = () => {
      const gx = parseInt(tpGxInput?.value, 10);
      const gz = parseInt(tpGzInput?.value, 10);
      if (!Number.isFinite(gx) || !Number.isFinite(gz)) {
        this.toast('Enter valid GX and GZ coordinates.', 'warn');
        return;
      }
      if (this.onDevTeleport) this.onDevTeleport(gx, gz);
    };
    tpGridBtn?.addEventListener('click', triggerGridTp);
    [tpGxInput, tpGzInput].forEach((inp) => {
      inp?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          triggerGridTp();
        }
      });
    });

    const fsBtn = document.getElementById('btn-fullscreen');
    fsBtn.addEventListener('click', () => this.toggleFullscreen());
    document.addEventListener('fullscreenchange', () => {
      fsBtn.textContent = document.fullscreenElement ? '🗗 Exit Fullscreen' : '⛶ Fullscreen';
    });

    document.getElementById('btn-mob-use').addEventListener('click', () => {
      if (this.onMobileUse) this.onMobileUse();
    });
    document.getElementById('btn-mob-act').addEventListener('click', () => {
      if (this.onMobileAct) this.onMobileAct();
    });
    document.getElementById('btn-mob-run').addEventListener('click', (e) => {
      if (this.onMobileRunToggle) {
        const active = this.onMobileRunToggle();
        e.currentTarget.classList.toggle('active', active);
      }
    });

    document.getElementById('btn-options-reset').addEventListener('click', () => {
      this.options = { ...DEFAULT_OPTIONS };
      if (this.onResetAllSettings) {
        this.onResetAllSettings();
      } else if (this.onOptionsChange) {
        this.onOptionsChange(this.options);
      }
      this.renderOptions();
      this.toast('All settings reset to default!', 'good');
    });

    document.getElementById('btn-options-delete-saves-settings')?.addEventListener('click', () => {
      this.openConfirm(
        'Are you sure you want to delete all save games and locally stored settings? Cached files will remain.',
        () => {
          if (this.onDeleteSavesAndSettings) this.onDeleteSavesAndSettings();
        },
        '⚠️ Delete Saves & Settings',
        '🗑️ Delete Saves & Settings'
      );
    });

    document.getElementById('btn-options-delete-files-settings')?.addEventListener('click', () => {
      this.openConfirm(
        'Are you sure you want to delete all locally cached files (index.html, styles/main.css, JS script files) and locally stored settings? Your save games will be kept.',
        () => {
          if (this.onDeleteFilesAndSettings) this.onDeleteFilesAndSettings();
        },
        '⚠️ Delete Cached Files & Settings',
        '🧹 Delete Files & Settings'
      );
    });

    document.getElementById('btn-options-delete-all')?.addEventListener('click', () => {
      this.openConfirm(
        'You are about to remove saves and locally stored files (including index.html, styles/main.css, and JS script files). Continue?',
        () => {
          if (this.onDeleteSavesAndFiles) this.onDeleteSavesAndFiles();
        },
        '⚠️ Confirm Full Removal',
        '🗑️ Yes, Remove All'
      );
    });

    document.getElementById('btn-audio').addEventListener('click', (e) => {
      const muted = this.audio.toggleMute();
      e.currentTarget.textContent = muted ? '🔇' : '🔊';
      this.options.soundMuted = muted;
      if (this.onOptionsChange) this.onOptionsChange(this.options);
    });

    document.getElementById('btn-save').addEventListener('click', () => {
      if (this.onManualSave) this.onManualSave();
    });

    document.getElementById('btn-sleep-confirm').addEventListener('click', () => {
      this.closeAllModals();
      if (this.onSleepConfirm) this.onSleepConfirm();
    });

    document.getElementById('btn-pause-resume')?.addEventListener('click', () => {
      this.closeAllModals();
    });
    document.getElementById('btn-pause-options')?.addEventListener('click', () => {
      this.toggleOptions();
    });
    document.getElementById('btn-pause-save')?.addEventListener('click', () => {
      if (this.onManualSave) this.onManualSave();
    });

    document.getElementById('btn-confirm-ok').addEventListener('click', () => {
      document.getElementById('confirm-modal').classList.add('hidden');
      if (this._confirmAction) {
        const fn = this._confirmAction;
        this._confirmAction = null;
        fn();
      }
    });

    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById(btn.dataset.close).classList.add('hidden');
      });
    });

    document.querySelectorAll('[data-shop-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.shopTab = tab.dataset.shopTab;
        document.querySelectorAll('[data-shop-tab]').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        this.renderShop();
      });
    });

    // Co-op P2P lobby controls
    const nameInput = document.getElementById('coop-player-name');
    const saveName = () => {
      if (this.onCoopSaveName) this.onCoopSaveName(nameInput?.value || '');
    };
    document.getElementById('btn-coop-save-name')?.addEventListener('click', saveName);
    nameInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveName();
      }
    });

    document.getElementById('btn-coop-create')?.addEventListener('click', () => {
      if (this.onCoopCreate) this.onCoopCreate();
    });

    const roomInput = document.getElementById('coop-room-input');
    const joinRoom = () => {
      if (this.onCoopJoin) this.onCoopJoin(roomInput?.value.trim() || '');
    };
    document.getElementById('btn-coop-join')?.addEventListener('click', joinRoom);
    roomInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        joinRoom();
      }
    });

    document.getElementById('btn-coop-disconnect')?.addEventListener('click', () => {
      if (this.onCoopDisconnect) this.onCoopDisconnect();
    });

    document.getElementById('btn-coop-copy-link')?.addEventListener('click', async (e) => {
      const linkInput = document.getElementById('coop-share-link');
      const link = linkInput?.value?.trim();
      if (!link) {
        this.setCoopStatus('No room link available to copy yet.');
        return;
      }
      const btn = e.currentTarget;
      const copied = await copyToClipboard(link, linkInput);
      if (copied) {
        const orig = btn.textContent;
        btn.textContent = 'Copied!';
        this.setCoopStatus('Room link copied to clipboard!');
        setTimeout(() => { btn.textContent = orig; }, 1600);
      } else {
        linkInput?.focus();
        linkInput?.select();
        this.setCoopStatus('Link selected — copy with Ctrl+C / long-press Copy.');
      }
    });

    const chatInput = document.getElementById('coop-chat-input');
    const sendChat = () => {
      const text = chatInput?.value.trim();
      if (!text || !this.onCoopSendChat) return;
      this.onCoopSendChat(text);
      chatInput.value = '';
    };
    document.getElementById('btn-coop-chat-send')?.addEventListener('click', sendChat);
    chatInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendChat();
      }
    });

    // Bottom-left Silkroad chat & notifications
    const srChatEl = document.getElementById('silkroad-chat');
    if (srChatEl) {
      ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'wheel', 'click'].forEach((evt) => {
        srChatEl.addEventListener(evt, (e) => e.stopPropagation());
      });
    }

    document.getElementById('btn-sr-chat-toggle')?.addEventListener('click', () => {
      this.toggleSilkroadChat();
    });

    document.querySelectorAll('[data-sr-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.toggleSilkroadChannel(btn.dataset.srTab);
      });
    });

    const srInput = document.getElementById('sr-chat-input');
    srInput?.addEventListener('focus', () => {
      if (this.onChatFocus) this.onChatFocus();
    });
    const sendSrChat = () => {
      const text = srInput?.value.trim();
      if (!text || !this.onCoopSendChat) return;
      this.onCoopSendChat(text);
      srInput.value = '';
    };
    document.getElementById('btn-sr-chat-send')?.addEventListener('click', sendSrChat);
    srInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendSrChat();
      }
    });
  }

  toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {
        this.toast('Fullscreen blocked by browser.', 'warn');
      });
    } else {
      document.exitFullscreen?.();
    }
  }

  formatPlaytime(seconds) {
    const s = Math.max(0, Math.floor(seconds || 0));
    const hh = String(Math.floor(s / 3600)).padStart(2, '0');
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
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

  _countMapClearedAndPlanted() {
    const tiles = this.systems.world?.tiles || [];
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
    const t = this.systems.playtimeSeconds || 0;
    this._rateTracker = {
      lastSampleT: t,
      samples: [{ t, cleared, planted }],
    };
  }

  _recordMapRateSample(clearedCount = null, plantedCount = null) {
    const t = this.systems.playtimeSeconds || 0;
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
      const cutoff = t - 360; // keep ~6 min rolling history for a 5-min window
      while (samples.length > 2 && samples[1].t < cutoff) {
        samples.shift();
      }
    }
  }

  _computeMapPaceStats(landTiles, clearedCount, plantedCount) {
    const t = this.systems.playtimeSeconds || 0;
    const samples = this._rateTracker.samples;
    if (samples.length === 0 || t - this._rateTracker.lastSampleT >= 1) {
      this._recordMapRateSample(clearedCount, plantedCount);
    }

    const windowCutoff = t - 300; // 5-minute rolling pace window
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
        return {
          pct: 100,
          pctPerHourText: 'Complete',
          etaText: 'Done! (100%)',
        };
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
    if (this.onStatsToggle) {
      this.onStatsToggle(willOpen);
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
    const stats = this.systems.sessionStats || {};
    const slotBytes = WorldState.getSlotSize(this.systems.world?.activeSlot ?? 0);

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };

    setTxt('stat-fps', this.currentFps ? `${this.currentFps} / ${this.avgFps}` : '-- / --');
    setTxt('stat-save-size', this._formatBytes(slotBytes));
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
    this.closeAllModals();
    document.getElementById('expanded-stats-modal')?.classList.remove('hidden');
    this.renderExpandedStats();
  }

  _collectExpandedStats() {
    const s = this.systems;
    const w = s.world;
    const tiles = w?.tiles || [];
    const size = w?.size || BASE_WORLD_SIZE;
    const scale = Math.max(1, Math.round(size / BASE_WORLD_SIZE));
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

    const trees = {
      totalStanding: 0,
      totalStumps: 0,
      byType: {},
    };

    const rocks = {
      total: 0,
      byType: {},
    };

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
      playtime: this.formatPlaytime(s.playtimeSeconds),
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

    // 1. Map Completion & Pace (Cleared % / Planted % / % per hour / ETA)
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

    // 2. Planted Crops Breakdown (what plants & how many)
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

    // 3. Savegame & Calendar
    grid.appendChild(
      this._buildStatsCard('💾 Savegame & Calendar', [
        ['Save Slot', `Slot ${stats.slotIdx + 1} (${this._formatBytes(stats.slotBytes)})`],
        ['Map Size', `${stats.scale}x (${stats.size}×${stats.size} • ${stats.totalTiles} tiles)`],
        ['Season & Day', `${stats.season.icon} ${stats.season.name} Day ${stats.day}`],
        ['Total Days Passed', `${stats.totalDaysPassed} days`],
        ['Playtime', stats.playtime],
        ['Clock & Weather', `${stats.time} • ${stats.weather}`],
      ])
    );

    // 4. Farmer & Tools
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

    // 5. Soil & Land Breakdown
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

    // 6. Forest, Rocks & World Objects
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

    // 7. Backpack & Stored Resources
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

    // 8. Current Session Activity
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

  _renderMapSizePicker() {
    const container = document.getElementById('map-size-options');
    if (!container) return;
    container.innerHTML = '';

    for (const opt of MAP_SIZES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `retro-btn small map-size-btn ${this.selectedMapScale === opt.scale ? 'active' : ''}`;
      btn.textContent = opt.label;
      btn.title = `${opt.size}×${opt.size} tiles`;
      btn.addEventListener('click', () => {
        this.selectedMapScale = opt.scale;
        this.renderSaveSlots();
      });
      container.appendChild(btn);
    }
  }

  renderSaveSlots() {
    this._renderMapSizePicker();
    const list = document.getElementById('save-slots-list');
    if (!list) return;
    list.innerHTML = '';

    for (let i = 0; i < SAVE_SLOTS_COUNT; i++) {
      const summary = WorldState.getSlotSummary(i);
      const card = document.createElement('div');

      if (!summary) {
        const chosen = MAP_SIZES.find((m) => m.scale === this.selectedMapScale) || MAP_SIZES[0];
        card.className = 'save-slot-card empty';
        card.innerHTML = `
          <div>
            <div class="save-slot-title">Save Slot ${i + 1} — Empty</div>
            <div class="save-slot-stats">New map size: 🗺️ ${chosen.label} (${chosen.size}×${chosen.size})</div>
          </div>
          <div class="save-slot-actions">
            <button class="retro-btn primary" data-new>🌱 New ${chosen.scale}x Game</button>
          </div>
        `;
        card.querySelector('[data-new]').addEventListener('click', () => {
          if (this.onSelectNewSlot) this.onSelectNewSlot(i, this.selectedMapScale);
        });
      } else {
        const season = SEASONS[(summary.seasonIdx || 0) % SEASONS.length];
        const timeStr = this.formatPlaytime(summary.playtimeSeconds);
        const mapSize = summary.size || BASE_WORLD_SIZE;
        const mapScale = Math.max(1, Math.round(mapSize / BASE_WORLD_SIZE));
        card.className = 'save-slot-card';
        card.innerHTML = `
          <div>
            <div class="save-slot-title">Save Slot ${i + 1} — ${season.icon} ${season.name} Day ${summary.day}</div>
            <div class="save-slot-stats">
              <span>🗺️ ${mapScale}x (${mapSize}×${mapSize})</span>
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
          if (this.onSelectLoadSlot) this.onSelectLoadSlot(i);
        });
        card.querySelector('[data-clear]').addEventListener('click', () => {
          this.openConfirm(
            `Clear Save Slot ${i + 1} (${season.name} Day ${summary.day}, ${summary.gold}G, Lv.${summary.level})? This cannot be undone.`,
            () => {
              WorldState.clearSlot(i);
              this.renderSaveSlots();
              this.toast(`Save Slot ${i + 1} cleared.`, 'warn');
            }
          );
        });
      }

      list.appendChild(card);
    }

    this._renderStorageUsage();
  }

  _formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  _renderStorageUsage() {
    const el = document.getElementById('storage-usage');
    if (!el) return;
    const { savesBytes, settingsBytes, totalBytes } = WorldState.getStorageUsage();
    el.innerHTML = `
      <span>💾 Saves: <strong>${this._formatBytes(savesBytes)}</strong></span>
      <span>⚙️ Settings: <strong>${this._formatBytes(settingsBytes)}</strong></span>
      <span>📦 Total: <strong>${this._formatBytes(totalBytes)}</strong></span>
    `;
  }

  showHUD() {
    document.getElementById('hud').classList.remove('hidden');
    document.getElementById('title-screen').classList.add('hidden');
    this.resetMapRateTracker();
    this.refreshAll();
  }

  isAnyModalOpen() {
    return (
      !document.getElementById('inventory-modal').classList.contains('hidden') ||
      !document.getElementById('shop-modal').classList.contains('hidden') ||
      !document.getElementById('sleep-modal').classList.contains('hidden') ||
      !document.getElementById('expanded-stats-modal')?.classList.contains('hidden') ||
      !document.getElementById('pause-modal')?.classList.contains('hidden') ||
      !document.getElementById('coop-modal')?.classList.contains('hidden') ||
      !document.getElementById('dev-modal')?.classList.contains('hidden') ||
      !document.getElementById('options-modal').classList.contains('hidden') ||
      !document.getElementById('confirm-modal').classList.contains('hidden') ||
      !document.getElementById('title-screen').classList.contains('hidden')
    );
  }

  closeAllModals() {
    document.getElementById('inventory-modal').classList.add('hidden');
    document.getElementById('shop-modal').classList.add('hidden');
    document.getElementById('sleep-modal').classList.add('hidden');
    document.getElementById('expanded-stats-modal')?.classList.add('hidden');
    document.getElementById('pause-modal')?.classList.add('hidden');
    document.getElementById('coop-modal')?.classList.add('hidden');
    document.getElementById('dev-modal')?.classList.add('hidden');
    document.getElementById('options-modal').classList.add('hidden');
    document.getElementById('confirm-modal').classList.add('hidden');
  }

  openPauseModal() {
    this.closeAllModals();
    document.getElementById('pause-modal')?.classList.remove('hidden');
  }

  toggleInventory() {
    const modal = document.getElementById('inventory-modal');
    const willOpen = modal.classList.contains('hidden');
    this.closeAllModals();
    if (willOpen) {
      modal.classList.remove('hidden');
      this.renderInventory();
    }
  }

  openShop(tab = 'buy') {
    this.closeAllModals();
    this.shopTab = tab;
    document.querySelectorAll('[data-shop-tab]').forEach((t) => {
      t.classList.toggle('active', t.dataset.shopTab === tab);
    });
    document.getElementById('shop-modal').classList.remove('hidden');
    this.renderShop();
  }

  toggleShop() {
    const modal = document.getElementById('shop-modal');
    if (modal.classList.contains('hidden')) this.openShop(this.shopTab);
    else modal.classList.add('hidden');
  }

  openSleepModal() {
    this.closeAllModals();
    document.getElementById('sleep-modal').classList.remove('hidden');
    this.renderSleepStats();
  }

  openCoopModal() {
    this.closeAllModals();
    document.getElementById('coop-modal')?.classList.remove('hidden');
  }

  toggleCoopModal() {
    const modal = document.getElementById('coop-modal');
    if (!modal) return;
    const willOpen = modal.classList.contains('hidden');
    this.closeAllModals();
    if (willOpen) modal.classList.remove('hidden');
  }

  toggleDevModal() {
    const modal = document.getElementById('dev-modal');
    if (!modal) return;
    const willOpen = modal.classList.contains('hidden');
    this.closeAllModals();
    if (willOpen) {
      modal.classList.remove('hidden');
      this.renderDevModal();
    }
  }

  renderDevModal() {
    const maxCoord = (this.systems.world?.size || BASE_WORLD_SIZE) - 1;
    const devActive = Boolean(
      this.options?.devFreeMoney &&
      this.options?.devNoTired &&
      this.options?.devUnlimitedSeeds
    );
    const statusEl = document.getElementById('dev-modal-status');
    if (statusEl) {
      statusEl.textContent = devActive ? 'DEV ON' : 'DEV OFF';
    }

    document.querySelectorAll('[data-dev-opt]').forEach((cb) => {
      cb.checked = Boolean(this.options[cb.dataset.devOpt]);
    });

    const gxInput = document.getElementById('dev-tp-gx');
    const gzInput = document.getElementById('dev-tp-gz');
    if (gxInput) gxInput.max = String(maxCoord);
    if (gzInput) gzInput.max = String(maxCoord);

    const pos = this.systems.getPlayerState ? this.systems.getPlayerState() : null;
    if (pos) {
      const half = (this.systems.world?.size || BASE_WORLD_SIZE) / 2;
      const curGx = Math.floor(pos.wx + half);
      const curGz = Math.floor(pos.wz + half);
      const posEl = document.getElementById('dev-current-pos');
      if (posEl) posEl.textContent = `Current: (${curGx}, ${curGz}) • Max: ${maxCoord}`;
      if (gxInput && document.activeElement !== gxInput) gxInput.value = String(curGx);
      if (gzInput && document.activeElement !== gzInput) gzInput.value = String(curGz);
    }

    const p2Btn = document.getElementById('btn-dev-tp-p2');
    if (p2Btn) p2Btn.classList.toggle('hidden', !this.options.coopMode);
  }

  setCoopName(name) {
    const input = document.getElementById('coop-player-name');
    if (input) input.value = name;
  }

  setCoopStatus(text) {
    const el = document.getElementById('coop-room-status');
    if (el) el.textContent = text;
  }

  setCoopConnectedState(connected) {
    document.getElementById('btn-coop-disconnect')?.classList.toggle('hidden', !connected);
    document.getElementById('coop-hud-badge')?.classList.toggle('hidden', !connected);
  }

  _applyPingValue(el, ms) {
    if (!el) return;
    el.classList.remove('ping-good', 'ping-medium', 'ping-bad');
    if (typeof ms !== 'number' || Number.isNaN(ms)) {
      el.textContent = '-- ms';
      return;
    }
    el.textContent = `${ms} ms`;
    if (ms < 80) el.classList.add('ping-good');
    else if (ms <= 180) el.classList.add('ping-medium');
    else el.classList.add('ping-bad');
  }

  setPeerInfo(peerId, rtt = null, serverRtt = null) {
    const idEl = document.getElementById('coop-peer-id');
    if (idEl) idEl.textContent = peerId || '--';
    this._applyPingValue(document.getElementById('coop-p2p-ping'), rtt);
    this._applyPingValue(document.getElementById('coop-server-ping'), serverRtt);
    const hudPing = document.getElementById('coop-hud-ping');
    if (hudPing) {
      hudPing.textContent = typeof rtt === 'number' ? `${rtt} ms` : '-- ms';
    }
  }

  showCoopInviteQR(roomCode, shareUrl) {
    document.getElementById('coop-qr-panel')?.classList.remove('hidden');
    const codeEl = document.getElementById('coop-active-room');
    if (codeEl) codeEl.textContent = roomCode;
    const linkEl = document.getElementById('coop-share-link');
    if (linkEl) linkEl.value = shareUrl;
    const canvas = document.getElementById('coop-qr-canvas');
    if (canvas) drawQrCodeToCanvas(canvas, shareUrl);
    const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    document.getElementById('coop-qr-warning')?.classList.toggle('hidden', !isLocalhost);
  }

  hideCoopInviteQR() {
    document.getElementById('coop-qr-panel')?.classList.add('hidden');
  }

  bringFloatingPanelToTop(el) {
    if (!el) return;
    if (!this._floatingPanelOrder) {
      this._floatingPanelOrder = [
        document.querySelector('.hud-top-left-stack'),
        document.getElementById('p2-hud-stack'),
        document.getElementById('silkroad-chat'),
      ].filter(Boolean);
    }
    const idx = this._floatingPanelOrder.indexOf(el);
    if (idx !== -1) {
      this._floatingPanelOrder.splice(idx, 1);
    }
    this._floatingPanelOrder.push(el);
    const baseZ = 21;
    this._floatingPanelOrder.forEach((panel, i) => {
      panel.style.zIndex = String(baseZ + i);
    });
  }

  toggleSilkroadChat(force = null) {
    const root = document.getElementById('silkroad-chat');
    const body = document.getElementById('sr-chat-body');
    const btn = document.getElementById('btn-sr-chat-toggle');
    const arrow = document.getElementById('sr-chat-arrow');
    if (!root || !body || !btn) return;

    if (force === 'normal' || force === 'large' || force === 'off') {
      this.srChatMode = force;
    } else if (force === true) {
      this.srChatMode = 'normal';
    } else if (force === false) {
      this.srChatMode = 'off';
    } else {
      this.srChatMode =
        this.srChatMode === 'normal'
          ? 'large'
          : this.srChatMode === 'large'
            ? 'off'
            : 'normal';
    }

    this.srChatOpen = this.srChatMode !== 'off';
    const isLarge = this.srChatMode === 'large';

    body.classList.toggle('hidden', !this.srChatOpen);
    root.classList.toggle('collapsed', !this.srChatOpen);
    root.classList.toggle('large', isLarge);
    btn.setAttribute('aria-expanded', String(this.srChatOpen));
    if (arrow) {
      arrow.textContent = !this.srChatOpen ? '▸' : isLarge ? '▴' : '▾';
    }

    if (this.srChatOpen) {
      this.bringFloatingPanelToTop(root);
      this.srChatUnread = 0;
      const badge = document.getElementById('sr-chat-unread');
      if (badge) {
        badge.textContent = '0';
        badge.classList.add('hidden');
      }
      const log = document.getElementById('sr-chat-log');
      if (log) log.scrollTop = log.scrollHeight;
    }
  }

  toggleSilkroadChannel(channel) {
    const allChannels = ['notice', 'loot', 'coop'];
    if (channel === 'all') {
      allChannels.forEach((c) => this.srEnabledChannels.add(c));
    } else if (allChannels.includes(channel)) {
      if (this.srEnabledChannels.has(channel)) {
        this.srEnabledChannels.delete(channel);
      } else {
        this.srEnabledChannels.add(channel);
      }
    }
    this._syncSilkroadChannelUI();
  }

  _syncSilkroadChannelUI() {
    const allEnabled =
      this.srEnabledChannels.has('notice') &&
      this.srEnabledChannels.has('loot') &&
      this.srEnabledChannels.has('coop');

    document.querySelectorAll('[data-sr-tab]').forEach((btn) => {
      const ch = btn.dataset.srTab;
      const active = ch === 'all' ? allEnabled : this.srEnabledChannels.has(ch);
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const log = document.getElementById('sr-chat-log');
    if (!log) return;
    for (const el of log.children) {
      const visible = this.srEnabledChannels.has(el.dataset.channel);
      el.classList.toggle('hidden', !visible);
    }
    log.scrollTop = log.scrollHeight;
  }

  _appendSilkroadMessage({ id = null, channel = 'notice', kind = 'notice', tag = 'Notice', text = '', timestamp = Date.now(), status = '' }) {
    const log = document.getElementById('sr-chat-log');
    if (!log || !text) return;

    const batchKey = Object.prototype.hasOwnProperty.call(this._srChatBatches, channel)
      ? channel
      : 'notice';
    const batch = this._srChatBatches[batchKey];
    const maxPerChannel = 100;

    while (batch.length >= maxPerChannel) {
      const oldest = batch.shift();
      if (oldest?.dataset?.msgId) {
        this._srChatStatuses.delete(oldest.dataset.msgId);
      }
      oldest?.remove();
    }

    const row = document.createElement('div');
    row.className = `sr-chat-msg kind-${kind}`;
    row.dataset.channel = batchKey;
    if (id) row.dataset.msgId = id;
    const isVisible = this.srEnabledChannels.has(batchKey);
    if (!isVisible) {
      row.classList.add('hidden');
    }

    const timeEl = document.createElement('span');
    timeEl.className = 'sr-chat-time';
    timeEl.textContent = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const tagEl = document.createElement('span');
    tagEl.className = 'sr-chat-tag';
    tagEl.textContent = `[${tag}]`;

    const msgEl = document.createElement('span');
    msgEl.textContent = text;

    row.append(timeEl, tagEl, msgEl);

    if (status) {
      const statusEl = document.createElement('span');
      statusEl.className = `sr-chat-status${status === 'delivered' ? ' is-delivered' : ''}`;
      statusEl.textContent = status === 'delivered' ? '✓' : '…';
      if (id && status !== 'delivered') {
        this._srChatStatuses.set(id, statusEl);
      }
      row.appendChild(statusEl);
    }

    batch.push(row);
    log.appendChild(row);
    if (isVisible) {
      log.scrollTop = log.scrollHeight;
    }

    if (!this.srChatOpen && isVisible) {
      this.srChatUnread += 1;
      const badge = document.getElementById('sr-chat-unread');
      if (badge) {
        badge.textContent = this.srChatUnread > 99 ? '99+' : String(this.srChatUnread);
        badge.classList.remove('hidden');
      }
    }
  }

  appendCoopChat({ id = null, fromSelf = false, senderName = 'Farmer', message = '', timestamp = Date.now(), status = '' }) {
    this._appendSilkroadMessage({
      id,
      channel: 'coop',
      kind: fromSelf ? 'chat-self' : 'chat-peer',
      tag: senderName,
      text: message,
      timestamp,
      status: fromSelf ? status : '',
    });

    const log = document.getElementById('coop-chat-log');
    if (!log) return;

    const entry = document.createElement('div');
    entry.className = `coop-chat-entry${fromSelf ? '' : ' is-peer'}`;

    const meta = document.createElement('div');
    meta.className = 'coop-chat-meta';

    const author = document.createElement('span');
    const timeStr = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    author.textContent = `[${timeStr}] ${senderName}`;

    const statusEl = document.createElement('span');
    statusEl.className = 'coop-chat-status';
    if (status === 'delivered') {
      statusEl.classList.add('is-delivered');
      statusEl.textContent = 'Delivered';
    } else if (status === 'queued') {
      statusEl.textContent = 'Queued';
    }
    if (id && fromSelf) {
      this._chatEntries.set(id, statusEl);
    }

    const body = document.createElement('div');
    body.textContent = message;

    meta.append(author, statusEl);
    entry.append(meta, body);
    log.appendChild(entry);
    log.scrollTop = log.scrollHeight;
  }

  markCoopChatDelivered(msgId) {
    const srStatus = this._srChatStatuses.get(msgId);
    if (srStatus) {
      srStatus.classList.add('is-delivered');
      srStatus.textContent = '✓';
      this._srChatStatuses.delete(msgId);
    }

    const statusEl = this._chatEntries.get(msgId);
    if (!statusEl) return;
    statusEl.classList.add('is-delivered');
    statusEl.textContent = 'Delivered';
    this._chatEntries.delete(msgId);
  }

  toggleOptions() {
    const modal = document.getElementById('options-modal');
    const willOpen = modal.classList.contains('hidden');
    this.closeAllModals();
    if (willOpen) {
      modal.classList.remove('hidden');
      this.renderOptions();
    }
  }

  renderOptions() {
    const list = document.getElementById('options-list');
    list.innerHTML = '';
    for (const meta of OPTION_META) {
      const row = document.createElement('label');
      row.className = 'option-row';
      if (meta.type === 'select') {
        const currentVal = this.options[meta.key];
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
          this.options[meta.key] = isNumeric ? Number(e.target.value) : e.target.value;
          if (this.onOptionsChange) this.onOptionsChange(this.options);
        });
      } else {
        row.innerHTML = `
          <div class="option-info">
            <div class="option-title">${meta.label}</div>
            <div class="option-desc">${meta.desc}</div>
          </div>
          <input class="option-toggle" type="checkbox" ${this.options[meta.key] ? 'checked' : ''} />
        `;
        row.querySelector('input').addEventListener('change', (e) => {
          this.options[meta.key] = e.target.checked;
          if (this.onOptionsChange) this.onOptionsChange(this.options);
        });
      }
      list.appendChild(row);
    }
  }

  updateFps(fps, avgFps = fps) {
    this.currentFps = fps;
    this.avgFps = avgFps;
    const el = document.getElementById('options-fps');
    if (el) el.textContent = `FPS: ${fps}`;
    const statEl = document.getElementById('stat-fps');
    if (statEl && this.isStatsOpen()) {
      statEl.textContent = `${fps} / ${avgFps}`;
    }
  }

  setCarrying(flag) {
    document.getElementById('carry-badge').classList.toggle('hidden', !flag);
  }

  setContextPrompt(text) {
    if (this._lastPrompt === text) return;
    this._lastPrompt = text;
    const el = document.getElementById('context-prompt');
    if (!text) {
      el.classList.add('hidden');
    } else {
      el.textContent = text;
      el.classList.remove('hidden');
    }
  }

  toast(message, kind = '', explicitChannel = null) {
    if (!message) return;

    let msgKind = 'notice';
    let tag = 'Notice';
    let channel = 'notice';

    if (kind === 'warn') {
      msgKind = 'warn';
      tag = 'Warn';
      channel = 'notice';
    } else if (kind === 'good') {
      if (/^(Bought |Sold |Upgraded |\+\d[\d,]* G)/i.test(message) || /\bfor \d+G\b/i.test(message)) {
        msgKind = 'trade';
        tag = 'Trade';
        channel = 'loot';
      } else if (/^(\+|Harvested |Planted |Refilled )/i.test(message)) {
        msgKind = 'loot';
        tag = 'Loot';
        channel = 'loot';
      } else if (/Co-op|Room |Homestead synchronized|Joined co-op|joined your homestead/i.test(message)) {
        msgKind = 'coop-sys';
        tag = 'Co-op';
        channel = 'coop';
      } else if (/Bot Mode|bot circle/i.test(message)) {
        msgKind = 'bot';
        tag = 'Bot';
        channel = 'notice';
      } else {
        msgKind = 'good';
        tag = 'Info';
        channel = 'notice';
      }
    } else if (/Bot Mode|Already inside|P2 arrived|Rerouting home/i.test(message)) {
      msgKind = 'bot';
      tag = 'Bot';
      channel = 'notice';
    } else if (/Co-op|Disconnected from|reconnected|left the co-op/i.test(message)) {
      msgKind = 'coop-sys';
      tag = 'Co-op';
      channel = 'coop';
    }

    if (explicitChannel) channel = explicitChannel;

    this._appendSilkroadMessage({
      channel,
      kind: msgKind,
      tag,
      text: message,
      timestamp: Date.now(),
    });
  }

  refreshAll() {
    this.refreshHUD();
    this.refreshQuickbar();
    if (!document.getElementById('inventory-modal').classList.contains('hidden')) {
      this.renderInventory();
    }
    if (!document.getElementById('shop-modal').classList.contains('hidden')) {
      this.renderShop();
    }
    if (this.isExpandedStatsOpen()) {
      this.renderExpandedStats();
    }
    if (!document.getElementById('sleep-modal').classList.contains('hidden')) {
      this.renderSleepStats();
    }
  }

  refreshHUD() {
    const s = this.systems;
    document.getElementById('hp-bar').style.width = `${(s.hp / s.maxHp) * 100}%`;
    document.getElementById('hp-text').textContent = `${Math.ceil(s.hp)}/${s.maxHp}`;

    document.getElementById('energy-bar').style.width = `${(s.energy / s.maxEnergy) * 100}%`;
    document.getElementById('energy-text').textContent = `${Math.ceil(s.energy)}/${s.maxEnergy}`;

    document.getElementById('gold-text').textContent = s.gold;
    document.getElementById('level-text').textContent = s.level;

    const season = s.getCurrentSeason();
    const sBadge = document.getElementById('season-badge');
    sBadge.textContent = `${season.icon} ${season.name}`;
    sBadge.className = `season-badge ${season.id}`;

    const mapSize = s.world?.size || BASE_WORLD_SIZE;
    const mapScale = Math.max(1, Math.round(mapSize / BASE_WORLD_SIZE));
    const mapBadge = document.getElementById('map-size-badge');
    if (mapBadge) {
      mapBadge.textContent = `🗺️ ${mapScale}x (${mapSize}×${mapSize})`;
    }

    const devActive = Boolean(
      this.options?.devFreeMoney &&
      this.options?.devNoTired &&
      this.options?.devUnlimitedSeeds
    );
    document.getElementById('dev-mode-badge')?.classList.toggle('hidden', !devActive);
    const devBtn = document.getElementById('btn-dev-mode');
    if (devBtn) {
      devBtn.classList.toggle('active', devActive);
      devBtn.textContent = devActive ? '🛠️ Dev ON' : '🛠️ Dev';
    }

    document.getElementById('btn-mob-run')?.classList.toggle('active', Boolean(this.options.runToggle));

    document.getElementById('day-text').textContent = `Day ${s.day}`;
    document.getElementById('time-text').textContent = s.getFormattedTime();
    document.getElementById('weather-text').textContent =
      season.id === 'winter' ? 'Frosty' : s.isRaining ? '🌧️ Rain' : 'Clear';

    const gridEl = document.getElementById('grid-pos-text');
    if (gridEl) {
      const pos = s.getPlayerState ? s.getPlayerState() : s.playerPos;
      if (pos && Number.isFinite(pos.wx) && Number.isFinite(pos.wz)) {
        if (pos.inInterior) {
          gridEl.textContent = '🏡 Cabin';
        } else {
          const half = (s.world?.size || BASE_WORLD_SIZE) / 2;
          const gx = Math.floor(pos.wx + half);
          const gz = Math.floor(pos.wz + half);
          gridEl.textContent = `📍 ${gx}, ${gz}`;
        }
      } else {
        gridEl.textContent = '📍 --, --';
      }
    }

    const sel = s.getSelectedItem();
    const waterWrap = document.getElementById('water-gauge-wrap');
    if (sel?.id === 'watering_can') {
      const cap = TOOL_TIERS[s.toolTiers.watering_can || 1].waterCap;
      waterWrap.classList.remove('hidden');
      document.getElementById('water-bar').style.width = `${(s.waterLevel / cap) * 100}%`;
      document.getElementById('water-text').textContent = `${s.waterLevel}/${cap}`;
    } else {
      waterWrap.classList.add('hidden');
    }

    if (s.playtimeSeconds < this._rateTracker.lastSampleT) {
      this.resetMapRateTracker();
    } else if (s.playtimeSeconds - this._rateTracker.lastSampleT >= 2) {
      this._recordMapRateSample();
    }

    if (this.isStatsOpen()) {
      this.refreshStatsPanel();
    }
    if (this.isExpandedStatsOpen()) {
      this.renderExpandedStats();
    }
  }

  refreshP2HUD(p2) {
    if (!p2) return;
    const hpBar = document.getElementById('p2-hp-bar');
    const hpText = document.getElementById('p2-hp-text');
    const enBar = document.getElementById('p2-energy-bar');
    const enText = document.getElementById('p2-energy-text');
    const lvText = document.getElementById('p2-level-text');
    if (hpBar) hpBar.style.width = `${(p2.hp / p2.maxHp) * 100}%`;
    if (hpText) hpText.textContent = `${Math.ceil(p2.hp)}/${p2.maxHp}`;
    if (enBar) enBar.style.width = `${(p2.energy / p2.maxEnergy) * 100}%`;
    if (enText) enText.textContent = `${Math.ceil(p2.energy)}/${p2.maxEnergy}`;
    if (lvText) lvText.textContent = p2.level;
  }

  refreshQuickbar() {
    const bar = document.getElementById('quickbar');
    bar.innerHTML = '';

    for (let i = 0; i < 10; i++) {
      const slot = this.systems.slots[i];
      const div = document.createElement('div');
      div.className = `quick-slot ${i === this.systems.selectedQuickIdx ? 'selected' : ''}`;
      div.innerHTML = `<span class="slot-key">${i === 9 ? 0 : i + 1}</span>`;

      if (slot) {
        const def = ITEMS[slot.itemId];
        const tier = def?.type === 'tool' ? this.systems.toolTiers[slot.itemId] || 1 : 1;
        const img = document.createElement('img');
        img.className = 'slot-icon';
        img.src = this.atlas.getItemIcon(slot.itemId, tier);
        img.alt = def?.name || slot.itemId;
        div.appendChild(img);
        div.title = def ? `${def.name}\n${def.desc}` : slot.itemId;

        if (def?.type === 'tool') {
          const badge = document.createElement('span');
          badge.className = 'slot-badge';
          badge.textContent = `T${tier}`;
          div.appendChild(badge);
        } else if (slot.qty > 1) {
          const qty = document.createElement('span');
          qty.className = 'slot-qty';
          qty.textContent = slot.qty;
          div.appendChild(qty);
        }
      }

      ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend'].forEach((evt) => {
        div.addEventListener(evt, (e) => e.stopPropagation());
      });

      div.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.onQuickSlotClick) {
          this.onQuickSlotClick(i);
        } else {
          this.systems.selectedQuickIdx = i;
          this.refreshQuickbar();
          this.refreshHUD();
        }
      });

      bar.appendChild(div);
    }
  }

  renderInventory() {
    const s = this.systems;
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
        img.src = this.atlas.getItemIcon(slot.itemId, tier);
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
    const slot = idx !== null ? this.systems.slots[idx] : null;
    if (!slot) {
      panel.innerHTML =
        '<div class="inspector-empty">Select an item to inspect, equip to quickbar, eat, or discard.</div>';
      return;
    }

    const def = ITEMS[slot.itemId];
    const tier = def.type === 'tool' ? this.systems.toolTiers[slot.itemId] || 1 : 1;
    const icon = this.atlas.getItemIcon(slot.itemId, tier);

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
      equipBtn.textContent = `Swap to Slot ${this.systems.selectedQuickIdx === 9 ? 0 : this.systems.selectedQuickIdx + 1}`;
      equipBtn.addEventListener('click', () => {
        this.systems.swapSlots(idx, this.systems.selectedQuickIdx);
        this.inspectedSlot = this.systems.selectedQuickIdx;
        this.refreshAll();
      });
      actions.appendChild(equipBtn);
    } else {
      const selBtn = document.createElement('button');
      selBtn.className = 'retro-btn small primary';
      selBtn.textContent = 'Equip Active';
      selBtn.addEventListener('click', () => {
        this.systems.selectedQuickIdx = idx;
        this.refreshAll();
      });
      actions.appendChild(selBtn);
    }

    if (def.energyGain || def.hpGain) {
      const eatBtn = document.createElement('button');
      eatBtn.className = 'retro-btn small';
      eatBtn.textContent = 'Eat (+Energy)';
      eatBtn.addEventListener('click', () => {
        this.systems.eatItem(slot.itemId);
        this.audio.play('eat');
        this.refreshAll();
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
          this.systems.slots[idx] = null;
          this.inspectedSlot = null;
        }
        this.refreshAll();
      });
      actions.appendChild(dropBtn);
    }
  }

  renderShop() {
    document.getElementById('shop-gold-text').textContent = this.systems.gold;
    const container = document.getElementById('shop-content');
    container.innerHTML = '';

    const season = this.systems.getCurrentSeason();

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
            <img src="${this.atlas.getItemIcon(itemId)}" alt="${def.name}" />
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
          const res = this.systems.buyItem(itemId, 1);
          this.audio.play(res.ok ? 'coin' : 'error');
          this.toast(res.msg, res.ok ? 'good' : 'warn');
          this.refreshAll();
        });
        row.querySelector('[data-buy="5"]').addEventListener('click', () => {
          const res = this.systems.buyItem(itemId, 5);
          this.audio.play(res.ok ? 'coin' : 'error');
          this.toast(res.msg, res.ok ? 'good' : 'warn');
          this.refreshAll();
        });
        container.appendChild(row);
      }
    } else if (this.shopTab === 'sell') {
      let hasSellable = false;
      this.systems.slots.forEach((slot, idx) => {
        if (!slot) return;
        const def = ITEMS[slot.itemId];
        if (!def || def.type === 'tool' || !def.sellPrice) return;
        hasSellable = true;

        const row = document.createElement('div');
        row.className = 'shop-row';
        row.innerHTML = `
          <div class="shop-item-info">
            <img src="${this.atlas.getItemIcon(slot.itemId)}" alt="${def.name}" />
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
          const res = this.systems.sellFromSlot(idx, 1);
          this.audio.play(res.ok ? 'coin' : 'error');
          this.toast(res.msg, 'good');
          this.refreshAll();
        });
        row.querySelector('[data-sell="all"]').addEventListener('click', () => {
          const res = this.systems.sellFromSlot(idx, slot.qty);
          this.audio.play(res.ok ? 'coin' : 'error');
          this.toast(res.msg, 'good');
          this.refreshAll();
        });
        container.appendChild(row);
      });

      if (!hasSellable) {
        container.innerHTML =
          '<div class="inspector-empty">You have no crops, logs, or stones to sell yet.</div>';
      }
    } else if (this.shopTab === 'upgrades') {
      for (const toolId of ['axe', 'pickaxe', 'hoe', 'watering_can']) {
        const curTier = this.systems.toolTiers[toolId];
        const def = ITEMS[toolId];
        const maxTier = toolId === 'watering_can' ? 5 : 4;
        const nextTier = curTier < maxTier ? curTier + 1 : null;
        const recipe = nextTier ? UPGRADE_RECIPES[nextTier] : null;

        const row = document.createElement('div');
        row.className = 'shop-row';
        row.innerHTML = `
          <div class="shop-item-info">
            <img src="${this.atlas.getItemIcon(toolId, curTier)}" alt="${def.name}" />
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
            const res = this.systems.upgradeTool(toolId);
            this.audio.play(res.ok ? 'coin' : 'error');
            this.toast(res.msg, res.ok ? 'good' : 'warn');
            this.refreshAll();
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
            <div class="shop-item-title">5-Page Homesteader Bag (${this.systems.slots.length} slots)</div>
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
