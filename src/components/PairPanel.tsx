import React, { useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Mail,
  QrCode,
  RefreshCw,
  Smartphone,
  Wifi,
} from 'lucide-react';
import type { PeerInfo, SavedPair, TransferMode } from '../types';
import { isValidEmail } from '../utils/format';

interface PairPanelProps {
  mode: TransferMode;
  onModeChange: (mode: TransferMode) => void;
  myEmail: string;
  peerEmail: string;
  onMyEmailChange: (value: string) => void;
  onPeerEmailChange: (value: string) => void;
  roomCode: string;
  customCodeInput: string;
  onCustomCodeInputChange: (value: string) => void;
  onJoinByEmails: () => void;
  onJoinCustomCode: () => void;
  onGenerateNewCode: () => void;
  onDisconnectRoom: () => void;
  onOpenQr: () => void;
  onCopyLink: () => void;
  copiedLink: boolean;
  socketState: 'disconnected' | 'connecting' | 'connected';
  peers: PeerInfo[];
  hasDirectWebRTC: boolean;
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
  roomCode,
  customCodeInput,
  onCustomCodeInputChange,
  onJoinByEmails,
  onJoinCustomCode,
  onGenerateNewCode,
  onDisconnectRoom,
  onOpenQr,
  onCopyLink,
  copiedLink,
  socketState,
  peers,
  hasDirectWebRTC,
  savedPairs,
  onApplySavedPair,
}) => {
  const [showCodeJoin, setShowCodeJoin] = useState(false);

  const canPairByEmail = isValidEmail(myEmail) && isValidEmail(peerEmail);

  const statusText = (() => {
    if (!roomCode) return 'Not paired yet';
    if (socketState === 'connecting') return 'Connecting to pairing room…';
    if (socketState === 'disconnected') return 'Reconnecting…';
    if (peers.length === 0) return 'Waiting for other phone to join';
    if (hasDirectWebRTC) return `Direct P2P ready · ${peers.length} device${peers.length === 1 ? '' : 's'}`;
    return `Live relay ready · ${peers.length} device${peers.length === 1 ? '' : 's'}`;
  })();

  const statusTone = (() => {
    if (peers.length > 0 && hasDirectWebRTC) return 'bg-emerald-600';
    if (peers.length > 0) return 'bg-blue-600';
    if (socketState === 'connected') return 'bg-amber-500';
    return 'bg-slate-300';
  })();

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => onModeChange('p2p')}
          className={`flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-all whitespace-nowrap ${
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
          className={`flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-all whitespace-nowrap ${
            mode === 'gmail'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Mail className="h-4 w-4" aria-hidden="true" />
          Gmail &amp; Share
        </button>
      </div>

      <div className="mt-5">
        <h2 className="font-display text-lg font-semibold text-slate-900">
          Pair Gmail addresses
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          {mode === 'p2p'
            ? 'Enter both Gmail addresses on each phone to open the exact same private P2P room.'
            : 'Use both Gmail addresses to bundle images for Gmail, ZIP download, or Android Share to Photos.'}
        </p>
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
            onClick={onJoinByEmails}
            disabled={!canPairByEmail}
            className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
          >
            {roomCode ? 'Update Gmail Pair & Connect' : 'Connect Private P2P Room'}
          </button>
        )}
      </div>

      {savedPairs.length > 0 && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <p className="text-xs font-medium text-slate-500">Recent pairs</p>
          <div className="mt-2 flex flex-col divide-y divide-slate-100">
            {savedPairs.slice(0, 3).map((pair) => (
              <button
                key={`${pair.myEmail}-${pair.peerEmail}`}
                type="button"
                onClick={() => onApplySavedPair(pair)}
                className="flex min-h-[44px] items-center justify-between gap-3 py-2 text-left text-xs text-slate-700 transition-colors hover:text-blue-700"
              >
                <span className="truncate font-medium">
                  {pair.peerEmail}
                </span>
                <span className="shrink-0 text-slate-400">Use</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {mode === 'p2p' && (
        <div className="mt-5 border-t border-slate-100 pt-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${statusTone}`}
              />
              <span>{statusText}</span>
            </div>
            {roomCode && (
              <button
                type="button"
                onClick={onDisconnectRoom}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap"
              >
                Leave
              </button>
            )}
          </div>

          {roomCode ? (
            <div className="mt-4 space-y-4">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3">
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Room code</p>
                  <p className="mt-0.5 font-mono text-lg font-semibold tracking-widest text-slate-900 tabular-nums">
                    {roomCode}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onOpenQr}
                    aria-label="Show pairing QR code"
                    className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100"
                  >
                    <QrCode className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onCopyLink}
                    aria-label="Copy room invite link"
                    className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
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

              {peers.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-500">Connected devices</p>
                  <div className="divide-y divide-slate-100">
                    {peers.map((peer) => (
                      <div
                        key={peer.peerId}
                        className="flex items-center justify-between gap-3 py-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700">
                            <Smartphone className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-slate-900">
                              {peer.emailHint || peer.displayName}
                            </p>
                            <p className="text-xs text-slate-500">
                              {peer.deviceLabel}
                              <span aria-hidden="true"> · </span>
                              {peer.connectionState === 'connected'
                                ? 'Direct P2P'
                                : peer.connectionState === 'relay'
                                  ? 'Live relay'
                                  : 'Linking…'}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
              <button
                type="button"
                onClick={onGenerateNewCode}
                className="inline-flex min-h-[38px] items-center gap-1.5 font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Start with random code
              </button>
              <button
                type="button"
                onClick={() => setShowCodeJoin((prev) => !prev)}
                className="inline-flex min-h-[38px] items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                Have a room code?
              </button>
            </div>
          )}

          {showCodeJoin && (
            <div className="mt-3 flex gap-2">
              <input
                type="text"
                placeholder="Enter code (e.g. A7K9P2)"
                value={customCodeInput}
                onChange={(e) => onCustomCodeInputChange(e.target.value.toUpperCase())}
                className="h-11 flex-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3 font-mono text-sm uppercase tracking-wider text-slate-900 placeholder:font-sans placeholder:normal-case placeholder:tracking-normal focus:border-blue-600 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  onJoinCustomCode();
                  setShowCodeJoin(false);
                }}
                disabled={customCodeInput.trim().length < 4}
                className="min-h-[44px] rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap"
              >
                Join
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
