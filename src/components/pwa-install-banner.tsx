'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Download, Share, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'simpu_pwa_install_dismissed_at';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function PwaInstallBanner() {
  const pathname = usePathname();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIosSafari, setIsIosSafari] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Hide if already installed as standalone PWA
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (isStandalone) return;

    // Respect recent dismissal
    try {
      const dismissedAt = localStorage.getItem(DISMISS_KEY);
      if (dismissedAt && Date.now() - Number(dismissedAt) < DISMISS_TTL_MS) {
        return;
      }
    } catch {
      // ignore storage errors
    }

    const ua = window.navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua);
    const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);

    if (isIos && isSafari) {
      setIsIosSafari(true);
      setVisible(true);
    }

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setVisible(true);
    };

    const onAppInstalled = () => {
      setVisible(false);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  if (
    !visible ||
    pathname === '/login' ||
    pathname?.startsWith('/layar-informasi') ||
    pathname?.startsWith('/cek-daftar-hadir') ||
    pathname?.startsWith('/daftar-hadir/cek') ||
    pathname?.startsWith('/portal-survey')
  ) {
    return null;
  }

  const handleDismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore
    }
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setVisible(false);
      }
      setDeferredPrompt(null);
    } catch {
      setVisible(false);
    }
  };

  return (
    <div
      className="md:hidden fixed inset-x-3 z-40 print:hidden animate-in fade-in slide-in-from-bottom-3 duration-200"
      style={{ bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))' }}
    >
      <div className="max-w-md mx-auto flex items-center gap-2.5 p-2.5 rounded-2xl bg-[#0b5a48] dark:bg-[#113329] text-white shadow-xl shadow-emerald-950/30 border border-emerald-400/25">
        <div className="w-9 h-9 rounded-xl bg-white p-1 shrink-0 flex items-center justify-center shadow-xs">
          <img src="/icon-192.png" alt="SIMPU" className="w-full h-full object-contain rounded-lg" />
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold leading-tight truncate">
            Pasang Aplikasi SIMPU
          </p>
          {isIosSafari && !deferredPrompt ? (
            <p className="text-[10.5px] text-emerald-100/90 leading-snug mt-0.5 flex items-center gap-1 flex-wrap">
              <span>Ketuk</span>
              <Share className="w-3 h-3 inline shrink-0" />
              <span>lalu &ldquo;Tambah ke Layar Utama&rdquo;</span>
            </p>
          ) : (
            <p className="text-[10.5px] text-emerald-100/90 leading-snug mt-0.5 truncate">
              Akses lebih cepat layar penuh seperti aplikasi native
            </p>
          )}
        </div>

        {deferredPrompt && (
          <button
            type="button"
            onClick={handleInstall}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white text-[#0b5a48] font-extrabold text-[11px] shrink-0 active:scale-95 transition-transform shadow-xs"
          >
            <Download className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Pasang</span>
          </button>
        )}

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Tutup banner pasang aplikasi"
          className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-white/90 flex items-center justify-center shrink-0 active:scale-90 transition-transform"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
