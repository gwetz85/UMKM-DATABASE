'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Home,
  Search,
  Plus,
  MessageSquare,
  LayoutGrid,
  LogIn,
} from 'lucide-react';
import { useUser } from '@/firebase';
import { useSidebar } from '@/components/ui/sidebar';
import { useSoundEffect } from '@/hooks/use-sound-effect';
import { cn } from '@/lib/utils';

type NavItem = {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
  highlight?: boolean;
  onClick?: (e: React.MouseEvent) => void;
};

export function MobileBottomNav() {
  const pathname = usePathname();
  const { user } = useUser();
  const { toggleSidebar, openMobile } = useSidebar();
  const { playSound } = useSoundEffect();

  // Do not show on login, fullscreen layar informasi, or attendance check screen
  if (
    pathname === '/login' ||
    pathname?.startsWith('/layar-informasi') ||
    pathname === '/cek-daftar-hadir' ||
    pathname?.startsWith('/cek-daftar-hadir') ||
    pathname === '/daftar-hadir/cek' ||
    pathname?.startsWith('/daftar-hadir/cek') ||
    pathname?.startsWith('/portal-survey')
  ) {
    return null;
  }

  // Public Nav Items (when user is not logged in)
  if (!user) {
    const publicItems: NavItem[] = [
      {
        label: 'Cek Data',
        href: '/cek-data',
        icon: Search,
        active: pathname === '/cek-data' || pathname?.startsWith('/cek-data'),
      },
      {
        label: 'Daftar',
        href: '/daftar',
        icon: Plus,
        active: pathname === '/daftar' || pathname?.startsWith('/pendaftaran'),
        highlight: true,
      },
      {
        label: 'Masuk',
        href: '/login',
        icon: LogIn,
        active: pathname === '/login',
      },
    ];

    return (
      <nav
        aria-label="Navigasi Bawah Publik"
        className="md:hidden fixed inset-x-0 bottom-0 z-50 bg-white/95 dark:bg-[#0d1916]/95 backdrop-blur-xl border-t border-slate-200/80 dark:border-emerald-950/80 shadow-[0_-6px_24px_-8px_rgba(11,90,72,0.14)] dark:shadow-[0_-8px_28px_-8px_rgba(0,0,0,0.65)] print:hidden"
        style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="max-w-md mx-auto grid grid-cols-3 items-end px-3 pt-1.5">
          {publicItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => playSound('click')}
                className={cn(
                  'relative flex flex-col items-center justify-center min-h-[50px] py-1 px-2 rounded-2xl transition-all duration-150 active:scale-95 select-none',
                  item.active
                    ? 'text-[#0b5a48] dark:text-[#2fbf94]'
                    : 'text-slate-500 dark:text-slate-400'
                )}
              >
                {item.active && !item.highlight && (
                  <span
                    className="absolute -top-1.5 w-7 h-1 rounded-full bg-[#0b5a48] dark:bg-[#2fbf94]"
                    aria-hidden="true"
                  />
                )}
                {item.highlight ? (
                  <div className="w-12 h-12 -mt-6 rounded-2xl bg-gradient-to-br from-[#0b5a48] to-[#0f766e] dark:from-[#2fbf94] dark:to-[#10b981] text-white dark:text-[#06231b] flex items-center justify-center shadow-lg shadow-emerald-900/25 ring-4 ring-white dark:ring-[#0d1916] active:scale-90 transition-transform">
                    <Icon className="w-6 h-6 stroke-[2.5]" />
                  </div>
                ) : (
                  <div
                    className={cn(
                      'w-10 h-7 rounded-xl flex items-center justify-center transition-colors',
                      item.active
                        ? 'bg-emerald-50 dark:bg-emerald-950/70 text-[#0b5a48] dark:text-[#2fbf94]'
                        : ''
                    )}
                  >
                    <Icon className="w-5 h-5 stroke-[2.1]" />
                  </div>
                )}
                <span
                  className={cn(
                    'text-[10.5px] mt-1 leading-none tracking-tight',
                    item.active || item.highlight ? 'font-extrabold' : 'font-semibold'
                  )}
                >
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    );
  }

  // 5 Logged-in items: Beranda, Cek Data, Input (+ di tengah), Pesan, Menu
  const navItems: NavItem[] = [
    {
      label: 'Beranda',
      href: '/',
      icon: Home,
      active: pathname === '/' || pathname === '/dashboard',
    },
    {
      label: 'Cek Data',
      href: '/check-data',
      icon: Search,
      active: pathname === '/check-data' || pathname === '/cek-data',
    },
    {
      label: 'Input',
      href: '/input',
      icon: Plus,
      active: pathname === '/input',
      highlight: true,
    },
    {
      label: 'Pesan',
      href: '/messages',
      icon: MessageSquare,
      active: pathname === '/messages',
    },
    {
      label: 'Menu',
      href: '#',
      onClick: (e: React.MouseEvent) => {
        e.preventDefault();
        playSound('click');
        toggleSidebar();
      },
      icon: LayoutGrid,
      active: openMobile,
    },
  ];

  return (
    <nav
      aria-label="Navigasi Bawah SIMPU"
      className="md:hidden fixed inset-x-0 bottom-0 z-50 bg-white/95 dark:bg-[#0d1916]/95 backdrop-blur-xl border-t border-slate-200/80 dark:border-emerald-950/80 shadow-[0_-6px_24px_-8px_rgba(11,90,72,0.14)] dark:shadow-[0_-8px_28px_-8px_rgba(0,0,0,0.65)] print:hidden"
      style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom, 0px))' }}
    >
      <div className="max-w-lg mx-auto grid grid-cols-5 items-end px-1.5 pt-1.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isCurrentActive = item.active;

          const innerContent = (
            <>
              {isCurrentActive && !item.highlight && (
                <span
                  className="absolute -top-1.5 w-7 h-1 rounded-full bg-[#0b5a48] dark:bg-[#2fbf94] transition-all"
                  aria-hidden="true"
                />
              )}

              {item.highlight ? (
                <div
                  className={cn(
                    'w-12 h-12 -mt-6 rounded-2xl bg-gradient-to-br from-[#0b5a48] to-[#0f766e] dark:from-[#2fbf94] dark:to-[#10b981] text-white dark:text-[#06231b] flex items-center justify-center shadow-lg shadow-emerald-900/25 ring-4 ring-white dark:ring-[#0d1916] active:scale-90 transition-transform',
                    isCurrentActive && 'ring-emerald-100 dark:ring-emerald-950'
                  )}
                  aria-hidden="true"
                >
                  <Icon className="w-6 h-6 stroke-[2.6]" />
                </div>
              ) : (
                <div
                  className={cn(
                    'w-10 h-7 rounded-xl flex items-center justify-center transition-colors',
                    isCurrentActive
                      ? 'bg-emerald-50 dark:bg-emerald-950/70 text-[#0b5a48] dark:text-[#2fbf94]'
                      : 'text-slate-500 dark:text-slate-400'
                  )}
                >
                  <Icon className={cn('w-5 h-5', isCurrentActive ? 'stroke-[2.4]' : 'stroke-[2]')} />
                </div>
              )}

              <span
                className={cn(
                  'text-[10px] mt-1 leading-none whitespace-nowrap tracking-tight',
                  isCurrentActive
                    ? 'text-[#0b5a48] dark:text-[#2fbf94] font-extrabold'
                    : item.highlight
                    ? 'text-[#0b5a48] dark:text-[#2fbf94] font-bold'
                    : 'text-slate-500 dark:text-slate-400 font-semibold'
                )}
              >
                {item.label}
              </span>
            </>
          );

          if (item.onClick) {
            return (
              <button
                key={item.label}
                type="button"
                onClick={item.onClick}
                aria-label={item.label}
                aria-pressed={isCurrentActive}
                className="relative flex flex-col items-center justify-center min-h-[50px] py-1 px-1 rounded-2xl transition-all duration-150 active:scale-95 outline-none select-none cursor-pointer"
              >
                {innerContent}
              </button>
            );
          }

          return (
            <Link
              key={item.label}
              href={item.href}
              aria-label={item.label}
              aria-current={isCurrentActive ? 'page' : undefined}
              onClick={() => playSound('click')}
              className="relative flex flex-col items-center justify-center min-h-[50px] py-1 px-1 rounded-2xl transition-all duration-150 active:scale-95 select-none"
            >
              {innerContent}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
