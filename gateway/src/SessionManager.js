import { v4 as uuidv4 } from 'uuid';

export class SessionManager {
    constructor() {
        this.sessions = new Map();
        this.heartbeatTimeoutMs = 30000;
        this.inactiveTimeoutMs = 600000;
        this.aiConnectedTimeoutMs = 1800000;
    }

    createSession(frontendWs) {
        const sessionId = uuidv4();
        const session = {
            id: sessionId,
            frontendWs,
            aiWs: null,
            audioBuffer: [],
            blendShapes: null,
            createdAt: Date.now(),
            lastActivity: Date.now(),
            lastPing: Date.now(),
            bytesReceived: 0,
            bytesSent: 0,
            chunksReceived: 0,
            chunksSent: 0,
            aiBackpressureLevel: 0
        };
        this.sessions.set(sessionId, session);
        frontendWs.sessionId = sessionId;
        return session;
    }

    getSession(sessionId) {
        return this.sessions.get(sessionId);
    }

    attachAI(sessionId, aiWs) {
        const session = this.sessions.get(sessionId);
        if (session) {
            session.aiWs = aiWs;
            session.aiConnectedAt = Date.now();
            aiWs.sessionId = sessionId;
            return true;
        }
        return false;
    }

    detachAI(sessionId) {
        const session = this.sessions.get(sessionId);
        if (session) {
            session.aiWs = null;
            session.aiBackpressureLevel = 0;
            return true;
        }
        return false;
    }

    removeSession(sessionId) {
        this.sessions.delete(sessionId);
    }

    getActiveSessions() {
        return Array.from(this.sessions.values());
    }

    updateActivity(sessionId, bytes = 0, isReceive = true) {
        const session = this.sessions.get(sessionId);
        if (session) {
            session.lastActivity = Date.now();
            if (bytes > 0) {
                if (isReceive) {
                    session.bytesReceived += bytes;
                    session.chunksReceived++;
                } else {
                    session.bytesSent += bytes;
                    session.chunksSent++;
                }
            }
        }
    }

    updatePing(sessionId) {
        const session = this.sessions.get(sessionId);
        if (session) {
            session.lastPing = Date.now();
        }
    }

    setBackpressure(sessionId, level) {
        const session = this.sessions.get(sessionId);
        if (session) {
            session.aiBackpressureLevel = level;
        }
    }

    getSessionStats(sessionId) {
        const session = this.sessions.get(sessionId);
        if (!session) return null;
        const now = Date.now();
        return {
            id: session.id,
            aiConnected: !!session.aiWs,
            createdAt: session.createdAt,
            lastActivity: session.lastActivity,
            duration: now - session.createdAt,
            idleMs: now - session.lastActivity,
            bytesReceived: session.bytesReceived,
            bytesSent: session.bytesSent,
            chunksReceived: session.chunksReceived,
            chunksSent: session.chunksSent,
            backpressureLevel: session.aiBackpressureLevel
        };
    }

    cleanupInactive() {
        const now = Date.now();
        let cleaned = 0;
        let warnCount = 0;

        for (const sessionId of this.sessions.keys()) {
            const session = this.sessions.get(sessionId);
            if (!session) continue;

            const idleMs = now - session.lastActivity;
            const pingIdleMs = now - session.lastPing;

            let shouldCleanup = false;
            let timeoutType = '';
            let applicableTimeout = this.inactiveTimeoutMs;

            if (session.aiWs) {
                applicableTimeout = this.aiConnectedTimeoutMs;
            }

            if (session.frontendWs && session.frontendWs.readyState !== 1) {
                shouldCleanup = true;
                timeoutType = 'frontend_disconnected';
            } else if (idleMs > applicableTimeout) {
                shouldCleanup = true;
                timeoutType = 'inactive_timeout';
            } else if (pingIdleMs > this.heartbeatTimeoutMs * 3) {
                shouldCleanup = true;
                timeoutType = 'heartbeat_timeout';
            }

            if (idleMs > applicableTimeout * 0.7 && warnCount < 3) {
                console.warn(
                    `[SessionManager] Session ${sessionId} idle for ${Math.round(idleMs/1000)}s, ` +
                    `${session.aiWs ? 'AI connected' : 'no AI'}, ` +
                    `timeout in ${Math.round((applicableTimeout - idleMs)/1000)}s`
                );
                warnCount++;
            }

            if (shouldCleanup) {
                console.log(
                    `[SessionManager] Cleaning up session ${sessionId}, ` +
                    `reason: ${timeoutType}, ` +
                    `idle: ${Math.round(idleMs/1000)}s, ` +
                    `ai: ${!!session.aiWs}`
                );

                try {
                    if (session.frontendWs && session.frontendWs.readyState === 1) {
                        session.frontendWs.close(4000, `Session timeout: ${timeoutType}`);
                    }
                } catch (e) {}

                try {
                    if (session.aiWs && session.aiWs.readyState === 1) {
                        session.aiWs.close(4000, `Session timeout: ${timeoutType}`);
                    }
                } catch (e) {}

                this.sessions.delete(sessionId);
                cleaned++;
            }
        }

        if (cleaned > 0) {
            console.log(`[SessionManager] Cleaned up ${cleaned} sessions, ${this.sessions.size} remain active`);
        }

        return cleaned;
    }

    hasAI(sessionId) {
        const s = this.sessions.get(sessionId);
        return !!(s && s.aiWs);
    }

    size() {
        return this.sessions.size;
    }
}

export const sessionManager = new SessionManager();
