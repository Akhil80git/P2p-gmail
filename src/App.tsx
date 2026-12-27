/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  ImagePlus,
  LogOut,
  Plus,
  X,
} from 'lucide-react';
import {
  appRoot,
  chatKeyForPair,
  compressImageToDataUrl,
  downloadDataUrl,
  emailToKey,
  formatBytes,
  formatTime,
  initialFromEmail,
  isValidEmail,
  normalizeEmail,
} from './lib/gun';
import type { OnlineUser, PhotoMessage } from './types';

const MY_EMAIL_STORAGE = 'photobeam_user_gmail';
const ONLINE_WINDOW_MS = 25000;
const HEARTBEAT_MS = 8000;
const CHANNEL_NAME = 'photobeam-gun-sync';

function isUserOnline(user: OnlineUser | undefined, now: number): boolean {
  if (!user) return false;
  return user.online && now - user.lastSeen < ONLINE_WINDOW_MS;
}

export default function App() {
  const [myEmail, setMyEmail] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(MY_EMAIL_STORAGE) || '';
      return isValidEmail(saved) ? normalizeEmail(saved) : '';
    } catch {
      return '';
    }
  });
  const [loginInput, setLoginInput] = useState('');
  const [loginError, setLoginError] = useState('');

  const [users, setUsers] = useState<Record<string, OnlineUser>>({});
  const [now, setNow] = useState(() => Date.now());
  const [selectedEmail, setSelectedEmail] = useState<string>('');
  const [findEmailInput, setFindEmailInput] = useState('');
  const [messages, setMessages] = useState<Record<string, PhotoMessage>>({});
  const [unreadMap, setUnreadMap] = useState<Record<string, number>>({});
  const [isSending, setIsSending] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<PhotoMessage | null>(null);
  const [notice, setNotice] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const bcRef = useRef<BroadcastChannel | null>(null);
  const selectedEmailRef = useRef(selectedEmail);
  selectedEmailRef.current = selectedEmail;

  const showNotice = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice((curr) => (curr === text ? '' : curr)), 3200);
  };

  // Update clock every 5s so online/offline presence stays accurate
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  // Same-device instant tab sync + Gun.js global relay sync for presence
  useEffect(() => {
    if (!myEmail) return;

    const myKey = emailToKey(myEmail);
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;
    bcRef.current = channel;

    const announcePresence = (online: boolean) => {
      const payload: OnlineUser = {
        email: myEmail,
        key: myKey,
        lastSeen: Date.now(),
        online,
      };
      appRoot.get('users').get(myKey).put(payload);
      channel?.postMessage({ type: 'presence', user: payload });
    };

    const mergeUser = (raw: unknown) => {
      if (!raw || typeof raw !== 'object') return;
      const d = raw as Record<string, unknown>;
      const email = typeof d.email === 'string' ? normalizeEmail(d.email) : '';
      if (!isValidEmail(email) || email === myEmail) return;
      const key = emailToKey(email);
      const lastSeen = typeof d.lastSeen === 'number' ? d.lastSeen : 0;
      const online = d.online !== false;
      setUsers((prev) => {
        const existing = prev[key];
        if (existing && existing.lastSeen > lastSeen) return prev;
        return {
          ...prev,
          [key]: { email, key, lastSeen, online },
        };
      });
    };

    const handleIncomingPhoto = (raw: unknown) => {
      if (!raw || typeof raw !== 'object') return;
      const d = raw as Record<string, unknown>;
      const id = typeof d.id === 'string' ? d.id : '';
      const from = typeof d.from === 'string' ? normalizeEmail(d.from) : '';
      const to = typeof d.to === 'string' ? normalizeEmail(d.to) : '';
      const dataUrl = typeof d.dataUrl === 'string' ? d.dataUrl : '';
      if (!id || !from || !to || !dataUrl.startsWith('data:image/')) return;
      if (from !== myEmail && to !== myEmail) return;

      const msg: PhotoMessage = {
        id,
        from,
        to,
        name: typeof d.name === 'string' ? d.name : 'photo.jpg',
        dataUrl,
        size: typeof d.size === 'number' ? d.size : 0,
        createdAt: typeof d.createdAt === 'number' ? d.createdAt : Date.now(),
      };

      const peer = from === myEmail ? to : from;
      setMessages((prev) => {
        if (prev[id]) return prev;
        if (to === myEmail && selectedEmailRef.current !== peer) {
          setUnreadMap((u) => ({ ...u, [peer]: (u[peer] || 0) + 1 }));
        }
        return { ...prev, [id]: msg };
      });
    };

    if (channel) {
      channel.onmessage = (event) => {
        const payload = event.data as { type?: string; user?: OnlineUser; msg?: PhotoMessage };
        if (payload?.type === 'presence' && payload.user) {
          mergeUser(payload.user);
        } else if (payload?.type === 'photo' && payload.msg) {
          handleIncomingPhoto(payload.msg);
        }
      };
    }

    announcePresence(true);
    const heartbeat = window.setInterval(() => announcePresence(true), HEARTBEAT_MS);

    const usersRef = appRoot.get('users');
    usersRef.map().on((data: unknown) => {
      mergeUser(data);
    });

    const onBeforeUnload = () => announcePresence(false);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onBeforeUnload);

    return () => {
      announcePresence(false);
      clearInterval(heartbeat);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onBeforeUnload);
      usersRef.off();
      channel?.close();
      bcRef.current = null;
    };
  }, [myEmail]);

  // Listen to selected pair's Gun.js image node
  useEffect(() => {
    if (!myEmail || !selectedEmail) return;
    setUnreadMap((prev) => {
      if (!prev[selectedEmail]) return prev;
      const next = { ...prev };
      delete next[selectedEmail];
      return next;
    });

    const key = chatKeyForPair(myEmail, selectedEmail);
    const chatRef = appRoot.get('chats').get(key);

    chatRef.map().on((data: unknown) => {
      if (!data || typeof data !== 'object') return;
      const d = data as Record<string, unknown>;
      const id = typeof d.id === 'string' ? d.id : '';
      const from = typeof d.from === 'string' ? normalizeEmail(d.from) : '';
      const to = typeof d.to === 'string' ? normalizeEmail(d.to) : '';
      const dataUrl = typeof d.dataUrl === 'string' ? d.dataUrl : '';
      if (!id || !from || !to || !dataUrl.startsWith('data:image/')) return;
      if (from !== myEmail && to !== myEmail) return;

      const msg: PhotoMessage = {
        id,
        from,
        to,
        name: typeof d.name === 'string' ? d.name : 'photo.jpg',
        dataUrl,
        size: typeof d.size === 'number' ? d.size : 0,
        createdAt: typeof d.createdAt === 'number' ? d.createdAt : Date.now(),
      };
      setMessages((prev) => (prev[id] ? prev : { ...prev, [id]: msg }));
    });

    return () => {
      chatRef.off();
    };
  }, [myEmail, selectedEmail]);

  const sortedUsers = useMemo(() => {
    const list = Object.values(users);
    return list.sort((a, b) => {
      const aOnline = isUserOnline(a, now) ? 1 : 0;
      const bOnline = isUserOnline(b, now) ? 1 : 0;
      if (aOnline !== bOnline) return bOnline - aOnline;
      return b.lastSeen - a.lastSeen;
    });
  }, [users, now]);

  const activeMessages = useMemo(() => {
    if (!myEmail || !selectedEmail) return [];
    return Object.values(messages)
      .filter(
        (m) =>
          (m.from === myEmail && m.to === selectedEmail) ||
          (m.from === selectedEmail && m.to === myEmail)
      )
      .sort((a, b) => a.createdAt - b.createdAt);
  }, [messages, myEmail, selectedEmail]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length, selectedEmail]);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeEmail(loginInput);
    if (!isValidEmail(clean)) {
      setLoginError('Please enter a valid Gmail address.');
      return;
    }
    setLoginError('');
    try {
      localStorage.setItem(MY_EMAIL_STORAGE, clean);
    } catch {
      // ignore
    }
    setMyEmail(clean);
  };

  const handleLogout = () => {
    if (myEmail) {
      const myKey = emailToKey(myEmail);
      const offlinePayload: OnlineUser = {
        email: myEmail,
        key: myKey,
        lastSeen: Date.now(),
        online: false,
      };
      appRoot.get('users').get(myKey).put(offlinePayload);
      bcRef.current?.postMessage({ type: 'presence', user: offlinePayload });
    }
    try {
      localStorage.removeItem(MY_EMAIL_STORAGE);
    } catch {
      // ignore
    }
    setMyEmail('');
    setSelectedEmail('');
    setUsers({});
    setMessages({});
    setUnreadMap({});
  };

  const handleOpenByEmail = (e: React.FormEvent) => {
    e.preventDefault();
    const target = normalizeEmail(findEmailInput);
    if (!isValidEmail(target)) {
      showNotice('Enter a valid Gmail address.');
      return;
    }
    if (target === myEmail) {
      showNotice('Enter the other person’s Gmail.');
      return;
    }
    const key = emailToKey(target);
    setUsers((prev) =>
      prev[key]
        ? prev
        : {
            ...prev,
            [key]: { email: target, key, lastSeen: 0, online: false },
          }
    );
    setSelectedEmail(target);
    setFindEmailInput('');
  };

  const handleSendFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).filter((f) => f.type.startsWith('image/'));
    e.target.value = '';
    if (!files.length || !selectedEmail || !myEmail) return;

    setIsSending(true);
    try {
      const pairKey = chatKeyForPair(myEmail, selectedEmail);
      for (const file of files) {
        const { dataUrl, size } = await compressImageToDataUrl(file);
        const msg: PhotoMessage = {
          id: crypto.randomUUID(),
          from: myEmail,
          to: selectedEmail,
          name: file.name,
          dataUrl,
          size,
          createdAt: Date.now(),
        };

        setMessages((prev) => ({ ...prev, [msg.id]: msg }));
        appRoot.get('chats').get(pairKey).get(msg.id).put(msg);
        bcRef.current?.postMessage({ type: 'photo', msg });
      }
      showNotice(`Sent ${files.length} photo${files.length === 1 ? '' : 's'}.`);
    } catch {
      showNotice('Could not send image. Try another photo.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSaveAll = () => {
    activeMessages.forEach((m, i) => {
      window.setTimeout(() => downloadDataUrl(m.dataUrl, m.name), i * 220);
    });
  };

  const selectedUserObj = selectedEmail ? users[emailToKey(selectedEmail)] : undefined;
  const selectedOnline = isUserOnline(selectedUserObj, now);

  if (!myEmail) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F5F7FA] p-4">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-8">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            PhotoBeam
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Enter your Gmail to go online and send photos directly via Gun.js.
          </p>

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label htmlFor="gmail-input" className="block text-xs font-medium text-slate-700">
                Your Gmail
              </label>
              <input
                id="gmail-input"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoFocus
                placeholder="you@gmail.com"
                value={loginInput}
                onChange={(e) => {
                  setLoginInput(e.target.value);
                  if (loginError) setLoginError('');
                }}
                className="mt-1.5 h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
              {loginError && (
                <p className="mt-1.5 text-xs font-medium text-rose-700">{loginError}</p>
              )}
            </div>

            <button
              type="submit"
              className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-800"
            >
              Go Online
            </button>
          </form>
        </div>
      </main>
    );
  }

  return (
    <div className="flex h-dvh flex-col bg-[#F5F7FA] text-slate-900">
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200/80 bg-white px-4 sm:px-6">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          PhotoBeam
        </span>

        <div className="flex min-w-0 items-center gap-2 text-xs text-slate-700">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-emerald-600" />
          <span className="truncate font-medium">{myEmail}</span>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          aria-label="Switch Gmail"
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Switch</span>
        </button>
      </header>

      <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 overflow-hidden sm:p-4 sm:gap-4">
        {/* Left: Online Gmail list */}
        <aside
          className={`flex min-h-0 w-full flex-col bg-white sm:w-80 sm:shrink-0 sm:rounded-2xl sm:border sm:border-slate-200/80 ${
            selectedEmail ? 'hidden sm:flex' : 'flex'
          }`}
        >
          <form onSubmit={handleOpenByEmail} className="flex gap-2 border-b border-slate-100 p-3">
            <input
              type="email"
              inputMode="email"
              placeholder="Open friend@gmail.com"
              value={findEmailInput}
              onChange={(e) => setFindEmailInput(e.target.value)}
              className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Open Gmail chat"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
            </button>
          </form>

          <div className="flex-1 overflow-y-auto">
            {sortedUsers.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <p className="text-sm font-medium text-slate-800">Waiting for users…</p>
                <p className="mt-1 text-xs text-slate-500">
                  Open this site on the second phone and enter its Gmail, or type it above.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {sortedUsers.map((user) => {
                  const online = isUserOnline(user, now);
                  const unread = unreadMap[user.email] || 0;
                  const active = selectedEmail === user.email;
                  return (
                    <li key={user.key}>
                      <button
                        type="button"
                        onClick={() => setSelectedEmail(user.email)}
                        className={`flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
                          active ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-900 font-display text-sm font-semibold text-white">
                          {initialFromEmail(user.email)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-900">
                            {user.email}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 rounded-full ${
                                online ? 'bg-emerald-600' : 'bg-slate-300'
                              }`}
                            />
                            <span>{online ? 'Online' : 'Offline'}</span>
                          </p>
                        </div>
                        {unread > 0 && (
                          <span className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                            +{unread}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Right: Direct photo thread */}
        <section
          className={`flex min-h-0 min-w-0 flex-1 flex-col bg-white sm:rounded-2xl sm:border sm:border-slate-200/80 ${
            selectedEmail ? 'flex' : 'hidden sm:flex'
          }`}
        >
          {!selectedEmail ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <p className="font-display text-lg font-semibold text-slate-900">
                Select a Gmail to share photos
              </p>
              <p className="mt-1 max-w-xs text-sm text-slate-500">
                Pick someone who is online on the left, or type their Gmail address to start sending images.
              </p>
            </div>
          ) : (
            <>
              <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-3 sm:px-4">
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedEmail('')}
                    aria-label="Back to users"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 sm:hidden"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {selectedEmail}
                    </p>
                    <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full ${
                          selectedOnline ? 'bg-emerald-600' : 'bg-slate-300'
                        }`}
                      />
                      <span>{selectedOnline ? 'Online' : 'Offline — photos sync when online'}</span>
                    </p>
                  </div>
                </div>

                {activeMessages.length > 0 && (
                  <button
                    type="button"
                    onClick={handleSaveAll}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Save All
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto bg-slate-50/60 p-4">
                {activeMessages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center text-center">
                    <p className="text-sm font-medium text-slate-700">No photos yet</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Tap Send Photos below to share images with {selectedEmail}.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {activeMessages.map((msg) => {
                      const mine = msg.from === myEmail;
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${mine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[78%] overflow-hidden rounded-2xl border sm:max-w-[300px] ${
                              mine
                                ? 'border-blue-600/20 bg-blue-700 text-white'
                                : 'border-slate-200/90 bg-white text-slate-900'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setPreviewPhoto(msg)}
                              className="block w-full overflow-hidden focus-visible:outline-none"
                            >
                              <img
                                src={msg.dataUrl}
                                alt={msg.name}
                                className="max-h-72 w-full object-cover"
                              />
                            </button>
                            <div className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]">
                              <span
                                className={`truncate tabular-nums ${
                                  mine ? 'text-blue-100' : 'text-slate-500'
                                }`}
                              >
                                {formatTime(msg.createdAt)} · {formatBytes(msg.size)}
                              </span>
                              <button
                                type="button"
                                onClick={() => downloadDataUrl(msg.dataUrl, msg.name)}
                                aria-label={`Download ${msg.name}`}
                                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                                  mine
                                    ? 'text-white hover:bg-white/15'
                                    : 'text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <Download className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={bottomRef} />
                  </div>
                )}
              </div>

              <div className="shrink-0 border-t border-slate-100 bg-white p-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => void handleSendFiles(e)}
                  className="sr-only"
                />
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
                >
                  <ImagePlus className="h-4 w-4" aria-hidden="true" />
                  {isSending ? 'Sending photos…' : 'Send Photos'}
                </button>
              </div>
            </>
          )}
        </section>
      </div>

      {previewPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 z-50 flex flex-col bg-slate-950/92 p-4"
        >
          <div className="flex items-center justify-between gap-3 text-white">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{previewPhoto.name}</p>
              <p className="text-xs text-slate-300 tabular-nums">
                {previewPhoto.from} · {formatBytes(previewPhoto.size)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  downloadDataUrl(previewPhoto.dataUrl, previewPhoto.name);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Save
              </button>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                aria-label="Close preview"
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div
            className="flex flex-1 items-center justify-center py-4"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={previewPhoto.dataUrl}
              alt={previewPhoto.name}
              className="max-h-full max-w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg sm:bottom-6 whitespace-nowrap"
        >
          {notice}
        </div>
      )}
    </div>
  );
}
