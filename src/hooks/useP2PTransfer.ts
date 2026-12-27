import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  PeerInfo,
  QualityMode,
  QueuedPhoto,
  ReceivedPhoto,
  TransferProgressState,
  TransportPath,
} from '../types';
import {
  arrayBufferToBase64,
  base64ToUint8Array,
  getDeviceLabel,
  getDisplayNameFromEmail,
  prepareFileForTransfer,
} from '../utils/format';

const WEBRTC_CHUNK_SIZE = 64 * 1024;
const RELAY_CHUNK_SIZE = 48 * 1024;
const MAX_BUFFERED_AMOUNT = 1024 * 1024;

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

interface IncomingFileBuffer {
  fileId: string;
  name: string;
  size: number;
  type: string;
  senderEmail: string;
  transport: TransportPath;
  chunks: BlobPart[];
  receivedBytes: number;
  fileIndex: number;
  totalFiles: number;
  startedAt: number;
}

interface UseP2PTransferOptions {
  roomId: string;
  myEmail: string;
  onPhotoReceived: (photo: ReceivedPhoto) => void;
  onBatchSent: (info: {
    fileCount: number;
    totalBytes: number;
    transport: TransportPath;
    sampleNames: string[];
    peerEmail: string;
  }) => void;
  onBatchReceived: (info: {
    fileCount: number;
    totalBytes: number;
    transport: TransportPath;
    sampleNames: string[];
    senderEmail: string;
  }) => void;
  onNotice: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

function getOrCreatePeerId(): string {
  const key = 'photobeam_peer_id';
  try {
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const created = `pb_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    sessionStorage.setItem(key, created);
    return created;
  } catch {
    return `pb_${Math.random().toString(36).slice(2, 14)}`;
  }
}

export function useP2PTransfer({
  roomId,
  myEmail,
  onPhotoReceived,
  onBatchSent,
  onBatchReceived,
  onNotice,
}: UseP2PTransferOptions) {
  const peerIdRef = useRef<string>(getOrCreatePeerId());
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const intentionallyClosedRef = useRef<boolean>(false);

  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const dcsRef = useRef<Map<string, RTCDataChannel>>(new Map());
  const incomingRef = useRef<Map<string, IncomingFileBuffer>>(new Map());
  const incomingBatchRef = useRef<{
    count: number;
    bytes: number;
    names: string[];
    senderEmail: string;
    transport: TransportPath;
  }>({ count: 0, bytes: 0, names: [], senderEmail: '', transport: 'webrtc' });

  const callbacksRef = useRef({
    onPhotoReceived,
    onBatchSent,
    onBatchReceived,
    onNotice,
  });
  callbacksRef.current = { onPhotoReceived, onBatchSent, onBatchReceived, onNotice };

  const [socketState, setSocketState] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const [peers, setPeers] = useState<PeerInfo[]>([]);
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
    transport: 'webrtc',
  });

  const updatePeerConnState = useCallback(
    (targetId: string, connectionState: PeerInfo['connectionState']) => {
      setPeers((prev) =>
        prev.map((p) => (p.peerId === targetId ? { ...p, connectionState } : p))
      );
    },
    []
  );

  const sendSignal = useCallback((targetId: string, signal: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'signal', targetId, signal }));
    }
  }, []);

  const finalizeIncomingFile = useCallback((buf: IncomingFileBuffer) => {
    const blob = new Blob(buf.chunks, { type: buf.type || 'image/jpeg' });
    const url = URL.createObjectURL(blob);
    const photo: ReceivedPhoto = {
      id: buf.fileId,
      name: buf.name,
      size: blob.size,
      type: blob.type || 'image/jpeg',
      blob,
      url,
      senderEmail: buf.senderEmail || 'Paired device',
      receivedAt: Date.now(),
      transport: buf.transport,
      saved: false,
    };

    callbacksRef.current.onPhotoReceived(photo);

    const batch = incomingBatchRef.current;
    batch.count += 1;
    batch.bytes += blob.size;
    if (batch.names.length < 4) batch.names.push(buf.name);
    batch.senderEmail = photo.senderEmail;
    batch.transport = buf.transport;

    incomingRef.current.delete(buf.fileId);

    if (buf.fileIndex >= buf.totalFiles) {
      const completedCount = batch.count;
      const completedBytes = batch.bytes;
      const sampleNames = [...batch.names];
      const senderEmail = batch.senderEmail;
      const transport = batch.transport;
      incomingBatchRef.current = {
        count: 0,
        bytes: 0,
        names: [],
        senderEmail: '',
        transport: 'webrtc',
      };
      setProgress((prev) => ({ ...prev, active: false }));
      if (completedCount > 0) {
        callbacksRef.current.onBatchReceived({
          fileCount: completedCount,
          totalBytes: completedBytes,
          transport,
          sampleNames,
          senderEmail,
        });
      }
    }
  }, []);

  const handleControlMessage = useCallback(
    (msg: Record<string, unknown>, transport: TransportPath) => {
      const kind = msg.kind ?? msg.type;
      if (kind === 'file-meta' || kind === 'relay:meta') {
        const fileId = String(msg.fileId || crypto.randomUUID());
        const name = String(msg.name || 'photo.jpg');
        const size = Number(msg.size) || 0;
        const type = String(msg.typeName || msg.mimeType || 'image/jpeg');
        const senderEmail = String(msg.senderEmail || 'Paired device');
        const fileIndex = Number(msg.fileIndex) || 1;
        const totalFiles = Number(msg.totalFiles) || 1;

        incomingRef.current.set(fileId, {
          fileId,
          name,
          size,
          type,
          senderEmail,
          transport,
          chunks: [],
          receivedBytes: 0,
          fileIndex,
          totalFiles,
          startedAt: performance.now(),
        });

        setProgress({
          active: true,
          direction: 'receive',
          fileName: name,
          fileIndex,
          totalFiles,
          bytesTransferred: 0,
          totalBytes: size,
          speedBps: 0,
          transport,
        });
        return;
      }

      if (kind === 'file-done' || kind === 'relay:done') {
        const fileId = String(msg.fileId || '');
        const buf = incomingRef.current.get(fileId);
        if (buf) {
          finalizeIncomingFile(buf);
        }
        return;
      }

      if (kind === 'relay:chunk') {
        const fileId = String(msg.fileId || '');
        const data = typeof msg.data === 'string' ? msg.data : '';
        const buf = incomingRef.current.get(fileId);
        if (!buf || !data) return;
        const bytes = base64ToUint8Array(data);
        buf.chunks.push(bytes);
        buf.receivedBytes += bytes.byteLength;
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
          transport: 'relay',
        });
      }
    },
    [finalizeIncomingFile]
  );

  const attachDataChannel = useCallback(
    (targetId: string, dc: RTCDataChannel) => {
      dc.binaryType = 'arraybuffer';
      dc.bufferedAmountLowThreshold = 256 * 1024;
      dcsRef.current.set(targetId, dc);

      let activeBinaryFileId: string | null = null;

      dc.onopen = () => {
        updatePeerConnState(targetId, 'connected');
      };

      dc.onclose = () => {
        dcsRef.current.delete(targetId);
        updatePeerConnState(targetId, 'relay');
      };

      dc.onerror = () => {
        updatePeerConnState(targetId, 'relay');
      };

      dc.onmessage = (event) => {
        if (typeof event.data === 'string') {
          try {
            const parsed = JSON.parse(event.data) as Record<string, unknown>;
            if (parsed.kind === 'file-meta' && typeof parsed.fileId === 'string') {
              activeBinaryFileId = parsed.fileId;
            } else if (parsed.kind === 'file-done') {
              activeBinaryFileId = null;
            }
            handleControlMessage(parsed, 'webrtc');
          } catch {
            // ignore malformed frame
          }
          return;
        }

        if (event.data instanceof ArrayBuffer && activeBinaryFileId) {
          const buf = incomingRef.current.get(activeBinaryFileId);
          if (!buf) return;
          buf.chunks.push(event.data);
          buf.receivedBytes += event.data.byteLength;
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
            transport: 'webrtc',
          });
        }
      };
    },
    [handleControlMessage, updatePeerConnState]
  );

  const cleanupPeerConnection = useCallback((targetId: string) => {
    const dc = dcsRef.current.get(targetId);
    if (dc) {
      dc.onopen = null;
      dc.onclose = null;
      dc.onmessage = null;
      dc.onerror = null;
      try {
        dc.close();
      } catch {
        // ignore
      }
      dcsRef.current.delete(targetId);
    }
    const pc = pcsRef.current.get(targetId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ondatachannel = null;
      pc.onconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        // ignore
      }
      pcsRef.current.delete(targetId);
    }
  }, []);

  const createPeerConnection = useCallback(
    (targetId: string, initiator: boolean): RTCPeerConnection => {
      cleanupPeerConnection(targetId);
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcsRef.current.set(targetId, pc);
      updatePeerConnState(targetId, 'connecting');

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSignal(targetId, {
            kind: 'ice',
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        if (state === 'connected') {
          const dc = dcsRef.current.get(targetId);
          if (dc && dc.readyState === 'open') {
            updatePeerConnState(targetId, 'connected');
          }
        } else if (state === 'failed' || state === 'disconnected' || state === 'closed') {
          updatePeerConnState(targetId, 'relay');
        }
      };

      pc.ondatachannel = (event) => {
        attachDataChannel(targetId, event.channel);
      };

      if (initiator) {
        const dc = pc.createDataChannel('photobeam', { ordered: true });
        attachDataChannel(targetId, dc);
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer))
          .then(() => {
            if (pc.localDescription) {
              sendSignal(targetId, {
                kind: 'offer',
                sdp: pc.localDescription.toJSON(),
              });
            }
          })
          .catch(() => {
            updatePeerConnState(targetId, 'relay');
          });
      }

      return pc;
    },
    [attachDataChannel, cleanupPeerConnection, sendSignal, updatePeerConnState]
  );

  // Connect WebSocket signaling whenever roomId is active
  useEffect(() => {
    if (!roomId) {
      setSocketState('disconnected');
      setPeers([]);
      return;
    }

    intentionallyClosedRef.current = false;

    const connect = () => {
      if (intentionallyClosedRef.current) return;
      setSocketState('connecting');

      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${protocol}://${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectAttemptRef.current = 0;
        setSocketState('connected');
        ws.send(
          JSON.stringify({
            type: 'join',
            roomId,
            peerId: peerIdRef.current,
            displayName: getDisplayNameFromEmail(myEmail),
            emailHint: myEmail.trim(),
            deviceLabel: getDeviceLabel(),
          })
        );
      };

      ws.onmessage = async (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = msg.type;
        if (type === 'room:state') {
          const list = Array.isArray(msg.peers) ? (msg.peers as PeerInfo[]) : [];
          setPeers(list.map((p) => ({ ...p, connectionState: 'connecting' })));
          // If an existing peer has a smaller peerId, we let the peer with greater ID initiate
          for (const remote of list) {
            if (peerIdRef.current > remote.peerId) {
              createPeerConnection(remote.peerId, true);
            }
          }
          return;
        }

        if (type === 'peer:joined') {
          const remote = msg.peer as PeerInfo | undefined;
          if (!remote || !remote.peerId) return;
          setPeers((prev) => {
            if (prev.some((p) => p.peerId === remote.peerId)) return prev;
            return [...prev, { ...remote, connectionState: 'connecting' }];
          });
          callbacksRef.current.onNotice(
            `${remote.emailHint || remote.displayName} joined your room.`,
            'info'
          );
          if (peerIdRef.current > remote.peerId) {
            createPeerConnection(remote.peerId, true);
          }
          return;
        }

        if (type === 'peer:left') {
          const leftId = String(msg.peerId || '');
          cleanupPeerConnection(leftId);
          setPeers((prev) => prev.filter((p) => p.peerId !== leftId));
          return;
        }

        if (type === 'signal') {
          const fromId = String(msg.fromId || '');
          const signal = msg.signal as Record<string, unknown> | undefined;
          if (!fromId || !signal) return;

          const kind = signal.kind;
          if (kind === 'offer' && signal.sdp) {
            const pc = createPeerConnection(fromId, false);
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp as RTCSessionDescriptionInit));
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              if (pc.localDescription) {
                sendSignal(fromId, { kind: 'answer', sdp: pc.localDescription.toJSON() });
              }
            } catch {
              updatePeerConnState(fromId, 'relay');
            }
            return;
          }

          const pc = pcsRef.current.get(fromId);
          if (!pc) return;
          if (kind === 'answer' && signal.sdp) {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp as RTCSessionDescriptionInit));
            } catch {
              updatePeerConnState(fromId, 'relay');
            }
            return;
          }

          if (kind === 'ice' && signal.candidate) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(signal.candidate as RTCIceCandidateInit));
            } catch {
              // Ignore stale ICE candidates
            }
          }
          return;
        }

        if (type === 'relay:meta' || type === 'relay:chunk' || type === 'relay:done') {
          handleControlMessage(msg, 'relay');
          return;
        }

        if (type === 'error' && typeof msg.message === 'string') {
          callbacksRef.current.onNotice(msg.message, 'error');
        }
      };

      ws.onclose = () => {
        setSocketState('disconnected');
        for (const id of Array.from(pcsRef.current.keys())) {
          cleanupPeerConnection(id);
        }
        if (!intentionallyClosedRef.current) {
          const delay = Math.min(8000, 1000 * Math.pow(2, reconnectAttemptRef.current));
          reconnectAttemptRef.current += 1;
          reconnectTimerRef.current = window.setTimeout(connect, delay);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      intentionallyClosedRef.current = true;
      if (reconnectTimerRef.current !== null) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      const ws = wsRef.current;
      if (ws) {
        try {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'leave' }));
          }
          ws.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
      for (const id of Array.from(pcsRef.current.keys())) {
        cleanupPeerConnection(id);
      }
      setPeers([]);
    };
  }, [roomId, myEmail, cleanupPeerConnection, createPeerConnection, handleControlMessage, sendSignal, updatePeerConnState]);

  const sendPhotos = useCallback(
    async (
      items: QueuedPhoto[],
      quality: QualityMode,
      peerEmailFallback: string,
      onItemUpdate: (id: string, status: QueuedPhoto['status'], progress: number) => void
    ): Promise<boolean> => {
      if (items.length === 0) return false;
      const ws = wsRef.current;
      const openDataChannels = Array.from(dcsRef.current.entries()).filter(
        ([, dc]) => dc.readyState === 'open'
      );

      if (peers.length === 0) {
        callbacksRef.current.onNotice(
          'Waiting for the other device to join this room first.',
          'error'
        );
        return false;
      }

      const useWebRTC = openDataChannels.length > 0;
      if (!useWebRTC && (!ws || ws.readyState !== WebSocket.OPEN)) {
        callbacksRef.current.onNotice(
          'Connection lost. Reconnecting to the pairing room...',
          'error'
        );
        return false;
      }

      const transport: TransportPath = useWebRTC ? 'webrtc' : 'relay';
      setIsSending(true);
      let totalBytesSent = 0;

      try {
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          onItemUpdate(item.id, 'sending', 0);

          const blobToSend = await prepareFileForTransfer(item.file, quality);
          const buffer = await blobToSend.arrayBuffer();
          const fileId = crypto.randomUUID();
          const startedAt = performance.now();
          const fileMeta = {
            fileId,
            name: item.name,
            size: buffer.byteLength,
            typeName: blobToSend.type || item.type || 'image/jpeg',
            senderEmail: myEmail.trim() || 'Paired device',
            fileIndex: i + 1,
            totalFiles: items.length,
          };

          setProgress({
            active: true,
            direction: 'send',
            fileName: item.name,
            fileIndex: i + 1,
            totalFiles: items.length,
            bytesTransferred: 0,
            totalBytes: buffer.byteLength,
            speedBps: 0,
            transport,
          });

          if (useWebRTC) {
            for (const [, dc] of openDataChannels) {
              dc.send(JSON.stringify({ kind: 'file-meta', ...fileMeta }));
            }

            let offset = 0;
            while (offset < buffer.byteLength) {
              const end = Math.min(offset + WEBRTC_CHUNK_SIZE, buffer.byteLength);
              const slice = buffer.slice(offset, end);

              for (const [, dc] of openDataChannels) {
                if (dc.bufferedAmount > MAX_BUFFERED_AMOUNT) {
                  await new Promise<void>((resolve) => {
                    const handler = () => {
                      dc.removeEventListener('bufferedamountlow', handler);
                      resolve();
                    };
                    dc.addEventListener('bufferedamountlow', handler);
                    setTimeout(handler, 120);
                  });
                }
                if (dc.readyState === 'open') {
                  dc.send(slice);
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
                transport: 'webrtc',
              });
            }

            for (const [, dc] of openDataChannels) {
              if (dc.readyState === 'open') {
                dc.send(JSON.stringify({ kind: 'file-done', fileId }));
              }
            }
          } else if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'relay:meta', ...fileMeta }));

            let offset = 0;
            while (offset < buffer.byteLength) {
              const end = Math.min(offset + RELAY_CHUNK_SIZE, buffer.byteLength);
              const slice = buffer.slice(offset, end);
              const base64 = arrayBufferToBase64(slice);

              if (ws.bufferedAmount > MAX_BUFFERED_AMOUNT) {
                await new Promise((r) => setTimeout(r, 40));
              }

              ws.send(
                JSON.stringify({
                  type: 'relay:chunk',
                  fileId,
                  data: base64,
                })
              );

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
                transport: 'relay',
              });

              // Small yield to keep mobile UI smooth during large batches
              if ((offset / RELAY_CHUNK_SIZE) % 6 === 0) {
                await new Promise((r) => setTimeout(r, 0));
              }
            }

            ws.send(JSON.stringify({ type: 'relay:done', fileId }));
          }

          totalBytesSent += buffer.byteLength;
          onItemUpdate(item.id, 'sent', 100);
        }

        const primaryPeerEmail =
          peers[0]?.emailHint || peerEmailFallback || 'Paired device';

        callbacksRef.current.onBatchSent({
          fileCount: items.length,
          totalBytes: totalBytesSent,
          transport,
          sampleNames: items.slice(0, 4).map((x) => x.name),
          peerEmail: primaryPeerEmail,
        });

        callbacksRef.current.onNotice(
          `${items.length} photo${items.length === 1 ? '' : 's'} beamed via ${
            transport === 'webrtc' ? 'direct P2P' : 'live room relay'
          }.`,
          'success'
        );
        return true;
      } catch (err) {
        console.error('Transfer failed:', err);
        callbacksRef.current.onNotice(
          'Transfer interrupted. Keep both screens open and try again.',
          'error'
        );
        return false;
      } finally {
        setIsSending(false);
        setProgress((prev) => ({ ...prev, active: false }));
      }
    },
    [myEmail, peers]
  );

  const hasDirectWebRTC = peers.some((p) => p.connectionState === 'connected');

  return {
    socketState,
    peers,
    hasDirectWebRTC,
    isSending,
    progress,
    sendPhotos,
  };
}
