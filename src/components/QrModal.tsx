import React from 'react';
import { Copy, Check, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';

interface QrModalProps {
  open: boolean;
  roomCode: string;
  shareUrl: string;
  onClose: () => void;
  onCopyLink: () => void;
  copied: boolean;
}

export const QrModal: React.FC<QrModalProps> = ({
  open,
  roomCode,
  shareUrl,
  onClose,
  onCopyLink,
  copied,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-t-3xl bg-white p-6 shadow-xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="qr-modal-title" className="font-display text-lg font-semibold text-slate-900">
              Scan to pair phone
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Open this camera link on the other phone to join room{' '}
              <span className="font-mono font-semibold text-slate-900">{roomCode}</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pairing QR code"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-6 flex flex-col items-center rounded-2xl bg-slate-50 p-6">
          <div className="rounded-xl bg-white p-4">
            <QRCodeSVG
              value={shareUrl}
              size={200}
              level="M"
              fgColor="#0F172A"
              bgColor="#FFFFFF"
            />
          </div>
          <p className="mt-4 font-mono text-lg font-semibold tracking-widest text-slate-900 tabular-nums">
            {roomCode}
          </p>
        </div>

        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={onCopyLink}
            className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                Copied link
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                Copy invite link
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[46px] items-center justify-center rounded-xl border border-slate-200 px-5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
