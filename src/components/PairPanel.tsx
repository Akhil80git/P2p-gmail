import React from 'react';
import { Check, Copy, Mail, QrCode, Smartphone, Wifi } from 'lucide-react';
import type { PeerInfo, SavedPair, TransferMode } from '../types';
import { isValidEmail } from '../utils/format';

interface PairPanelProps {
  mode: TransferMode;
  onModeChange: (mode: TransferMode) => void;
  myEmail: string;
  peerEmail: string;
  onMyEmailChange: (value: string) => void;
  onPeerEmailChange: (value: string) => void;
  pairCode: string;
  isActiveSession: boolean;
  brokerState: 'idle' | 'connecting' | 'ready' | 'error';
  peers: PeerInfo[];
  connectedCount: number;
  onConnect: () => void;
  onDisconnect: () => void;
  onOpenQr: () => void;
  onCopyLink: () => void;
  copiedLink: boolean;
  savedPairs: SavedPair[];
  onApplySavedPair: (pair: SavedPair) => void;
}

export const PairPanel: React.FC<PairPanelProps> = ({
  mode,
  onModeChange,
  myEmail,
  peerEmail,
  onMyEmailChange,
  onPeerEmailChange,
  pairCode,
  isActiveSession,
  brokerState,
  peers,
  connectedCount,
  onConnect,
  onDisconnect,
  onOpenQr,
  onCopyLink,
  copiedLink,
  savedPairs,
  onApplySavedPair,
}) => {
  const canConnect = isValidEmail(myEmail) && isValidEmail(peerEmail);

  const statusText = (() => {
    if (!isActiveSession) return 'Enter both Gmail addresses to pair';
    if (connectedCount > 0) {
      return `Connected P2P · ${connectedCount} device${connectedCount === 1 ? '' : 's'}`;
    }
    if (brokerState === 'connecting') return 'Starting P2P session…';
    if (brokerState === 'error') return 'Could not reach P2P broker — retry';
    return 'Waiting for other phone to open this pair';
  })();

  const statusDot = (() => {
    if (connectedCount > 0) return 'bg-emerald-600';
    if (brokerState === 'ready') return 'bg-amber-500';
    if (brokerState === 'error') return 'bg-rose-600';
    return 'bg-slate-300';
  })();

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => onModeChange('p2p')}
          className={`flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors whitespace-nowrap ${
            mode === 'p2p'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Wifi className="h-4 w-4" aria-hidden="true" />
          P2P Direct
        </button>
        <button
          type="button"
          onClick={() => onModeChange('gmail')}
          className={`flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors whitespace-nowrap ${
            mode === 'gmail'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Mail className="h-4 w-4" aria-hidden="true" />
          Gmail &amp; Share
        </button>
      </div>

      <div className="mt-5 space-y-4">
        <div>
          <label htmlFor="my-gmail" className="block text-xs font-medium text-slate-700">
            Your Gmail
          </label>
          <input
            id="my-gmail"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@gmail.com"
            value={myEmail}
            onChange={(e) => onMyEmailChange(e.target.value)}
            className="mt-1.5 h-12 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
        </div>

        <div>
          <label htmlFor="peer-gmail" className="block text-xs font-medium text-slate-700">
            Receiver Gmail
          </label>
          <input
            id="peer-gmail"
            type="email"
            inputMode="email"
            autoComplete="off"
            placeholder="friend@gmail.com"
            value={peerEmail}
            onChange={(e) => onPeerEmailChange(e.target.value)}
            className="mt-1.5 h-12 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
        </div>

        {mode === 'p2p' && (
          <button
            type="button"
            onClick={onConnect}
            disabled={!canConnect}
            className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
          >
            {isActiveSession ? 'Reconnect P2P' : 'Connect Both Gmails'}
          </button>
        )}
      </div>

      {savedPairs.length > 0 && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <p className="text-xs font-medium text-slate-500">Recent pairs</p>
          <div className="mt-1.5 divide-y divide-slate-100">
            {savedPairs.slice(0, 3).map((pair) => (
              <button
                key={`${pair.myEmail}-${pair.peerEmail}`}
                type="button"
                onClick={() => onApplySavedPair(pair)}
                className="flex min-h-[40px] w-full items-center justify-between gap-3 py-1.5 text-left text-xs text-slate-700 transition-colors hover:text-blue-700"
              >
                <span className="truncate font-medium">{pair.peerEmail}</span>
                <span className="shrink-0 text-slate-400">Use</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {mode === 'p2p' && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${statusDot}`} />
              <span>{statusText}</span>
            </div>
            {isActiveSession && (
              <button
                type="button"
                onClick={onDisconnect}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap"
              >
                Reset
              </button>
            )}
          </div>

          {isActiveSession && pairCode && (
            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3.5 py-2.5">
              <div>
                <p className="text-[11px] font-medium text-slate-500">Pair code</p>
                <p className="font-mono text-base font-semibold tracking-widest text-slate-900 tabular-nums">
                  {pairCode}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenQr}
                  aria-label="Show pairing QR code"
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                >
                  <QrCode className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onCopyLink}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      Copy link
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {peers.length > 0 && (
            <div className="mt-3 divide-y divide-slate-100">
              {peers.map((peer) => (
                <div key={peer.peerId} className="flex items-center gap-3 py-2">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700">
                    <Smartphone className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {peer.emailHint || peer.displayName}
                    </p>
                    <p className="text-xs text-slate-500">
                      {peer.deviceLabel}
                      <span aria-hidden="true"> · </span>
                      {peer.connectionState === 'connected' ? 'Direct P2P' : 'Linking…'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
