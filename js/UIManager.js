import { copyToClipboard } from './Clipboard.js';
import {
  BASE_WORLD_SIZE,
  DEFAULT_OPTIONS,
  ITEMS,
  TOOL_TIERS,
} from './Config.js';
import { drawQrCodeToCanvas } from './QrCode.js';
import { UIModals } from './UIModals.js';

export class UIManager {
  constructor(systems, atlas, audio, options = DEFAULT_OPTIONS) {
    this.systems = systems;
    this.atlas = atlas;
    this.audio = audio;
    this.options = { ...DEFAULT_OPTIONS, ...options };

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

    this.modals = new UIModals(this);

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

    this._bindEvents();
  }

  get selectedMapSize() {
    return this.modals.selectedMapSize;
  }

  set selectedMapSize(value) {
    this.modals.selectedMapSize = value;
  }

  get selectedMapScale() {
    return this.modals.selectedMapSize / BASE_WORLD_SIZE;
  }

  set selectedMapScale(value) {
    this.modals.selectedMapSize = Math.max(BASE_WORLD_SIZE, Math.round(value * BASE_WORLD_SIZE));
  }

  get shopTab() {
    return this.modals.shopTab;
  }

  set shopTab(value) {
    this.modals.shopTab = value;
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
      this.modals.executeConfirm();
    });

    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById(btn.dataset.close).classList.add('hidden');
      });
    });

    document.querySelectorAll('[data-shop-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.modals.shopTab = tab.dataset.shopTab;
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

  resetMapRateTracker() {
    this.modals.resetMapRateTracker();
  }

  isStatsOpen() {
    return this.modals.isStatsOpen();
  }

  toggleStatsPanel(force = null) {
    this.modals.toggleStatsPanel(force);
  }

  setStatsPing(ms, isP2P = false) {
    this.modals.setStatsPing(ms, isP2P);
  }

  refreshStatsPanel() {
    this.modals.refreshStatsPanel();
  }

  isExpandedStatsOpen() {
    return this.modals.isExpandedStatsOpen();
  }

  openExpandedStatsModal() {
    this.modals.openExpandedStatsModal();
  }

  renderExpandedStats() {
    this.modals.renderExpandedStats();
  }

  renderSleepStats() {
    this.modals.renderSleepStats();
  }

  openConfirm(message, onConfirm, title = '⚠️ Confirm Slot Clear', okLabel = '🗑️ Yes, Clear Slot') {
    this.modals.openConfirm(message, onConfirm, title, okLabel);
  }

  renderSaveSlots() {
    this.modals.renderSaveSlots();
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
    this.modals.shopTab = tab;
    document.querySelectorAll('[data-shop-tab]').forEach((t) => {
      t.classList.toggle('active', t.dataset.shopTab === tab);
    });
    document.getElementById('shop-modal').classList.remove('hidden');
    this.renderShop();
  }

  toggleShop() {
    const modal = document.getElementById('shop-modal');
    if (modal.classList.contains('hidden')) this.openShop(this.modals.shopTab);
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
    this.modals.renderDevModal();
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
    this.modals.renderOptions();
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
    const rawScale = mapSize / BASE_WORLD_SIZE;
    const scaleStr = Number.isInteger(rawScale) ? `${rawScale}x` : `${rawScale.toFixed(1)}x`;
    const mapBadge = document.getElementById('map-size-badge');
    if (mapBadge) {
      mapBadge.textContent = `🗺️ ${scaleStr} (${mapSize}×${mapSize})`;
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

    this.modals.tickRateTracker(s.playtimeSeconds);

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
    this.modals.renderInventory();
  }

  renderShop() {
    this.modals.renderShop();
  }
}
