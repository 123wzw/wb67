import { WebSocketServer, WebSocket } from 'ws';
import { sessionManager } from './SessionManager.js';

const MSG = {
    AUDIO_CHUNK: 'audio_chunk',
    PROCESSED_AUDIO: 'processed_audio',
    FACE_DATA: 'face_data',
    SESSION_ACK: 'session_ack',
    AI_READY: 'ai_ready',
    AI_ASSIGN: 'ai_assign',
    BACKPRESSURE: 'backpressure',
    SETTINGS_UPDATE: 'settings_update',
    SETTINGS_ACK: 'settings_ack',
    SCRIPT_CHUNK: 'script_chunk',
    SCRIPT_COMPLETE: 'script_complete',
    ERROR: 'error',
    HEARTBEAT: 'heartbeat',
    PING: 'ping',
    PONG: 'pong'
};

export class FrontendGateway {
    constructor(server) {
        this.wss = new WebSocketServer({ server, path: '/ws/frontend' });
        this.setup();
    }

    setup() {
        this.wss.on('connection', (ws, req) => {
            console.log('[FrontendGateway] New frontend connection');

            const session = sessionManager.createSession(ws);
            console.log(`[FrontendGateway] Session created: ${session.id}`);

            this.send(ws, {
                type: MSG.SESSION_ACK,
                sessionId: session.id,
                timestamp: Date.now()
            });

            ws.on('message', (data) => {
                this.handleMessage(ws, data);
            });

            ws.on('close', (code, reason) => {
                console.log(`[FrontendGateway] Frontend disconnected: ${session.id}, code: ${code}`);
                this.cleanupSession(session.id);
            });

            ws.on('error', (err) => {
                console.error(`[FrontendGateway] Frontend error: ${session.id}`, err);
                this.cleanupSession(session.id);
            });
        });

        console.log('[FrontendGateway] Frontend WebSocket server ready on /ws/frontend');
    }

    handleMessage(ws, data) {
        try {
            const message = JSON.parse(data.toString());
            const sessionId = ws.sessionId;
            const session = sessionManager.getSession(sessionId);

            if (!session) {
                this.sendError(ws, 'Session not found');
                return;
            }

            sessionManager.updateActivity(sessionId);

            switch (message.type) {
                case MSG.AUDIO_CHUNK:
                    this.forwardToAI(session, message);
                    break;
                case MSG.FACE_DATA:
                    session.blendShapes = message.data;
                    this.forwardToAI(session, message);
                    break;
                case MSG.SETTINGS_UPDATE:
                    console.log(`[FrontendGateway] Settings update from session ${sessionId}:`, Object.keys(message.config || {}));
                    this.forwardToAI(session, message);
                    break;
                case MSG.SCRIPT_CHUNK:
                    this.forwardToAI(session, message);
                    break;
                case MSG.PING:
                    this.send(ws, { type: MSG.PONG, timestamp: Date.now() });
                    break;
                default:
                    console.warn(`[FrontendGateway] Unknown message type: ${message.type}`);
            }
        } catch (e) {
            console.error('[FrontendGateway] Message parse error:', e);
        }
    }

    forwardToAI(session, message) {
        if (session.aiWs && session.aiWs.readyState === WebSocket.OPEN) {
            try {
                session.aiWs.send(JSON.stringify({
                    ...message,
                    sessionId: session.id
                }));
            } catch (e) {
                console.error('[FrontendGateway] Forward to AI failed:', e);
            }
        }
    }

    sendToFrontend(sessionId, message) {
        const session = sessionManager.getSession(sessionId);
        if (session && session.frontendWs && session.frontendWs.readyState === WebSocket.OPEN) {
            this.send(session.frontendWs, message);
        }
    }

    send(ws, payload) {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(payload));
        }
    }

    sendError(ws, errorMsg) {
        this.send(ws, { type: MSG.ERROR, message: errorMsg });
    }

    cleanupSession(sessionId) {
        const session = sessionManager.getSession(sessionId);
        if (session) {
            if (session.aiWs && session.aiWs.readyState === WebSocket.OPEN) {
                try {
                    session.aiWs.close(1000, 'Frontend disconnected');
                } catch (e) {}
            }
            sessionManager.removeSession(sessionId);
            console.log(`[FrontendGateway] Session cleaned up: ${sessionId}`);
        }
    }
}
