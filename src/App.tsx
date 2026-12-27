/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WifiOff, X } from 'lucide-react';
import { BottomNav } from './components/BottomNav';
import { HistoryView } from './components/HistoryView';
import { InstallView } from './components/InstallView';
import { PairPanel } from './components/PairPanel';
import { PhotoComposer } from './components/PhotoComposer';
import { PhotosTray } from './components/PhotosTray';
import { QrModal } from './components/QrModal';
import { TopNav } from './components/TopNav';
import { useP2PTransfer } from './hooks/useP2PTransfer';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import type {
  AppTab,
  HistoryRecord,
  QualityMode,
  QueuedPhoto,
  ReceivedPhoto,
  SavedPair,
  TransferMode,
} from './types';
import {
  buildGmailComposeHref,
  buildZipFromBlobs,
  deriveRoomCodeFromEmails,
  downloadBlob,
  formatBytes,
  generateRandomRoomCode,
  isValidEmail,
  normalizeEmail,
  receivedToFile,
  shareFilesNative,
} from './utils/format';

const STORAGE_KEYS = {
  myEmail: 'photobeam_my_email',
  peerEmail: 'photobeam_peer_email',
  savedPairs: 'photobeam_saved_pairs',
  history: 'photobeam_history',
  autoSave: 'photobeam_auto_save',
};

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface ToastState {
  message: string;
  tone: 'info' | 'success' | 'error';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('transfer');
  const [mode, setMode] = useState<TransferMode>('p2p');
  const [quality, setQuality] = useState<QualityMode>('original');

  const [myEmail, setMyEmail] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.myEmail) || '';
    } catch {
      return '';
    }
  });
  const [peerEmail, setPeerEmail] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.peerEmail) || '';
    } catch {
      return '';
    }
  });

  const [roomCode, setRoomCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('room');
    return fromUrl ? fromUrl.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24) : '';
  });
  const [customCodeInput, setCustomCodeInput] = useState('');

  const [savedPairs, setSavedPairs] = useState<SavedPair[]>(() =>
    readJsonStorage<SavedPair[]>(STORAGE_KEYS.savedPairs, [])
  );
  const [history, setHistory] = useState<HistoryRecord[]>(() =>
    readJsonStorage<HistoryRecord[]>(STORAGE_KEYS.history, [])
  );
  const [autoSave, setAutoSave] = useState<boolean>(() =>
    readJsonStorage<boolean>(STORAGE_KEYS.autoSave, false)
  );

  const [queuedPhotos, setQueuedPhotos] = useState<QueuedPhoto[]>([]);
  const [receivedPhotos, setReceivedPhotos] = useState<ReceivedPhoto[]>([]);

  const [qrOpen, setQrOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [isBuildingZip, setIsBuildingZip] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const autoSaveRef = useRef(autoSave);
  autoSaveRef.current = autoSave;

  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();

  const showNotice = useCallback((message: string, tone: ToastState['tone'] = 'info') => {
    setToast({ message, tone });
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Persist user preferences and records
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.myEmail, myEmail);
    } catch {
      // ignore storage errors
    }
  }, [myEmail]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.peerEmail, peerEmail);
    } catch {
      // ignore
    }
  }, [peerEmail]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.savedPairs, JSON.stringify(savedPairs.slice(0, 12)));
    } catch {
      // ignore
    }
  }, [savedPairs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(history.slice(0, 80)));
    } catch {
      // ignore
    }
  }, [history]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.autoSave, JSON.stringify(autoSave));
    } catch {
      // ignore
    }
  }, [autoSave]);

  const appendHistory = useCallback((record: Omit<HistoryRecord, 'id' | 'timestamp'>) => {
    const entry: HistoryRecord = {
      ...record,
      id: crypto.randomUUID(),
      timestamp: Date.now(),
    };
    setHistory((prev) => [entry, ...prev].slice(0, 80));
  }, []);

  const rememberPair = useCallback((fromEmail: string, toEmail: string) => {
    const from = normalizeEmail(fromEmail);
    const to = normalizeEmail(toEmail);
    if (!isValidEmail(from) || !isValidEmail(to)) return;
    setSavedPairs((prev) => {
      const next = prev.filter((p) => !(p.myEmail === from && p.peerEmail === to));
      return [{ myEmail: from, peerEmail: to, lastUsed: Date.now() }, ...next].slice(0, 10);
    });
  }, []);

  const handlePhotoReceived = useCallback((photo: ReceivedPhoto) => {
    setReceivedPhotos((prev) => {
      if (prev.some((p) => p.id === photo.id)) return prev;
      return [{ ...photo, saved: autoSaveRef.current }, ...prev];
    });
    if (autoSaveRef.current) {
      downloadBlob(photo.blob, photo.name);
    }
  }, []);

  const handleBatchSent = useCallback(
    (info: {
      fileCount: number;
      totalBytes: number;
      transport: 'webrtc' | 'relay';
      sampleNames: string[];
      peerEmail: string;
    }) => {
      appendHistory({
        direction: 'sent',
        mode: info.transport === 'webrtc' ? 'p2p-webrtc' : 'p2p-relay',
        myEmail: normalizeEmail(myEmail),
        peerEmail: normalizeEmail(peerEmail) || info.peerEmail,
        roomCode,
        fileCount: info.fileCount,
        totalBytes: info.totalBytes,
        sampleNames: info.sampleNames,
      });
    },
    [appendHistory, myEmail, peerEmail, roomCode]
  );

  const handleBatchReceived = useCallback(
    (info: {
      fileCount: number;
      totalBytes: number;
      transport: 'webrtc' | 'relay';
      sampleNames: string[];
      senderEmail: string;
    }) => {
      appendHistory({
        direction: 'received',
        mode: info.transport === 'webrtc' ? 'p2p-webrtc' : 'p2p-relay',
        myEmail: normalizeEmail(myEmail),
        peerEmail: info.senderEmail || normalizeEmail(peerEmail),
        roomCode,
        fileCount: info.fileCount,
        totalBytes: info.totalBytes,
        sampleNames: info.sampleNames,
      });
      showNotice(
        `${info.fileCount} photo${info.fileCount === 1 ? '' : 's'} arrived. Open Photos to save to your gallery.`,
        'success'
      );
      setActiveTab('photos');
    },
    [appendHistory, myEmail, peerEmail, roomCode, showNotice]
  );

  const { socketState, peers, hasDirectWebRTC, isSending, progress, sendPhotos } =
    useP2PTransfer({
      roomId: roomCode,
      myEmail,
      onPhotoReceived: handlePhotoReceived,
      onBatchSent: handleBatchSent,
      onBatchReceived: handleBatchReceived,
      onNotice: showNotice,
    });

  const shareUrl = useMemo(() => {
    if (!roomCode || typeof window === 'undefined') return '';
    return `${window.location.origin}/?room=${encodeURIComponent(roomCode)}`;
  }, [roomCode]);

  const handleJoinByEmails = useCallback(async () => {
    if (!isValidEmail(myEmail) || !isValidEmail(peerEmail)) {
      showNotice('Enter valid Gmail addresses for both sender and receiver.', 'error');
      return;
    }
    const derived = await deriveRoomCodeFromEmails(myEmail, peerEmail);
    setRoomCode(derived);
    rememberPair(myEmail, peerEmail);
    showNotice(`Private room ${derived} ready for both phones.`, 'success');
  }, [myEmail, peerEmail, rememberPair, showNotice]);

  const handleGenerateNewCode = useCallback(() => {
    const code = generateRandomRoomCode();
    setRoomCode(code);
    showNotice(`Room ${code} opened. Share the link or QR code to pair.`, 'info');
  }, [showNotice]);

  const handleJoinCustomCode = useCallback(() => {
    const clean = customCodeInput.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
    if (clean.length < 4) {
      showNotice('Enter at least 4 characters for a room code.', 'error');
      return;
    }
    setRoomCode(clean);
    setCustomCodeInput('');
    showNotice(`Joining room ${clean}.`, 'info');
  }, [customCodeInput, showNotice]);

  const handleDisconnectRoom = useCallback(() => {
    setRoomCode('');
    if (typeof window !== 'undefined' && window.location.search.includes('room=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    showNotice('Left pairing room.', 'info');
  }, [showNotice]);

  const handleCopyLink = useCallback(async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      showNotice('Invite link copied.', 'success');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      showNotice(`Share room code: ${roomCode}`, 'info');
    }
  }, [shareUrl, roomCode, showNotice]);

  const handleAddFiles = useCallback((files: File[]) => {
    const imageFiles = files.filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      showNotice('Please select image files (JPG, PNG, WebP, HEIC).', 'error');
      return;
    }
    const next: QueuedPhoto[] = imageFiles.map((file) => ({
      id: crypto.randomUUID(),
      file,
      name: file.name,
      size: file.size,
      type: file.type,
      previewUrl: URL.createObjectURL(file),
      status: 'ready',
      progress: 0,
    }));
    setQueuedPhotos((prev) => [...prev, ...next]);
  }, [showNotice]);

  const handleRemovePhoto = useCallback((id: string) => {
    setQueuedPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  }, []);

  const handleClearQueued = useCallback(() => {
    setQueuedPhotos((prev) => {
      for (const item of prev) URL.revokeObjectURL(item.previewUrl);
      return [];
    });
  }, []);

  const handleUpdateQueuedStatus = useCallback(
    (id: string, status: QueuedPhoto['status'], pct: number) => {
      setQueuedPhotos((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, status, progress: pct } : item
        )
      );
    },
    []
  );

  const handleBeamP2P = useCallback(async () => {
    if (queuedPhotos.length === 0) return;
    await sendPhotos(queuedPhotos, quality, peerEmail, handleUpdateQueuedStatus);
  }, [queuedPhotos, sendPhotos, quality, peerEmail, handleUpdateQueuedStatus]);

  const handleShareNativeFromComposer = useCallback(async () => {
    if (queuedPhotos.length === 0) return;
    const files = queuedPhotos.map((p) => p.file);
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
    const result = await shareFilesNative(
      files,
      `PhotoBeam — ${files.length} photo${files.length === 1 ? '' : 's'}`,
      peerEmail
        ? `Sharing ${files.length} photo${files.length === 1 ? '' : 's'} with ${normalizeEmail(peerEmail)}`
        : `Sharing ${files.length} photo${files.length === 1 ? '' : 's'}`
    );

    if (result === 'shared') {
      rememberPair(myEmail, peerEmail);
      appendHistory({
        direction: 'sent',
        mode: 'gmail-share',
        myEmail: normalizeEmail(myEmail),
        peerEmail: normalizeEmail(peerEmail) || 'Share sheet',
        roomCode,
        fileCount: files.length,
        totalBytes,
        sampleNames: files.slice(0, 4).map((f) => f.name),
      });
      showNotice('Photos handed off to your share app.', 'success');
    } else if (result === 'unsupported') {
      showNotice(
        'Direct app share is supported on mobile browsers. Use Download All (ZIP) + Open Gmail Compose below.',
        'info'
      );
    }
  }, [queuedPhotos, peerEmail, myEmail, roomCode, rememberPair, appendHistory, showNotice]);

  const handleDownloadComposerZip = useCallback(async () => {
    if (queuedPhotos.length === 0) return;
    setIsBuildingZip(true);
    try {
      const zipBlob = await buildZipFromBlobs(
        queuedPhotos.map((p) => ({ name: p.name, blob: p.file }))
      );
      const stamp = new Date().toISOString().slice(0, 10);
      downloadBlob(zipBlob, `PhotoBeam_${queuedPhotos.length}_photos_${stamp}.zip`);
      const totalBytes = queuedPhotos.reduce((sum, p) => sum + p.size, 0);
      rememberPair(myEmail, peerEmail);
      appendHistory({
        direction: 'sent',
        mode: 'zip-pack',
        myEmail: normalizeEmail(myEmail),
        peerEmail: normalizeEmail(peerEmail) || 'ZIP download',
        roomCode,
        fileCount: queuedPhotos.length,
        totalBytes,
        sampleNames: queuedPhotos.slice(0, 4).map((p) => p.name),
      });
      showNotice('ZIP bundle downloaded. Attach it in Gmail or share directly.', 'success');
    } catch {
      showNotice('Could not create ZIP bundle. Try fewer photos at once.', 'error');
    } finally {
      setIsBuildingZip(false);
    }
  }, [queuedPhotos, myEmail, peerEmail, roomCode, rememberPair, appendHistory, showNotice]);

  const handleOpenGmailCompose = useCallback(() => {
    if (!isValidEmail(peerEmail)) {
      showNotice('Enter a valid receiver Gmail address first.', 'error');
      return;
    }
    const totalBytes = queuedPhotos.reduce((sum, p) => sum + p.size, 0);
    const activeCode = roomCode || generateRandomRoomCode();
    if (!roomCode) setRoomCode(activeCode);
    rememberPair(myEmail, peerEmail);

    const href = buildGmailComposeHref(
      peerEmail,
      myEmail,
      queuedPhotos.length,
      formatBytes(totalBytes),
      activeCode
    );
    const a = document.createElement('a');
    a.href = href;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showNotice('Opened email compose. Attach your downloaded photos or ZIP.', 'info');
  }, [peerEmail, myEmail, queuedPhotos, roomCode, rememberPair, showNotice]);

  const handleSaveOneReceived = useCallback(
    (photo: ReceivedPhoto) => {
      downloadBlob(photo.blob, photo.name);
      setReceivedPhotos((prev) =>
        prev.map((p) => (p.id === photo.id ? { ...p, saved: true } : p))
      );
      showNotice(`Saved ${photo.name}.`, 'success');
    },
    [showNotice]
  );

  const handleSaveAllToPhotos = useCallback(async () => {
    if (receivedPhotos.length === 0) return;
    const files = receivedPhotos.map(receivedToFile);
    const shareResult = await shareFilesNative(
      files,
      `Save ${files.length} photo${files.length === 1 ? '' : 's'} to Photos`,
      'Received via PhotoBeam'
    );

    if (shareResult === 'shared') {
      setReceivedPhotos((prev) => prev.map((p) => ({ ...p, saved: true })));
      showNotice('Shared all photos to your gallery app.', 'success');
      return;
    }
    if (shareResult === 'cancelled') {
      return;
    }

    // Desktop / non-share-sheet fallback: sequential downloads with slight spacing
    for (let i = 0; i < receivedPhotos.length; i++) {
      const photo = receivedPhotos[i];
      window.setTimeout(() => {
        downloadBlob(photo.blob, photo.name);
      }, i * 260);
    }
    setReceivedPhotos((prev) => prev.map((p) => ({ ...p, saved: true })));
    showNotice(
      `Downloading ${receivedPhotos.length} photo${receivedPhotos.length === 1 ? '' : 's'} to your device.`,
      'success'
    );
  }, [receivedPhotos, showNotice]);

  const handleDownloadReceivedZip = useCallback(async () => {
    if (receivedPhotos.length === 0) return;
    setIsBuildingZip(true);
    try {
      const zipBlob = await buildZipFromBlobs(
        receivedPhotos.map((p) => ({ name: p.name, blob: p.blob }))
      );
      const stamp = new Date().toISOString().slice(0, 10);
      downloadBlob(zipBlob, `PhotoBeam_Received_${receivedPhotos.length}_${stamp}.zip`);
      setReceivedPhotos((prev) => prev.map((p) => ({ ...p, saved: true })));
      showNotice('Saved all received photos as a ZIP.', 'success');
    } catch {
      showNotice('Could not build ZIP file.', 'error');
    } finally {
      setIsBuildingZip(false);
    }
  }, [receivedPhotos, showNotice]);

  const handleClearReceived = useCallback(() => {
    setReceivedPhotos((prev) => {
      for (const item of prev) URL.revokeObjectURL(item.url);
      return [];
    });
  }, []);

  const handleApplySavedPair = useCallback(
    async (pair: SavedPair) => {
      setMyEmail(pair.myEmail);
      setPeerEmail(pair.peerEmail);
      if (mode === 'p2p') {
        const derived = await deriveRoomCodeFromEmails(pair.myEmail, pair.peerEmail);
        setRoomCode(derived);
        showNotice(`Reconnected pair room ${derived}.`, 'success');
      }
    },
    [mode, showNotice]
  );

  const handleReconnectFromHistory = useCallback(
    (record: HistoryRecord) => {
      if (record.myEmail) setMyEmail(record.myEmail);
      if (record.peerEmail && record.peerEmail.includes('@')) {
        setPeerEmail(record.peerEmail);
      }
      if (record.roomCode) setRoomCode(record.roomCode);
      setMode(record.mode === 'gmail-share' || record.mode === 'zip-pack' ? 'gmail' : 'p2p');
      setActiveTab('transfer');
    },
    []
  );

  const handleInstallClick = useCallback(async () => {
    const outcome = await install();
    if (outcome === 'accepted') {
      showNotice('PhotoBeam installed on your device.', 'success');
    } else if (outcome === 'unavailable') {
      setActiveTab('install');
    }
  }, [install, showNotice]);

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-slate-900">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        receivedCount={receivedPhotos.length}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        onInstallClick={handleInstallClick}
      />

      <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 sm:px-6 sm:pt-8 lg:pb-12">
        {activeTab === 'transfer' && (
          <div className="space-y-6">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
                  Send photos directly
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Pair both Gmail addresses to transfer full-quality images peer-to-peer, or bundle for Gmail and Android Share.
                </p>
              </div>
              {receivedPhotos.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('photos')}
                  className="self-start text-sm font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap sm:self-auto"
                >
                  Open {receivedPhotos.length} received photo{receivedPhotos.length === 1 ? '' : 's'}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
              <div className="lg:col-span-5">
                <PairPanel
                  mode={mode}
                  onModeChange={setMode}
                  myEmail={myEmail}
                  peerEmail={peerEmail}
                  onMyEmailChange={setMyEmail}
                  onPeerEmailChange={setPeerEmail}
                  roomCode={roomCode}
                  customCodeInput={customCodeInput}
                  onCustomCodeInputChange={setCustomCodeInput}
                  onJoinByEmails={handleJoinByEmails}
                  onJoinCustomCode={handleJoinCustomCode}
                  onGenerateNewCode={handleGenerateNewCode}
                  onDisconnectRoom={handleDisconnectRoom}
                  onOpenQr={() => setQrOpen(true)}
                  onCopyLink={handleCopyLink}
                  copiedLink={copiedLink}
                  socketState={socketState}
                  peers={peers}
                  hasDirectWebRTC={hasDirectWebRTC}
                  savedPairs={savedPairs}
                  onApplySavedPair={handleApplySavedPair}
                />
              </div>

              <div className="lg:col-span-7">
                <PhotoComposer
                  mode={mode}
                  photos={queuedPhotos}
                  quality={quality}
                  onQualityChange={setQuality}
                  onAddFiles={handleAddFiles}
                  onRemovePhoto={handleRemovePhoto}
                  onClearAll={handleClearQueued}
                  peers={peers}
                  myEmail={myEmail}
                  peerEmail={peerEmail}
                  roomCode={roomCode}
                  isSending={isSending}
                  progress={progress}
                  onBeamP2P={handleBeamP2P}
                  onShareNative={handleShareNativeFromComposer}
                  onDownloadZip={handleDownloadComposerZip}
                  onOpenGmailCompose={handleOpenGmailCompose}
                  isBuildingZip={isBuildingZip}
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'photos' && (
          <PhotosTray
            photos={receivedPhotos}
            autoSave={autoSave}
            onToggleAutoSave={setAutoSave}
            onSaveOne={handleSaveOneReceived}
            onSaveAllToPhotos={handleSaveAllToPhotos}
            onDownloadZip={handleDownloadReceivedZip}
            onClearAll={handleClearReceived}
            onGoToTransfer={() => setActiveTab('transfer')}
            isBuildingZip={isBuildingZip}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            records={history}
            onReconnect={handleReconnectFromHistory}
            onClearHistory={() => {
              setHistory([]);
              showNotice('Transfer history cleared.', 'info');
            }}
          />
        )}

        {activeTab === 'install' && (
          <InstallView
            isInstallable={isInstallable}
            isInstalled={isInstalled}
            isIOS={isIOS}
            isAndroid={isAndroid}
            onInstall={handleInstallClick}
          />
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        receivedCount={receivedPhotos.length}
      />

      <QrModal
        open={qrOpen}
        roomCode={roomCode}
        shareUrl={shareUrl}
        onClose={() => setQrOpen(false)}
        onCopyLink={handleCopyLink}
        copied={copiedLink}
      />

      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-20 left-4 right-4 z-50 mx-auto flex max-w-md items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg lg:bottom-6"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Offline — cached app ready; reconnect to pair phones.</span>
        </div>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 left-4 right-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg lg:bottom-6 ${
            toast.tone === 'error'
              ? 'bg-rose-700'
              : toast.tone === 'success'
                ? 'bg-emerald-700'
                : 'bg-slate-900'
          }`}
        >
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-white/15"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
