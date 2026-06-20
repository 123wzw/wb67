class WSClient {
    constructor(url, options = {}) {
        this.url = url;
        this.reconnectInterval = options.reconnectInterval || 3000;
        this.maxReconnectAttempts = options.maxReconnectAttempts || 10;
        this.heartbeatInterval = options.heartbeatInterval || 15000;

        this.ws = null;
        this.sessionId = null;
        this.aiReady = false;
        this.reconnectAttempts = 0;
        this.manualClose = false;

        this.onOpen = null;
        this.onClose = null;
        this.onError = null;
        this.onSessionAck = null;
        this.onAIReady = null;
        this.onProcessedAudio = null;
        this.onBackpressure = null;
        this.onSettingsAck = null;
        this.onScriptComplete = null;
        this.onMessage = null;

        this._heartbeatTimer = null;
        this._reconnectTimer = null;
        this._lastReceiveTime = 0;
        this._lastSendTime = 0;

        this._sendQueue = [];
        this._maxSendQueueSize = options.maxSendQueueSize || 50;
        this._sendDropped = 0;
        this._backpressureLevel = 0;
        this._isSending = false;
        this._pendingSettings = null;
        this._lastSettingsSentAt = 0;

        this.stats = {
            audioChunksSent: 0,
            audioChunksReceived: 0,
            faceDataSent: 0,
            messagesDropped: 0,
            errors: 0,
            startTime: 0,
            backpressureEvents: 0
        };
    }

    async connect() {
        return new Promise((resolve, reject) => {
            try {
                console.log(`[WSClient] Connecting to ${this.url}`);

                const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
                const fullUrl = this.url.startsWith('ws') ? this.url : `${proto}//${this.url}`;

                this.ws = new WebSocket(fullUrl);
                this.ws.binaryType = 'arraybuffer';

                this.ws.onopen = (e) => {
                    console.log('[WSClient] Connection opened');
                    this.reconnectAttempts = 0;
                    this._backpressureLevel = 0;
                    this._sendQueue = [];
                    this._startHeartbeat();
                    this.stats.startTime = performance.now();

                    if (this.onOpen) this.onOpen(e);
                    resolve(this);
                };

                this.ws.onmessage = (e) => {
                    this._lastReceiveTime = performance.now();
                    this._handleMessage(e.data);
                };

                this.ws.onclose = (e) => {
                    console.log(`[WSClient] Connection closed, code=${e.code}, reason=${e.reason}`);
                    this._stopHeartbeat();
                    this.aiReady = false;
                    this._isSending = false;

                    if (this.onClose) this.onClose(e);

                    if (!this.manualClose) {
                        this._scheduleReconnect();
                    }
                };

                this.ws.onerror = (e) => {
                    console.error('[WSClient] WebSocket error');
                    this.stats.errors++;
                    if (this.onError) this.onError(e);
                };

            } catch (e) {
                console.error('[WSClient] Connect failed:', e);
                reject(e);
            }
        });
    }

    disconnect() {
        this.manualClose = true;
        this._stopHeartbeat();
        if (this._reconnectTimer) {
            clearTimeout(this._reconnectTimer);
            this._reconnectTimer = null;
        }
        this._sendQueue = [];
        this._isSending = false;
        if (this.ws) {
            try {
                this.ws.close(1000, 'Client disconnect');
            } catch (e) {}
        }
        this.ws = null;
    }

    _scheduleReconnect() {
        if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            console.error('[WSClient] Max reconnect attempts reached');
            return;
        }

        this.reconnectAttempts++;
        const delay = Math.min(this.reconnectInterval * Math.pow(1.5, this.reconnectAttempts - 1), 30000);

        console.log(`[WSClient] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})`);
        this._reconnectTimer = setTimeout(() => {
            this.connect().catch(e => {
                console.error('[WSClient] Reconnect failed:', e);
            });
        }, delay);
    }

    _startHeartbeat() {
        this._stopHeartbeat();
        this._heartbeatTimer = setInterval(() => {
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                const now = performance.now();
                const timeSinceReceive = now - this._lastReceiveTime;

                if (timeSinceReceive > 45000) {
                    console.warn(`[WSClient] No data for ${Math.round(timeSinceReceive/1000)}s, connection may be stale`);
                }

                this._sendRaw({
                    type: 'ping',
                    timestamp: Date.now()
                });
            }
        }, this.heartbeatInterval);
    }

    _stopHeartbeat() {
        if (this._heartbeatTimer) {
            clearInterval(this._heartbeatTimer);
            this._heartbeatTimer = null;
        }
    }

    _handleMessage(data) {
        try {
            const msg = typeof data === 'string' ? JSON.parse(data) : data;
            const msgType = msg.type || 'unknown';

            if (this.onMessage) this.onMessage(msg);

            switch (msgType) {
                case 'session_ack':
                    this.sessionId = msg.sessionId;
                    console.log(`[WSClient] Session assigned: ${this.sessionId}`);
                    if (this.onSessionAck) this.onSessionAck(msg);
                    break;

                case 'ai_ready':
                    this.aiReady = true;
                    console.log('[WSClient] AI node ready');
                    if (this.onAIReady) this.onAIReady(msg);
                    break;

                case 'ai_disconnected':
                    this.aiReady = false;
                    this._backpressureLevel = 0;
                    console.warn('[WSClient] AI node disconnected');
                    break;

                case 'backpressure':
                    this.stats.backpressureEvents++;
                    this._backpressureLevel = msg.level || 0;
                    console.log(`[WSClient] Backpressure: level=${this._backpressureLevel.toFixed(2)}, queue=${msg.queueSize}, action=${msg.suggestedAction}`);
                    if (this.onBackpressure) {
                        this.onBackpressure({
                            level: this._backpressureLevel,
                            queueSize: msg.queueSize,
                            maxSize: msg.maxSize,
                            suggestedAction: msg.suggestedAction,
                            fastPathActive: msg.fastPathActive,
                            fastPathRatio: msg.fastPathRatio
                        });
                    }
                    break;

                case 'settings_ack':
                    this._pendingSettings = null;
                    if (this.onSettingsAck) {
                        this.onSettingsAck(msg.config || {}, msg);
                    }
                    break;

                case 'script_complete':
                    if (this.onScriptComplete) {
                        this.onScriptComplete(msg.scriptId, msg.lineIndex, msg);
                    }
                    break;

                case 'processed_audio':
                    this.stats.audioChunksReceived++;
                    if (this.onProcessedAudio) {
                        this.onProcessedAudio(msg.data, msg.metadata || {}, msg);
                    }
                    break;

                case 'pong':
                    break;

                case 'error':
                    console.error('[WSClient] Server error:', msg.message);
                    this.stats.errors++;
                    break;
            }
        } catch (e) {
            console.error('[WSClient] Message parse error:', e, data);
        }
    }

    sendAudioChunk(b64Data, extra = {}) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;

        if (this._backpressureLevel > 0.9) {
            this._sendDropped++;
            this.stats.messagesDropped++;
            return false;
        }

        this.stats.audioChunksSent++;
        return this._sendRaw({
            type: 'audio_chunk',
            data: b64Data,
            ...extra
        });
    }

    sendFaceData(faceData) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;

        if (this._backpressureLevel > 0.8) {
            return false;
        }

        this.stats.faceDataSent++;
        return this._sendRaw({
            type: 'face_data',
            data: faceData
        });
    }

    sendSettings(config) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;

        const now = Date.now();
        if (now - this._lastSettingsSentAt < 100) {
            this._pendingSettings = { ...this._pendingSettings, ...config };
            if (!this._settingsDebounceTimer) {
                this._settingsDebounceTimer = setTimeout(() => {
                    this._settingsDebounceTimer = null;
                    if (this._pendingSettings) {
                        this._flushSettings();
                    }
                }, 100);
            }
            return true;
        }

        this._pendingSettings = { ...this._pendingSettings, ...config };
        return this._flushSettings();
    }

    _flushSettings() {
        if (!this._pendingSettings) return false;
        this._lastSettingsSentAt = Date.now();
        const settings = this._pendingSettings;
        this._pendingSettings = null;
        console.log('[WSClient] Sending settings update:', Object.keys(settings));
        return this._sendRaw({
            type: 'settings_update',
            config: settings,
            timestamp: Date.now()
        });
    }

    sendScriptChunk(scriptId, lineIndex, audioB64, text, metadata = {}) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;

        return this._sendRaw({
            type: 'script_chunk',
            scriptId,
            lineIndex,
            text,
            data: audioB64,
            metadata,
            timestamp: Date.now()
        });
    }

    _sendRaw(payload) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;

        try {
            const data = JSON.stringify(payload);

            if (this._backpressureLevel > 0.5 && this._sendQueue.length > 0) {
                if (this._sendQueue.length >= this._maxSendQueueSize) {
                    const dropped = this._sendQueue.shift();
                    this._sendDropped++;
                    this.stats.messagesDropped++;
                    if (this._sendDropped % 50 === 0) {
                        console.warn(`[WSClient] Send queue overflow, dropped ${this._sendDropped} messages`);
                    }
                }
                this._sendQueue.push(data);
                this._processSendQueue();
                return true;
            }

            this.ws.send(data);
            this._lastSendTime = performance.now();
            return true;
        } catch (e) {
            console.error('[WSClient] Send error:', e);
            this.stats.errors++;
            return false;
        }
    }

    _processSendQueue() {
        if (this._isSending || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;

        this._isSending = true;

        const processNext = () => {
            if (this._sendQueue.length === 0 || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
                this._isSending = false;
                return;
            }

            try {
                const data = this._sendQueue.shift();
                this.ws.send(data);
                this._lastSendTime = performance.now();

                const backoff = this._backpressureLevel > 0.7 ? 10 : 2;
                setTimeout(processNext, backoff);
            } catch (e) {
                console.error('[WSClient] Queue send error:', e);
                this._isSending = false;
            }
        };

        processNext();
    }

    isConnected() {
        return this.ws && this.ws.readyState === WebSocket.OPEN;
    }

    getBackpressureLevel() {
        return this._backpressureLevel;
    }

    getStats() {
        return {
            ...this.stats,
            connected: this.isConnected(),
            sessionId: this.sessionId,
            aiReady: this.aiReady,
            uptimeMs: this.stats.startTime ? performance.now() - this.stats.startTime : 0,
            backpressureLevel: this._backpressureLevel,
            sendQueueSize: this._sendQueue.length,
            sendDropped: this._sendDropped,
            lastReceiveAgo: this._lastReceiveTime ? performance.now() - this._lastReceiveTime : 0
        };
    }
}

window.WSClient = WSClient;
