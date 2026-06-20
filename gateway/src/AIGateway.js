import { WebSocketServer, WebSocket } from 'ws';
import { sessionManager } from './SessionManager.js';

const MSG = {
    AUDIO_CHUNK: 'audio_chunk',
    PROCESSED_AUDIO: 'processed_audio',
    FACE_DATA: 'face_data',
    SESSION_ACK: 'session_ack',
    AI_READY: 'ai_ready',
    AI_ASSIGN: 'ai_assign',
    AI_REGISTER: 'ai_register',
    BACKPRESSURE: 'backpressure',
    SETTINGS_UPDATE: 'settings_update',
    SETTINGS_ACK: 'settings_ack',
    SCRIPT_CHUNK: 'script_chunk',
    SCRIPT_COMPLETE: 'script_complete',
    ERROR: 'error'
};

export class AIGateway {
    constructor(server, frontendGateway) {
        this.wss = new WebSocketServer({ server, path: '/ws/ai' });
        this.frontendGateway = frontendGateway;
        this.pendingSessions = [];
        this.aiNodes = [];
        this.setup();
    }

    setup() {
        this.wss.on('connection', (ws, req) => {
            console.log('[AIGateway] New AI node connection');

            ws.isRegistered = false;
            ws.sessionId = null;

            ws.on('message', (data) => {
                this.handleMessage(ws, data);
            });

            ws.on('close', (code, reason) => {
                console.log('[AIGateway] AI node disconnected');
                this.handleAIDisconnect(ws);
            });

            ws.on('error', (err) => {
                console.error('[AIGateway] AI node error:', err);
                this.handleAIDisconnect(ws);
            });
        });

        console.log('[AIGateway] AI WebSocket server ready on /ws/ai');
    }

    handleMessage(ws, data) {
        try {
            const message = JSON.parse(data.toString());

            switch (message.type) {
                case MSG.AI_REGISTER:
                    this.registerAINode(ws, message);
                    break;
                case MSG.PROCESSED_AUDIO:
                    this.handleProcessedAudio(ws, message);
                    break;
                case MSG.AI_READY:
                    this.assignSession(ws, message.sessionId);
                    break;
                case MSG.BACKPRESSURE:
                    this.handleBackpressure(ws, message);
                    break;
                case MSG.SETTINGS_ACK:
                    this.handleSettingsAck(ws, message);
                    break;
                case MSG.SCRIPT_COMPLETE:
                    this.handleScriptComplete(ws, message);
                    break;
                default:
                    console.warn(`[AIGateway] Unknown AI message type: ${message.type}`);
            }
        } catch (e) {
            console.error('[AIGateway] AI message parse error:', e);
        }
    }

    registerAINode(ws, message) {
        ws.isRegistered = true;
        ws.aiType = message.aiType || 'voice_changer';
        ws.capabilities = message.capabilities || {};
        this.aiNodes.push(ws);
        console.log(`[AIGateway] AI node registered, type: ${ws.aiType}`);

        this.send(ws, {
            type: MSG.AI_REGISTER,
            status: 'success',
            registeredAt: Date.now()
        });

        this.processPendingSessions();
    }

    processPendingSessions() {
        while (this.pendingSessions.length > 0) {
            const sessionId = this.pendingSessions.shift();
            this.assignSessionToAI(sessionId);
        }
    }

    assignSessionToAI(sessionId) {
        const availableAI = this.aiNodes.find(ai =>
            ai.readyState === WebSocket.OPEN && !ai.sessionId
        );

        if (availableAI) {
            const session = sessionManager.getSession(sessionId);
            if (session) {
                availableAI.sessionId = sessionId;
                sessionManager.attachAI(sessionId, availableAI);

                this.send(availableAI, {
                    type: MSG.AI_ASSIGN,
                    sessionId: sessionId,
                    config: session.config || {}
                });

                this.frontendGateway.sendToFrontend(sessionId, {
                    type: MSG.AI_READY,
                    sessionId: sessionId
                });

                console.log(`[AIGateway] Assigned session ${sessionId} to AI node`);
                return true;
            }
        }
        return false;
    }

    assignSession(ws, sessionId) {
        console.log(`[AIGateway] AI ready for session: ${sessionId}`);
    }

    handleProcessedAudio(ws, message) {
        const sessionId = message.sessionId || ws.sessionId;
        if (!sessionId) return;

        this.frontendGateway.sendToFrontend(sessionId, {
            type: MSG.PROCESSED_AUDIO,
            data: message.data,
            timestamp: message.timestamp,
            metadata: message.metadata || {}
        });
    }

    handleBackpressure(ws, message) {
        const sessionId = message.sessionId || ws.sessionId;
        if (!sessionId) return;

        sessionManager.setBackpressure(sessionId, message.level || 0);

        this.frontendGateway.sendToFrontend(sessionId, {
            type: MSG.BACKPRESSURE,
            level: message.level || 0,
            queueSize: message.queueSize || 0,
            maxSize: message.maxSize,
            suggestedAction: message.suggestedAction,
            fastPathActive: message.fastPathActive,
            fastPathRatio: message.fastPathRatio,
            timestamp: message.timestamp
        });

        if (message.level > 0.8) {
            console.warn(
                `[AIGateway] High backpressure for session ${sessionId}: ` +
                `level=${message.level.toFixed(2)}, queue=${message.queueSize}`
            );
        }
    }

    handleSettingsAck(ws, message) {
        const sessionId = message.sessionId || ws.sessionId;
        if (!sessionId) return;

        console.log(`[AIGateway] Settings applied for session ${sessionId}:`, Object.keys(message.config || {}));

        this.frontendGateway.sendToFrontend(sessionId, {
            type: MSG.SETTINGS_ACK,
            config: message.config || {},
            timestamp: message.timestamp
        });
    }

    handleScriptComplete(ws, message) {
        const sessionId = message.sessionId || ws.sessionId;
        if (!sessionId) return;

        this.frontendGateway.sendToFrontend(sessionId, {
            type: MSG.SCRIPT_COMPLETE,
            scriptId: message.scriptId,
            lineIndex: message.lineIndex,
            timestamp: message.timestamp
        });
    }

    handleAIDisconnect(ws) {
        const idx = this.aiNodes.indexOf(ws);
        if (idx > -1) {
            this.aiNodes.splice(idx, 1);
        }

        if (ws.sessionId) {
            const session = sessionManager.getSession(ws.sessionId);
            if (session) {
                session.aiWs = null;
                this.frontendGateway.sendToFrontend(ws.sessionId, {
                    type: 'ai_disconnected',
                    message: 'AI node disconnected, reassigning...'
                });

                if (session.frontendWs) {
                    this.pendingSessions.push(ws.sessionId);
                    this.processPendingSessions();
                }
            }
        }
    }

    send(ws, payload) {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(payload));
        }
    }
}
