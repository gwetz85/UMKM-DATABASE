'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useDatabase, useObject, useList, useMemoFirebase } from '@/firebase';
import { ref, query, orderByChild, equalTo, limitToLast } from 'firebase/database';
import { BusinessActor } from '../lib/types';
import { cn } from '@/lib/utils';
import {
  ShieldCheck,
  ClipboardCheck,
  FileText,
  Landmark,
  Maximize2,
  Minimize2,
  RotateCw,
  Info,
  CheckCircle2,
  Users,
  Radio,
  Sparkles,
  Activity,
  Layers,
  Flag,
  Ban,
  User,
  Play,
  Pause,
  ArrowRightLeft,
  MapPin,
  BarChart3,
} from 'lucide-react';

// Category keys aligned 1-to-1 with the 10 Dashboard metric cards
type DashboardCardKey =
  | 'total'
  | 'verified'
  | 'survey_dinas'
  | 'verifikasi_dinas'
  | 'selesai'
  | 'lpj'
  | 'data_selesai'
  | 'rejected'
  | 'laki'
  | 'perempuan';

const AUTO_SLIDE_INTERVAL_SEC = 15;

// Modern Precision Chrono Clock Component
const ModernChronoClock = ({ date }: { date: Date | null }) => {
  const seconds = date ? date.getSeconds() : 0;
  const minutes = date ? date.getMinutes() : 0;
  const hours = date ? date.getHours() % 12 : 0;

  const secDeg = (seconds / 60) * 360;
  const minDeg = ((minutes + seconds / 60) / 60) * 360;
  const hourDeg = ((hours + minutes / 60) / 12) * 360;

  return (
    <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 border-cyan-400/50 bg-gradient-to-br from-[#0e1b38] to-[#050b18] shadow-[0_0_24px_rgba(6,182,212,0.3)] flex items-center justify-center shrink-0 ring-2 ring-cyan-500/20">
      <div className="absolute inset-0 rounded-full bg-cyan-500/5 pointer-events-none" />
      <div className="absolute inset-1 rounded-full border border-cyan-500/20">
        {[...Array(12)].map((_, i) => (
          <div
            key={i}
            className="absolute w-full h-full text-center"
            style={{ transform: `rotate(${i * 30}deg)` }}
          >
            <div
              className={cn(
                'w-0.5 mx-auto rounded-full',
                i % 3 === 0 ? 'h-2 bg-cyan-300 shadow-[0_0_6px_rgba(6,182,212,0.8)]' : 'h-1 bg-cyan-400/35'
              )}
            />
          </div>
        ))}
      </div>
      <div className="w-2 h-2 rounded-full bg-cyan-300 z-30 shadow-[0_0_8px_rgba(6,182,212,0.95)] ring-2 ring-white/60" />
      <div
        className="absolute w-1 bg-gradient-to-t from-slate-200 to-white rounded-full origin-bottom z-10 shadow-md"
        style={{
          height: '24%',
          bottom: '50%',
          left: 'calc(50% - 2px)',
          transform: `rotate(${hourDeg}deg)`,
          transformOrigin: '50% 100%',
        }}
      />
      <div
        className="absolute w-0.5 bg-gradient-to-t from-cyan-400 to-cyan-200 rounded-full origin-bottom z-20 shadow-[0_0_6px_rgba(6,182,212,0.7)]"
        style={{
          height: '34%',
          bottom: '50%',
          left: 'calc(50% - 1px)',
          transform: `rotate(${minDeg}deg)`,
          transformOrigin: '50% 100%',
        }}
      />
      <div
        className="absolute w-0.5 bg-rose-400 rounded-full origin-bottom z-25 shadow-[0_0_6px_rgba(244,63,94,0.9)]"
        style={{
          height: '41%',
          bottom: '50%',
          left: 'calc(50% - 1px)',
          transform: `rotate(${secDeg}deg)`,
          transformOrigin: '50% 100%',
        }}
      />
    </div>
  );
};

// Format date time helper
const formatDateTime = (val: any) => {
  if (!val) return '-';
  try {
    const d = new Date(val);
    if (isNaN(d.getTime())) return String(val);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    const hours = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    return `${day}-${month}-${year} ${hours}:${mins}`;
  } catch {
    return '-';
  }
};

const getInitials = (name?: string) => {
  if (!name) return 'UM';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'UM';
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

const getPercentageNum = (value: number, total: number) => {
  if (!total || total <= 0) return 0;
  return Math.min(100, Number(((value / total) * 100).toFixed(1)));
};

const isCancelDinas = (d: any) => {
  const s = (d?.status || '').toLowerCase();
  return (s === 'verified_dinas' && d.hasilVerifikasiDinas === 'Tidak Lolos') || Boolean(d.alasanCancelDinas);
};

const isVerifiedStatus = (d: any) => {
  const s = (d?.status || '').toLowerCase();
  return ['verified_actor', 'verified_dinas', 'bank_pending', 'lpj_pending', 'finish', 'dihapus_dinas'].includes(s) && !isCancelDinas(d);
};

export default function LayarInformasiPage() {
  const database = useDatabase();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentTime, setCurrentTime] = useState<Date | null>(null);
  const [activeCategory, setActiveCategory] = useState<DashboardCardKey>('verified');
  const [isAutoSlide, setIsAutoSlide] = useState(false);
  const [slideCountdown, setSlideCountdown] = useState(AUTO_SLIDE_INTERVAL_SEC);
  const [isManualSyncing, setIsManualSyncing] = useState(false);

  // 1. Real-time pre-calculated system stats (exact same source as Dashboard)
  const statsRef = useMemoFirebase(() => {
    if (!database) return null;
    return ref(database, 'system_stats');
  }, [database]);
  const { data: systemStats, isLoading: isStatsLoading } = useObject(statsRef);

  // 2. Lightweight real-time actors index (contains all verified actors without heavy base64 images)
  const actorsSearchRef = useMemoFirebase(() => {
    if (!database) return null;
    return ref(database, 'settings/actors_search');
  }, [database]);
  const { data: actorsSearchMap, isLoading: isSearchIndexLoading } = useObject<Record<string, BusinessActor>>(actorsSearchRef);

  // 3. Targeted queries for Cancell Dinas & Cancell Pendataan (not included in actors_search)
  const cancelDinasQuery = useMemoFirebase(() => {
    if (!database) return null;
    return query(ref(database, 'businessActors'), orderByChild('hasilVerifikasiDinas'), equalTo('Tidak Lolos'), limitToLast(100));
  }, [database]);
  const { data: cancelDinasData, isLoading: isCancelDinasLoading } = useList<BusinessActor>(cancelDinasQuery);

  const rejectedQuery = useMemoFirebase(() => {
    if (!database) return null;
    return query(ref(database, 'businessActors'), orderByChild('status'), equalTo('rejected'), limitToLast(100));
  }, [database]);
  const { data: rejectedData, isLoading: isRejectedLoading } = useList<BusinessActor>(rejectedQuery);

  // 4. System Users lookup for resolving staff/verifikator names
  const systemUsersRef = useMemoFirebase(() => {
    if (!database) return null;
    return ref(database, 'system_users');
  }, [database]);
  const { data: systemUsers } = useList(systemUsersRef);

  const userLookup = useMemo(() => {
    const map: Record<string, string> = {};
    if (!systemUsers) return map;
    systemUsers.forEach((u: any) => {
      if (!u) return;
      const name = u.fullName || u.name;
      if (!name) return;
      if (u.id) map[String(u.id).toLowerCase().trim()] = name;
      if (u.username) map[String(u.username).toLowerCase().trim()] = name;
      if (u.uid) map[String(u.uid).toLowerCase().trim()] = name;
      if (u.email) map[String(u.email).toLowerCase().trim()] = name;
      if (u.nipppk) {
        const cleanNip = String(u.nipppk).replace(/\D/g, '');
        if (cleanNip) map[cleanNip] = name;
        map[String(u.nipppk).toLowerCase().trim()] = name;
      }
      if (u.nip) {
        const cleanNip = String(u.nip).replace(/\D/g, '');
        if (cleanNip) map[cleanNip] = name;
        map[String(u.nip).toLowerCase().trim()] = name;
      }
    });
    return map;
  }, [systemUsers]);

  // 5. Running Text
  const runningTextRef = useMemoFirebase(() => {
    if (!database) return null;
    return ref(database, 'settings/running_text');
  }, [database]);
  const { data: runningTextConfig } = useObject(runningTextRef);
  const defaultRunningText =
    'SELAMAT DATANG DI SISTEM INFORMASI MANAGEMEN PELAKU USAHA ( SIMPU ) YAYASAN TUNAS BANGSA KEPULAUAN RIAU TAHUN 2026 | LAYANAN INI SENGAJA DIBUAT DAN DIKEMBANGKAN DALAM RANGKA MEMPERMUDAH PENDATAAN DAN MONITORING PROSES PENYALURAN BANTUAN | SEMUA DATA TERSIMPAN DI DATABASE PIHAK YAYASAN DAN SEPENUHNYA MENJADI KEWENANGAN YAYASAN DALAM PENGELOLAAN DAN PENYIMPANAN DATA | STATUS LAYANAN INI BERSIFAT REALTIME ( ONLINE ) DAN BISA DIAKSES OLEH SEMUA PEMILIK HAK AKSES APLIKASI';
  const runningText = (typeof runningTextConfig === 'string' ? runningTextConfig : runningTextConfig?.text) || defaultRunningText;

  // 6. Exact same statsValues computation as src/app/dashboard/page.tsx (with live selesaiLpj safeguard from actors_search)
  const liveIndexCounts = useMemo(() => {
    if (!actorsSearchMap || typeof actorsSearchMap !== 'object') return null;
    let verifiedCount = 0;
    let lpjCount = 0;
    let selesaiLpjCount = 0;
    for (const item of Object.values(actorsSearchMap as Record<string, any>)) {
      if (!item || typeof item !== 'object') continue;
      if ((!item.fullName && !item.nik) || item.isGhost) continue;
      if (!isVerifiedStatus(item)) continue;
      verifiedCount++;
      const s = (item.status || '').toLowerCase();
      if (s === 'finish') {
        const hasLpj = Boolean(item.lpjNominal) && Number(item.lpjNominal) > 0;
        if (hasLpj) selesaiLpjCount++;
        else if (item.readyForLPJ) lpjCount++;
      }
    }
    return verifiedCount > 0 ? { verifiedCount, lpjCount, selesaiLpjCount } : null;
  }, [actorsSearchMap]);

  const statsValues = useMemo(() => {
    if (systemStats) {
      return {
        total: (systemStats.status?.verified || 0) + (systemStats.status?.rejected || 0),
        laki: systemStats.gender?.laki ?? (systemStats.gender as any)?.['Laki-laki'] ?? systemStats.verifiedGender?.['Laki-laki'] ?? 0,
        perempuan: systemStats.gender?.perempuan ?? (systemStats.gender as any)?.['Perempuan'] ?? systemStats.verifiedGender?.['Perempuan'] ?? 0,
        verified: systemStats.status?.verified || 0,
        rejected: systemStats.status?.rejected || 0,
        pending: systemStats.status?.pending || 0,
        surveyDinas: systemStats.detailedStatus?.survey || 0,
        verifikasiDinas: systemStats.detailedStatus?.verifikasi || 0,
        hasilVerifikasi: systemStats.detailedStatus?.hasilVerifikasi || 0,
        lpj: liveIndexCounts ? liveIndexCounts.lpjCount : (systemStats.detailedStatus?.lpj || 0),
        selesaiLpj: liveIndexCounts ? liveIndexCounts.selesaiLpjCount : (systemStats.detailedStatus?.selesaiLpj || 0),
        selesai: (systemStats.detailedStatus?.selesai || 0) + (systemStats.detailedStatus?.lpj || 0) || systemStats.status?.finish || 0,
      };
    }
    return {
      total: 0,
      laki: 0,
      perempuan: 0,
      verified: 0,
      rejected: 0,
      pending: 0,
      surveyDinas: 0,
      verifikasiDinas: 0,
      hasilVerifikasi: 0,
      lpj: 0,
      selesaiLpj: 0,
      selesai: 0,
    };
  }, [systemStats, liveIndexCounts]);

  // 7. 10 Dashboard-Aligned Metric Cards with Luminous TV Command Center Styling
  const metricCards = useMemo(() => {
    const total = statsValues.total || 1;
    const verified = statsValues.verified || 1;

    return [
      {
        id: 'total' as DashboardCardKey,
        title: 'Total Berkas',
        sublabel: 'Data Terkini',
        value: statsValues.total,
        percent: 100,
        icon: FileText,
        petugasHeader: 'Petugas / Verifikator',
        useVerifikator: true,
        accentHex: '#38bdf8',
        bgGradient: 'from-sky-950/90 via-blue-950/75 to-slate-950/95',
        borderIdle: 'border-sky-500/30 hover:border-sky-400/75',
        borderActive: 'border-sky-400 ring-2 ring-sky-400/70 shadow-[0_0_24px_rgba(56,189,248,0.32)]',
        iconBg: 'from-sky-400 to-blue-600 shadow-sky-500/40',
        valueText: 'text-sky-300',
        pillCls: 'bg-sky-500/15 text-sky-300 border-sky-400/35',
        barCls: 'from-sky-400 to-blue-500',
      },
      {
        id: 'verified' as DashboardCardKey,
        title: 'Terverifikasi',
        sublabel: 'Lolos Verifikasi',
        value: statsValues.verified,
        percent: getPercentageNum(statsValues.verified, total),
        icon: CheckCircle2,
        petugasHeader: 'Petugas / Verifikator',
        useVerifikator: true,
        accentHex: '#34d399',
        bgGradient: 'from-emerald-950/90 via-teal-950/70 to-slate-950/95',
        borderIdle: 'border-emerald-500/30 hover:border-emerald-400/75',
        borderActive: 'border-emerald-400 ring-2 ring-emerald-400/70 shadow-[0_0_24px_rgba(52,211,153,0.32)]',
        iconBg: 'from-emerald-400 to-emerald-600 shadow-emerald-500/40',
        valueText: 'text-emerald-300',
        pillCls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35',
        barCls: 'from-emerald-400 to-teal-500',
      },
      {
        id: 'survey_dinas' as DashboardCardKey,
        title: 'Survey Dinas',
        sublabel: 'Tahap 1 Lapangan',
        value: statsValues.surveyDinas,
        percent: getPercentageNum(statsValues.surveyDinas, verified),
        icon: Users,
        petugasHeader: 'Petugas Survey',
        useVerifikator: false,
        accentHex: '#fb923c',
        bgGradient: 'from-orange-950/85 via-amber-950/65 to-slate-950/95',
        borderIdle: 'border-orange-500/30 hover:border-orange-400/75',
        borderActive: 'border-orange-400 ring-2 ring-orange-400/70 shadow-[0_0_24px_rgba(251,146,60,0.32)]',
        iconBg: 'from-orange-400 to-amber-600 shadow-orange-500/40',
        valueText: 'text-orange-300',
        pillCls: 'bg-orange-500/15 text-orange-300 border-orange-400/35',
        barCls: 'from-orange-400 to-amber-500',
      },
      {
        id: 'verifikasi_dinas' as DashboardCardKey,
        title: 'Verifikasi Dinas',
        sublabel: 'Tahap 2 Cek Berkas',
        value: statsValues.verifikasiDinas,
        percent: getPercentageNum(statsValues.verifikasiDinas, verified),
        icon: ShieldCheck,
        petugasHeader: 'Petugas Survey',
        useVerifikator: false,
        accentHex: '#c084fc',
        bgGradient: 'from-purple-950/90 via-violet-950/70 to-slate-950/95',
        borderIdle: 'border-purple-500/30 hover:border-purple-400/75',
        borderActive: 'border-purple-400 ring-2 ring-purple-400/70 shadow-[0_0_24px_rgba(192,132,252,0.32)]',
        iconBg: 'from-purple-400 to-violet-600 shadow-purple-500/40',
        valueText: 'text-purple-300',
        pillCls: 'bg-purple-500/15 text-purple-300 border-purple-400/35',
        barCls: 'from-purple-400 to-violet-500',
      },
      {
        id: 'selesai' as DashboardCardKey,
        title: 'Input Rekening',
        sublabel: 'Tahap 4 Final Bank',
        value: statsValues.selesai,
        percent: getPercentageNum(statsValues.selesai, verified),
        icon: Landmark,
        petugasHeader: 'Petugas Verifikator',
        useVerifikator: true,
        accentHex: '#22d3ee',
        bgGradient: 'from-cyan-950/90 via-teal-950/70 to-slate-950/95',
        borderIdle: 'border-cyan-500/30 hover:border-cyan-400/75',
        borderActive: 'border-cyan-400 ring-2 ring-cyan-400/70 shadow-[0_0_24px_rgba(34,211,238,0.32)]',
        iconBg: 'from-cyan-400 to-teal-600 shadow-cyan-500/40',
        valueText: 'text-cyan-300',
        pillCls: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/35',
        barCls: 'from-cyan-400 to-teal-500',
      },
      {
        id: 'lpj' as DashboardCardKey,
        title: 'LPJ',
        sublabel: 'Menu Pelaporan LPJ',
        value: statsValues.lpj,
        percent: getPercentageNum(statsValues.lpj, verified),
        icon: ClipboardCheck,
        petugasHeader: 'Petugas Verifikator',
        useVerifikator: true,
        accentHex: '#2dd4bf',
        bgGradient: 'from-teal-950/90 via-emerald-950/65 to-slate-950/95',
        borderIdle: 'border-teal-500/30 hover:border-teal-400/75',
        borderActive: 'border-teal-400 ring-2 ring-teal-400/70 shadow-[0_0_24px_rgba(45,212,191,0.32)]',
        iconBg: 'from-teal-400 to-emerald-600 shadow-teal-500/40',
        valueText: 'text-teal-300',
        pillCls: 'bg-teal-500/15 text-teal-300 border-teal-400/35',
        barCls: 'from-teal-400 to-emerald-500',
      },
      {
        id: 'data_selesai' as DashboardCardKey,
        title: 'Selesai',
        sublabel: 'Menu Data Selesai',
        value: statsValues.selesaiLpj,
        percent: getPercentageNum(statsValues.selesaiLpj, verified),
        icon: Flag,
        petugasHeader: 'Petugas Verifikator',
        useVerifikator: true,
        accentHex: '#818cf8',
        bgGradient: 'from-indigo-950/90 via-blue-950/70 to-slate-950/95',
        borderIdle: 'border-indigo-500/30 hover:border-indigo-400/75',
        borderActive: 'border-indigo-400 ring-2 ring-indigo-400/70 shadow-[0_0_24px_rgba(129,140,248,0.32)]',
        iconBg: 'from-indigo-400 to-purple-600 shadow-indigo-500/40',
        valueText: 'text-indigo-300',
        pillCls: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/35',
        barCls: 'from-indigo-400 to-purple-500',
      },
      {
        id: 'rejected' as DashboardCardKey,
        title: 'Cancell / Ditolak',
        sublabel: 'Admin & Dinas',
        value: statsValues.rejected,
        percent: getPercentageNum(statsValues.rejected, total),
        icon: Ban,
        petugasHeader: 'Petugas / Keterangan',
        useVerifikator: false,
        accentHex: '#fb7185',
        bgGradient: 'from-rose-950/90 via-red-950/70 to-slate-950/95',
        borderIdle: 'border-rose-500/30 hover:border-rose-400/75',
        borderActive: 'border-rose-400 ring-2 ring-rose-400/70 shadow-[0_0_24px_rgba(251,113,133,0.32)]',
        iconBg: 'from-rose-500 to-red-600 shadow-rose-500/40',
        valueText: 'text-rose-300',
        pillCls: 'bg-rose-500/15 text-rose-300 border-rose-400/35',
        barCls: 'from-rose-400 to-red-500',
      },
      {
        id: 'laki' as DashboardCardKey,
        title: 'Laki-Laki',
        sublabel: 'Proporsi Gender',
        value: statsValues.laki,
        percent: getPercentageNum(statsValues.laki, total),
        icon: User,
        petugasHeader: 'Petugas / Verifikator',
        useVerifikator: true,
        accentHex: '#60a5fa',
        bgGradient: 'from-blue-950/90 via-indigo-950/70 to-slate-950/95',
        borderIdle: 'border-blue-500/30 hover:border-blue-400/75',
        borderActive: 'border-blue-400 ring-2 ring-blue-400/70 shadow-[0_0_24px_rgba(96,165,250,0.32)]',
        iconBg: 'from-blue-500 to-indigo-600 shadow-blue-500/40',
        valueText: 'text-blue-300',
        pillCls: 'bg-blue-500/15 text-blue-300 border-blue-400/35',
        barCls: 'from-blue-400 to-indigo-500',
      },
      {
        id: 'perempuan' as DashboardCardKey,
        title: 'Perempuan',
        sublabel: 'Proporsi Gender',
        value: statsValues.perempuan,
        percent: getPercentageNum(statsValues.perempuan, total),
        icon: User,
        petugasHeader: 'Petugas / Verifikator',
        useVerifikator: true,
        accentHex: '#f472b6',
        bgGradient: 'from-pink-950/90 via-rose-950/70 to-slate-950/95',
        borderIdle: 'border-pink-500/30 hover:border-pink-400/75',
        borderActive: 'border-pink-400 ring-2 ring-pink-400/70 shadow-[0_0_24px_rgba(244,114,182,0.32)]',
        iconBg: 'from-pink-500 to-rose-600 shadow-pink-500/40',
        valueText: 'text-pink-300',
        pillCls: 'bg-pink-500/15 text-pink-300 border-pink-400/35',
        barCls: 'from-pink-400 to-rose-500',
      },
    ];
  }, [statsValues]);

  const activeCardMeta = useMemo(() => {
    return metricCards.find((c) => c.id === activeCategory) || metricCards[1];
  }, [metricCards, activeCategory]);

  // 8. Last Sync & Auto-Sync Countdown (every 5 minutes, synced with systemStats.lastUpdated)
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);
  const [nextSyncIn, setNextSyncIn] = useState<number>(300);
  const isSyncingGuardRef = useRef(false);

  useEffect(() => {
    const syncTs = systemStats?.lastDetailedSyncAt || systemStats?.lastUpdated;
    if (syncTs) {
      const d = new Date(syncTs);
      if (!isNaN(d.getTime())) {
        setLastSyncTime(d);
      }
    }
  }, [systemStats?.lastDetailedSyncAt, systemStats?.lastUpdated]);

  const triggerAutoSync = async (manual = false) => {
    if (!database || isSyncingGuardRef.current) return;
    isSyncingGuardRef.current = true;
    if (manual) setIsManualSyncing(true);
    try {
      const { reconcileDetailedStatsFromSearchIndex, recalculateAndSaveSystemStats } = await import('@/lib/stats-service');
      if (manual) {
        await recalculateAndSaveSystemStats(database);
      } else {
        await reconcileDetailedStatsFromSearchIndex(database);
      }
    } catch (err) {
      console.error('[Layar Informasi Auto-Sync] Error:', err);
    } finally {
      isSyncingGuardRef.current = false;
      if (manual) setIsManualSyncing(false);
    }
  };

  const triggerAutoSyncRef = useRef(triggerAutoSync);
  triggerAutoSyncRef.current = triggerAutoSync;

  useEffect(() => {
    const SYNC_INTERVAL_SEC = 300;
    const calculateRemaining = () => {
      if (!systemStats?.lastDetailedSyncAt) return 0;
      const lastTime = new Date(systemStats.lastDetailedSyncAt).getTime();
      if (isNaN(lastTime)) return 0;
      const elapsedSec = Math.floor((Date.now() - lastTime) / 1000);
      if (elapsedSec >= SYNC_INTERVAL_SEC) return 0;
      return Math.max(0, SYNC_INTERVAL_SEC - elapsedSec);
    };

    const initialRemaining = calculateRemaining();
    setNextSyncIn(initialRemaining);

    if (initialRemaining === 0 && systemStats) {
      triggerAutoSyncRef.current(false);
    }

    const timer = setInterval(() => {
      const remaining = calculateRemaining();
      setNextSyncIn(remaining);
      if (remaining <= 0) {
        triggerAutoSyncRef.current(false);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [systemStats?.lastDetailedSyncAt, database]);

  // 9. Optional Auto-Slide through cards with data for unattended TV displays
  useEffect(() => {
    if (!isAutoSlide) {
      setSlideCountdown(AUTO_SLIDE_INTERVAL_SEC);
      return;
    }

    const timer = setInterval(() => {
      setSlideCountdown((prev) => {
        if (prev <= 1) {
          const nonEmptyIds = metricCards.filter((c) => c.value > 0).map((c) => c.id);
          const pool = nonEmptyIds.length > 0 ? nonEmptyIds : metricCards.map((c) => c.id);
          setActiveCategory((curr) => {
            const idx = pool.indexOf(curr);
            return pool[(idx + 1) % pool.length];
          });
          return AUTO_SLIDE_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isAutoSlide, metricCards]);

  // Realtime Clock Tick
  useEffect(() => {
    setCurrentTime(new Date());
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const formatCountdown = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // Staff Name Resolvers
  const getSurveyorName = (d: BusinessActor) => {
    const pejabatNama = d.surveyData?.pejabatData?.petugas?.nama || d.pejabatData?.petugas?.nama;
    if (pejabatNama && !/^\d+$/.test(pejabatNama.trim())) return pejabatNama;
    if (d.petugasSurvey && !/^\d+$/.test(d.petugasSurvey.trim())) return d.petugasSurvey;
    const raw = d.petugasSurvey || (d.surveyData as any)?.petugasSurvey || pejabatNama || d.verifiedDinasBy || d.coordinator;
    if (raw) {
      const cleanStr = String(raw).trim();
      const cleanDigits = cleanStr.replace(/\D/g, '');
      if (cleanDigits && userLookup[cleanDigits]) return userLookup[cleanDigits];
      if (userLookup[cleanStr.toLowerCase()]) return userLookup[cleanStr.toLowerCase()];
      return raw;
    }
    return d.coordinator || '-';
  };

  const getVerifikatorName = (d: BusinessActor) => {
    const pejabatNama = d.pejabatData?.verifikator?.nama || d.surveyData?.pejabatData?.verifikator?.nama;
    if (pejabatNama && !/^\d+$/.test(pejabatNama.trim())) return pejabatNama;
    if (d.verifikatorDinas && !/^\d+$/.test(d.verifikatorDinas.trim())) return d.verifikatorDinas;
    if (d.berkasDinasVerifiedBy && !/^\d+$/.test(d.berkasDinasVerifiedBy.trim()) && !d.berkasDinasVerifiedBy.includes('@')) {
      return d.berkasDinasVerifiedBy;
    }
    const candidates = [d.verifikatorDinas, d.berkasDinasVerifiedBy, pejabatNama, (d as any).verifiedDinasBy].filter(Boolean);
    for (const c of candidates) {
      const cleanStr = String(c).trim();
      const cleanDigits = cleanStr.replace(/\D/g, '');
      if (cleanDigits && userLookup[cleanDigits]) return userLookup[cleanDigits];
      if (userLookup[cleanStr.toLowerCase()]) return userLookup[cleanStr.toLowerCase()];
    }
    return getSurveyorName(d);
  };

  // Submit date extractor per category
  const getActorSubmitDate = (actor: any, category: DashboardCardKey): any => {
    if (!actor) return null;
    if (category === 'survey_dinas') {
      return actor.surveyData?.tanggalSurvey || actor.verifiedDinasAt || actor.createdAt;
    }
    if (category === 'verifikasi_dinas') {
      return actor.verifiedDinasAt || actor.surveyData?.tanggalSurvey || actor.createdAt;
    }
    if (category === 'selesai' || category === 'lpj' || category === 'data_selesai') {
      return actor.lpjEntryDate || actor.berkasDinasVerifiedAt || actor.verifiedDinasAt || actor.createdAt;
    }
    if (category === 'rejected') {
      return actor.cancelDinasAt || actor.rejectedAt || actor.verifiedDinasAt || actor.createdAt;
    }
    return (
      actor.lpjEntryDate ||
      actor.berkasDinasVerifiedAt ||
      actor.verifiedDinasAt ||
      actor.surveyData?.tanggalSurvey ||
      actor.cancelDinasAt ||
      actor.createdAt
    );
  };

  const getActorSubmitTimestamp = (actor: any, category: DashboardCardKey): number => {
    const raw = getActorSubmitDate(actor, category);
    if (!raw) return 0;
    if (typeof raw === 'number') return raw;
    const t = new Date(raw).getTime();
    return isNaN(t) ? 0 : t;
  };

  // Combine verified index + rejected/cancel lists once for instant client-side category switching
  const verifiedActorsList = useMemo(() => {
    if (!actorsSearchMap || typeof actorsSearchMap !== 'object') return [] as BusinessActor[];
    const list: BusinessActor[] = [];
    for (const [id, item] of Object.entries(actorsSearchMap as Record<string, any>)) {
      if (!item || typeof item !== 'object') continue;
      const actor = { ...(item as BusinessActor), id };
      if ((actor.fullName || actor.nik) && isVerifiedStatus(actor)) {
        list.push(actor);
      }
    }
    return list;
  }, [actorsSearchMap]);

  const rejectedActorsList = useMemo(() => {
    const map = new Map<string, BusinessActor>();
    (cancelDinasData || []).forEach((d) => {
      if (d && d.id) map.set(d.id, d);
    });
    (rejectedData || []).forEach((d) => {
      if (d && d.id) map.set(d.id, d);
    });
    return Array.from(map.values()).filter((d) => d.status === 'rejected' || isCancelDinas(d));
  }, [cancelDinasData, rejectedData]);

  const allCombinedActors = useMemo(() => {
    const map = new Map<string, BusinessActor>();
    verifiedActorsList.forEach((a) => map.set(a.id, a));
    rejectedActorsList.forEach((a) => map.set(a.id, a));
    return Array.from(map.values());
  }, [verifiedActorsList, rejectedActorsList]);

  // Exact same filter definitions as Dashboard's filteredModalData
  const currentTableData = useMemo(() => {
    let list: BusinessActor[] = [];
    switch (activeCategory) {
      case 'total':
        list = allCombinedActors;
        break;
      case 'verified':
        list = verifiedActorsList;
        break;
      case 'survey_dinas':
        list = verifiedActorsList.filter((d) => ['lpj_pending', 'verified_actor'].includes((d.status || '').toLowerCase()));
        break;
      case 'verifikasi_dinas':
        list = verifiedActorsList.filter((d) => {
          const s = (d.status || '').toLowerCase();
          return (s === 'verified_dinas' && d.hasilVerifikasiDinas === 'Lolos' && !d.berkasDinasVerified) || s === 'bank_pending';
        });
        break;
      case 'selesai':
        list = verifiedActorsList.filter((d) => (d.status || '').toLowerCase() === 'finish');
        break;
      case 'lpj':
        list = verifiedActorsList.filter(
          (d) => (d.status || '').toLowerCase() === 'finish' && Boolean(d.readyForLPJ) && (!d.lpjNominal || Number(d.lpjNominal) <= 0)
        );
        break;
      case 'data_selesai':
        list = verifiedActorsList.filter(
          (d) => (d.status || '').toLowerCase() === 'finish' && Boolean(d.lpjNominal) && Number(d.lpjNominal) > 0
        );
        break;
      case 'rejected':
        list = rejectedActorsList;
        break;
      case 'laki':
        list = allCombinedActors.filter((d) => {
          const g = (d.gender || '').toLowerCase().trim();
          return g !== 'perempuan' && g !== 'p';
        });
        break;
      case 'perempuan':
        list = allCombinedActors.filter((d) => {
          const g = (d.gender || '').toLowerCase().trim();
          return g === 'perempuan' || g === 'p';
        });
        break;
      default:
        list = verifiedActorsList;
    }

    return [...list]
      .sort((a, b) => getActorSubmitTimestamp(b, activeCategory) - getActorSubmitTimestamp(a, activeCategory))
      .slice(0, 10);
  }, [activeCategory, allCombinedActors, verifiedActorsList, rejectedActorsList]);

  const isLoadingCurrentTable = useMemo(() => {
    if (activeCategory === 'rejected') return isCancelDinasLoading && isRejectedLoading && rejectedActorsList.length === 0;
    return isSearchIndexLoading && verifiedActorsList.length === 0;
  }, [activeCategory, isCancelDinasLoading, isRejectedLoading, rejectedActorsList.length, isSearchIndexLoading, verifiedActorsList.length]);

  // Fullscreen Handler
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement
        .requestFullscreen()
        .then(() => setIsFullscreen(true))
        .catch((err) => console.error('Error fullscreen:', err));
    } else if (document.exitFullscreen) {
      document.exitFullscreen().then(() => setIsFullscreen(false));
    }
  };

  useEffect(() => {
    const handleFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const formattedUpdateTime = useMemo(() => {
    if (!currentTime) return '-';
    const day = String(currentTime.getDate()).padStart(2, '0');
    const month = String(currentTime.getMonth() + 1).padStart(2, '0');
    const year = currentTime.getFullYear();
    const hours = String(currentTime.getHours()).padStart(2, '0');
    const mins = String(currentTime.getMinutes()).padStart(2, '0');
    const secs = String(currentTime.getSeconds()).padStart(2, '0');
    return `${day}-${month}-${year} ${hours}:${mins}:${secs}`;
  }, [currentTime]);

  const handleSelectCard = (id: DashboardCardKey) => {
    setActiveCategory(id);
    setSlideCountdown(AUTO_SLIDE_INTERVAL_SEC);
  };

  return (
    <div className="min-h-screen lg:h-[100dvh] lg:max-h-[100dvh] w-full bg-[#050914] text-slate-100 flex flex-col justify-between font-sans selection:bg-cyan-500 selection:text-white overflow-y-auto lg:overflow-hidden select-none p-2 sm:p-3 gap-2.5 relative">
      {/* ─── Aurora Ambient Background Layer ─── */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute -top-[18%] left-[12%] w-[560px] h-[560px] bg-cyan-500/12 rounded-full blur-[140px]" />
        <div className="absolute top-[28%] -right-[12%] w-[520px] h-[520px] bg-indigo-500/14 rounded-full blur-[150px]" />
        <div className="absolute -bottom-[20%] left-[38%] w-[580px] h-[580px] bg-emerald-500/10 rounded-full blur-[150px]" />
        <div
          className="absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(56,189,248,0.28) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,189,248,0.28) 1px, transparent 1px)',
            backgroundSize: '36px 36px',
          }}
        />
      </div>

      {/* ─────────────────────────────────────────────────────────────
          1. HEADER BANNER (GLASS COMMAND BAR)
      ────────────────────────────────────────────────────────────── */}
      <header className="relative w-full rounded-2xl bg-[#0b1326]/90 backdrop-blur-xl border border-white/[0.09] shadow-[0_10px_32px_rgba(0,0,0,0.5)] shrink-0 px-4 py-2 sm:px-5 sm:py-2.5 flex items-center justify-between gap-3 z-10 overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-cyan-400/70 via-blue-500/70 to-indigo-500/70 pointer-events-none" />

        {/* Left: Brand Logo + Title */}
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="relative">
              <div className="absolute -inset-0.5 bg-gradient-to-r from-cyan-400 to-blue-600 rounded-full blur-xs opacity-80" />
              <div className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white flex items-center justify-center p-1 shadow-md border border-cyan-400/60">
                <img src="/logo.png" alt="Logo SIMPU" className="w-full h-full object-contain rounded-full" />
              </div>
            </div>
            <div className="flex flex-col">
              <span className="text-lg sm:text-2xl font-black text-white tracking-tight leading-none">UMKM</span>
              <span className="text-[8.5px] font-extrabold text-cyan-400 tracking-widest uppercase leading-tight mt-0.5">
                DATA AKURAT, USAHA HEBAT
              </span>
            </div>
          </div>

          <div className="h-8 w-px bg-white/10 hidden sm:block shrink-0" />

          <div className="flex flex-col justify-center min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-xs sm:text-base md:text-lg font-black text-white uppercase tracking-tight leading-tight truncate">
                SISTEM INFORMASI MANAGEMEN PELAKU USAHA
              </h1>
              <span className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-300 border border-emerald-400/35 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                LIVE COMMAND
              </span>
            </div>
            <p className="text-[10px] sm:text-[11px] font-semibold text-slate-400 tracking-wide uppercase leading-tight mt-0.5 truncate">
              YAYASAN TUNAS BANGSA KEPULAUAN RIAU 2026 • LAYAR INFORMASI TERPADU
            </p>
          </div>
        </div>

        {/* Right: Controls (Live Feed, Auto Slide, Sync, Fullscreen) */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden xl:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900/90 border border-emerald-500/30 shadow-inner">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
            </span>
            <span className="text-[10.5px] font-black tracking-wider text-emerald-300 uppercase">REALTIME</span>
          </div>

          <button
            type="button"
            onClick={() => setIsAutoSlide((v) => !v)}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-[11px] uppercase tracking-wider border transition-all active:scale-95 cursor-pointer',
              isAutoSlide
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50 shadow-[0_0_16px_rgba(16,185,129,0.25)]'
                : 'bg-slate-900/80 text-slate-300 border-white/10 hover:border-cyan-400/40 hover:text-white'
            )}
            title="Putar otomatis antar kartu statistik setiap 15 detik"
          >
            {isAutoSlide ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">{isAutoSlide ? `Auto (${slideCountdown}d)` : 'Auto Slide'}</span>
          </button>

          <button
            type="button"
            onClick={() => triggerAutoSync(true)}
            disabled={isManualSyncing}
            className="flex items-center justify-center w-8 h-8 rounded-xl bg-slate-900/80 hover:bg-slate-800 text-cyan-300 border border-white/10 hover:border-cyan-400/40 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
            title="Sinkronkan Statistik Sekarang"
          >
            <RotateCw className={cn('w-3.5 h-3.5', isManualSyncing && 'animate-spin')} />
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="flex items-center gap-1.5 bg-gradient-to-r from-cyan-500/15 to-blue-500/15 hover:from-cyan-500/25 hover:to-blue-500/25 active:scale-95 transition-all text-white border border-cyan-400/35 hover:border-cyan-300/60 px-3 py-1.5 rounded-xl font-bold text-[11px] uppercase tracking-wider shadow-sm cursor-pointer"
            title="Layar Penuh"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5 text-cyan-300" /> : <Maximize2 className="w-3.5 h-3.5 text-cyan-300" />}
            <span className="hidden sm:inline">{isFullscreen ? 'Normal' : 'Layar Penuh'}</span>
          </button>
        </div>
      </header>

      {/* ─────────────────────────────────────────────────────────────
          2. MAIN CONTENT: LEFT DATA FEED + RIGHT 10 DASHBOARD CARDS
      ────────────────────────────────────────────────────────────── */}
      <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-2.5 sm:gap-3 z-10">
        {/* ═══════════════════════════════════════════════════════════
            LEFT COLUMN (7 cols): PENAMPIL DATA (LIVE FEED TABLE)
        ════════════════════════════════════════════════════════════ */}
        <section className="lg:col-span-7 bg-[#0a1223]/88 backdrop-blur-xl rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between min-h-0 shadow-[0_14px_40px_rgba(0,0,0,0.55)] border border-white/[0.08] relative overflow-hidden">
          {/* Dynamic Accent Glow Bar matching selected card */}
          <div
            className="absolute top-0 left-0 right-0 h-[3px] pointer-events-none transition-all duration-300"
            style={{ background: `linear-gradient(90deg, transparent, ${activeCardMeta.accentHex}, transparent)` }}
          />

          {/* Panel Header */}
          <div className="shrink-0 flex items-center justify-between gap-2 pb-2.5 mb-2 border-b border-white/[0.07]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={cn(
                  'w-9 h-9 rounded-xl bg-gradient-to-br flex items-center justify-center text-white shadow-lg shrink-0',
                  activeCardMeta.iconBg
                )}
              >
                <Layers className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-sm sm:text-base font-black text-white uppercase tracking-tight">PENAMPIL DATA</h2>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-black uppercase px-2.5 py-0.5 rounded-full border shadow-2xs',
                      activeCardMeta.pillCls
                    )}
                  >
                    <activeCardMeta.icon className="w-3 h-3" />
                    {activeCardMeta.title}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 font-medium leading-none mt-1 truncate">
                  {activeCardMeta.sublabel} • Menampilkan 10 antrean data terbaru secara realtime
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="text-right hidden sm:block">
                <span className="text-[9px] font-extrabold uppercase tracking-widest text-slate-400 block leading-none">
                  TOTAL KATEGORI
                </span>
                <span className={cn('text-sm font-black font-mono leading-tight', activeCardMeta.valueText)}>
                  {isStatsLoading ? '...' : activeCardMeta.value.toLocaleString('id-ID')} Data
                </span>
              </div>
              <span className="text-[10.5px] font-black text-cyan-200 bg-cyan-500/15 border border-cyan-400/35 px-2.5 py-1 rounded-full whitespace-nowrap">
                Top 10
              </span>
            </div>
          </div>

          {/* Table Container */}
          <div className="flex-1 min-h-0 flex flex-col rounded-xl border border-white/[0.07] bg-[#060c1a]/80 overflow-x-auto overflow-y-hidden shadow-inner">
            <div className="min-w-[660px] lg:min-w-0 flex-1 flex flex-col justify-between">
              {/* Column Headers */}
              <div className="shrink-0 grid grid-cols-[44px_1.65fr_1.05fr_1fr_1.15fr_114px] items-center bg-[#0d172e]/95 px-2.5 py-2 text-[10.5px] font-black uppercase text-cyan-300/95 tracking-wider border-b border-cyan-500/20">
                <div className="text-center">No</div>
                <div className="text-left pl-1">Pelaku Usaha</div>
                <div className="text-center">Kelurahan</div>
                <div className="text-center">Koordinator</div>
                <div className="text-center">{activeCardMeta.petugasHeader}</div>
                <div className="text-center">Waktu Submit</div>
              </div>

              {/* Table Rows */}
              <div className="flex-1 flex flex-col justify-between min-h-0 divide-y divide-white/[0.05]">
                {isLoadingCurrentTable ? (
                  <div className="flex-1 py-12 flex flex-col items-center justify-center text-cyan-400 font-bold text-sm">
                    <RotateCw className="w-7 h-7 animate-spin mb-2 text-cyan-400" />
                    <span>Memuat antrean data terbaru...</span>
                  </div>
                ) : currentTableData.length === 0 ? (
                  <div className="flex-1 py-12 flex flex-col items-center justify-center text-slate-400 font-bold text-sm gap-1.5">
                    <div className="w-12 h-12 rounded-2xl bg-slate-800/70 border border-white/10 flex items-center justify-center mb-1">
                      <Activity className="w-6 h-6 text-slate-500" />
                    </div>
                    <span className="uppercase tracking-wide text-slate-300">Belum ada antrean pada kategori {activeCardMeta.title}</span>
                    <span className="text-xs font-medium text-slate-500">Pilih kartu statistik lain di sebelah kanan untuk melihat data</span>
                  </div>
                ) : (
                  currentTableData.map((actor, idx) => {
                    const submitTime = formatDateTime(getActorSubmitDate(actor, activeCategory));
                    const petugasName = activeCardMeta.useVerifikator ? getVerifikatorName(actor) : getSurveyorName(actor);
                    const isTopRow = idx === 0;
                    const isFemale = (actor.gender || '').toLowerCase().trim() === 'perempuan' || (actor.gender || '').toLowerCase().trim() === 'p';

                    return (
                      <div
                        key={actor.id || idx}
                        className={cn(
                          'min-h-[44px] lg:min-h-0 lg:flex-1 grid grid-cols-[44px_1.65fr_1.05fr_1fr_1.15fr_114px] items-center px-2.5 py-1 transition-all duration-150 group',
                          isTopRow
                            ? 'bg-gradient-to-r from-cyan-500/[0.12] via-blue-500/[0.06] to-transparent'
                            : idx % 2 === 0
                            ? 'bg-slate-900/25'
                            : 'bg-slate-900/55',
                          'hover:bg-cyan-500/[0.11]'
                        )}
                      >
                        {/* 1. Rank */}
                        <div className="flex items-center justify-center">
                          <span
                            className={cn(
                              'w-6 h-6 rounded-lg font-mono font-black text-[11px] flex items-center justify-center',
                              idx === 0
                                ? 'bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950 shadow-[0_0_10px_rgba(34,211,238,0.5)]'
                                : idx < 3
                                ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-400/30'
                                : 'text-slate-400 bg-slate-800/50'
                            )}
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                        </div>

                        {/* 2. Pelaku Usaha + Usaha */}
                        <div className="min-w-0 px-1 flex items-center gap-2">
                          <div
                            className={cn(
                              'w-7 h-7 rounded-lg text-[10px] font-black flex items-center justify-center shrink-0 border shadow-xs',
                              isFemale
                                ? 'bg-pink-500/15 text-pink-300 border-pink-400/30'
                                : 'bg-blue-500/15 text-sky-300 border-sky-400/30'
                            )}
                          >
                            {getInitials(actor.fullName)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-extrabold text-white uppercase text-xs sm:text-[13px] leading-tight truncate group-hover:text-cyan-200">
                                {actor.fullName || '-'}
                              </span>
                              {actor.isReplaced && (
                                <span
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[8.5px] font-black uppercase bg-indigo-500/25 text-indigo-200 border border-indigo-400/40 shrink-0"
                                  title={`Pengganti dari ${actor.replacementData?.previousData?.fullName || '-'}`}
                                >
                                  <ArrowRightLeft className="w-2.5 h-2.5" />
                                  Ganti
                                </span>
                              )}
                            </div>
                            {actor.businessName && (
                              <span className="block text-[10px] font-semibold text-cyan-300/85 uppercase tracking-tight truncate mt-0.5">
                                {actor.businessName}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* 3. Kelurahan */}
                        <div className="min-w-0 px-1 flex items-center justify-center">
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-slate-200 uppercase truncate max-w-full px-2 py-0.5 rounded-md bg-slate-800/70 border border-white/[0.08]">
                            <MapPin className="w-2.5 h-2.5 text-cyan-400 shrink-0 hidden xl:inline" />
                            <span className="truncate">{actor.kelurahan || '-'}</span>
                          </span>
                        </div>

                        {/* 4. Koordinator */}
                        <div className="min-w-0 px-1 text-center">
                          <span className="text-[11px] font-semibold text-slate-300 uppercase line-clamp-1 leading-tight">
                            {actor.coordinator || '-'}
                          </span>
                        </div>

                        {/* 5. Petugas / Verifikator */}
                        <div className="min-w-0 px-1 text-center">
                          <span className="text-[11px] font-semibold text-slate-200 uppercase line-clamp-1 leading-tight">
                            {activeCategory === 'rejected' && actor.alasanCancelDinas ? actor.alasanCancelDinas : petugasName}
                          </span>
                        </div>

                        {/* 6. Waktu Submit */}
                        <div className="min-w-0 px-1 flex items-center justify-center">
                          <span
                            className={cn(
                              'font-mono text-[10.5px] font-semibold px-2 py-0.5 rounded-md whitespace-nowrap',
                              isTopRow
                                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/35'
                                : 'text-slate-400 group-hover:text-cyan-200'
                            )}
                          >
                            {submitTime}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Table Bottom Bar */}
          <div className="shrink-0 pt-2 mt-1.5 border-t border-white/[0.07] flex items-center justify-between gap-2 text-xs text-slate-400">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: activeCardMeta.accentHex, boxShadow: `0 0 8px ${activeCardMeta.accentHex}` }}
              />
              <span className="font-bold text-slate-200 text-xs truncate">
                Menampilkan {currentTableData.length} terbaru dari{' '}
                <span className={cn('font-mono font-black', activeCardMeta.valueText)}>
                  {activeCardMeta.value.toLocaleString('id-ID')}
                </span>{' '}
                data ({activeCardMeta.title})
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-[11px] text-slate-400">Update: {formattedUpdateTime}</span>
              <RotateCw className="w-3.5 h-3.5 text-cyan-400 animate-spin" style={{ animationDuration: '6s' }} />
            </div>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════════════════
            RIGHT COLUMN (5 cols): 10 DASHBOARD-ALIGNED METRIC CARDS
        ════════════════════════════════════════════════════════════ */}
        <section className="lg:col-span-5 bg-[#0a1223]/88 backdrop-blur-xl rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between min-h-0 shadow-[0_14px_40px_rgba(0,0,0,0.55)] border border-white/[0.08] relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-[3px] bg-gradient-to-r from-transparent via-blue-400/70 to-transparent pointer-events-none" />

          {/* Header Bar */}
          <div className="shrink-0 flex items-center justify-between gap-2 pb-2.5 mb-2 border-b border-white/[0.07]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white shadow-[0_0_18px_rgba(59,130,246,0.4)] shrink-0">
                <BarChart3 className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-black text-white uppercase tracking-tight truncate">
                  STATISTIK DATA UMKM
                </h2>
                <p className="text-[11px] text-slate-400 font-medium leading-none mt-0.5 truncate">
                  Selaras dengan 10 Kartu Dashboard • Klik untuk filter tabel
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-cyan-300 bg-cyan-500/15 border border-cyan-400/35 px-2.5 py-0.5 rounded-full shrink-0">
              <Sparkles className="w-3 h-3" />
              10 Kartu
            </span>
          </div>

          {/* 10 Dashboard Metric Cards in 2x5 Responsive Grid */}
          <div className="flex-1 min-h-0 grid grid-cols-2 grid-rows-5 gap-2">
            {metricCards.map((card) => {
              const Icon = card.icon;
              const isActive = activeCategory === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => handleSelectCard(card.id)}
                  className={cn(
                    'w-full h-full text-left rounded-xl px-2.5 py-2 sm:px-3 sm:py-2.5 flex flex-col justify-between transition-all duration-200 relative overflow-hidden group cursor-pointer border bg-gradient-to-br',
                    card.bgGradient,
                    isActive ? card.borderActive : card.borderIdle,
                    isActive ? 'scale-[1.01] z-10' : 'opacity-95 hover:opacity-100 hover:-translate-y-0.5 active:scale-[0.98]'
                  )}
                >
                  {/* Ambient Corner Glow */}
                  <div
                    className={cn(
                      'absolute -right-6 -top-6 w-20 h-20 rounded-full blur-2xl pointer-events-none transition-opacity duration-300',
                      isActive ? 'opacity-35' : 'opacity-15 group-hover:opacity-25'
                    )}
                    style={{ backgroundColor: card.accentHex }}
                  />

                  {/* Top Row: Icon + Title + Live Percentage Badge */}
                  <div className="flex items-start justify-between gap-2 relative z-10">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={cn(
                          'w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-gradient-to-br flex items-center justify-center shadow-md shrink-0 transition-transform duration-200 group-hover:scale-105',
                          card.iconBg
                        )}
                      >
                        <Icon className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-white" />
                      </div>
                      <div className="min-w-0">
                        <span className="block text-[10.5px] sm:text-[11.5px] font-black text-white uppercase tracking-wide leading-tight truncate">
                          {card.title}
                        </span>
                        <span className="block text-[9px] sm:text-[9.5px] font-semibold text-slate-400 leading-tight truncate mt-0.5">
                          {card.sublabel}
                        </span>
                      </div>
                    </div>

                    <span
                      className={cn(
                        'text-[9.5px] font-black font-mono px-1.5 py-0.5 rounded-md border shrink-0 leading-none',
                        card.pillCls
                      )}
                    >
                      {card.percent}%
                    </span>
                  </div>

                  {/* Bottom Row: Big Count + Progress Bar */}
                  <div className="relative z-10 mt-1.5 space-y-1">
                    <div className="flex items-baseline justify-between gap-1">
                      <div className="flex items-baseline gap-1">
                        <span
                          className={cn(
                            'text-xl sm:text-2xl font-black font-mono tracking-tight leading-none',
                            card.valueText
                          )}
                        >
                          {isStatsLoading ? '...' : card.value.toLocaleString('id-ID')}
                        </span>
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Data</span>
                      </div>

                      {isActive && (
                        <span className="inline-flex items-center gap-1 text-[8.5px] font-black uppercase tracking-wider text-white/90">
                          <span
                            className="w-1.5 h-1.5 rounded-full animate-ping"
                            style={{ backgroundColor: card.accentHex }}
                          />
                          AKTIF
                        </span>
                      )}
                    </div>

                    {/* Visual Progress Meter */}
                    <div className="w-full h-1 rounded-full bg-slate-800/90 overflow-hidden">
                      <div
                        className={cn('h-full rounded-full bg-gradient-to-r transition-all duration-700', card.barCls)}
                        style={{ width: `${Math.max(card.value > 0 ? 4 : 0, card.percent)}%` }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </main>

      {/* ─────────────────────────────────────────────────────────────
          3. BOTTOM COMMAND DOCK (BROADCAST MARQUEE, CLOCK, INFO)
      ────────────────────────────────────────────────────────────── */}
      <footer className="w-full bg-[#0a1223]/92 backdrop-blur-xl border border-white/[0.08] rounded-2xl overflow-hidden shadow-[0_12px_36px_rgba(0,0,0,0.5)] shrink-0 flex flex-col text-white z-10">
        {/* Row 1: Broadcast Running Text */}
        <div className="w-full bg-[#060b18]/90 border-b border-cyan-500/20 py-1.5 px-3 overflow-hidden flex items-center">
          <div className="bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 px-2.5 py-0.5 text-[10.5px] font-black uppercase tracking-wider shrink-0 flex items-center gap-1.5 shadow-[0_0_12px_rgba(34,211,238,0.45)] rounded-md mr-3">
            <Radio className="w-3 h-3 animate-pulse text-slate-950" />
            <span>PENGUMUMAN</span>
          </div>

          <div className="relative flex overflow-x-hidden whitespace-nowrap flex-1 [mask-image:linear-gradient(to_right,transparent,black_3%,black_97%,transparent)]">
            <div className="animate-marquee inline-block whitespace-nowrap hover:[animation-play-state:paused] cursor-default">
              <span className="text-xs font-bold text-slate-200 tracking-wide px-4">{runningText}</span>
              <span className="text-cyan-400 mx-4 font-black">•</span>
              <span className="text-xs font-bold text-slate-200 tracking-wide px-4">{runningText}</span>
              <span className="text-cyan-400 mx-4 font-black">•</span>
            </div>
          </div>
        </div>

        {/* Row 2: Clock + Auto Sync + Service Info */}
        <div className="grid grid-cols-1 md:grid-cols-12 items-center p-2 sm:p-2.5 gap-2.5">
          {/* Clock & Auto Sync */}
          <div className="md:col-span-6 flex items-center justify-around gap-3 bg-[#060c1a]/75 border border-cyan-500/20 px-3 py-2 rounded-xl h-full shadow-inner">
            <div className="flex items-center gap-3">
              <ModernChronoClock date={currentTime} />
              <div className="flex flex-col justify-center">
                <span className="text-[10px] font-black uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
                  JAM REALTIME (WIB)
                </span>
                <div className="text-xl sm:text-2xl font-black text-white font-mono tracking-tight leading-none my-0.5">
                  {currentTime
                    ? currentTime.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).replace(/\./g, ':')
                    : '--:--:--'}
                </div>
                <span className="text-[10px] font-bold text-slate-300 uppercase tracking-wide leading-tight">
                  {currentTime
                    ? currentTime.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
                    : ''}
                </span>
              </div>
            </div>

            <div className="h-12 w-px bg-white/10 hidden sm:block shrink-0" />

            <div className="flex flex-col justify-center pr-1">
              <div className="flex items-center gap-1.5">
                <RotateCw className="w-3 h-3 text-cyan-400 animate-spin" style={{ animationDuration: '4s' }} />
                <span className="text-[10px] font-black uppercase tracking-wider text-cyan-400">AUTO SYNC</span>
              </div>
              <div className="text-xl sm:text-2xl font-black text-cyan-300 font-mono tracking-tight leading-none my-0.5">
                {formatCountdown(nextSyncIn)}
              </div>
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wide leading-tight flex items-center gap-1">
                <span className="text-cyan-400/90">LAST:</span>
                <span className="font-mono text-slate-200">
                  {lastSyncTime
                    ? lastSyncTime.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).replace(/\./g, ':')
                    : '--:--:--'}
                </span>
              </div>
            </div>
          </div>

          {/* Service Info */}
          <div className="md:col-span-6 flex items-center gap-3 bg-[#060c1a]/75 border border-cyan-500/20 px-3 py-2 rounded-xl h-full shadow-inner">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500/20 to-indigo-600/25 border border-cyan-400/35 flex items-center justify-center text-cyan-300 shrink-0">
              <Info className="w-5 h-5" />
            </div>
            <div className="flex flex-col justify-center min-w-0">
              <h3 className="text-xs sm:text-[13px] font-black text-white uppercase tracking-wider flex items-center gap-1.5">
                <span>INFORMASI LAYANAN</span>
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              </h3>
              <p className="text-[10px] sm:text-[11px] text-slate-300 font-normal leading-relaxed mt-0.5 line-clamp-2">
                Sistem Informasi Managemen Pelaku Usaha (SIMPU) berkomitmen menyediakan data yang akurat, transparan, dan terpercaya demi mendukung pertumbuhan UMKM yang berdaya saing.
              </p>
            </div>
          </div>
        </div>
      </footer>

      <style jsx>{`
        .animate-marquee {
          display: inline-block;
          white-space: nowrap;
          animation: marquee 70s linear infinite;
        }
        .animate-marquee:hover {
          animation-play-state: paused;
        }
        @keyframes marquee {
          0% {
            transform: translateX(0%);
          }
          100% {
            transform: translateX(-50%);
          }
        }
      `}</style>
    </div>
  );
}
