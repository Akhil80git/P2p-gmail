import React, { useState } from 'react';
import {
  Archive,
  Check,
  Download,
  Images,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type { ReceivedPhoto } from '../types';
import { formatBytes, formatRelativeTime } from '../utils/format';

interface PhotosTrayProps {
  photos: ReceivedPhoto[];
  autoSave: boolean;
  onToggleAutoSave: (next: boolean) => void;
  onSaveOne: (photo: ReceivedPhoto) => void;
  onSaveAllToPhotos: () => void;
  onDownloadZip: () => void;
  onClearAll: () => void;
  onGoToTransfer: () => void;
  isBuildingZip: boolean;
}

export const PhotosTray: React.FC<PhotosTrayProps> = ({
  photos,
  autoSave,
  onToggleAutoSave,
  onSaveOne,
  onSaveAllToPhotos,
  onDownloadZip,
  onClearAll,
  onGoToTransfer,
  isBuildingZip,
}) => {
  const [selected, setSelected] = useState<ReceivedPhoto | null>(null);
  const totalBytes = photos.reduce((sum, p) => sum + p.size, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Received Photos
          </h1>
          <p className="mt-1 text-sm text-slate-600 tabular-nums">
            {photos.length === 0
              ? 'Incoming P2P photos appear here automatically.'
              : `${photos.length} photo${photos.length === 1 ? '' : 's'} · ${formatBytes(totalBytes)}`}
          </p>
        </div>

        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 self-start rounded-xl bg-slate-50 px-4 py-2 text-sm font-medium text-slate-800 sm:self-auto">
          <input
            type="checkbox"
            checked={autoSave}
            onChange={(e) => onToggleAutoSave(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
          />
          <span>Auto-download incoming</span>
        </label>
      </div>

      {photos.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onSaveAllToPhotos}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
          >
            <Share2 className="h-4 w-4" aria-hidden="true" />
            Save All to Photos
          </button>
          <button
            type="button"
            onClick={onDownloadZip}
            disabled={isBuildingZip}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Archive className="h-4 w-4" aria-hidden="true" />
            {isBuildingZip ? 'Preparing ZIP…' : 'Download ZIP'}
          </button>
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex min-h-[46px] items-center justify-center gap-1.5 px-3 text-sm font-medium text-slate-600 transition-colors hover:text-rose-700 whitespace-nowrap"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Clear tray
          </button>
        </div>
      )}

      {photos.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
            <Images className="h-7 w-7" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-slate-900">
            No photos received yet
          </h2>
          <p className="mt-1 max-w-sm text-sm text-slate-600">
            Pair two Gmail addresses or share your room code. When the sender beams images, they land right here ready to save to your Photos.
          </p>
          <button
            type="button"
            onClick={onGoToTransfer}
            className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
          >
            Open Transfer Room
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((photo) => (
            <article
              key={photo.id}
              className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white"
            >
              <button
                type="button"
                onClick={() => setSelected(photo)}
                className="relative aspect-square w-full overflow-hidden bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <img
                  src={photo.url}
                  alt={photo.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-200 hover:scale-[1.03]"
                />
              </button>
              <div className="flex items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-900">
                    {photo.name}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500 tabular-nums">
                    {formatBytes(photo.size)}
                    <span aria-hidden="true"> · </span>
                    {formatRelativeTime(photo.receivedAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSaveOne(photo)}
                  aria-label={`Save ${photo.name}`}
                  className={`flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-xl transition-colors ${
                    photo.saved
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-slate-100 text-slate-700 hover:bg-blue-700 hover:text-white'
                  }`}
                >
                  {photo.saved ? (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Download className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={selected.name}
          onClick={() => setSelected(null)}
          className="fixed inset-0 z-50 flex flex-col bg-slate-950/92 p-4 backdrop-blur-xs"
        >
          <div className="flex items-center justify-between gap-4 text-white">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{selected.name}</p>
              <p className="text-xs text-slate-300 tabular-nums">
                From {selected.senderEmail} · {formatBytes(selected.size)} ·{' '}
                {selected.transport === 'webrtc' ? 'Direct P2P' : 'Live relay'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSaveOne(selected);
                }}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Save
              </button>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close photo preview"
                className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div
            className="flex flex-1 items-center justify-center overflow-hidden py-4"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={selected.url}
              alt={selected.name}
              referrerPolicy="no-referrer"
              className="max-h-full max-w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
