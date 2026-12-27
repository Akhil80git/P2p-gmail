import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

interface PeerRecord {
  ws: WebSocket;
  peerId: string;
  roomId: string;
  displayName: string;
  emailHint: string;
  deviceLabel: string;
  joinedAt: number;
  isAlive: boolean;
}

const rooms = new Map<string, Map<string, PeerRecord>>();

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeRoomId(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 48);
}

function getPublicPeer(peer: PeerRecord) {
  return {
    peerId: peer.peerId,
    displayName: peer.displayName,
    emailHint: peer.emailHint,
    deviceLabel: peer.deviceLabel,
    joinedAt: peer.joinedAt,
  };
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function removePeerFromRoom(peer: PeerRecord) {
  const room = rooms.get(peer.roomId);
  if (!room) return;
  const existing = room.get(peer.peerId);
  if (existing && existing.ws === peer.ws) {
    room.delete(peer.peerId);
    for (const member of room.values()) {
      sendJson(member.ws, {
        type: 'peer:left',
        peerId: peer.peerId,
      });
    }
    if (room.size === 0) {
      rooms.delete(peer.roomId);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size });
  });

  app.get('/api/room/:roomId', (req, res) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid room ID' });
      return;
    }
    const room = rooms.get(roomId);
    res.json({
      roomId,
      peerCount: room ? room.size : 0,
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 2 * 1024 * 1024,
  });

  const heartbeatInterval = setInterval(() => {
    for (const room of rooms.values()) {
      for (const peer of room.values()) {
        if (!peer.isAlive) {
          peer.ws.terminate();
          removePeerFromRoom(peer);
          continue;
        }
        peer.isAlive = false;
        peer.ws.ping();
      }
    }
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  wss.on('connection', (ws) => {
    let currentPeer: PeerRecord | null = null;

    ws.on('pong', () => {
      if (currentPeer) {
        currentPeer.isAlive = true;
      }
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (type === 'ping') {
        if (currentPeer) currentPeer.isAlive = true;
        sendJson(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      if (type === 'join') {
        const roomId = sanitizeRoomId(msg.roomId);
        const peerId = sanitizeString(msg.peerId, 64);
        if (!roomId || !peerId) {
          sendJson(ws, { type: 'error', message: 'Invalid room or peer identifier.' });
          return;
        }

        if (currentPeer) {
          removePeerFromRoom(currentPeer);
          currentPeer = null;
        }

        let room = rooms.get(roomId);
        if (!room) {
          room = new Map();
          rooms.set(roomId, room);
        }

        // Replace stale connection with same peerId if reconnecting
        const previous = room.get(peerId);
        if (previous && previous.ws !== ws) {
          previous.ws.terminate();
          room.delete(peerId);
        }

        if (room.size >= 6) {
          sendJson(ws, { type: 'error', message: 'This pairing room is full (max 6 devices).' });
          return;
        }

        const displayName = sanitizeString(msg.displayName, 48) || 'Device';
        const emailHint = sanitizeString(msg.emailHint, 80);
        const deviceLabel = sanitizeString(msg.deviceLabel, 48) || 'Browser';

        const peer: PeerRecord = {
          ws,
          peerId,
          roomId,
          displayName,
          emailHint,
          deviceLabel,
          joinedAt: Date.now(),
          isAlive: true,
        };

        const existingPeers = Array.from(room.values()).map(getPublicPeer);
        room.set(peerId, peer);
        currentPeer = peer;

        sendJson(ws, {
          type: 'room:state',
          roomId,
          peers: existingPeers,
        });

        for (const member of room.values()) {
          if (member.peerId !== peerId) {
            sendJson(member.ws, {
              type: 'peer:joined',
              peer: getPublicPeer(peer),
            });
          }
        }
        return;
      }

      if (type === 'leave') {
        if (currentPeer) {
          removePeerFromRoom(currentPeer);
          currentPeer = null;
        }
        return;
      }

      if (!currentPeer) {
        return;
      }

      const room = rooms.get(currentPeer.roomId);
      if (!room) return;

      if (type === 'signal') {
        const targetId = sanitizeString(msg.targetId, 64);
        const target = room.get(targetId);
        if (target) {
          sendJson(target.ws, {
            type: 'signal',
            fromId: currentPeer.peerId,
            signal: msg.signal,
          });
        }
        return;
      }

      if (
        type === 'relay:meta' ||
        type === 'relay:chunk' ||
        type === 'relay:done' ||
        type === 'relay:ack' ||
        type === 'relay:batch-start' ||
        type === 'relay:batch-done'
      ) {
        const targetId = sanitizeString(msg.targetId, 64);
        const payload = {
          ...msg,
          fromId: currentPeer.peerId,
          senderEmail: currentPeer.emailHint,
        };

        if (targetId) {
          const target = room.get(targetId);
          if (target) {
            sendJson(target.ws, payload);
          }
        } else {
          for (const member of room.values()) {
            if (member.peerId !== currentPeer.peerId) {
              sendJson(member.ws, payload);
            }
          }
        }
      }
    });

    ws.on('close', () => {
      if (currentPeer) {
        removePeerFromRoom(currentPeer);
        currentPeer = null;
      }
    });

    ws.on('error', () => {
      if (currentPeer) {
        removePeerFromRoom(currentPeer);
        currentPeer = null;
      }
    });
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`PhotoBeam server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
