import React, { useRef, useState } from 'react';
import {
  Archive,
  Check,
  ImagePlus,
  Mail,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type {
  PeerInfo,
  QualityMode,
  QueuedPhoto,
  TransferMode,
  TransferProgressState,
} from '../types';
import { formatBytes, formatSpeed, isValidEmail } from '../utils/format';

interface PhotoComposerProps {
  mode: TransferMode;
  photos: QueuedPhoto[];
  quality: QualityMode;
  onQualityChange: (q: QualityMode) => void;
  onAddFiles: (files: File[]) => void;
  onRemovePhoto: (id: string) => void;
  onClearAll: () => void;
  peers: PeerInfo[];
  myEmail: string;
  peerEmail: string;
  roomCode: string;
  isSending: boolean;
  progress: TransferProgressState;
  onBeamP2P: () => void;
  onShareNative: () => void;
  onDownloadZip: () => void;
  onOpenGmailCompose: () => void;
  isBuildingZip: boolean;
}

export const PhotoComposer: React.FC<PhotoComposerProps> = ({
  mode,
  photos,
  quality,
  onQualityChange,
  onAddFiles,
  onRemovePhoto,
  onClearAll,
  peers,
  peerEmail,
  isSending,
  progress,
  onBeamP2P,
  onShareNative,
  onDownloadZip,
  onOpenGmailCompose,
  isBuildingZip,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const totalBytes = photos.reduce((sum, p) => sum + p.size, 0);
  const progressPct =
    progress.active && progress.totalBytes > 0
      ? Math.min(100, Math.round((progress.bytesTransferred / progress.totalBytes) * 100))
      : 0;

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files ?? []);
    if (selected.length > 0) {
      onAddFiles(selected);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = Array.from(e.dataTransfer.files).filter((f) =>
      f.type.startsWith('image/')
    );
    if (dropped.length > 0) {
      onAddFiles(dropped);
    }
  };

  const emailTooLargeHint = mode === 'gmail' && totalBytes > 24 * 1024 * 1024;

  return (
    <section className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Select photos
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {photos.length === 0
              ? 'Add as many photos as you want from gallery or camera.'
              : `${photos.length} photo${photos.length === 1 ? '' : 's'} · ${formatBytes(totalBytes)}`}
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => onQualityChange('original')}
            className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              quality === 'original'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Original
          </button>
          <button
            type="button"
            onClick={() => onQualityChange('balanced')}
            className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              quality === 'balanced'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Balanced
          </button>
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileInput}
        className="sr-only"
      />

      {photos.length === 0 ? (
        <div
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`mt-5 flex min-h-[260px] flex-1 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
            isDragging
              ? 'border-blue-600 bg-blue-50/70'
              : 'border-slate-200 bg-slate-50/60 hover:border-blue-400 hover:bg-blue-50/30'
          }`}
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
            <ImagePlus className="h-7 w-7" aria-hidden="true" />
          </div>
          <p className="mt-4 font-display text-base font-semibold text-slate-900">
            Tap to pick all photos
          </p>
          <p className="mt-1 max-w-xs text-sm text-slate-500">
            Choose multiple JPEG, PNG, WebP, or HEIC images from your phone gallery, or drag and drop here.
          </p>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`mt-5 rounded-2xl border transition-colors ${
            isDragging ? 'border-blue-500 bg-blue-50/30 p-3' : 'border-transparent'
          }`}
        >
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
            {photos.map((photo) => (
              <div
                key={photo.id}
                className="group relative aspect-square overflow-hidden rounded-xl bg-slate-100"
              >
                <img
                  src={photo.previewUrl}
                  alt={photo.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />

                {photo.status === 'sent' && (
                  <div className="absolute inset-0 flex items-center justify-center bg-slate-950/45">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 text-white">
                      <Check className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </div>
                )}

                {photo.status === 'sending' && (
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 to-transparent p-2">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/30">
                      <div
                        className="h-full rounded-full bg-white transition-[width] duration-150"
                        style={{ width: `${photo.progress}%` }}
                      />
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => onRemovePhoto(photo.id)}
                  disabled={isSending}
                  aria-label={`Remove ${photo.name}`}
                  className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-slate-950/65 text-white transition-opacity hover:bg-slate-950 disabled:opacity-40"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}

            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={isSending}
              className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:border-blue-500 hover:bg-blue-50/40 hover:text-blue-700 disabled:opacity-50"
            >
              <ImagePlus className="h-5 w-5" aria-hidden="true" />
              <span className="text-xs font-medium">Add more</span>
            </button>
          </div>

          <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
            <span className="tabular-nums">
              {quality === 'balanced'
                ? 'Large photos auto-resized for fast sending'
                : 'Sending exact original files'}
            </span>
            <button
              type="button"
              onClick={onClearAll}
              disabled={isSending}
              className="inline-flex min-h-[34px] items-center gap-1 font-medium text-slate-600 hover:text-rose-700 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Clear all
            </button>
          </div>
        </div>
      )}

      {progress.active && (
        <div className="mt-5 rounded-xl border border-blue-100 bg-blue-50/70 p-4">
          <div className="flex items-center justify-between gap-3 text-xs font-medium text-slate-800">
            <span className="truncate">
              {progress.direction === 'send' ? 'Sending' : 'Receiving'} {progress.fileIndex}/{progress.totalFiles}:{' '}
              {progress.fileName}
            </span>
            <span className="shrink-0 font-mono tabular-nums text-blue-800">
              {progressPct}%
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-blue-100">
            <div
              className="h-full rounded-full bg-blue-700 transition-[width] duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <p className="mt-2 font-mono text-[11px] text-slate-600 tabular-nums">
            {formatBytes(progress.bytesTransferred)} / {formatBytes(progress.totalBytes)}
            <span aria-hidden="true"> · </span>
            {formatSpeed(progress.speedBps)}
            <span aria-hidden="true"> · </span>
            {progress.transport === 'webrtc' ? 'Direct P2P' : 'Live room relay'}
          </p>
        </div>
      )}

      {emailTooLargeHint && (
        <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          Gmail attachments have a 25 MB limit. Switch quality to <strong>Balanced</strong> or use <strong>P2P Direct</strong> for unlimited original-size transfers.
        </p>
      )}

      <div className="mt-5 border-t border-slate-100 pt-5">
        {mode === 'p2p' ? (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={onBeamP2P}
              disabled={photos.length === 0 || isSending || peers.length === 0}
              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              {isSending
                ? 'Beaming photos…'
                : photos.length === 0
                  ? 'Select photos to send'
                  : peers.length === 0
                    ? 'Waiting for other phone to join…'
                    : `Send ${photos.length} Photo${photos.length === 1 ? '' : 's'} Now`}
            </button>
            <p className="text-center text-xs text-slate-500">
              Photos arrive directly inside the other phone&apos;s Photos tray with 1-tap Save to Gallery.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={onShareNative}
              disabled={photos.length === 0}
              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              {photos.length === 0
                ? 'Select photos to share'
                : `Share ${photos.length} Photo${photos.length === 1 ? '' : 's'} to Gmail / Photos`}
            </button>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={onDownloadZip}
                disabled={photos.length === 0 || isBuildingZip}
                className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
              >
                <Archive className="h-4 w-4" aria-hidden="true" />
                {isBuildingZip ? 'Creating ZIP…' : 'Download All (ZIP)'}
              </button>
              <button
                type="button"
                onClick={onOpenGmailCompose}
                disabled={photos.length === 0 || !isValidEmail(peerEmail)}
                className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
              >
                <Mail className="h-4 w-4" aria-hidden="true" />
                Open Gmail Compose
              </button>
            </div>
            <p className="text-center text-xs text-slate-500">
              On Android, Share sends all selected photos straight into Gmail or Google Photos. On desktop, download the ZIP and attach it in Gmail.
            </p>
          </div>
        )}
      </div>
    </section>
  );
};
