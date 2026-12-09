"use client"

import { useState, useEffect, useMemo, Suspense } from "react"
import { useMemoFirebase, useList, useDatabase } from "@/firebase"
import { ref } from "firebase/database"
import { BusinessActor } from "../lib/types"
import { parsePobDob, cn } from "@/lib/utils"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Skeleton } from "@/components/ui/skeleton"
import { MapPin, Users, Building2, RotateCcw, FileSpreadsheet, Search, Map as MapIcon, Home, Hash } from "lucide-react"
import { useToast } from "@/hooks/use-toast"

// ── helpers & mappings ────────────────────────────────────────────────────────

const KELURAHAN_TO_KECAMATAN: Record<string, string> = {
  "SEIJANG": "BUKIT BESTARI",
  "SEI JANG": "BUKIT BESTARI",
  "DOMPAK": "BUKIT BESTARI",
  "TANJUNG UNGGAT": "BUKIT BESTARI",
  "TANJUNGPINANG TIMUR": "TANJUNGPINANG TIMUR",
  "TANJUNJGPINANG TIMUR": "TANJUNGPINANG TIMUR",
  "TANJUNGPINNAG TIMUR": "TANJUNGPINANG TIMUR",
  "TANJUNG PINANG TIMUR": "TANJUNGPINANG TIMUR",
  "AIR RAJA": "TANJUNGPINANG TIMUR",
  "AIRRAJA": "TANJUNGPINANG TIMUR",
  "PINANG KENCANA": "TANJUNGPINANG TIMUR",
  "PINANGKENCANA": "TANJUNGPINANG TIMUR",
  "BATU IX": "TANJUNGPINANG TIMUR",
  "BATUIX": "TANJUNGPINANG TIMUR",
  "BATU 9": "TANJUNGPINANG TIMUR",
  "BATU9": "TANJUNGPINANG TIMUR",
  "KAMPUNG BULANG": "TANJUNGPINANG TIMUR",
  "KP BULANG": "TANJUNGPINANG TIMUR",
  "BULANG": "TANJUNGPINANG TIMUR",
  "KAMPUNG BUGIS": "TANJUNGPINANG KOTA",
  "KP BUGIS": "TANJUNGPINANG KOTA",
  "SENGGARANG": "TANJUNGPINANG KOTA",
  "TANJUNGPINANG KOTA": "TANJUNGPINANG KOTA",
  "TANJUNG PINANG KOTA": "TANJUNGPINANG KOTA",
  "PENYENGAT": "TANJUNGPINANG KOTA",
  "TANJUNGPINANG BARAT": "TANJUNGPINANG BARAT",
  "TANJUNG PINANG BARAT": "TANJUNGPINANG BARAT",
  "KEMBOJA": "TANJUNGPINANG BARAT",
  "KAMBOJA": "TANJUNGPINANG BARAT",
  "KAMPUNG BARU": "TANJUNGPINANG BARAT",
  "KP BARU": "TANJUNGPINANG BARAT",
  "BUKIT CERMIN": "TANJUNGPINANG BARAT",
  "BKT CERMIN": "TANJUNGPINANG BARAT",
}

function isValidKecamatan(kec: string): boolean {
  if (!kec) return false
  const clean = kec.trim().toUpperCase()
  return clean !== "" && clean !== "#N/A" && clean !== "N/A" && clean !== "NA" && clean !== "NULL" && clean !== "-" && clean !== "TIDAK DIKETAHUI"
}

function inferKecamatanFromText(text: string): string {
  if (!text) return ""
  const clean = text.toUpperCase().replace(/[^A-Z0-9]/g, "")

  if (
    clean.includes("BARAT") ||
    clean.includes("KEMBOJA") ||
    clean.includes("KAMBOJA") ||
    clean.includes("BUKITCERMIN") ||
    clean.includes("BKTCERMIN") ||
    clean.includes("KAMPUNGBARU") ||
    clean.includes("KPBARU")
  ) {
    return "TANJUNGPINANG BARAT"
  }

  if (
    clean.includes("BESTARI") ||
    clean.includes("SEIJANG") ||
    clean.includes("DOMPAK") ||
    clean.includes("TANJUNGUNGGAT") ||
    clean.includes("TUNGGAT")
  ) {
    return "BUKIT BESTARI"
  }

  if (
    clean.includes("KOTA") ||
    clean.includes("BUGIS") ||
    clean.includes("KPBUGIS") ||
    clean.includes("SENGGARANG") ||
    clean.includes("PENYENGAT")
  ) {
    return "TANJUNGPINANG KOTA"
  }

  if (
    clean.includes("TIMUR") ||
    clean.includes("BATUIX") ||
    clean.includes("BATU9") ||
    clean.includes("PINANGKENCANA") ||
    clean.includes("AIRRAJA") ||
    clean.includes("BULANG") ||
    clean.includes("TANJUNJGPINANG") ||
    clean.includes("TANJUNGPINNAG")
  ) {
    return "TANJUNGPINANG TIMUR"
  }

  return ""
}

function formatKelurahan(rawKel: string): string {
  if (!rawKel || rawKel === "-") return "-"
  const clean = rawKel.trim().toUpperCase()
  if (clean === "BATUIX" || clean === "BATU9") return "BATU IX"
  if (clean === "TANJUNJGPINANG TIMUR" || clean === "TANJUNGPINNAG TIMUR" || clean === "TANJUNG PINANG TIMUR") return "TANJUNGPINANG TIMUR"
  if (clean === "TANJUNG PINANG BARAT") return "TANJUNGPINANG BARAT"
  if (clean === "TANJUNG PINANG KOTA") return "TANJUNGPINANG KOTA"
  return clean
}

function parseRtRw(raw: string): { rt: string; rw: string } {
  if (!raw) return { rt: "-", rw: "-" }
  const clean = raw.toUpperCase().replace(/\./g, " ").replace(/\s+/g, " ").trim()

  // Pattern: RT 001 RW 002 or RT001 RW002
  const full = clean.match(/RT\s*(\w+)[,/\s]+RW\s*(\w+)/)
  if (full) return { rt: full[1], rw: full[2] }

  // Pattern: 001/002
  const slash = clean.match(/^(\w+)\/(\w+)$/)
  if (slash) return { rt: slash[1], rw: slash[2] }

  return { rt: raw, rw: "-" }
}

function normalizeStr(s: string) {
  return (s || "").trim().toUpperCase()
}

// ── IndexedDB Cache Helper for large dataset (>1MB) ──────────────────────────
function getFromIDB(key: string): Promise<any | null> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !window.indexedDB) return resolve(null);
    try {
      const req = window.indexedDB.open('simpu_large_cache', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('store')) {
          req.result.createObjectStore('store');
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction('store', 'readonly');
          const getReq = tx.objectStore('store').get(key);
          getReq.onsuccess = () => resolve(getReq.result || null);
          getReq.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function setToIDB(key: string, value: any): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !window.indexedDB) return resolve();
    try {
      const req = window.indexedDB.open('simpu_large_cache', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('store')) {
          req.result.createObjectStore('store');
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction('store', 'readwrite');
          tx.objectStore('store').put(value, key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function computeMergedRekapan(
  allActorsRaw: any[],
  data2024: any[],
  data2023: any[],
  data2025: any[]
): any[] {
  const kelurahanMap = new Map<string, string>();
  Object.entries(KELURAHAN_TO_KECAMATAN).forEach(([kel, kec]) => {
    kelurahanMap.set(normalizeStr(kel), normalizeStr(kec));
  });

  const learnMap = (list: any[]) => {
    if (!list) return;
    list.forEach(item => {
      if (!item) return;
      const kel = normalizeStr(item.kelurahan || item.kel);
      const kec = normalizeStr(item.kecamatan || item.kec);
      if (kel && isValidKecamatan(kec)) {
        const inferred = inferKecamatanFromText(kec) || kec;
        kelurahanMap.set(kel, inferred);
      }
    });
  };

  learnMap(allActorsRaw || []);
  learnMap(data2024 || []);
  learnMap(data2023 || []);
  learnMap(data2025 || []);

  const resolveKecamatan = (rawKec: string, rawKel: string, rawAddress: string = "", rawLocation: string = ""): string => {
    const cleanKec = normalizeStr(rawKec);
    if (isValidKecamatan(cleanKec)) {
      const inferredFromKec = inferKecamatanFromText(cleanKec);
      return inferredFromKec || cleanKec;
    }

    const combinedText = `${rawKel} ${rawAddress} ${rawLocation}`;
    const inferred = inferKecamatanFromText(combinedText);
    if (inferred) return inferred;

    const cleanKel = normalizeStr(rawKel);
    if (cleanKel && kelurahanMap.has(cleanKel)) {
      return kelurahanMap.get(cleanKel)!;
    }

    return "-";
  };

  const dedupeMap = new Map<string, any>();

  const processItem = (rawItem: any, sourceLabel: string) => {
    if (!rawItem) return;
    const fullName = (rawItem.fullName || rawItem.nama || "").trim();
    const nik = (rawItem.nik ? String(rawItem.nik).trim() : "");

    if (!fullName && !nik) return;

    const dedupeKey = (nik && nik !== "-")
      ? `NIK:${nik}`
      : `NAME:${fullName.toUpperCase()}`;

    const rawKel = rawItem.kelurahan || rawItem.kel || "";
    const rawKec = rawItem.kecamatan || rawItem.kec || "";
    const rawAddress = rawItem.address || rawItem.alamat || "";
    const rawLocation = rawItem.businessLocation || rawItem.lokasi || "";

    const resolvedKec = resolveKecamatan(rawKec, rawKel, rawAddress, rawLocation);

    if (dedupeMap.has(dedupeKey)) {
      const existing = dedupeMap.get(dedupeKey)!;
      if (!isValidKecamatan(existing.kecamatan) && isValidKecamatan(resolvedKec)) {
        existing.kecamatan = resolvedKec;
      }
      return;
    }

    const parsedPobDob = parsePobDob(rawItem.pobDob || "");

    const normalizedItem = {
      id: rawItem.id || `rec_${dedupeKey}_${Math.random().toString(36).substr(2, 5)}`,
      fullName: fullName || "TANPA NAMA",
      nik: nik || "-",
      noKK: rawItem.noKK || rawItem.kk || "-",
      gender: rawItem.gender || "-",
      pob: rawItem.pob || parsedPobDob.pob || "-",
      dob: rawItem.dob || parsedPobDob.dob || "-",
      phone: rawItem.phone || rawItem.hp || "-",
      address: rawAddress || "-",
      rtRw: rawItem.rtRw || rawItem.rt_rw || (rawItem.rt ? `RT ${rawItem.rt} RW ${rawItem.rw || '-'}` : "-"),
      kelurahan: rawKel ? formatKelurahan(rawKel) : "-",
      kecamatan: resolvedKec,
      businessName: rawItem.businessName || rawItem.usaha || "-",
      businessCategory: rawItem.businessCategory || rawItem.kategori || rawItem.status || "-",
      businessLocation: rawLocation || rawAddress || "-",
      coordinator: rawItem.coordinator || rawItem.koor || "-",
      source: sourceLabel
    };

    dedupeMap.set(dedupeKey, normalizedItem);
  };

  const VERIFIED_STATUSES = ['verified_actor', 'verified_dinas', 'bank_pending', 'lpj_pending', 'finish'];
  (allActorsRaw || [])
    .filter(item => VERIFIED_STATUSES.includes(item.status || ''))
    .forEach(item => processItem(item, "Pengajuan Terbaru"));

  (data2024 || []).forEach(item => processItem(item, "Sheet 1 (2024)"));
  (data2023 || []).forEach(item => processItem(item, "Sheet 2 (2023)"));
  (data2025 || []).forEach(item => processItem(item, "Sheet 3 (2025)"));

  return Array.from(dedupeMap.values());
}

// ── main component ────────────────────────────────────────────────────────────

function RekapanDataContent() {
  const database = useDatabase()
  const { toast } = useToast()
  const [pageLimit, setPageLimit] = useState(50)

  // Data gabungan disimpan di state & IndexedDB untuk memuat instan (< 15ms)
  const [actors, setActors] = useState<any[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)

  useEffect(() => {
    let isMounted = true

    // 1. Hidrasi instan dari IndexedDB
    getFromIDB('simpu_rekapan_gabungan_v3').then(cached => {
      if (isMounted && Array.isArray(cached) && cached.length > 0) {
        setActors(cached)
        setIsLoading(false)
      }
    })

    // 2. Fetch data paralel cepat langsung dari Firebase RTDB via get()
    if (!database) return

    import("firebase/database").then(async ({ ref, get }) => {
      try {
        // Ambil data pengajuan terbaru dulu (< 200ms)
        const actorsRef = ref(database, 'settings/actors_search')
        const actorsPromise = get(actorsRef).then(snap => {
          if (snap.exists() && isMounted) {
            const list = Object.entries(snap.val() || {}).map(([id, item]: [string, any]) => ({ ...item, id }))
            // Jika belum ada data dari IndexedDB, langsung tampilkan data terbaru agar tidak blank
            setActors(prev => (prev.length === 0 ? computeMergedRekapan(list, [], [], []) : prev))
            setIsLoading(false)
          }
          return snap
        })

        // Paralelkan dengan data pembanding 2024, 2023, 2025
        const [actorsSnap, d24Snap, d23Snap, d25Snap] = await Promise.all([
          actorsPromise,
          get(ref(database, 'master_data_2024')),
          get(ref(database, 'master_data_2023')),
          get(ref(database, 'master_data_2025')),
        ])

        if (!isMounted) return

        const actorsList = actorsSnap.exists()
          ? Object.entries(actorsSnap.val() || {}).map(([id, item]: [string, any]) => ({ ...item, id }))
          : []
        const d24List = d24Snap.exists() ? Object.values(d24Snap.val() || {}) : []
        const d23List = d23Snap.exists() ? Object.values(d23Snap.val() || {}) : []
        const d25List = d25Snap.exists() ? Object.values(d25Snap.val() || {}) : []

        const merged = computeMergedRekapan(actorsList, d24List, d23List, d25List)
        if (isMounted) {
          setActors(merged)
          setIsLoading(false)
          setToIDB('simpu_rekapan_gabungan_v3', merged)
        }
      } catch (err) {
        console.error("Gagal memuat data rekapan gabungan:", err)
        if (isMounted) setIsLoading(false)
      }
    })

    return () => { isMounted = false }
  }, [database])

  const isActuallyLoading = isLoading && actors.length === 0

  // ── filter state ──────────────────────────────────────────────────────────
  const [filterKecamatan, setFilterKecamatan] = useState("ALL")
  const [filterKelurahan, setFilterKelurahan] = useState("ALL")
  const [filterRw, setFilterRw] = useState("ALL")
  const [filterRt, setFilterRt] = useState("ALL")
  const [filterSource, setFilterSource] = useState("ALL")

  const SOURCE_OPTIONS = [
    { value: "ALL", label: "Semua Sumber" },
    { value: "Pengajuan Terbaru", label: "Pengajuan Terbaru" },
    { value: "Sheet 1 (2024)", label: "Sheet 1 (2024)" },
    { value: "Sheet 2 (2023)", label: "Sheet 2 (2023)" },
    { value: "Sheet 3 (2025)", label: "Sheet 3 (2025)" },
  ]

  // ── unique values ─────────────────────────────────────────────────────────
  const kecamatanList = useMemo(
    () =>
      Array.from(new Set(actors.map(a => normalizeStr(a.kecamatan)).filter(k => k && k !== "-"))).sort(),
    [actors]
  )

  const kelurahanList = useMemo(() => {
    const src =
      filterKecamatan === "ALL"
        ? actors
        : actors.filter(a => normalizeStr(a.kecamatan) === filterKecamatan)
    return Array.from(new Set(src.map(a => normalizeStr(a.kelurahan)).filter(k => k && k !== "-"))).sort()
  }, [actors, filterKecamatan])

  const rwList = useMemo(() => {
    let src = actors
    if (filterKecamatan !== "ALL") src = src.filter(a => normalizeStr(a.kecamatan) === filterKecamatan)
    if (filterKelurahan !== "ALL") src = src.filter(a => normalizeStr(a.kelurahan) === filterKelurahan)
    return Array.from(new Set(src.map(a => parseRtRw(a.rtRw).rw).filter(v => v && v !== "-"))).sort()
  }, [actors, filterKecamatan, filterKelurahan])

  const rtList = useMemo(() => {
    let src = actors
    if (filterKecamatan !== "ALL") src = src.filter(a => normalizeStr(a.kecamatan) === filterKecamatan)
    if (filterKelurahan !== "ALL") src = src.filter(a => normalizeStr(a.kelurahan) === filterKelurahan)
    if (filterRw !== "ALL") src = src.filter(a => parseRtRw(a.rtRw).rw === filterRw)
    return Array.from(new Set(src.map(a => parseRtRw(a.rtRw).rt).filter(v => v && v !== "-"))).sort()
  }, [actors, filterKecamatan, filterKelurahan, filterRw])

  // ── filtered result ───────────────────────────────────────────────────────
  const filtered = useMemo(() => {
    let src = actors
    if (filterSource !== "ALL") src = src.filter(a => a.source === filterSource)
    if (filterKecamatan !== "ALL") src = src.filter(a => normalizeStr(a.kecamatan) === filterKecamatan)
    if (filterKelurahan !== "ALL") src = src.filter(a => normalizeStr(a.kelurahan) === filterKelurahan)
    if (filterRw !== "ALL") src = src.filter(a => parseRtRw(a.rtRw).rw === filterRw)
    if (filterRt !== "ALL") src = src.filter(a => parseRtRw(a.rtRw).rt === filterRt)
    return src
  }, [actors, filterSource, filterKecamatan, filterKelurahan, filterRw, filterRt])

  // ── stats per kecamatan (summary cards) ───────────────────────────────────
  const kecamatanStats = useMemo(() => {
    const map: Record<string, number> = {}
    actors.forEach(a => {
      const k = normalizeStr(a.kecamatan) || "TIDAK DIKETAHUI"
      if (k !== "-") {
        map[k] = (map[k] || 0) + 1
      }
    })
    return Object.entries(map).sort((a, b) => b[1] - a[1])
  }, [actors])

  // ── reset filters ─────────────────────────────────────────────────────────
  const resetFilters = () => {
    setFilterKecamatan("ALL")
    setFilterKelurahan("ALL")
    setFilterRw("ALL")
    setFilterRt("ALL")
    setFilterSource("ALL")
    setPageLimit(50)
  }

  const handleKecamatanChange = (val: string) => {
    setFilterKecamatan(val)
    setFilterKelurahan("ALL")
    setFilterRw("ALL")
    setFilterRt("ALL")
    setPageLimit(50)
  }

  const handleKelurahanChange = (val: string) => {
    setFilterKelurahan(val)
    setFilterRw("ALL")
    setFilterRt("ALL")
    setPageLimit(50)
  }

  const handleRwChange = (val: string) => {
    setFilterRw(val)
    setFilterRt("ALL")
    setPageLimit(50)
  }

  // ── export excel ──────────────────────────────────────────────────────────
  const handleExportExcel = async () => {
    if (filtered.length === 0) {
      toast({ variant: "destructive", title: "Gagal", description: "Tidak ada data untuk diekspor." })
      return
    }

    const XLSX = await import("xlsx")
    const rows = filtered.map((a, i) => {
      const parsed = parsePobDob(a.pobDob || "")
      return {
        "NO": i + 1,
        "NAMA LENGKAP": (a.fullName || "").toUpperCase(),
        "NIK": a.nik || "-",
        "NOMOR KK": a.noKK || "-",
        "JENIS KELAMIN": a.gender || "-",
        "TEMPAT LAHIR": (a.pob || parsed.pob || "-").toUpperCase(),
        "TANGGAL LAHIR": a.dob || parsed.dob || "-",
        "NOMOR HP": a.phone || "-",
        "ALAMAT": (a.address || "").toUpperCase(),
        "RT/RW": a.rtRw || "-",
        "KELURAHAN": (a.kelurahan || "").toUpperCase(),
        "KECAMATAN": (a.kecamatan || "").toUpperCase(),
        "NAMA USAHA": (a.businessName || "").toUpperCase(),
        "JENIS USAHA": (a.businessCategory || "").toUpperCase(),
        "LOKASI USAHA": (a.businessLocation || "").toUpperCase(),
        "KOORDINATOR": (a.coordinator || "").toUpperCase(),
        "SUMBER DATA": (a.source || "").toUpperCase(),
      }
    })
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, "Rekapan Data Gabungan")
    const cols = Object.keys(rows[0]).map(k => {
      let max = k.length
      rows.forEach(r => { const v = String((r as any)[k] || ""); if (v.length > max) max = v.length })
      return { wch: max + 2 }
    })
    ws["!cols"] = cols
    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
    const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Rekapan_Data_Gabungan_${new Date().toISOString().split("T")[0]}.xlsx`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    toast({ title: "Berhasil", description: "Data gabungan berhasil diekspor ke Excel." })
  }

  const activeFilters = [filterKecamatan, filterKelurahan, filterRw, filterRt, filterSource].filter(f => f !== "ALL").length

  // ── render ────────────────────────────────────────────────────────────────
  return (
    <div className="p-0.5 sm:p-4 md:p-8 space-y-5 sm:space-y-8 max-w-full overflow-x-hidden">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <SidebarTrigger className="text-primary hover:bg-primary/10 transition-colors" />
            <h1 className="text-2xl md:text-3xl font-bold text-primary font-headline">Rekapan Data Gabungan</h1>
          </div>
          <p className="text-xs md:text-sm text-muted-foreground">
            Rekap gabungan data pelaku usaha unik dari Sheet 1 (2024), Sheet 2 (2023), Sheet 3 (2025), dan Pengajuan Terbaru.
          </p>
        </div>
        <Button
          onClick={handleExportExcel}
          className="bg-emerald-600 hover:bg-emerald-700 font-bold shadow-md h-10 rounded-xl"
        >
          <FileSpreadsheet className="w-4 h-4 mr-2" />
          EKSPOR EXCEL
        </Button>
      </div>

      {/* Summary Cards */}
      {isActuallyLoading ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="border-none shadow-xl bg-gradient-to-br from-blue-600 to-blue-700 text-white overflow-hidden relative">
            <div className="absolute -right-4 -top-4 opacity-10"><Users className="w-24 h-24" /></div>
            <CardContent className="p-5 relative z-10">
              <p className="text-[10px] font-black uppercase tracking-widest opacity-80">Total Pelaku Usaha</p>
              <p className="text-2xl sm:text-4xl font-black mt-1">{actors.length.toLocaleString('id-ID')}</p>
              <p className="text-[10px] font-bold opacity-70 mt-1">Gabungan Unik (Tanpa Duplikat)</p>
            </CardContent>
          </Card>
          <Card className="border-none shadow-xl bg-gradient-to-br from-violet-600 to-violet-700 text-white overflow-hidden relative">
            <div className="absolute -right-4 -top-4 opacity-10"><MapIcon className="w-24 h-24" /></div>
            <CardContent className="p-5 relative z-10">
              <p className="text-[10px] font-black uppercase tracking-widest opacity-80">Kecamatan</p>
              <p className="text-2xl sm:text-4xl font-black mt-1">{kecamatanList.length}</p>
              <p className="text-[10px] font-bold opacity-70 mt-1">Wilayah Kecamatan</p>
            </CardContent>
          </Card>
          <Card className="border-none shadow-xl bg-gradient-to-br from-teal-600 to-teal-700 text-white overflow-hidden relative">
            <div className="absolute -right-4 -top-4 opacity-10"><MapPin className="w-24 h-24" /></div>
            <CardContent className="p-5 relative z-10">
              <p className="text-[10px] font-black uppercase tracking-widest opacity-80">Hasil Filter</p>
              <p className="text-2xl sm:text-4xl font-black mt-1">{filtered.length.toLocaleString('id-ID')}</p>
              <p className="text-[10px] font-bold opacity-70 mt-1">Data Sesuai Filter</p>
            </CardContent>
          </Card>
          <Card className="border-none shadow-xl bg-gradient-to-br from-amber-500 to-amber-600 text-white overflow-hidden relative">
            <div className="absolute -right-4 -top-4 opacity-10"><Building2 className="w-24 h-24" /></div>
            <CardContent className="p-5 relative z-10">
              <p className="text-[10px] font-black uppercase tracking-widest opacity-80">Filter Aktif</p>
              <p className="text-2xl sm:text-4xl font-black mt-1">{activeFilters}</p>
              <p className="text-[10px] font-bold opacity-70 mt-1">dari 5 Tingkat Filter</p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Kecamatan Distribution */}
      {!isActuallyLoading && kecamatanStats.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-black uppercase tracking-widest text-muted-foreground flex items-center gap-2">
            <MapIcon className="w-4 h-4" /> Distribusi Per Kecamatan
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {kecamatanStats.map(([name, count]) => {
              const pct = actors.length > 0 ? Math.round((count / actors.length) * 100) : 0
              return (
                <button
                  key={name}
                  onClick={() => handleKecamatanChange(name)}
                  className="text-left p-4 rounded-2xl bg-white border-2 border-transparent hover:border-primary/30 shadow-sm hover:shadow-md transition-all group"
                >
                  <div className="flex items-start justify-between mb-2">
                    <span className="text-[11px] font-black uppercase leading-tight text-slate-700 group-hover:text-primary transition-colors line-clamp-2">{name}</span>
                    <Badge className="bg-primary/10 text-primary text-[10px] font-black ml-1 shrink-0">{count.toLocaleString('id-ID')}</Badge>
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full transition-all duration-700"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-[10px] text-muted-foreground font-bold mt-1">{pct}% dari total</p>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Filter Panel */}
      <div className="bg-white rounded-2xl border shadow-sm p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black uppercase tracking-widest text-slate-700 flex items-center gap-2">
            <Search className="w-4 h-4" /> Filter Wilayah
          </h2>
          {activeFilters > 0 && (
            <Button variant="ghost" size="sm" onClick={resetFilters} className="text-xs font-bold text-rose-500 hover:text-rose-700 hover:bg-rose-50">
              <RotateCcw className="w-3 h-3 mr-1" /> Reset Filter
            </Button>
          )}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {/* Kecamatan */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-1">
              <MapIcon className="w-3 h-3" /> Kecamatan
            </label>
            <Select value={filterKecamatan} onValueChange={handleKecamatanChange}>
              <SelectTrigger className="h-10 border-primary/20 font-bold text-xs rounded-xl">
                <SelectValue placeholder="Semua Kecamatan" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL" className="font-bold text-xs">Semua Kecamatan</SelectItem>
                {kecamatanList.map(k => (
                  <SelectItem key={k} value={k} className="font-bold text-xs">{k}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Kelurahan */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-1">
              <MapPin className="w-3 h-3" /> Kelurahan
            </label>
            <Select value={filterKelurahan} onValueChange={handleKelurahanChange} disabled={kelurahanList.length === 0}>
              <SelectTrigger className="h-10 border-primary/20 font-bold text-xs rounded-xl">
                <SelectValue placeholder="Semua Kelurahan" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL" className="font-bold text-xs">Semua Kelurahan</SelectItem>
                {kelurahanList.map(k => (
                  <SelectItem key={k} value={k} className="font-bold text-xs">{k}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* RW */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-1">
              <Home className="w-3 h-3" /> RW
            </label>
            <Select value={filterRw} onValueChange={handleRwChange} disabled={rwList.length === 0}>
              <SelectTrigger className="h-10 border-primary/20 font-bold text-xs rounded-xl">
                <SelectValue placeholder="Semua RW" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL" className="font-bold text-xs">Semua RW</SelectItem>
                {rwList.map(r => (
                  <SelectItem key={r} value={r} className="font-bold text-xs">RW {r}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* RT */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-1">
              <Hash className="w-3 h-3" /> RT
            </label>
            <Select value={filterRt} onValueChange={setFilterRt} disabled={rtList.length === 0}>
              <SelectTrigger className="h-10 border-primary/20 font-bold text-xs rounded-xl">
                <SelectValue placeholder="Semua RT" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL" className="font-bold text-xs">Semua RT</SelectItem>
                {rtList.map(r => (
                  <SelectItem key={r} value={r} className="font-bold text-xs">RT {r}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Sumber Data */}
        <div className="pt-2 border-t">
          <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-1 mb-1.5">
            <FileSpreadsheet className="w-3 h-3" /> Sumber Data
          </label>
          <div className="flex flex-wrap gap-2">
            {SOURCE_OPTIONS.map(opt => (
              <button
                key={opt.value}
                onClick={() => setFilterSource(opt.value)}
                className={cn(
                  "px-3 py-1.5 rounded-xl text-xs font-black border transition-all",
                  filterSource === opt.value
                    ? "bg-primary text-white border-primary shadow-sm"
                    : "bg-white text-slate-600 border-slate-200 hover:border-primary/50 hover:text-primary"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Active filter chips */}
        {activeFilters > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {filterKecamatan !== "ALL" && (
              <span className="inline-flex items-center gap-1 bg-primary/10 text-primary text-[10px] font-black uppercase px-3 py-1 rounded-full">
                <MapIcon className="w-3 h-3" /> {filterKecamatan}
              </span>
            )}
            {filterKelurahan !== "ALL" && (
              <span className="inline-flex items-center gap-1 bg-violet-100 text-violet-700 text-[10px] font-black uppercase px-3 py-1 rounded-full">
                <MapPin className="w-3 h-3" /> {filterKelurahan}
              </span>
            )}
            {filterRw !== "ALL" && (
              <span className="inline-flex items-center gap-1 bg-teal-100 text-teal-700 text-[10px] font-black uppercase px-3 py-1 rounded-full">
                <Home className="w-3 h-3" /> RW {filterRw}
              </span>
            )}
            {filterRt !== "ALL" && (
              <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-700 text-[10px] font-black uppercase px-3 py-1 rounded-full">
                <Hash className="w-3 h-3" /> RT {filterRt}
              </span>
            )}
            <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-600 text-[10px] font-black uppercase px-3 py-1 rounded-full">
              <Users className="w-3 h-3" /> {filtered.length.toLocaleString('id-ID')} DATA
            </span>
          </div>
        )}
      </div>

      {/* Data Table */}
      <div className="rounded-2xl border bg-white shadow-sm overflow-hidden w-full">
        <div className="flex items-center justify-between px-6 py-4 border-b bg-muted/30">
          <h2 className="text-sm font-black uppercase tracking-widest text-slate-700 flex items-center gap-2">
            <Users className="w-4 h-4 text-primary" />
            Data Pelaku Usaha Gabungan
            <Badge className="bg-primary text-white font-black">{filtered.length.toLocaleString('id-ID')}</Badge>
          </h2>
        </div>

        {isActuallyLoading ? (
          <div className="p-6 space-y-3">
            {[...Array(6)].map((_, i) => <Skeleton key={i} className="h-12 w-full rounded-lg" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-20 text-center flex flex-col items-center gap-4">
            <div className="p-4 bg-slate-50 rounded-full">
              <Search className="w-10 h-10 text-slate-300" />
            </div>
            <p className="font-black text-slate-400 uppercase tracking-widest text-sm">Tidak Ada Data Ditemukan</p>
            <p className="text-xs text-slate-400">Coba ubah atau reset filter wilayah</p>
          </div>
        ) : (
          <div>
            {/* Mobile Card View */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.slice(0, pageLimit).map((actor, index) => {
                const { rt, rw } = parseRtRw(actor.rtRw)
                return (
                  <div key={actor.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="flex items-center justify-center w-6 h-6 rounded-full bg-primary/10 text-primary font-black text-xs shrink-0">
                          {index + 1}
                        </span>
                        <div>
                          <h4 className="font-bold text-sm text-slate-800 dark:text-slate-200 uppercase leading-tight">
                            {actor.fullName}
                          </h4>
                          <span className="font-mono text-xs text-muted-foreground">{actor.nik || "-"}</span>
                        </div>
                      </div>
                      <Badge variant="outline" className={cn(
                        "text-[9px] font-black uppercase px-2 py-0.5 border-none shadow-xs shrink-0",
                        actor.source?.includes("Pengajuan") ? "bg-emerald-100 text-emerald-800" :
                        actor.source?.includes("Sheet 1") ? "bg-blue-100 text-blue-800" :
                        actor.source?.includes("Sheet 2") ? "bg-indigo-100 text-indigo-800" :
                        "bg-amber-100 text-amber-800"
                      )}>
                        {actor.source}
                      </Badge>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground font-medium">Usaha:</span>
                        <div className="text-right">
                          <span className="font-bold text-primary block">{actor.businessName || "-"}</span>
                          <span className="text-[10px] text-muted-foreground">{actor.businessCategory || "-"}</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground font-medium">Wilayah:</span>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          {actor.kelurahan || "-"}, {actor.kecamatan || "-"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground font-medium">RT / RW:</span>
                        <div className="flex items-center gap-1">
                          <span className="text-[9px] font-black bg-teal-100 text-teal-700 px-1.5 py-0.5 rounded">RT {rt}</span>
                          <span className="text-[9px] font-black bg-violet-100 text-violet-700 px-1.5 py-0.5 rounded">RW {rw}</span>
                        </div>
                      </div>
                      {actor.coordinator && (
                        <div className="flex items-center justify-between pt-1 border-t border-slate-200/50 dark:border-slate-700/50">
                          <span className="text-muted-foreground font-medium">Usulan:</span>
                          <span className="font-semibold text-slate-700 dark:text-slate-300 uppercase">
                            {actor.coordinator}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto w-full">
              <Table className="w-full text-left border-collapse">
                <TableHeader className="bg-slate-50/80 border-b">
                  <TableRow>
                    <TableHead className="font-black text-primary py-3 pl-4 w-10 text-center text-[11px]">NO</TableHead>
                    <TableHead className="font-black text-primary py-3 px-2 text-[11px]">NAMA LENGKAP</TableHead>
                    <TableHead className="font-black text-primary py-3 px-2 text-[11px]">NIK</TableHead>
                    <TableHead className="font-black text-primary py-3 px-2 text-[11px]">USAHA</TableHead>
                    <TableHead className="font-black text-primary py-3 px-2 text-[11px]">KECAMATAN</TableHead>
                    <TableHead className="font-black text-primary py-3 px-2 text-[11px]">KELURAHAN</TableHead>
                    <TableHead className="font-black text-primary py-3 px-2 text-[11px]">RT / RW</TableHead>
                    <TableHead className="font-black text-primary py-3 px-2 text-[11px]">USULAN</TableHead>
                    <TableHead className="font-black text-primary py-3 pr-4 text-right text-[11px]">SUMBER DATA</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.slice(0, pageLimit).map((actor, index) => {
                    const { rt, rw } = parseRtRw(actor.rtRw)
                    return (
                      <TableRow key={actor.id} className="hover:bg-primary/5 transition-colors border-b border-slate-100">
                        <TableCell className="py-2.5 pl-4 text-center font-bold text-slate-500 text-xs">{index + 1}</TableCell>
                        <TableCell className="py-2.5 px-2">
                          <div className="flex flex-col">
                            <span className="font-bold text-slate-800 uppercase text-xs leading-tight">{actor.fullName}</span>
                            <span className="text-[9px] text-slate-400 font-bold">{actor.gender}</span>
                          </div>
                        </TableCell>
                        <TableCell className="py-2.5 px-2 font-mono text-[11px] text-slate-600 tracking-tighter">{actor.nik || "-"}</TableCell>
                        <TableCell className="py-2.5 px-2 max-w-[170px]">
                          <div className="flex flex-col overflow-hidden">
                            <span className="font-black text-primary text-[11px] uppercase truncate" title={actor.businessName}>{actor.businessName}</span>
                            <span className="text-[9px] text-slate-400 font-bold truncate">{actor.businessCategory}</span>
                          </div>
                        </TableCell>
                        <TableCell className="py-2.5 px-2">
                          <span className="text-[11px] font-bold uppercase text-slate-700">{actor.kecamatan || "-"}</span>
                        </TableCell>
                        <TableCell className="py-2.5 px-2">
                          <span className="text-[11px] font-bold uppercase text-slate-700">{actor.kelurahan || "-"}</span>
                        </TableCell>
                        <TableCell className="py-2.5 px-2">
                          <div className="flex items-center gap-1">
                            <span className="text-[9px] font-black bg-teal-100 text-teal-700 px-1.5 py-0.5 rounded">RT {rt}</span>
                            <span className="text-[9px] font-black bg-violet-100 text-violet-700 px-1.5 py-0.5 rounded">RW {rw}</span>
                          </div>
                        </TableCell>
                        <TableCell className="py-2.5 px-2 max-w-[110px]">
                          <span className="text-[11px] font-bold uppercase text-slate-700 truncate block" title={actor.coordinator || "-"}>{actor.coordinator || "-"}</span>
                        </TableCell>
                        <TableCell className="py-2.5 pr-4 text-right">
                          <Badge variant="outline" className={cn(
                            "text-[9px] font-black uppercase px-2 py-0.5 border-none shadow-xs shrink-0",
                            actor.source?.includes("Pengajuan") ? "bg-emerald-100 text-emerald-800" :
                            actor.source?.includes("Sheet 1") ? "bg-blue-100 text-blue-800" :
                            actor.source?.includes("Sheet 2") ? "bg-indigo-100 text-indigo-800" :
                            "bg-amber-100 text-amber-800"
                          )}>
                            {actor.source}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>

            {filtered.length > pageLimit && (
              <div className="p-4 flex justify-center border-t bg-slate-50">
                <Button 
                  variant="outline" 
                  onClick={() => setPageLimit(prev => prev + 50)} 
                  className="font-bold border-primary text-primary hover:bg-primary/10"
                >
                  Tampilkan Lebih Banyak Data (+50)
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default function RekapanDataPage() {
  return (
    <Suspense fallback={
      <div className="p-8 space-y-4">
        {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full rounded-lg" />)}
      </div>
    }>
      <RekapanDataContent />
    </Suspense>
  )
}
