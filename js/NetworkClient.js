/**
 * NetworkClient.js
 * PeerJS P2P transport client for Forest & Furrows real-time co-op.
 * Adapted from Battleship's network.js with fast unreliable player-state updates
 * and reliable ACK/deduplicated delivery for world events, snapshots, and chat.
 */

const HEARTBEAT_INTERVAL = 3000;
const MAX_MISSED_PINGS = 5;
const MESSAGE_ACK_TIMEOUT = 10000;
const SERVER_PING_INTERVAL = 10000;
const RECONNECT_BASE_DELAY = 1500;
const RECONNECT_MAX_DELAY = 15000;
const CONNECT_TIMEOUT = 10000;
const MAX_SEEN_IDS = 1200;
const USERNAME_STORAGE_KEY = 'forest_furrows_p2p_username';
const ROOM_PREFIX = 'forest-furrows-p2p-';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  // Add TURN servers here if needed for strict NAT / mobile networks
];

function generateRoomCode(length = 6) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function toTargetPeerId(codeOrId) {
  const clean = String(codeOrId || '').trim();
  if (!clean) return '';
  if (clean.startsWith(ROOM_PREFIX) || clean.length > 12 || clean.includes('-')) {
    return clean;
  }
  return `${ROOM_PREFIX}${clean.toUpperCase()}`;
}

export class NetworkClient {
  constructor() {
    this.peer = null;
    this.conn = null;
    this.connected = false;
    this.hasJoined = false;
    this.opponentJoinedOnce = false;
    this.destroyed = false;

    this.isHost = false;
    this.room = null;
    this.hostPeerId = null;
    this.playerNumber = null; // 1 (host) | 2 (guest)

    this.username = sessionStorage.getItem(USERNAME_STORAGE_KEY) || '';
    this.opponentName = '';
    this.rtt = null;
    this.serverRtt = null;

    this.handlers = new Map();
    this.outbox = [];
    this.seenMessageIds = new Set();
    this.msgCounter = 0;

    this.heartbeatTimer = null;
    this.serverPingTimer = null;
    this.reconnectTimer = null;
    this.connectTimer = null;
    this.signalingRetryTimer = null;
    this.reconnectAttempts = 0;
    this.signalingRetryAttempts = 0;
    this.unansweredPings = 0;
    this.awaitingPong = false;
    this._pingInFlight = false;

    this._bindBrowserLifecycle();
  }

  on(event, callback) {
    if (!this.handlers.has(event)) {
      this.handlers.set(event, new Set());
    }
    this.handlers.get(event).add(callback);
    return () => this.handlers.get(event)?.delete(callback);
  }

  emit(event, payload) {
    const listeners = this.handlers.get(event);
    if (!listeners) return;
    for (const fn of listeners) {
      fn(payload);
    }
  }

  getUsername() {
    if (this.username) return this.username;
    const defaultNum = this.playerNumber || 1;
    if (this.peer?.id) {
      return `Farmer ${defaultNum} (${this.peer.id.slice(-4)})`;
    }
    return `Farmer ${defaultNum}`;
  }

  setUsername(name) {
    const clean = String(name || '').trim().slice(0, 24);
    this.username = clean;
    if (clean) {
      sessionStorage.setItem(USERNAME_STORAGE_KEY, clean);
    } else {
      sessionStorage.removeItem(USERNAME_STORAGE_KEY);
    }

    const displayName = this.getUsername();
    this.emit('username_updated', { username: displayName });

    if (this.conn?.open) {
      this._sendRaw({
        type: 'username-update',
        username: displayName,
        playerNumber: this.playerNumber,
      });
    }
    return displayName;
  }

  getSignalingHttpUrl() {
    const opts = (this.peer && this.peer.options) || {};
    const protocol = opts.secure === false ? 'http' : 'https';
    const host = opts.host || '0.peerjs.com';
    const port = opts.port ? `:${opts.port}` : '';
    const path = opts.path || '/';
    return `${protocol}://${host}${port}${path}`;
  }

  async measureServerPing() {
    if (this.destroyed || !this.peer) return;

    const url = `${this.getSignalingHttpUrl()}?_=${Date.now()}`;
    const start = performance.now();

    try {
      const response = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      this.serverRtt = Math.max(0, Math.round(performance.now() - start));
      this.emit('server_ping', { rtt: this.serverRtt });
    } catch {
      this.serverRtt = null;
      this.emit('server_ping', { rtt: null });
    }
  }

  async measurePingOnce() {
    if (this.connected && this.conn?.open) {
      if (!this.awaitingPong) {
        this._sendPing(true);
      }
      return this.rtt;
    }

    if (navigator.onLine === false) {
      this.serverRtt = null;
      this.emit('server_ping', { rtt: null });
      return null;
    }

    if (this._pingInFlight) {
      return this.serverRtt;
    }

    this._pingInFlight = true;
    const probeUrl = `${this.getSignalingHttpUrl()}?_=${Date.now()}`;
    let start = performance.now();

    try {
      const response = await fetch(probeUrl, { method: 'GET', cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      this.serverRtt = Math.max(0, Math.round(performance.now() - start));
      this.emit('server_ping', { rtt: this.serverRtt });
    } catch {
      if (window.location.protocol.startsWith('http')) {
        try {
          start = performance.now();
          const res = await fetch(`./index.html?_=${Date.now()}`, {
            method: 'HEAD',
            cache: 'no-store',
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          this.serverRtt = Math.max(0, Math.round(performance.now() - start));
          this.emit('server_ping', { rtt: this.serverRtt });
        } catch {
          this.serverRtt = null;
          this.emit('server_ping', { rtt: null });
        }
      } else {
        this.serverRtt = null;
        this.emit('server_ping', { rtt: null });
      }
    } finally {
      this._pingInFlight = false;
    }

    return this.serverRtt;
  }

  _startServerPing() {
    this._stopServerPing();
    this.measureServerPing();
    this.serverPingTimer = setInterval(() => {
      this.measureServerPing();
    }, SERVER_PING_INTERVAL);
  }

  _stopServerPing() {
    if (this.serverPingTimer) {
      clearInterval(this.serverPingTimer);
      this.serverPingTimer = null;
    }
  }

  createRoom() {
    this.disconnect();
    this.hasJoined = false;
    this.opponentJoinedOnce = false;
    this.destroyed = false;
    this.isHost = true;
    this.playerNumber = 1;

    const code = generateRoomCode();
    const desiredPeerId = `${ROOM_PREFIX}${code}`;
    this.room = code;
    this.hostPeerId = desiredPeerId;

    this._initPeer(desiredPeerId, (id) => {
      this.room = id.startsWith(ROOM_PREFIX) ? id.slice(ROOM_PREFIX.length) : id;
      this.hostPeerId = id;
      this.emit('peer_status', { peerId: id, status: 'hosting' });
      this.emit('room_created', {
        room: this.room,
        peerId: id,
        playerNumber: 1,
      });
    });
  }

  joinRoom(codeOrPeerId) {
    const targetPeerId = toTargetPeerId(codeOrPeerId);
    if (!targetPeerId) {
      this.emit('error', { message: 'Please enter a valid room code or Peer ID.' });
      return;
    }

    this.disconnect();
    this.hasJoined = false;
    this.opponentJoinedOnce = false;
    this.destroyed = false;
    this.isHost = false;
    this.playerNumber = 2;
    this.room = targetPeerId.startsWith(ROOM_PREFIX)
      ? targetPeerId.slice(ROOM_PREFIX.length)
      : targetPeerId;
    this.hostPeerId = targetPeerId;

    this._initPeer(null, (id) => {
      this.emit('peer_status', { peerId: id, status: 'connecting' });
      this._dialHost();
    });
  }

  _initPeer(desiredId, onOpenCallback) {
    if (typeof window.Peer !== 'function') {
      this.emit('error', { message: 'PeerJS library failed to load.' });
      return;
    }

    const opts = {
      debug: 1,
      config: { iceServers: ICE_SERVERS },
    };

    const currentPeer = desiredId ? new window.Peer(desiredId, opts) : new window.Peer(opts);
    this.peer = currentPeer;

    currentPeer.on('open', (id) => {
      if (this.peer !== currentPeer) return;
      this.signalingRetryAttempts = 0;
      this._startServerPing();
      onOpenCallback?.(id);
    });

    currentPeer.on('connection', (conn) => {
      if (this.peer !== currentPeer) return;
      if (!this.isHost) {
        conn.close();
        return;
      }
      if (this.conn && this.conn !== conn) {
        this._markOutboxUnsent();
        try {
          this.conn.close();
        } catch {
          // Ignore
        }
      }
      this._setupConnection(conn);
    });

    currentPeer.on('disconnected', () => {
      if (this.peer !== currentPeer || this.destroyed) return;
      this.serverRtt = null;
      this.emit('server_ping', { rtt: null });
      this.emit('peer_status', { peerId: currentPeer.id, status: 'signaling-lost' });
      this._retrySignaling();
    });

    currentPeer.on('error', (err) => {
      if (this.peer !== currentPeer) return;

      // Fallback to auto-generated Peer ID if the short room code collided
      if (this.isHost && err.type === 'unavailable-id' && desiredId) {
        try {
          currentPeer.destroy();
        } catch {
          // Ignore
        }
        this.peer = null;
        this._initPeer(null, onOpenCallback);
        return;
      }

      if (err.type === 'peer-unavailable') {
        this._clearConnectTimer();
        if (this.conn && !this.conn.open) {
          this.conn = null;
        }
        if (!this.isHost) {
          this.emit('error', { message: 'Room host not found. Retrying connection...' });
          this._scheduleReconnect();
        }
        return;
      }

      if (err.type === 'network') {
        this.serverRtt = null;
        this.emit('server_ping', { rtt: null });
        this._retrySignaling();
      }

      this.emit('error', { message: `PeerJS error: ${err.type || err.message}` });
    });

    currentPeer.on('close', () => {
      if (this.peer !== currentPeer) return;
      this._stopServerPing();
      this.serverRtt = null;
      this.emit('server_ping', { rtt: null });
    });
  }

  _dialHost() {
    if (this.isHost || this.destroyed || !this.peer || !this.peer.id || !this.hostPeerId) return;
    if (this.conn?.open) return;

    const conn = this.peer.connect(this.hostPeerId, { reliable: true });
    this._setupConnection(conn);
  }

  _setupConnection(conn) {
    this._clearConnectTimer();
    this.conn = conn;

    if (!this.isHost && !conn.open) {
      this.connectTimer = setTimeout(() => {
        this.connectTimer = null;
        if (this.destroyed || this.conn !== conn || conn.open) return;
        this.conn = null;
        try {
          conn.close();
        } catch {
          // Ignore
        }
        this._scheduleReconnect();
      }, CONNECT_TIMEOUT);
    }

    conn.on('iceStateChanged', (state) => {
      if (this.conn !== conn) return;
      if (state === 'failed' || (state === 'closed' && !conn.open)) {
        this._handleDisconnect(`ICE ${state}`);
      }
    });

    conn.on('open', () => {
      if (this.conn !== conn) return;
      this._clearConnectTimer();
      this._clearReconnectTimer();
      this.connected = true;
      this.reconnectAttempts = 0;
      this.unansweredPings = 0;
      this.awaitingPong = false;

      this._startHeartbeat();
      this._sendPing();

      this._sendRaw({
        type: 'hello',
        peerId: this.peer.id,
        username: this.getUsername(),
        playerNumber: this.playerNumber,
      });

      this._flushOutbox();
      this.emit('connected', { room: this.room, peerId: this.peer.id });
    });

    conn.on('data', (data) => {
      if (!data || typeof data !== 'object') return;
      this._handleMessage(data);
    });

    conn.on('close', () => {
      if (this.conn !== conn) return;
      this._handleDisconnect('connection closed');
    });

    conn.on('error', () => {
      if (this.conn === conn && !conn.open) {
        this._handleDisconnect('connection error');
      }
    });
  }

  _handleDisconnect(reason) {
    this._clearConnectTimer();
    this.conn = null;
    this.connected = false;
    this.rtt = null;
    this.unansweredPings = 0;
    this.awaitingPong = false;
    this._markOutboxUnsent();
    this._stopHeartbeat();

    this.emit('ping', { rtt: null });
    this.emit('peer_status', { peerId: this.peer?.id || null, status: 'disconnected', reason });

    if (!this.isHost && !this.destroyed && this.hostPeerId) {
      this._scheduleReconnect();
    }
  }

  _sendRaw(payload) {
    if (!this.conn || !this.conn.open) return false;
    try {
      this.conn.send(payload);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Reliable buffered send with ACK + deduplication across reconnects.
   */
  _queueReliable(type, payload = {}) {
    const id = `${this.peer?.id || 'local'}-${++this.msgCounter}-${Date.now()}`;
    const packet = { id, type, ...payload, sent: false };
    this.outbox.push(packet);
    this._flushOutbox();
    return id;
  }

  _flushOutbox() {
    if (!this.conn?.open || this.outbox.length === 0) return;

    for (const item of this.outbox) {
      if (item.sent) continue;
      const { sent, sentAt, ...wire } = item;
      if (this._sendRaw(wire)) {
        item.sent = true;
        item.sentAt = Date.now();
      } else {
        item.sent = false;
        this._handleDisconnect('send failed');
        return;
      }
    }
  }

  _markOutboxUnsent() {
    for (const item of this.outbox) {
      item.sent = false;
      delete item.sentAt;
    }
  }

  _checkOutboxTimeouts() {
    if (!this.conn?.open || this.outbox.length === 0) return false;
    const now = Date.now();
    const timedOut = this.outbox.some(
      (item) => item.sent && typeof item.sentAt === 'number' && now - item.sentAt >= MESSAGE_ACK_TIMEOUT
    );
    if (timedOut) {
      try {
        this.conn.close();
      } catch {
        // Ignore
      }
      this._handleDisconnect('ACK timeout');
      return true;
    }
    return false;
  }

  _rememberMessageId(id) {
    this.seenMessageIds.add(id);
    if (this.seenMessageIds.size > MAX_SEEN_IDS) {
      const oldest = this.seenMessageIds.values().next().value;
      this.seenMessageIds.delete(oldest);
    }
  }

  /* ========================================================================
     Forest & Furrows Co-op API
     ======================================================================== */

  /**
   * Fast unreliable movement/animation packet (called ~10-15 Hz from main loop).
   */
  sendPlayerState(state) {
    if (!this.connected) return false;
    return this._sendRaw({
      type: 'player_state',
      fromPlayer: this.playerNumber || 1,
      ...state,
    });
  }

  /**
   * Reliable full-world snapshot sent by Host on join or reconnect.
   */
  sendWorldSnapshot(snapshot) {
    if (!this.connected) return null;
    return this._queueReliable('world_snapshot', { snapshot });
  }

  /**
   * Ask Host to re-send a fresh full-world snapshot.
   */
  requestWorldSnapshot() {
    if (!this.connected) return false;
    return this._sendRaw({ type: 'request_snapshot' });
  }

  /**
   * Reliable incremental world change (tile update, drops, tree fall, etc.).
   */
  sendWorldEvent(event) {
    if (!this.connected) return null;
    return this._queueReliable('world_event', {
      fromPlayer: this.playerNumber || 1,
      event,
    });
  }

  /**
   * Reliable day/season advance notification.
   */
  sendSleepAdvance(payload) {
    if (!this.connected) return null;
    return this._queueReliable('sleep_advance', {
      fromPlayer: this.playerNumber || 1,
      ...payload,
    });
  }

  /**
   * Reliable co-op chat message.
   */
  sendChat(message) {
    const clean = String(message || '').trim().slice(0, 200);
    if (!clean) return null;
    return this._queueReliable('chat', {
      fromPlayer: this.playerNumber || 1,
      senderName: this.getUsername(),
      message: clean,
      timestamp: Date.now(),
    });
  }

  _handleMessage(msg) {
    if (msg.type === 'ping') {
      this._sendRaw({ type: 'pong', sentAt: msg.sentAt });
      return;
    }

    if (msg.type === 'pong') {
      this.unansweredPings = 0;
      this.awaitingPong = false;
      if (typeof msg.sentAt === 'number') {
        this.rtt = Math.max(0, Math.round(performance.now() - msg.sentAt));
        this.emit('ping', { rtt: this.rtt });
      }
      return;
    }

    if (msg.type === 'ack') {
      this.outbox = this.outbox.filter((item) => item.id !== msg.msgId);
      this.emit('message_ack', { id: msg.msgId });
      return;
    }

    if (msg.type === 'hello') {
      const isReconnect = this.opponentJoinedOnce;
      this.opponentJoinedOnce = true;
      this.opponentName = msg.username || 'Farmer';
      if (this.isHost) {
        this._sendRaw({
          type: 'room_joined',
          room: this.room,
          playerNumber: 2,
          hostName: this.getUsername(),
          isReconnect,
        });
        this.emit(isReconnect ? 'opponent_reconnected' : 'opponent_joined', {
          opponentName: this.opponentName,
          peerId: msg.peerId,
        });
      }
      return;
    }

    if (msg.type === 'room_joined') {
      const isReconnect = this.hasJoined || Boolean(msg.isReconnect);
      this.hasJoined = true;
      this.room = msg.room || this.room;
      this.playerNumber = msg.playerNumber ?? 2;
      this.opponentName = msg.hostName || 'Host';
      this.emit('room_joined', { ...msg, isReconnect });
      return;
    }

    if (msg.type === 'username-update') {
      this.opponentName = msg.username || 'Farmer';
      this.emit('opponent_username', {
        username: this.opponentName,
        playerNumber: msg.playerNumber,
      });
      return;
    }

    if (msg.type === 'leave') {
      this.connected = false;
      this.emit('opponent_left', msg);
      return;
    }

    if (msg.type === 'player_state' || msg.type === 'request_snapshot') {
      this.emit(msg.type, msg);
      return;
    }

    // Deduplicate + acknowledge reliable messages
    if (msg.id) {
      this._sendRaw({ type: 'ack', msgId: msg.id });
      if (this.seenMessageIds.has(msg.id)) {
        return;
      }
      this._rememberMessageId(msg.id);
    }

    this.emit(msg.type, msg);
  }

  _startHeartbeat() {
    this._stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (!this.conn?.open) {
        this._stopHeartbeat();
        return;
      }
      if (this._checkOutboxTimeouts()) return;
      this._sendPing();
    }, HEARTBEAT_INTERVAL);
  }

  _stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  _sendPing(fromVisibility = false) {
    if (!this.conn?.open) return;
    if (!fromVisibility && this.awaitingPong) {
      this.unansweredPings++;
    }
    if (this.unansweredPings >= MAX_MISSED_PINGS) {
      try {
        this.conn.close();
      } catch {
        // Ignore
      }
      this._handleDisconnect('missed heartbeat pings');
      return;
    }
    this.awaitingPong = true;
    this._sendRaw({ type: 'ping', sentAt: performance.now() });
  }

  _scheduleReconnect() {
    if (this.isHost || this.destroyed || this.reconnectTimer || !this.hostPeerId) return;
    if (this.conn?.open) return;

    const delay = Math.min(
      RECONNECT_BASE_DELAY * Math.pow(2, this.reconnectAttempts),
      RECONNECT_MAX_DELAY
    );
    this.reconnectAttempts++;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.destroyed || this.conn?.open) return;
      if (!this.peer || this.peer.destroyed || this.peer.disconnected || !this.peer.id) {
        this._retrySignaling();
        this._scheduleReconnect();
        return;
      }
      this._dialHost();
    }, delay);
  }

  _retrySignaling() {
    if (this.signalingRetryTimer || this.destroyed) return;
    this.signalingRetryTimer = setTimeout(() => {
      this.signalingRetryTimer = null;
      if (this.destroyed || !this.peer || this.peer.destroyed) return;
      if (this.peer.disconnected && this.signalingRetryAttempts < 3) {
        this.signalingRetryAttempts++;
        try {
          this.peer.reconnect();
        } catch {
          // Ignore
        }
      }
    }, 3000);
  }

  _clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  _clearConnectTimer() {
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  _bindBrowserLifecycle() {
    window.addEventListener('online', () => {
      if (!this.destroyed && this.peer) {
        this.measureServerPing();
      }
      if (!this.destroyed && this.peer?.disconnected) {
        this._retrySignaling();
      }
      if (!this.isHost && !this.conn?.open && this.hostPeerId) {
        this._scheduleReconnect();
      }
    });

    window.addEventListener('offline', () => {
      this.rtt = null;
      this.serverRtt = null;
      this.emit('ping', { rtt: null });
      this.emit('server_ping', { rtt: null });
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden || this.destroyed) return;
      const now = Date.now();
      if (this.conn?.open) {
        this.unansweredPings = 0;
        this.awaitingPong = false;
        for (const item of this.outbox) {
          if (item.sent) item.sentAt = now;
        }
        this._sendPing(true);
      } else if (!this.isHost && this.hostPeerId) {
        this._scheduleReconnect();
      }
    });

    window.addEventListener('beforeunload', () => {
      this.destroyed = true;
      this._sendRaw({ type: 'leave', playerNumber: this.playerNumber });
      this.disconnect();
    });
  }

  disconnect() {
    this.destroyed = true;
    this._stopHeartbeat();
    this._stopServerPing();
    this._clearReconnectTimer();
    this._clearConnectTimer();
    if (this.signalingRetryTimer) {
      clearTimeout(this.signalingRetryTimer);
      this.signalingRetryTimer = null;
    }
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // Ignore
      }
      this.conn = null;
    }
    if (this.peer && !this.peer.destroyed) {
      try {
        this.peer.destroy();
      } catch {
        // Ignore
      }
      this.peer = null;
    }
    this.connected = false;
    this.hasJoined = false;
    this.opponentJoinedOnce = false;
    this.isHost = false;
    this.room = null;
    this.hostPeerId = null;
    this.playerNumber = null;
    this.opponentName = '';
    this.rtt = null;
    this.serverRtt = null;
    this.outbox = [];
    this.seenMessageIds.clear();
    this.emit('ping', { rtt: null });
    this.emit('server_ping', { rtt: null });
  }
}
