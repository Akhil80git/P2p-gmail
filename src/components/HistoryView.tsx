import React, { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Clock, Trash2 } from 'lucide-react';
import type { HistoryRecord } from '../types';
import { formatBytes, formatRelativeTime } from '../utils/format';

interface HistoryViewProps {
  records: HistoryRecord[];
  onReconnect: (record: HistoryRecord) => void;
  onClearHistory: () => void;
}

type HistoryFilter = 'all' | 'sent' | 'received';

function modeLabel(mode: HistoryRecord['mode']): string {
  switch (mode) {
    case 'p2p-webrtc':
      return 'Direct P2P';
    case 'p2p-relay':
      return 'Live relay';
    case 'gmail-share':
      return 'Gmail share';
    case 'zip-pack':
      return 'ZIP bundle';
  }
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  records,
  onReconnect,
  onClearHistory,
}) => {
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = records.filter((rec) =>
    filter === 'all' ? true : rec.direction === filter
  );

  const totalTransferredBytes = records.reduce((sum, r) => sum + r.totalBytes, 0);
  const totalFiles = records.reduce((sum, r) => sum + r.fileCount, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Transfer History
          </h1>
          <p className="mt-1 text-sm text-slate-600 tabular-nums">
            {records.length === 0
              ? 'Stored privately on this device.'
              : `${totalFiles} photo${totalFiles === 1 ? '' : 's'} · ${formatBytes(totalTransferredBytes)} total · saved on this device`}
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
            {(['all', 'sent', 'received'] as HistoryFilter[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold capitalize transition-colors whitespace-nowrap ${
                  filter === key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {key}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
            <Clock className="h-7 w-7" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-slate-900">
            No {filter === 'all' ? '' : `${filter} `}transfers yet
          </h2>
          <p className="mt-1 max-w-sm text-sm text-slate-600">
            Every batch you send or receive via P2P, Gmail share, or ZIP bundle is logged locally so you can re-pair quickly.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
          <div className="divide-y divide-slate-100">
            {filtered.map((rec) => {
              const isSent = rec.direction === 'sent';
              return (
                <div
                  key={rec.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                        isSent
                          ? 'bg-blue-50 text-blue-700'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {isSent ? (
                        <ArrowUpRight className="h-5 w-5" aria-hidden="true" />
                      ) : (
                        <ArrowDownLeft className="h-5 w-5" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {rec.peerEmail || `Room ${rec.roomCode}`}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        {isSent ? 'Sent' : 'Received'}
                        <span aria-hidden="true"> · </span>
                        {rec.fileCount} photo{rec.fileCount === 1 ? '' : 's'}
                        <span aria-hidden="true"> · </span>
                        {formatBytes(rec.totalBytes)}
                        <span aria-hidden="true"> · </span>
                        {modeLabel(rec.mode)}
                        <span aria-hidden="true"> · </span>
                        {formatRelativeTime(rec.timestamp)}
                      </p>
                    </div>
                  </div>

                  {rec.roomCode && (
                    <button
                      type="button"
                      onClick={() => onReconnect(rec)}
                      className="inline-flex min-h-[40px] items-center justify-center self-start rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 sm:self-auto whitespace-nowrap"
                    >
                      Re-open pair
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {records.length > 0 && (
        <div className="flex items-center justify-end">
          {confirmClear ? (
            <div className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs">
              <span className="font-medium text-rose-900">Clear all history?</span>
              <button
                type="button"
                onClick={() => {
                  onClearHistory();
                  setConfirmClear(false);
                }}
                className="font-semibold text-rose-700 hover:underline"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="font-medium text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-rose-700"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Clear history
            </button>
          )}
        </div>
      )}
    </div>
  );
};
