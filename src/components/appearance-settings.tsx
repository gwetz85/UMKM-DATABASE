'use client';

import { Check, Monitor, Moon, RotateCcw, Sparkles, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { useAppearance } from '@/components/appearance-provider';
import { HEADING_FONTS, PRIMARY_COLORS, SECONDARY_COLORS, type AppearanceMode, type TextSize } from '@/lib/appearance';

const MODES: { id: AppearanceMode; label: string; icon: any }[] = [
  { id: 'light', label: 'Terang', icon: Sun },
  { id: 'dark', label: 'Gelap', icon: Moon },
  { id: 'system', label: 'Ikut Sistem', icon: Monitor },
  { id: 'liquid-glass', label: 'Liquid Glass', icon: Sparkles },
];

const SIZES: { id: TextSize; label: string; sample: string }[] = [
  { id: 'sm', label: 'Kecil', sample: 'text-xs' },
  { id: 'md', label: 'Sedang', sample: 'text-sm' },
  { id: 'lg', label: 'Besar', sample: 'text-base' },
];

const optionCls = (active: boolean) =>
  cn(
    'flex flex-col items-center justify-center gap-2 rounded-2xl border-2 px-3 py-4 text-sm font-bold transition-all active:scale-95 hover:-translate-y-0.5',
    active ? 'border-primary bg-gradient-to-br from-primary/15 to-primary/5 text-primary shadow-lg shadow-primary/20' : 'border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 hover:border-primary/40 hover:shadow-md text-muted-foreground'
  );

export function AppearanceSettings() {
  const { appearance: a, update, reset } = useAppearance();

  return (
    <div className="space-y-8">
      <section className="space-y-3 rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-4 sm:p-5">
        <Label className="font-black uppercase tracking-wider text-[11px] text-slate-500">Tema</Label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {MODES.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => update({ mode: id })} className={optionCls(a.mode === id)}>
              <Icon className="w-5 h-5" />
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-4 sm:p-5">
        <Label className="font-black uppercase tracking-wider text-[11px] text-slate-500">Warna Utama</Label>
        <div className="flex flex-wrap gap-3">
          {PRIMARY_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              title={c.name}
              aria-label={`Warna utama ${c.name}`}
              onClick={() => update({ primary: c.id })}
              className={cn(
                'w-12 h-12 rounded-2xl border-4 shadow-md flex items-center justify-center transition-all hover:scale-110 active:scale-95',
                a.primary === c.id ? 'border-foreground/60 scale-110' : 'border-white dark:border-slate-700'
              )}
              style={{ backgroundColor: c.hex }}
            >
              {a.primary === c.id && <Check className="w-5 h-5 text-white drop-shadow" />}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground">Mengubah tombol, header, dan aksen di seluruh aplikasi (hanya untuk akun Anda).</p>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-4 sm:p-5">
        <Label className="font-black uppercase tracking-wider text-[11px] text-slate-500">Warna Sekunder <span className="font-normal text-muted-foreground">(opsional)</span></Label>
        <div className="flex flex-wrap gap-3 items-center">
          <button
            type="button"
            onClick={() => update({ secondary: 'none' })}
            className={cn('h-10 px-4 rounded-xl border-2 text-xs font-bold', a.secondary === 'none' ? 'border-primary text-primary bg-primary/10' : 'border-border text-muted-foreground')}
          >
            Bawaan
          </button>
          {SECONDARY_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              title={c.name}
              aria-label={`Warna sekunder ${c.name}`}
              onClick={() => update({ secondary: c.id })}
              className={cn(
                'w-10 h-10 rounded-xl border-4 shadow flex items-center justify-center transition-all hover:scale-110 active:scale-95',
                a.secondary === c.id ? 'border-foreground/60 scale-110' : 'border-white dark:border-slate-700'
              )}
              style={{ backgroundColor: c.hex }}
            >
              {a.secondary === c.id && <Check className="w-4 h-4 text-white drop-shadow" />}
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-4 sm:p-5">
        <Label className="font-black uppercase tracking-wider text-[11px] text-slate-500">Ukuran Teks</Label>
        <div className="grid grid-cols-3 gap-3 max-w-md">
          {SIZES.map((s) => (
            <button key={s.id} type="button" onClick={() => update({ textSize: s.id })} className={optionCls(a.textSize === s.id)}>
              <span className={cn('font-black', s.sample)}>Aa</span>
              {s.label}
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-4 sm:p-5">
        <Label className="font-black uppercase tracking-wider text-[11px] text-slate-500">Font Judul</Label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {HEADING_FONTS.map((f) => (
            <button key={f.id} type="button" onClick={() => update({ headingFont: f.id })} className={cn(optionCls(a.headingFont === f.id), 'items-start text-left')}>
              <span
                className="text-lg font-extrabold leading-tight"
                style={f.cssVar ? { fontFamily: `var(${f.cssVar})` } : undefined}
              >
                Dashboard SIMPU
              </span>
              <span className="text-[11px] font-medium opacity-80">{f.name}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="flex items-center justify-between gap-3 pt-2 border-t">
        <p className="text-[11px] text-muted-foreground">Tersimpan otomatis di perangkat ini untuk akun Anda dan langsung diterapkan.</p>
        <Button type="button" variant="outline" size="sm" onClick={reset} className="gap-1.5 shrink-0">
          <RotateCcw className="w-3.5 h-3.5" /> Reset
        </Button>
      </div>
    </div>
  );
}
