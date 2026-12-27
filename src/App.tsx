/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { BottomNav } from './components/BottomNav';
import { HistoryView } from './components/HistoryView';
import { PairPanel } from './components/PairPanel';
import { PhotoComposer } from './components/PhotoComposer';
import { PhotosTray } from './components/PhotosTray';
import { QrModal } from './components/QrModal';
import { TopNav } from './components/TopNav';
import { useP2PTransfer } from './hooks/useP2PTransfer';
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
  deriveDirectedPeerIds,
  downloadBlob,
  formatBytes,
  generateRandomCode,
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

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

interface ToastState {
  message: string;
  tone: 'info' | 'success' | 'error';
}

interface ActiveSession {
  myPeerId: string;
  targetPeerId?: string;
  pairCode: string;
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

  const [session, setSession] = useState<ActiveSession | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const connectTo = params.get('connect');
    if (connectTo && /^pb-[a-z0-9-]+$/i.test(connectTo)) {
      const code = generateRandomCode();
      return {
        myPeerId: `pb-g-${code.toLowerCase()}-${Date.now().toString(36).slice(-4)}`,
        targetPeerId: connectTo,
        pairCode: params.get('code') || code,
      };
    }
    return null;
  });

  const [savedPairs, setSavedPairs] = useState<SavedPair[]>(() =>
    readStorage<SavedPair[]>(STORAGE_KEYS.savedPairs, [])
  );
  const [history, setHistory] = useState<HistoryRecord[]>(() =>
    readStorage<HistoryRecord[]>(STORAGE_KEYS.history, [])
  );
  const [autoSave, setAutoSave] = useState<boolean>(() =>
    readStorage<boolean>(STORAGE_KEYS.autoSave, false)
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

  const showNotice = useCallback((message: string, tone: ToastState['tone'] = 'info') => {
    setToast({ message, tone });
    if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.myEmail, myEmail);
    } catch {
      // ignore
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
      localStorage.setItem(STORAGE_KEYS.savedPairs, JSON.stringify(savedPairs.slice(0, 10)));
    } catch {
      // ignore
    }
  }, [savedPairs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(history.slice(0, 60)));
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
    setHistory((prev) =>
      [{ ...record, id: crypto.randomUUID(), timestamp: Date.now() }, ...prev].slice(0, 60)
    );
  }, []);

  const rememberPair = useCallback((from: string, to: string) => {
    const a = normalizeEmail(from);
    const b = normalizeEmail(to);
    if (!isValidEmail(a) || !isValidEmail(b)) return;
    setSavedPairs((prev) => {
      const next = prev.filter((p) => !(p.myEmail === a && p.peerEmail === b));
      return [{ myEmail: a, peerEmail: b, lastUsed: Date.now() }, ...next].slice(0, 10);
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
    (info: { fileCount: number; totalBytes: number; sampleNames: string[]; peerEmail: string }) => {
      appendHistory({
        direction: 'sent',
        mode: 'p2p',
        myEmail: normalizeEmail(myEmail),
        peerEmail: normalizeEmail(peerEmail) || info.peerEmail,
        pairCode: session?.pairCode || '',
        fileCount: info.fileCount,
        totalBytes: info.totalBytes,
        sampleNames: info.sampleNames,
      });
    },
    [appendHistory, myEmail, peerEmail, session?.pairCode]
  );

  const handleBatchReceived = useCallback(
    (info: { fileCount: number; totalBytes: number; sampleNames: string[]; senderEmail: string }) => {
      appendHistory({
        direction: 'received',
        mode: 'p2p',
        myEmail: normalizeEmail(myEmail),
        peerEmail: info.senderEmail || normalizeEmail(peerEmail),
        pairCode: session?.pairCode || '',
        fileCount: info.fileCount,
        totalBytes: info.totalBytes,
        sampleNames: info.sampleNames,
      });
      showNotice(
        `${info.fileCount} photo${info.fileCount === 1 ? '' : 's'} received! Tap Save All to Photos.`,
        'success'
      );
      setActiveTab('photos');
    },
    [appendHistory, myEmail, peerEmail, session?.pairCode, showNotice]
  );

  const {
    brokerState,
    activePeerId,
    peers,
    connectedCount,
    isSending,
    progress,
    sendPhotos,
  } = useP2PTransfer({
    session,
    myEmail,
    onPhotoReceived: handlePhotoReceived,
    onBatchSent: handleBatchSent,
    onBatchReceived: handleBatchReceived,
    onNotice: showNotice,
  });

  const shareUrl = useMemo(() => {
    if (!activePeerId || typeof window === 'undefined') return '';
    const codeParam = session?.pairCode ? `&code=${encodeURIComponent(session.pairCode)}` : '';
    return `${window.location.origin}/?connect=${encodeURIComponent(activePeerId)}${codeParam}`;
  }, [activePeerId, session?.pairCode]);

  const connectWithEmails = useCallback(
    async (from: string, to: string) => {
      if (!isValidEmail(from) || !isValidEmail(to)) {
        showNotice('Enter valid Gmail addresses for both phones.', 'error');
        return;
      }
      const derived = await deriveDirectedPeerIds(from, to);
      setSession(derived);
      rememberPair(from, to);
      showNotice(`Ready! Pair code ${derived.pairCode}.`, 'success');
    },
    [rememberPair, showNotice]
  );

  const handleDisconnect = useCallback(() => {
    setSession(null);
    if (typeof window !== 'undefined' && window.location.search.includes('connect=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const handleCopyLink = useCallback(async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      showNotice('Direct pair link copied.', 'success');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      showNotice('Could not copy link. Share the QR code instead.', 'error');
    }
  }, [shareUrl, showNotice]);

  const handleAddFiles = useCallback(
    (files: File[]) => {
      const imgs = files.filter((f) => f.type.startsWith('image/'));
      if (imgs.length === 0) {
        showNotice('Select image files only.', 'error');
        return;
      }
      setQueuedPhotos((prev) => [
        ...prev,
        ...imgs.map((file) => ({
          id: crypto.randomUUID(),
          file,
          name: file.name,
          size: file.size,
          type: file.type,
          previewUrl: URL.createObjectURL(file),
          status: 'ready' as const,
          progress: 0,
        })),
      ]);
    },
    [showNotice]
  );

  const handleRemovePhoto = useCallback((id: string) => {
    setQueuedPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  }, []);

  const handleClearQueued = useCallback(() => {
    setQueuedPhotos((prev) => {
      for (const p of prev) URL.revokeObjectURL(p.previewUrl);
      return [];
    });
  }, []);

  const handleUpdateQueuedStatus = useCallback(
    (id: string, status: QueuedPhoto['status'], pct: number) => {
      setQueuedPhotos((prev) =>
        prev.map((item) => (item.id === id ? { ...item, status, progress: pct } : item))
      );
    },
    []
  );

  const handleSendP2P = useCallback(async () => {
    if (queuedPhotos.length === 0) return;
    await sendPhotos(queuedPhotos, quality, peerEmail, handleUpdateQueuedStatus);
  }, [queuedPhotos, sendPhotos, quality, peerEmail, handleUpdateQueuedStatus]);

  const handleShareNative = useCallback(async () => {
    if (queuedPhotos.length === 0) return;
    const files = queuedPhotos.map((p) => p.file);
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
    const result = await shareFilesNative(
      files,
      `PhotoBeam — ${files.length} photo${files.length === 1 ? '' : 's'}`,
      peerEmail
        ? `Sharing ${files.length} photo${files.length === 1 ? '' : 's'} to ${normalizeEmail(peerEmail)}`
        : `Sharing ${files.length} photo${files.length === 1 ? '' : 's'}`
    );

    if (result === 'shared') {
      rememberPair(myEmail, peerEmail);
      appendHistory({
        direction: 'sent',
        mode: 'gmail-share',
        myEmail: normalizeEmail(myEmail),
        peerEmail: normalizeEmail(peerEmail) || 'Share Sheet',
        pairCode: session?.pairCode || '',
        fileCount: files.length,
        totalBytes,
        sampleNames: files.slice(0, 4).map((f) => f.name),
      });
      showNotice('Photos sent to share sheet.', 'success');
    } else if (result === 'unsupported') {
      showNotice('Use Download ZIP + Open Gmail on desktop browsers.', 'info');
    }
  }, [queuedPhotos, peerEmail, myEmail, session?.pairCode, rememberPair, appendHistory, showNotice]);

  const handleDownloadComposerZip = useCallback(async () => {
    if (queuedPhotos.length === 0) return;
    setIsBuildingZip(true);
    try {
      const zip = await buildZipFromBlobs(
        queuedPhotos.map((p) => ({ name: p.name, blob: p.file }))
      );
      downloadBlob(zip, `PhotoBeam_${queuedPhotos.length}_photos.zip`);
      const totalBytes = queuedPhotos.reduce((sum, p) => sum + p.size, 0);
      rememberPair(myEmail, peerEmail);
      appendHistory({
        direction: 'sent',
        mode: 'zip-pack',
        myEmail: normalizeEmail(myEmail),
        peerEmail: normalizeEmail(peerEmail) || 'ZIP download',
        pairCode: session?.pairCode || '',
        fileCount: queuedPhotos.length,
        totalBytes,
        sampleNames: queuedPhotos.slice(0, 4).map((p) => p.name),
      });
      showNotice('ZIP downloaded — attach in Gmail.', 'success');
    } catch {
      showNotice('Could not build ZIP file.', 'error');
    } finally {
      setIsBuildingZip(false);
    }
  }, [queuedPhotos, myEmail, peerEmail, session?.pairCode, rememberPair, appendHistory, showNotice]);

  const handleOpenGmailCompose = useCallback(() => {
    if (!isValidEmail(peerEmail)) {
      showNotice('Enter receiver Gmail first.', 'error');
      return;
    }
    const totalBytes = queuedPhotos.reduce((sum, p) => sum + p.size, 0);
    const link = shareUrl || window.location.origin;
    const href = buildGmailComposeHref(
      peerEmail,
      myEmail,
      queuedPhotos.length,
      formatBytes(totalBytes),
      link
    );
    const a = document.createElement('a');
    a.href = href;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, [peerEmail, myEmail, queuedPhotos, shareUrl, showNotice]);

  const handleSaveOne = useCallback(
    (photo: ReceivedPhoto) => {
      downloadBlob(photo.blob, photo.name);
      setReceivedPhotos((prev) =>
        prev.map((p) => (p.id === photo.id ? { ...p, saved: true } : p))
      );
    },
    []
  );

  const handleSaveAllToPhotos = useCallback(async () => {
    if (receivedPhotos.length === 0) return;
    const result = await shareFilesNative(
      receivedPhotos.map(receivedToFile),
      `Save ${receivedPhotos.length} photos`,
      'Received via PhotoBeam'
    );
    if (result === 'shared') {
      setReceivedPhotos((prev) => prev.map((p) => ({ ...p, saved: true })));
      showNotice('All photos shared to your gallery.', 'success');
      return;
    }
    if (result === 'cancelled') return;

    receivedPhotos.forEach((photo, idx) => {
      window.setTimeout(() => downloadBlob(photo.blob, photo.name), idx * 240);
    });
    setReceivedPhotos((prev) => prev.map((p) => ({ ...p, saved: true })));
    showNotice(`Downloading ${receivedPhotos.length} photos.`, 'success');
  }, [receivedPhotos, showNotice]);

  const handleDownloadReceivedZip = useCallback(async () => {
    if (receivedPhotos.length === 0) return;
    setIsBuildingZip(true);
    try {
      const zip = await buildZipFromBlobs(
        receivedPhotos.map((p) => ({ name: p.name, blob: p.blob }))
      );
      downloadBlob(zip, `PhotoBeam_Received_${receivedPhotos.length}.zip`);
      setReceivedPhotos((prev) => prev.map((p) => ({ ...p, saved: true })));
      showNotice('ZIP downloaded.', 'success');
    } catch {
      showNotice('Could not create ZIP.', 'error');
    } finally {
      setIsBuildingZip(false);
    }
  }, [receivedPhotos, showNotice]);

  const handleClearReceived = useCallback(() => {
    setReceivedPhotos((prev) => {
      for (const p of prev) URL.revokeObjectURL(p.url);
      return [];
    });
  }, []);

  const handleApplySavedPair = useCallback(
    (pair: SavedPair) => {
      setMyEmail(pair.myEmail);
      setPeerEmail(pair.peerEmail);
      if (mode === 'p2p') {
        void connectWithEmails(pair.myEmail, pair.peerEmail);
      }
    },
    [mode, connectWithEmails]
  );

  const handleReconnectHistory = useCallback(
    (rec: HistoryRecord) => {
      if (rec.myEmail) setMyEmail(rec.myEmail);
      if (rec.peerEmail && rec.peerEmail.includes('@')) setPeerEmail(rec.peerEmail);
      setMode(rec.mode === 'p2p' ? 'p2p' : 'gmail');
      setActiveTab('transfer');
      if (rec.mode === 'p2p' && isValidEmail(rec.myEmail) && isValidEmail(rec.peerEmail)) {
        void connectWithEmails(rec.myEmail, rec.peerEmail);
      }
    },
    [connectWithEmails]
  );

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-slate-900">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        receivedCount={receivedPhotos.length}
        onNewTransfer={() => {
          handleDisconnect();
          handleClearQueued();
          setActiveTab('transfer');
        }}
      />

      <main className="mx-auto max-w-5xl px-4 pb-24 pt-6 sm:px-6 sm:pb-12 sm:pt-8">
        {activeTab === 'transfer' && (
          <div className="space-y-6">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
                  Fast P2P photo transfer
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Enter both Gmail addresses to send images directly device-to-device or share straight to Gmail &amp; Photos.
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
                  pairCode={session?.pairCode || ''}
                  isActiveSession={!!session}
                  brokerState={brokerState}
                  peers={peers}
                  connectedCount={connectedCount}
                  onConnect={() => void connectWithEmails(myEmail, peerEmail)}
                  onDisconnect={handleDisconnect}
                  onOpenQr={() => setQrOpen(true)}
                  onCopyLink={handleCopyLink}
                  copiedLink={copiedLink}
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
                  connectedCount={connectedCount}
                  peerEmail={peerEmail}
                  isSending={isSending}
                  progress={progress}
                  onSendP2P={() => void handleSendP2P()}
                  onShareNative={() => void handleShareNative()}
                  onDownloadZip={() => void handleDownloadComposerZip()}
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
            onSaveOne={handleSaveOne}
            onSaveAllToPhotos={() => void handleSaveAllToPhotos()}
            onDownloadZip={() => void handleDownloadReceivedZip()}
            onClearAll={handleClearReceived}
            onGoToTransfer={() => setActiveTab('transfer')}
            isBuildingZip={isBuildingZip}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            records={history}
            onReconnect={handleReconnectHistory}
            onClearHistory={() => {
              setHistory([]);
              showNotice('History cleared.', 'info');
            }}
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
        roomCode={session?.pairCode || ''}
        shareUrl={shareUrl}
        onClose={() => setQrOpen(false)}
        onCopyLink={handleCopyLink}
        copied={copiedLink}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 left-4 right-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg sm:bottom-6 ${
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
