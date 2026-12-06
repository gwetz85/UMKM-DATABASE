// Pengaturan tampilan (UI saja). Disimpan per pengguna di localStorage.
// Tidak menyentuh Firebase sama sekali.

export type AppearanceMode = 'light' | 'dark' | 'system' | 'liquid-glass';
export type TextSize = 'sm' | 'md' | 'lg';

export interface Appearance {
  mode: AppearanceMode;
  primary: string; // id warna utama; 'default' = bawaan aplikasi
  secondary: string; // id warna sekunder; 'none' = bawaan aplikasi
  textSize: TextSize;
  headingFont: string;
}

export const DEFAULT_APPEARANCE: Appearance = {
  mode: 'light',
  primary: 'default',
  secondary: 'none',
  textSize: 'md',
  headingFont: 'jakarta',
};

export interface ColorOption {
  id: string;
  name: string;
  hex: string;
  light: string; // "H S% L%" untuk mode terang
  dark: string; // varian lebih terang untuk mode gelap
}

export const PRIMARY_COLORS: ColorOption[] = [
  { id: 'hijau', name: 'Hijau', hex: '#0f766e', light: '173 80% 26%', dark: '162 61% 47%' },
  { id: 'indigo', name: 'Indigo', hex: '#4f46e5', light: '243 75% 59%', dark: '239 84% 70%' },
  { id: 'biru', name: 'Biru', hex: '#2563eb', light: '221 83% 53%', dark: '213 94% 64%' },
  { id: 'oranye', name: 'Oranye', hex: '#ea580c', light: '21 90% 48%', dark: '24 95% 58%' },
  { id: 'ungu', name: 'Ungu', hex: '#9333ea', light: '271 81% 56%', dark: '270 91% 68%' },
  { id: 'merah', name: 'Merah', hex: '#dc2626', light: '0 72% 51%', dark: '0 91% 65%' },
  { id: 'pink', name: 'Pink', hex: '#db2777', light: '333 71% 51%', dark: '329 86% 66%' },
];

export const SECONDARY_COLORS: ColorOption[] = [
  { id: 'amber', name: 'Amber', hex: '#f59e0b', light: '38 92% 50%', dark: '38 92% 60%' },
  { id: 'cyan', name: 'Cyan', hex: '#06b6d4', light: '189 94% 43%', dark: '188 86% 53%' },
  { id: 'lime', name: 'Lime', hex: '#65a30d', light: '84 81% 36%', dark: '82 78% 55%' },
  { id: 'rose', name: 'Rose', hex: '#e11d48', light: '347 77% 50%', dark: '351 95% 71%' },
  { id: 'slate', name: 'Slate', hex: '#475569', light: '215 19% 35%', dark: '215 20% 65%' },
];

export interface HeadingFontOption {
  id: string;
  name: string;
  cssVar: string | null; // null = ikut font bawaan
}

export const HEADING_FONTS: HeadingFontOption[] = [
  { id: 'jakarta', name: 'Plus Jakarta Sans (Bawaan)', cssVar: null },
  { id: 'poppins', name: 'Poppins', cssVar: '--font-poppins' },
  { id: 'spacegrotesk', name: 'Space Grotesk', cssVar: '--font-space-grotesk' },
  { id: 'playfair', name: 'Playfair Display', cssVar: '--font-playfair' },
];

export const TEXT_SIZE_PX: Record<TextSize, string> = { sm: '14px', md: '', lg: '18px' };

const KEY_PREFIX = 'simpu-appearance:';
export const guestKey = () => `${KEY_PREFIX}guest`;
export const userKey = (uid?: string | null) => (uid ? `${KEY_PREFIX}${uid}` : guestKey());

export function loadAppearance(uid?: string | null): Appearance {
  if (typeof window === 'undefined') return DEFAULT_APPEARANCE;
  try {
    const raw = localStorage.getItem(userKey(uid)) ?? (uid ? null : localStorage.getItem(guestKey()));
    if (raw) return { ...DEFAULT_APPEARANCE, ...JSON.parse(raw) };
  } catch {}
  return DEFAULT_APPEARANCE;
}

export function saveAppearance(uid: string | null | undefined, value: Appearance) {
  try {
    localStorage.setItem(userKey(uid), JSON.stringify(value));
  } catch {}
}

export function resolveMode(mode: AppearanceMode): 'light' | 'dark' | 'liquid-glass' {
  if (mode !== 'system') return mode;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark';
  return 'light';
}

const STYLE_ID = 'simpu-appearance-style';

// Menerapkan warna, ukuran teks & font ke dokumen (mode terang/gelap ditangani ThemeProvider).
export function applyAppearanceStyles(a: Appearance) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  // Ukuran teks
  root.style.fontSize = TEXT_SIZE_PX[a.textSize] || '';

  // Font judul
  const font = HEADING_FONTS.find((f) => f.id === a.headingFont);
  if (font?.cssVar) root.style.setProperty('--font-heading', `var(${font.cssVar})`);
  else root.style.removeProperty('--font-heading');

  // Warna
  const p = PRIMARY_COLORS.find((c) => c.id === a.primary);
  const s = SECONDARY_COLORS.find((c) => c.id === a.secondary);
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!p && !s) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  const block = (tone: 'light' | 'dark') => {
    const out: string[] = [];
    if (p) {
      const v = p[tone];
      out.push(
        `--primary:${v}!important`,
        `--primary-foreground:0 0% 100%!important`,
        `--ring:${v}!important`,
        `--sidebar-primary:${v}!important`,
        `--sidebar-primary-foreground:0 0% 100%!important`,
        `--sidebar-ring:${v}!important`,
        `--brand:hsl(${v})!important`,
        `--brand-strong:hsl(${v})!important`,
        `--brand-soft:hsl(${v} / 0.12)!important`,
      );
    }
    if (s) {
      const v = s[tone];
      out.push(`--accent:${v}!important`, `--accent-foreground:0 0% 100%!important`);
    }
    return out.join(';');
  };
  // Spesifisitas lebih tinggi daripada palet global lama agar pilihan pengguna menang.
  el.textContent = `html:root{${block('light')}}html.dark:root{${block('dark')}}`;
}
