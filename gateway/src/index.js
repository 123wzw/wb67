import express from 'express';
import http from 'http';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { FrontendGateway } from './FrontendGateway.js';
import { AIGateway } from './AIGateway.js';
import { sessionManager } from './SessionManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3000;
const FRONTEND_DIR = path.join(__dirname, '..', '..', 'frontend');

const app = express();
app.use(cors({
    origin: '*',
    methods: ['GET', 'POST'],
    credentials: true
}));
app.use(express.json({ limit: '50mb' }));

app.use(express.static(FRONTEND_DIR));

app.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        uptime: process.uptime(),
        activeSessions: sessionManager.getActiveSessions().length,
        timestamp: Date.now()
    });
});

app.get('/api/sessions', (req, res) => {
    const sessions = sessionManager.getActiveSessions().map(s => ({
        id: s.id,
        aiConnected: !!s.aiWs,
        createdAt: s.createdAt,
        lastActivity: s.lastActivity,
        duration: Date.now() - s.createdAt
    }));
    res.json({ sessions, total: sessions.length });
});

app.get('/api/config', (req, res) => {
    res.json({
        gateway: {
            wsFrontendPath: '/ws/frontend',
            wsAIPath: '/ws/ai',
            host: 'localhost',
            port: PORT
        },
        audio: {
            sampleRate: 44100,
            channels: 1,
            bufferSize: 4096
        }
    });
});

app.get('/', (req, res) => {
    res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
});

const server = http.createServer(app);

const frontendGateway = new FrontendGateway(server);
const aiGateway = new AIGateway(server, frontendGateway);

setInterval(() => {
    const before = sessionManager.getActiveSessions().length;
    sessionManager.cleanupInactive(300000);
    const after = sessionManager.getActiveSessions().length;
    if (before !== after) {
        console.log(`[Main] Cleaned up ${before - after} inactive sessions`);
    }
}, 60000);

server.listen(PORT, () => {
    console.log('');
    console.log('========================================');
    console.log('  Virtual VTuber Gateway Server');
    console.log('========================================');
    console.log(`  HTTP/WebSocket: http://localhost:${PORT}`);
    console.log(`  Frontend WS:    ws://localhost:${PORT}/ws/frontend`);
    console.log(`  AI WS:          ws://localhost:${PORT}/ws/ai`);
    console.log(`  Static files:   ${FRONTEND_DIR}`);
    console.log('========================================');
    console.log('');
});

process.on('uncaughtException', (err) => {
    console.error('[Main] Uncaught exception:', err);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('[Main] Unhandled rejection:', reason);
});
