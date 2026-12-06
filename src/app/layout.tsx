import type {Metadata, Viewport} from 'next';
import { Plus_Jakarta_Sans, Poppins, Space_Grotesk, Playfair_Display } from 'next/font/google';
import './globals.css';
import {Toaster} from '@/components/ui/toaster';
import {FirebaseClientProvider} from '@/firebase';
import {ClientLayout} from '@/components/client-layout';
import {PwaRegister} from '@/components/pwa-register';
import {ThemeProvider} from '@/components/theme-provider';
import {AppearanceProvider} from '@/components/appearance-provider';

// Font judul opsional (dipilih di Pengaturan > Tampilan); tidak dipreload agar loading tetap cepat.
const poppins = Poppins({ subsets: ['latin'], weight: ['600', '700', '800'], variable: '--font-poppins', display: 'swap', preload: false });
const spaceGrotesk = Space_Grotesk({ subsets: ['latin'], weight: ['500', '700'], variable: '--font-space-grotesk', display: 'swap', preload: false });
const playfair = Playfair_Display({ subsets: ['latin'], weight: ['600', '700', '800'], variable: '--font-playfair', display: 'swap', preload: false });

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700', '800'],
  variable: '--font-sans',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#0b5a48' },
    { media: '(prefers-color-scheme: dark)', color: '#0d1916' },
  ],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'SIMPU - Sistem Informasi Manajemen Pelaku Usaha',
  description: 'Pendataan dan verifikasi pelaku usaha UMKM yang modern, responsif, dan efisien.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'SIMPU',
  },
  icons: {
    icon: '/icon-192.png',
    apple: '/icon-192.png',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className={`${plusJakartaSans.variable} ${poppins.variable} ${spaceGrotesk.variable} ${playfair.variable} ${plusJakartaSans.className}`} suppressHydrationWarning>
      <body className="font-sans antialiased bg-background text-foreground overflow-x-hidden selection:bg-primary/20 selection:text-primary">
        <FirebaseClientProvider>
          <ThemeProvider>
            <AppearanceProvider>
              <ClientLayout>
                {children}
              </ClientLayout>
            </AppearanceProvider>
            <Toaster />
            <PwaRegister />
          </ThemeProvider>
        </FirebaseClientProvider>
      </body>
    </html>
  );
}
