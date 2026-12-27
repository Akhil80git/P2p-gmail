import React from 'react';
import { Check, Download, Share, Smartphone } from 'lucide-react';

interface InstallViewProps {
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  onInstall: () => void;
}

const HERO_IMAGE_SRC = '/src/assets/images/photobeam_transfer_hero_1798364946392.jpg';

export const InstallView: React.FC<InstallViewProps> = ({
  isInstallable,
  isInstalled,
  isIOS,
  isAndroid,
  onInstall,
}) => {
  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white lg:grid lg:grid-cols-12 lg:items-stretch">
        <div className="flex flex-col justify-center p-6 sm:p-8 lg:col-span-6">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
            Install PhotoBeam on your phone
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
            Install this app directly to your Android or iPhone home screen so it launches full-screen like a native APK—with offline shell caching and instant access to P2P photo transfers.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {isInstalled ? (
              <div className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-emerald-50 px-5 text-sm font-semibold text-emerald-800">
                <Check className="h-4 w-4" aria-hidden="true" />
                Already installed on this device
              </div>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={onInstall}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-blue-700 px-6 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Install App Now
              </button>
            ) : (
              <div className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-medium text-slate-700">
                <Smartphone className="h-4 w-4" aria-hidden="true" />
                Use the browser steps below to install
              </div>
            )}
          </div>
        </div>

        <div className="relative min-h-[220px] bg-slate-100 lg:col-span-6 lg:min-h-[340px]">
          <img
            src={HERO_IMAGE_SRC}
            alt="Two smartphones displaying photo galleries side by side"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <article className={`rounded-2xl border bg-white p-6 ${isAndroid ? 'border-blue-600/40' : 'border-slate-200/80'}`}>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            01. Android (Chrome / Edge)
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Adds a standalone app icon right to your app drawer—no Play Store or manual APK file needed.
          </p>
          <ol className="mt-5 space-y-3 text-sm text-slate-700">
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-blue-700 pt-0.5">1.</span>
              <span>Open this page in Chrome on your Android phone.</span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-blue-700 pt-0.5">2.</span>
              <span>Tap <strong>Install App Now</strong> above, or tap the <strong>⋮ menu</strong> in the top right.</span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-blue-700 pt-0.5">3.</span>
              <span>Choose <strong>Install app</strong> (or <strong>Add to Home screen</strong>) and confirm.</span>
            </li>
          </ol>
        </article>

        <article className={`rounded-2xl border bg-white p-6 ${isIOS ? 'border-blue-600/40' : 'border-slate-200/80'}`}>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            02. iPhone / iPad (Safari)
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Runs full-screen with direct Share Sheet integration into Apple Photos and Gmail.
          </p>
          <ol className="mt-5 space-y-3 text-sm text-slate-700">
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-blue-700 pt-0.5">1.</span>
              <span>Open this page in Safari.</span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-blue-700 pt-0.5">2.</span>
              <span className="inline-flex flex-wrap items-center gap-1">
                Tap the <strong>Share</strong> icon <Share className="inline h-3.5 w-3.5" aria-hidden="true" /> in the Safari toolbar.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-blue-700 pt-0.5">3.</span>
              <span>Scroll down and tap <strong>Add to Home Screen</strong>.</span>
            </li>
          </ol>
        </article>
      </div>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-6">
        <h2 className="font-display text-lg font-semibold text-slate-900">
          How direct saving to Photos works
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-5 text-sm leading-relaxed text-slate-600 md:grid-cols-3">
          <div>
            <p className="font-semibold text-slate-900">No silent background access</p>
            <p className="mt-1">
              Android and Google Photos protect every user&apos;s gallery, so no web app or email can drop images silently without the receiver tapping save.
            </p>
          </div>
          <div>
            <p className="font-semibold text-slate-900">1-tap Save All to Photos</p>
            <p className="mt-1">
              When images arrive over P2P, the receiver opens <strong>Photos</strong> and taps <strong>Save All to Photos</strong> (or enables auto-download) to save straight to their gallery.
            </p>
          </div>
          <div>
            <p className="font-semibold text-slate-900">Gmail &amp; ZIP fallback</p>
            <p className="mt-1">
              Prefer email? Switch to <strong>Gmail &amp; Share</strong> to send all photos directly through the Android Gmail app or download a single ZIP bundle.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
