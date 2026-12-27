import Peer, { type DataConnection } from 'peerjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  PeerInfo,
  QualityMode,
  QueuedPhoto,
  ReceivedPhoto,
  TransferProgressState,
} from '../types';
import {
  getDeviceLabel,
  getDisplayNameFromEmail,
  prepareFileForTransfer,
} from '../utils/format';

const CHUNK_SIZE = 64 * 1024;
const MAX_BUFFERED = 1024 * 1024;

interface SessionConfig {
  myPeerId: string;
  targetPeerId?: string;
  pairCode: string;
}

interface IncomingBuffer {
  fileId: string;
  name: string;
  size: number;
  type: string;
  senderEmail: string;
  chunks: BlobPart[];
  receivedBytes: number;
  fileIndex: number;
  totalFiles: number;
  startedAt: number;
}

interface UseP2PTransferOptions {
  session: SessionConfig | null;
  myEmail: string;
  onPhotoReceived: (photo: ReceivedPhoto) => void;
  onBatchSent: (info: {
    fileCount: number;
    totalBytes: number;
    sampleNames: string[];
    peerEmail: string;
  }) => void;
  onBatchReceived: (info: {
    fileCount: number;
    totalBytes: number;
    sampleNames: string[];
    senderEmail: string;
  }) => void;
  onNotice: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

export function useP2PTransfer({
  session,
  myEmail,
  onPhotoReceived,
  onBatchSent,
  onBatchReceived,
  onNotice,
}: UseP2PTransferOptions) {
  const peerRef = useRef<Peer | null>(null);
  const connsRef = useRef<Map<string, DataConnection>>(new Map());
  const retryTimerRef = useRef<number | null>(null);
  const incomingRef = useRef<Map<string, IncomingBuffer>>(new Map());
  const activeFileIdRef = useRef<string | null>(null);
  const batchRef = useRef<{ count: number; bytes: number; names: string[]; senderEmail: string }>({
    count: 0,
    bytes: 0,
    names: [],
    senderEmail: '',
  });

  const callbacksRef = useRef({ onPhotoReceived, onBatchSent, onBatchReceived, onNotice, myEmail });
  callbacksRef.current = { onPhotoReceived, onBatchSent, onBatchReceived, onNotice, myEmail };

  const [brokerState, setBrokerState] = useState<'idle' | 'connecting' | 'ready' | 'error'>('idle');
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [activePeerId, setActivePeerId] = useState<string>('');
  const [isSending, setIsSending] = useState(false);
  const [progress, setProgress] = useState<TransferProgressState>({
    active: false,
    direction: 'send',
    fileName: '',
    fileIndex: 0,
    totalFiles: 0,
    bytesTransferred: 0,
    totalBytes: 0,
    speedBps: 0,
  });

  const finalizeFile = useCallback((buf: IncomingBuffer) => {
    const blob = new Blob(buf.chunks, { type: buf.type || 'image/jpeg' });
    const url = URL.createObjectURL(blob);
    callbacksRef.current.onPhotoReceived({
      id: buf.fileId,
      name: buf.name,
      size: blob.size,
      type: blob.type || 'image/jpeg',
      blob,
      url,
      senderEmail: buf.senderEmail || 'Connected device',
      receivedAt: Date.now(),
      saved: false,
    });

    batchRef.current.count += 1;
    batchRef.current.bytes += blob.size;
    if (batchRef.current.names.length < 4) batchRef.current.names.push(buf.name);
    batchRef.current.senderEmail = buf.senderEmail || 'Connected device';

    incomingRef.current.delete(buf.fileId);

    if (buf.fileIndex >= buf.totalFiles) {
      const done = { ...batchRef.current };
      batchRef.current = { count: 0, bytes: 0, names: [], senderEmail: '' };
      setProgress((prev) => ({ ...prev, active: false }));
      if (done.count > 0) {
        callbacksRef.current.onBatchReceived({
          fileCount: done.count,
          totalBytes: done.bytes,
          sampleNames: [...done.names],
          senderEmail: done.senderEmail,
        });
      }
    }
  }, []);

  const attachConnection = useCallback(
    (conn: DataConnection) => {
      const remoteId = conn.peer;
      const existing = connsRef.current.get(remoteId);
      if (existing && existing.open && existing !== conn) {
        return;
      }

      connsRef.current.set(remoteId, conn);

      const upsertPeer = (state: PeerInfo['connectionState'], info?: Partial<PeerInfo>) => {
        setPeers((prev) => {
          const found = prev.find((p) => p.peerId === remoteId);
          if (found) {
            return prev.map((p) =>
              p.peerId === remoteId ? { ...p, ...info, connectionState: state } : p
            );
          }
          return [
            ...prev,
            {
              peerId: remoteId,
              displayName: info?.displayName || 'Connected device',
              emailHint: info?.emailHint || '',
              deviceLabel: info?.deviceLabel || 'Web Device',
              connectionState: state,
            },
          ];
        });
      };

      upsertPeer('connecting');

      conn.on('open', () => {
        upsertPeer('connected');
        conn.send(
          JSON.stringify({
            kind: 'hello',
            displayName: getDisplayNameFromEmail(callbacksRef.current.myEmail),
            emailHint: callbacksRef.current.myEmail.trim(),
            deviceLabel: getDeviceLabel(),
          })
        );
        callbacksRef.current.onNotice('Phone connected directly via P2P.', 'success');
      });

      conn.on('data', (raw: unknown) => {
        if (typeof raw === 'string') {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(raw) as Record<string, unknown>;
          } catch {
            return;
          }

          if (msg.kind === 'hello') {
            upsertPeer('connected', {
              displayName: String(msg.displayName || 'Connected device'),
              emailHint: String(msg.emailHint || ''),
              deviceLabel: String(msg.deviceLabel || 'Web Device'),
            });
            return;
          }

          if (msg.kind === 'file-meta') {
            const fileId = String(msg.fileId || crypto.randomUUID());
            activeFileIdRef.current = fileId;
            const buf: IncomingBuffer = {
              fileId,
              name: String(msg.name || 'photo.jpg'),
              size: Number(msg.size) || 0,
              type: String(msg.typeName || 'image/jpeg'),
              senderEmail: String(msg.senderEmail || 'Connected device'),
              chunks: [],
              receivedBytes: 0,
              fileIndex: Number(msg.fileIndex) || 1,
              totalFiles: Number(msg.totalFiles) || 1,
              startedAt: performance.now(),
            };
            incomingRef.current.set(fileId, buf);
            setProgress({
              active: true,
              direction: 'receive',
              fileName: buf.name,
              fileIndex: buf.fileIndex,
              totalFiles: buf.totalFiles,
              bytesTransferred: 0,
              totalBytes: buf.size,
              speedBps: 0,
            });
            return;
          }

          if (msg.kind === 'file-done') {
            const fileId = String(msg.fileId || activeFileIdRef.current || '');
            activeFileIdRef.current = null;
            const buf = incomingRef.current.get(fileId);
            if (buf) finalizeFile(buf);
          }
          return;
        }

        let chunk: ArrayBuffer | null = null;
        if (raw instanceof ArrayBuffer) {
          chunk = raw;
        } else if (ArrayBuffer.isView(raw)) {
          const copy = new Uint8Array(raw.byteLength);
          copy.set(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
          chunk = copy.buffer;
        }

        if (chunk && activeFileIdRef.current) {
          const buf = incomingRef.current.get(activeFileIdRef.current);
          if (!buf) return;
          buf.chunks.push(chunk);
          buf.receivedBytes += chunk.byteLength;
          const elapsedSec = Math.max(0.05, (performance.now() - buf.startedAt) / 1000);
          setProgress({
            active: true,
            direction: 'receive',
            fileName: buf.name,
            fileIndex: buf.fileIndex,
            totalFiles: buf.totalFiles,
            bytesTransferred: buf.receivedBytes,
            totalBytes: buf.size,
            speedBps: buf.receivedBytes / elapsedSec,
          });
        }
      });

      const handleClose = () => {
        if (connsRef.current.get(remoteId) === conn) {
          connsRef.current.delete(remoteId);
          setPeers((prev) => prev.filter((p) => p.peerId !== remoteId));
        }
      };

      conn.on('close', handleClose);
      conn.on('error', handleClose);
    },
    [finalizeFile]
  );

  useEffect(() => {
    if (!session) {
      setBrokerState('idle');
      setPeers([]);
      setActivePeerId('');
      return;
    }

    let cancelled = false;
    setBrokerState('connecting');

    const dialTarget = (peer: Peer, targetId: string) => {
      if (cancelled || !peer || peer.destroyed) return;
      const existing = connsRef.current.get(targetId);
      if (existing && existing.open) return;
      try {
        const conn = peer.connect(targetId, { reliable: true, serialization: 'raw' });
        attachConnection(conn);
      } catch {
        // will retry on timer
      }
    };

    const peer = new Peer(session.myPeerId, {
      debug: 0,
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ],
      },
    });
    peerRef.current = peer;

    peer.on('open', (id) => {
      if (cancelled) return;
      setActivePeerId(id);
      setBrokerState('ready');

      if (session.targetPeerId && session.targetPeerId !== id) {
        dialTarget(peer, session.targetPeerId);
        // Gentle retry until the other device opens the site
        retryTimerRef.current = window.setInterval(() => {
          if (cancelled || peer.destroyed) return;
          const hasOpen = Array.from(connsRef.current.values()).some((c) => c.open);
          if (!hasOpen && session.targetPeerId) {
            dialTarget(peer, session.targetPeerId);
          }
        }, 4500);
      }
    });

    peer.on('connection', (conn) => {
      if (cancelled) {
        conn.close();
        return;
      }
      attachConnection(conn);
    });

    peer.on('error', (err) => {
      if (cancelled) return;
      // "peer-unavailable" is normal while waiting for the other person to open the site
      if (err.type === 'peer-unavailable') {
        return;
      }
      if (err.type === 'unavailable-id') {
        // If same tab/pair ID is already active in another window, generate a fresh listener ID
        callbacksRef.current.onNotice(
          'This pair is already open in another tab. Reconnecting with a fresh session…',
          'info'
        );
        return;
      }
      setBrokerState('error');
    });

    return () => {
      cancelled = true;
      if (retryTimerRef.current !== null) {
        clearInterval(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      for (const conn of connsRef.current.values()) {
        try {
          conn.close();
        } catch {
          // ignore
        }
      }
      connsRef.current.clear();
      setPeers([]);
      try {
        peer.destroy();
      } catch {
        // ignore
      }
      peerRef.current = null;
    };
  }, [session, attachConnection]);

  const sendPhotos = useCallback(
    async (
      items: QueuedPhoto[],
      quality: QualityMode,
      peerEmailFallback: string,
      onItemUpdate: (id: string, status: QueuedPhoto['status'], pct: number) => void
    ): Promise<boolean> => {
      const openConns = Array.from(connsRef.current.values()).filter((c) => c.open);
      if (openConns.length === 0) {
        callbacksRef.current.onNotice(
          'Other device is not connected yet. Open this site on the second phone first.',
          'error'
        );
        return false;
      }

      setIsSending(true);
      let totalBytesSent = 0;

      try {
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          onItemUpdate(item.id, 'sending', 0);

          const blob = await prepareFileForTransfer(item.file, quality);
          const buffer = await blob.arrayBuffer();
          const fileId = crypto.randomUUID();
          const startedAt = performance.now();

          const meta = JSON.stringify({
            kind: 'file-meta',
            fileId,
            name: item.name,
            size: buffer.byteLength,
            typeName: blob.type || item.type || 'image/jpeg',
            senderEmail: callbacksRef.current.myEmail.trim() || 'Connected device',
            fileIndex: i + 1,
            totalFiles: items.length,
          });

          for (const conn of openConns) {
            conn.send(meta);
          }

          let offset = 0;
          while (offset < buffer.byteLength) {
            const end = Math.min(offset + CHUNK_SIZE, buffer.byteLength);
            const slice = buffer.slice(offset, end);

            for (const conn of openConns) {
              const dc = conn.dataChannel as RTCDataChannel | undefined;
              while (dc && dc.bufferedAmount > MAX_BUFFERED && conn.open) {
                await new Promise((r) => setTimeout(r, 20));
              }
              if (conn.open) {
                conn.send(slice);
              }
            }

            offset = end;
            const pct = Math.round((offset / buffer.byteLength) * 100);
            const elapsedSec = Math.max(0.05, (performance.now() - startedAt) / 1000);
            onItemUpdate(item.id, 'sending', pct);
            setProgress({
              active: true,
              direction: 'send',
              fileName: item.name,
              fileIndex: i + 1,
              totalFiles: items.length,
              bytesTransferred: offset,
              totalBytes: buffer.byteLength,
              speedBps: offset / elapsedSec,
            });
          }

          const done = JSON.stringify({ kind: 'file-done', fileId });
          for (const conn of openConns) {
            if (conn.open) conn.send(done);
          }

          totalBytesSent += buffer.byteLength;
          onItemUpdate(item.id, 'sent', 100);
        }

        const primaryPeer = peers.find((p) => p.connectionState === 'connected');
        callbacksRef.current.onBatchSent({
          fileCount: items.length,
          totalBytes: totalBytesSent,
          sampleNames: items.slice(0, 4).map((x) => x.name),
          peerEmail: primaryPeer?.emailHint || peerEmailFallback || 'Connected device',
        });

        callbacksRef.current.onNotice(
          `${items.length} photo${items.length === 1 ? '' : 's'} sent directly!`,
          'success'
        );
        return true;
      } catch {
        callbacksRef.current.onNotice(
          'Transfer interrupted. Keep both tabs open and try again.',
          'error'
        );
        return false;
      } finally {
        setIsSending(false);
        setProgress((prev) => ({ ...prev, active: false }));
      }
    },
    [peers]
  );

  const connectedPeers = peers.filter((p) => p.connectionState === 'connected');

  return {
    brokerState,
    activePeerId,
    peers,
    connectedCount: connectedPeers.length,
    isSending,
    progress,
    sendPhotos,
  };
}
