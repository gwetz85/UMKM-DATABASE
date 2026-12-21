"use client"

import { useMemoFirebase, useList, useUser, useDatabase, updateDocumentNonBlocking, useObject } from "@/firebase"
import { ref, query, orderByChild, equalTo, limitToFirst, update } from "firebase/database"
import { logActivity, getDeviceType } from "@/lib/logger"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { 
  FileText, 
  FileSpreadsheet,
  Loader2, 
  Save, 
  AlertCircle, 
  Clock, 
  Ban, 
  CheckCircle2,
  ShieldAlert,
  Printer,
  ChevronRight,
  Search,
  RotateCcw,
  X,
  MessageCircle
} from "lucide-react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { BusinessActor } from "../lib/types"
import { useToast } from "@/hooks/use-toast"
import { useState, useEffect, useMemo } from "react"
import { Badge } from "@/components/ui/badge"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { cn, resolveRtRw, resolveKelurahan, resolveKecamatan } from "@/lib/utils"
import { ConfirmDialog } from "@/components/confirm-dialog"
import Link from "next/link"

const LPJ_DEADLINE_DAYS = 14
const LPJ_DEADLINE_MS = LPJ_DEADLINE_DAYS * 24 * 60 * 60 * 1000

function getLpjCountdownInfo(entryDateStr?: string, nowMs: number = Date.now()) {
  const parsed = entryDateStr ? new Date(entryDateStr) : null
  const entryDate = parsed && !isNaN(parsed.getTime()) ? parsed : new Date(nowMs)
  const deadlineDate = new Date(entryDate.getTime() + LPJ_DEADLINE_MS)
  const elapsedMs = Math.max(0, nowMs - entryDate.getTime())
  const daysInLPJ = Math.floor(elapsedMs / (1000 * 60 * 60 * 24))
  const remainingMs = Math.max(0, deadlineDate.getTime() - nowMs)
  const isOverdue = remainingMs <= 0 || daysInLPJ >= LPJ_DEADLINE_DAYS

  const remDays = Math.floor(remainingMs / (1000 * 60 * 60 * 24))
  const remHours = Math.floor((remainingMs / (1000 * 60 * 60)) % 24)
  const remMinutes = Math.floor((remainingMs / (1000 * 60)) % 60)
  const remSeconds = Math.floor((remainingMs / 1000) % 60)
  const pad = (n: number) => String(n).padStart(2, "0")

  const countdownLabel = isOverdue
    ? "0 hari 00:00:00 (Waktu Habis)"
    : `${remDays} hari ${pad(remHours)}:${pad(remMinutes)}:${pad(remSeconds)}`

  return {
    entryDate,
    deadlineDate,
    daysInLPJ,
    isOverdue,
    countdownLabel
  }
}

function formatFullAddress(actor: BusinessActor): string {
  const base = (actor.address || actor.surveyData?.alamatRumah || "").trim()
  const parts: string[] = []
  if (base && base !== "-") parts.push(base)

  const upperBase = base.toUpperCase()
  const rtRw = resolveRtRw(actor)
  if (rtRw && rtRw !== "-" && !/\bRT\b|\bRT\/RW\b/i.test(base)) {
    parts.push(`RT/RW ${rtRw}`)
  }

  const kel = resolveKelurahan(actor)
  if (kel && kel !== "-" && !upperBase.includes(kel.toUpperCase())) {
    parts.push(`Kel. ${kel}`)
  }

  const kec = resolveKecamatan(actor, kel)
  if (kec && kec !== "-" && !upperBase.includes(kec.toUpperCase())) {
    parts.push(`Kec. ${kec}`)
  }

  return parts.length > 0 ? parts.join(", ").toUpperCase() : "-"
}

function getActorPhone(actor: BusinessActor): string {
  return String(actor.phone || actor.surveyData?.noHp || "").trim()
}

function normalizeWaNumber(phoneStr?: string): string | null {
  if (!phoneStr) return null
  let clean = String(phoneStr).replace(/\D/g, "")
  if (!clean) return null
  if (clean.startsWith("0")) clean = "62" + clean.slice(1)
  else if (!clean.startsWith("62")) clean = "62" + clean
  return clean.length >= 10 ? clean : null
}

function getActorBusinessLocation(actor: BusinessActor): string {
  const location = (actor.businessLocation || actor.surveyData?.alamatUsaha || "").trim()
  if (location && location !== "-") return location
  return formatFullAddress(actor)
}

function buildLpjWhatsAppMessage(actor: BusinessActor, countdownLabel: string): string {
  const fullName = (actor.fullName || "-").trim().toUpperCase()
  const phone = getActorPhone(actor) || "-"
  const businessLocation = getActorBusinessLocation(actor)

  return [
    "Terima kasih atas kerjasamanya dalam melengkapi dan memenuhi persyaratan pengajuan bantuan Modal Usaha UMKM Tunas Bangsa Tahun 2026",
    "Berikut kami sampaikan bahwa , pengumpulan Nota Belanja dan LPJ sudah bisa di lakukan , berikut kami sampaikan data pelaku usaha :",
    `Nama : ${fullName}`,
    `Nomor Ponsel : ${phone}`,
    `Countdown : ${countdownLabel}`,
    `Lokasi Usaha : ${businessLocation}`,
    "Silahkan dilengkapi dan diantar berkas nya berupa Fhotocopy LPJ dan Nota Belanja ke :",
    "SEKRETARIAT DPC HANURA KOTA TANJUNGPINANG",
    "JALAN GATOT SUBROTO KM 5 BAWAH ( SEBRANG GERBANG RAWASARI )",
    "DEKAT CUCIAN MOBIL STARWASH",
  ].join("\n")
}

export default function LPJPage() {
  const { user, userProfile } = useUser()
  const { toast } = useToast()
  const database = useDatabase()
  const [mounted, setMounted] = useState(false)
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [filterCoordinator, setFilterCoordinator] = useState<string>("all")
  const [searchQuery, setSearchQuery] = useState<string>("")
  const [pageLimit, setPageLimit] = useState(50)
  const [printDate, setPrintDate] = useState<string>("")
  const [showUnblacklistDialog, setShowUnblacklistDialog] = useState(false)
  const [unblacklistPending, setUnblacklistPending] = useState<{ id: string; fullName: string } | null>(null)
  const [showRevertDialog, setShowRevertDialog] = useState(false)
  const [revertPending, setRevertPending] = useState<{ id: string; fullName: string } | null>(null)
  const [isReverting, setIsReverting] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [lpjInputs, setLpjInputs] = useState<Record<string, string>>({})

  useEffect(() => {
    setMounted(true)
    setNowMs(Date.now())
    setPrintDate(new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }))
    const timer = setInterval(() => {
      setNowMs(Date.now())
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    setPageLimit(50)
  }, [filterCoordinator, searchQuery])

  const roleStr = String(userProfile?.role || '').toLowerCase().trim()
  const isAdmin = (user?.email?.toLowerCase() === 'agus@umkm.id') || 
    roleStr === 'admin' || 
    roleStr === 'administrator' || 
    roleStr === 'superadmin'
  const isPetugas = roleStr === 'petugas_survey' || roleStr === 'petugas'
  const isMonitoring = roleStr === 'monitoring'
  const isKoordinator = roleStr === 'koordinator'
  const canAccess = isAdmin || isPetugas || isMonitoring || isKoordinator
  const canModify = isAdmin || isPetugas

  const memoQuery = useMemoFirebase(() => {
    if (!database) return null
    return query(ref(database, 'businessActors'), orderByChild('status'), equalTo('finish'))
  }, [database])
  
  const { data: allActorsRaw, isLoading } = useList<BusinessActor>(memoQuery)
  
  const actors = useMemo(() => {
      const filtered = allActorsRaw?.filter(a => {
        const isFinish = a.status === 'finish';
        const isReady = !!a.readyForLPJ;
        const noLpj = !a.lpjNominal;
        const isBlacklist = a.status === 'blacklist';
        
        const baseFilter = (isFinish && isReady && noLpj) || isBlacklist;
        
        if (!baseFilter) return false;

        if (isKoordinator) {
          if (a.coordinator?.toLowerCase() !== userProfile?.fullName?.toLowerCase()) {
            return false;
          }
        } else if (filterCoordinator !== "all") {
          if (a.coordinator !== filterCoordinator) {
            return false;
          }
        }

        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const qClean = q.replace(/[\s-]/g, "");
          const matchName = (a.fullName || "").toLowerCase().includes(q);
          const matchNik = qClean ? (a.nik || "").toLowerCase().replace(/[\s-]/g, "").includes(qClean) : false;
          const matchBankNumber = qClean ? (a.bankNumber || "").toLowerCase().replace(/[\s-]/g, "").includes(qClean) : false;
          if (!matchName && !matchNik && !matchBankNumber) return false;
        }

        return true;
      }) || [];
      return filtered;
  }, [allActorsRaw, filterCoordinator, searchQuery, isKoordinator, userProfile?.fullName])

  const coordinators = useMemo(() => {
    const unique = Array.from(new Set(allActorsRaw?.map(a => a.coordinator).filter(Boolean))) as string[];
    return unique;
  }, [allActorsRaw])

  const handleSendWhatsApp = (actor: BusinessActor) => {
    const rawPhone = getActorPhone(actor)
    const waNumber = normalizeWaNumber(rawPhone)
    if (!waNumber) {
      toast({
        variant: "destructive",
        title: "Nomor WhatsApp Tidak Tersedia",
        description: `Nomor ponsel ${actor.fullName || "pelaku usaha"} belum diisi atau tidak valid.`
      })
      return
    }

    const { countdownLabel } = getLpjCountdownInfo(actor.lpjEntryDate, Date.now())
    const message = buildLpjWhatsAppMessage(actor, countdownLabel)
    const waUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`
    window.open(waUrl, "_blank", "noopener,noreferrer")
  }

  const handleSaveLPJ = async (actorId: string, fullName: string, nominal?: string) => {
    const valueToUse = nominal !== undefined ? nominal : (lpjInputs[actorId] || "")
    if (!canAccess || !database || !valueToUse) {
      toast({ variant: "destructive", title: "Input Kosong", description: "Harap masukkan nominal LPJ terlebih dahulu." })
      return
    }
    const numNominal = parseFloat(valueToUse.replace(/[^0-9]/g, ''))
    if (isNaN(numNominal)) {
        toast({ variant: "destructive", title: "Input Tidak Valid", description: "Harap masukkan nominal angka yang benar." })
        return
    }

    const lpjDoneAt = new Date().toISOString()
    const existingActor = allActorsRaw?.find(a => a.id === actorId)
    const actorRef = ref(database, `businessActors/${actorId}`)
    await updateDocumentNonBlocking(actorRef, { 
      status: 'finish',
      lpjNominal: numNominal,
      lpjDoneAt
    })

    // Update global stats
    if (existingActor) {
      import("@/lib/stats-service").then(({ updateStatsOnStatusChange }) => {
        const updatedActor = { ...existingActor, status: 'finish', lpjNominal: numNominal, lpjDoneAt };
        updateStatsOnStatusChange(database, existingActor, updatedActor, updatedActor).catch(e => console.error(e));
      });
    }
    
    logActivity({
      query: `SIMPAN LPJ: ${fullName} (Rp${numNominal})`,
      results: "Berhasil",
      device: getDeviceType(navigator.userAgent),
      source: 'Web',
      method: 'DATA LPJ',
      userId: user?.email || user?.uid || 'Admin'
    })
    
    toast({ title: "LPJ Berhasil Disimpan", description: "Data telah dipindahkan ke folder Selesai." })
  }

  const handleUnblacklist = (actorId: string, fullName: string) => {
    if (!isAdmin || !database) return
    setUnblacklistPending({ id: actorId, fullName })
    setShowUnblacklistDialog(true)
  }

  const confirmUnblacklist = async () => {
    if (!isAdmin || !database || !unblacklistPending) return
    const actorRef = ref(database, `businessActors/${unblacklistPending.id}`)
    await updateDocumentNonBlocking(actorRef, { 
        status: 'finish',
        lpjEntryDate: new Date().toISOString() // Reset entry date to give another 14 days
    })
    
    // Update global stats (Moving back from whatever it was, though Blacklist in this context is finish-with-flag)
    // Actually if it's already finish, no status change in DB terms, but if status was 'blacklist_lpj' or similar:
    // Let's assume it was status: 'finish' but now we just reset date.
    // If status changes from 'rejected' (blacklist) to 'finish':
    /*
    import("@/lib/stats-service").then(({ updateStatsOnStatusChange }) => {
        updateStatsOnStatusChange(database, 'rejected', 'finish', { id: unblacklistPending.id });
    });
    */
    
    logActivity({
      query: `PULIHKAN DARI BLACKLIST (LPJ): ${unblacklistPending.fullName}`,
      results: "Berhasil",
      device: getDeviceType(navigator.userAgent),
      source: 'Web',
      method: 'DATA LPJ',
      userId: user?.email || user?.uid || 'Admin'
    })
    
    toast({ title: "Status Dikembalikan", description: "Data kini kembali di antrean LPJ." })
    setUnblacklistPending(null)
  }

  const handleRevertToPrevStage = (actorId: string, fullName: string) => {
    if (!canAccess || isMonitoring || !database) return
    setRevertPending({ id: actorId, fullName })
    setShowRevertDialog(true)
  }

  const confirmRevertToPrevStage = async () => {
    if (!canAccess || isMonitoring || !database || !revertPending) return
    const { id: actorId, fullName } = revertPending
    const actorObj = allActorsRaw?.find(a => a.id === actorId)

    setIsReverting(true)
    try {
      const updates = {
        status: 'finish' as const,
        readyForLPJ: false,
        lpjEntryDate: null,
        lpjNominal: null,
        lpjDoneAt: null,
      }

      const actorRef = ref(database, `businessActors/${actorId}`)
      await update(actorRef, updates)

      setLpjInputs(prev => {
        const next = { ...prev }
        delete next[actorId]
        return next
      })

      const { updateStatsOnStatusChange, invalidateAllActorCaches } = await import("@/lib/stats-service")
      if (actorObj) {
        const updatedActor = { ...actorObj, ...updates }
        await updateStatsOnStatusChange(database, actorObj, updatedActor, updatedActor).catch(e => console.error(e))
      }
      invalidateAllActorCaches()

      logActivity({
        query: `KEMBALIKAN DATA KE REKENING BANK (BATAL LPJ): ${fullName}`,
        results: "Berhasil",
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'DATA LPJ',
        userId: user?.email || user?.uid || 'Admin'
      })

      toast({
        title: "Data Dikembalikan",
        description: `Data ${fullName} dibatalkan dari antrean LPJ dan dikembalikan ke tahapan Rekening Bank.`
      })
      setShowRevertDialog(false)
      setRevertPending(null)
    } catch (error: any) {
      console.error("Gagal mengembalikan data LPJ:", error)
      toast({
        variant: "destructive",
        title: "Gagal Mengembalikan Data",
        description: error?.message || "Terjadi kesalahan saat mengembalikan data ke tahapan sebelumnya."
      })
    } finally {
      setIsReverting(false)
    }
  }

  const handleExportExcel = async () => {
    if (!actors || actors.length === 0) {
      toast({
        variant: "destructive",
        title: "Data Kosong",
        description: "Tidak ada data pelaporan LPJ untuk diekspor."
      })
      return
    }

    setIsExporting(true)
    try {
      const ExcelJS = (await import("exceljs")).default || await import("exceljs")
      const workbook = new ExcelJS.Workbook()
      workbook.creator = "SIMPU"
      workbook.created = new Date()

      const worksheet = workbook.addWorksheet("Data Pelaporan LPJ", {
        views: [{ state: "frozen", ySplit: 1 }]
      })

      worksheet.columns = [
        { header: "Nomor", key: "nomor", width: 8 },
        { header: "Nama", key: "nama", width: 32 },
        { header: "NIK", key: "nik", width: 22 },
        { header: "Alamat", key: "alamat", width: 48 },
        { header: "Nomor HP", key: "nomorHp", width: 18 },
        { header: "Koordinator", key: "koordinator", width: 26 },
      ]

      const headerRow = worksheet.getRow(1)
      headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 }
      headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0D6E5E" } }
      headerRow.height = 26
      headerRow.alignment = { vertical: "middle", horizontal: "center" }
      headerRow.eachCell((cell) => {
        cell.border = {
          top: { style: "thin", color: { argb: "FF0A5448" } },
          left: { style: "thin", color: { argb: "FF0A5448" } },
          bottom: { style: "thin", color: { argb: "FF0A5448" } },
          right: { style: "thin", color: { argb: "FF0A5448" } },
        }
      })

      actors.forEach((actor, index) => {
        const nikValue = String(actor.nik || "-").trim()
        const phoneValue = String(actor.phone || actor.surveyData?.noHp || "-").trim()

        const row = worksheet.addRow({
          nomor: index + 1,
          nama: (actor.fullName || "-").trim().toUpperCase(),
          nik: nikValue,
          alamat: formatFullAddress(actor),
          nomorHp: phoneValue,
          koordinator: (actor.coordinator || "-").trim().toUpperCase(),
        })

        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          cell.border = {
            top: { style: "thin", color: { argb: "FFE2E8F0" } },
            left: { style: "thin", color: { argb: "FFE2E8F0" } },
            bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
            right: { style: "thin", color: { argb: "FFE2E8F0" } },
          }
          if (index % 2 === 1) {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } }
          }
          if (colNumber === 1 || colNumber === 3 || colNumber === 5) {
            cell.alignment = { vertical: "middle", horizontal: "center" }
          } else if (colNumber === 4) {
            cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true }
          } else {
            cell.alignment = { vertical: "middle", horizontal: "left" }
          }
          if (colNumber === 3 || colNumber === 5) {
            cell.numFmt = "@"
          }
        })
      })

      worksheet.autoFilter = {
        from: "A1",
        to: "F1"
      }

      const buffer = await workbook.xlsx.writeBuffer()
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      const dateStr = new Date().toISOString().split("T")[0]
      const activeCoord = isKoordinator
        ? userProfile?.fullName
        : filterCoordinator !== "all"
          ? filterCoordinator
          : ""
      const coordSuffix = activeCoord
        ? `_${activeCoord.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "")}`
        : ""
      a.href = url
      a.download = `Data_Pelaporan_LPJ${coordSuffix}_${dateStr}.xlsx`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(url), 5000)

      logActivity({
        query: `EKSPOR EXCEL LPJ (${actors.length} data${activeCoord ? `, Koordinator: ${activeCoord}` : ""})`,
        results: "Berhasil",
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'DATA LPJ',
        userId: user?.email || user?.uid || 'Admin'
      })

      toast({
        title: "Ekspor Excel Berhasil",
        description: `${actors.length} data pelaporan LPJ berhasil diekspor ke file Excel.`
      })
    } catch (error: any) {
      console.error("Export Excel LPJ Error:", error)
      toast({
        variant: "destructive",
        title: "Gagal Ekspor Excel",
        description: error?.message || "Terjadi kesalahan saat mengekspor data ke Excel."
      })
    } finally {
      setIsExporting(false)
    }
  }

  if (!mounted) return null

  if (!canAccess) {
    return (
      <div className="p-20 flex flex-col items-center justify-center space-y-4 text-center text-destructive">
        <ShieldAlert className="w-16 h-16" />
        <h1 className="text-2xl font-bold uppercase tracking-tighter">Akses Ditolak</h1>
        <p className="text-muted-foreground font-medium">Halaman pelaporan LPJ hanya untuk Petugas dan Administrator.</p>
      </div>
    )
  }

  return (
    <div className="p-0 sm:p-1 md:p-2 space-y-4 sm:space-y-6 w-full min-w-0">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-3">
          <SidebarTrigger className="text-primary hover:bg-primary/10 transition-colors" />
          <h1 className="text-3xl font-black text-primary font-headline uppercase tracking-tight flex items-center gap-3">
              <FileText className="w-8 h-8" /> Pelaporan LPJ
          </h1>
        </div>
        <p className="text-muted-foreground font-medium print:hidden">Catat laporan pertanggungjawaban dana yang telah diterima pelaku usaha.</p>
      </div>

      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 print:hidden">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 w-full md:w-auto flex-wrap">
          {isAdmin || isPetugas || isMonitoring ? (
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 w-full sm:w-auto">
              <Label className="text-[10px] font-black uppercase text-slate-400 shrink-0">Filter Koordinator</Label>
              <Select value={filterCoordinator} onValueChange={setFilterCoordinator}>
                <SelectTrigger className="w-full sm:w-[220px] h-10 rounded-xl border-primary/20 bg-white/50 backdrop-blur-sm font-bold text-xs">
                  <SelectValue placeholder="Pilih Koordinator" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="font-bold text-xs uppercase">Semua Koordinator</SelectItem>
                  {coordinators.map(c => (
                    <SelectItem key={c} value={c} className="font-bold text-xs uppercase">{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : isKoordinator ? (
            <div className="flex items-center gap-3 px-4 py-2 bg-primary/5 rounded-2xl border border-primary/10">
              <div className="w-2 h-2 bg-primary rounded-full animate-pulse" />
              <span className="text-[10px] font-black uppercase text-primary tracking-widest">KOORDINATOR: {userProfile?.fullName}</span>
            </div>
          ) : null}

          <div className="relative w-full sm:w-[280px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground w-4 h-4 pointer-events-none" />
            <Input
              type="text"
              placeholder="Cari nama, NIK, atau no. rekening..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-9 h-10 rounded-xl border-primary/20 bg-white/50 backdrop-blur-sm font-bold text-xs focus-visible:ring-primary"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-0.5 rounded-full"
                aria-label="Hapus pencarian"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <Link href="/blacklist">
            <Button 
              variant="outline" 
              className="border-red-300 text-red-600 hover:bg-red-50 font-black text-xs rounded-xl h-10 gap-2 shadow-sm"
            >
              <Ban className="w-4 h-4" /> MENU BLACKLIST
            </Button>
          </Link>
          <Button
            variant="outline"
            onClick={handleExportExcel}
            disabled={isExporting || isLoading || actors.length === 0}
            className="border-emerald-500 text-emerald-700 hover:bg-emerald-50 font-black text-xs rounded-xl px-5 h-10 gap-2 shadow-sm"
          >
            {isExporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-4 h-4" />
            )}
            {isExporting ? "MENGEKSPOR..." : "EKSPOR EXCEL"}
          </Button>
          <Button 
            onClick={() => window.print()} 
            className="bg-primary hover:bg-primary/90 font-black text-xs rounded-xl px-6 h-10 shadow-lg shadow-primary/20 gap-2"
          >
            <Printer className="w-4 h-4" /> CETAK REKAPAN LPJ
          </Button>
        </div>
      </div>

      <Card className="border-none shadow-xl bg-white/80 backdrop-blur-md rounded-3xl overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="py-20 flex justify-center"><Loader2 className="animate-spin text-primary" /></div>
          ) : (
            <div>
              {/* Mobile Card View */}
              <div className="md:hidden print:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {actors?.slice(0, pageLimit).map((actor, index) => {
                  const { deadlineDate, daysInLPJ, isOverdue, countdownLabel } = getLpjCountdownInfo(actor.lpjEntryDate, nowMs)
                  const isBlacklisted = actor.status === 'blacklist' || (isOverdue && actor.status === 'finish')
                  const statusLabel = isBlacklisted ? "BLACKLIST" : "Menunggu LPJ"
                  const actorPhone = getActorPhone(actor)
                  const waNumber = normalizeWaNumber(actorPhone)

                  return (
                    <div key={actor.id} className={cn("p-4 space-y-3", isBlacklisted && "bg-red-50/50 dark:bg-red-950/20")}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-primary/10 text-primary font-black text-xs shrink-0">
                            {index + 1}
                          </span>
                          <div>
                            <h4 className="font-bold text-sm text-slate-800 dark:text-slate-200 uppercase leading-tight">
                              {actor.fullName}
                            </h4>
                            <p className="text-[11px] font-mono text-muted-foreground">{actor.nik}</p>
                          </div>
                        </div>
                        <Badge variant={isBlacklisted ? "destructive" : "outline"} className={cn(
                          "text-[9px] font-black uppercase tracking-wider shrink-0",
                          !isBlacklisted && "border-primary text-primary"
                        )}>
                          {statusLabel}
                        </Badge>
                      </div>

                      <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl space-y-2 border border-slate-100 dark:border-slate-800 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground font-medium">Batas Waktu:</span>
                          <div className="text-right">
                            <span className={cn("font-bold block", isOverdue ? "text-destructive" : "text-primary")}>
                              {deadlineDate.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}
                            </span>
                            <span className="text-[9px] font-bold text-slate-400 uppercase block">
                              {isOverdue ? "WAKTU HABIS" : "PENYERAHAN TERAKHIR"}
                            </span>
                            <span className={cn("text-[10px] font-mono font-black tabular-nums", isOverdue ? "text-destructive" : "text-amber-600")}>
                              Sisa: {countdownLabel}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground font-medium">Durasi:</span>
                          <div className="flex items-center gap-1 font-bold text-slate-600 dark:text-slate-400 text-xs">
                            <Clock className="w-3 h-3" /> {daysInLPJ} hari di LPJ
                          </div>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground font-medium">Rekening:</span>
                          <span className="font-bold uppercase text-slate-700 dark:text-slate-300">
                            {actor.bankName || "-"} - {actor.bankNumber || "-"}
                          </span>
                        </div>
                        {actor.coordinator && (
                          <div className="flex items-center justify-between">
                            <span className="text-muted-foreground font-medium">Koordinator:</span>
                            <span className="font-semibold uppercase text-slate-700 dark:text-slate-300">
                              {actor.coordinator}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Action section */}
                      <div>
                        {isBlacklisted ? (
                          isAdmin ? (
                            <div className="flex flex-wrap gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                className={cn(
                                  "rounded-xl font-black text-xs h-9 px-3 shrink-0",
                                  waNumber
                                    ? "border-emerald-500 text-emerald-700 hover:bg-emerald-50"
                                    : "border-slate-200 text-slate-400 cursor-not-allowed"
                                )}
                                disabled={!waNumber}
                                title={waNumber ? `Kirim pesan WhatsApp ke ${actor.fullName} (${actorPhone})` : "Nomor WhatsApp tidak tersedia"}
                                onClick={() => handleSendWhatsApp(actor)}
                              >
                                <MessageCircle className="w-3.5 h-3.5 mr-1.5" /> WA
                              </Button>
                              <Button 
                                size="sm" 
                                variant="outline" 
                                className="flex-1 rounded-xl font-black text-xs border-red-200 text-red-600 hover:bg-red-50 h-9" 
                                onClick={() => handleUnblacklist(actor.id, actor.fullName)}
                              >
                                AKTIFKAN KEMBALI
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="rounded-xl font-black text-xs border-amber-300 text-amber-600 hover:bg-amber-50 h-9 px-3 shrink-0"
                                title="Batalkan LPJ dan kembalikan data ke tahapan sebelumnya (Rekening Bank)"
                                onClick={() => handleRevertToPrevStage(actor.id, actor.fullName)}
                              >
                                <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> KEMBALI
                              </Button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                className={cn(
                                  "rounded-xl font-black text-xs h-9 px-3 shrink-0",
                                  waNumber
                                    ? "border-emerald-500 text-emerald-700 hover:bg-emerald-50"
                                    : "border-slate-200 text-slate-400 cursor-not-allowed"
                                )}
                                disabled={!waNumber}
                                title={waNumber ? `Kirim pesan WhatsApp ke ${actor.fullName} (${actorPhone})` : "Nomor WhatsApp tidak tersedia"}
                                onClick={() => handleSendWhatsApp(actor)}
                              >
                                <MessageCircle className="w-3.5 h-3.5 mr-1.5" /> WA
                              </Button>
                              <div className="flex-1 text-center py-2 text-xs font-black text-red-500 uppercase bg-red-50 dark:bg-red-950/40 rounded-xl">
                                HUBUNGI ADMIN
                              </div>
                            </div>
                          )
                        ) : isMonitoring ? (
                          <div className="flex justify-end">
                            <Button
                              size="sm"
                              variant="outline"
                              className={cn(
                                "rounded-xl font-black text-xs h-9 px-3 shrink-0",
                                waNumber
                                  ? "border-emerald-500 text-emerald-700 hover:bg-emerald-50"
                                  : "border-slate-200 text-slate-400 cursor-not-allowed"
                              )}
                              disabled={!waNumber}
                              title={waNumber ? `Kirim pesan WhatsApp ke ${actor.fullName} (${actorPhone})` : "Nomor WhatsApp tidak tersedia"}
                              onClick={() => handleSendWhatsApp(actor)}
                            >
                              <MessageCircle className="w-3.5 h-3.5 mr-1.5" /> WA
                            </Button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            <div className="relative flex-1 min-w-[120px]">
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-black text-slate-400">RP</span>
                              <Input 
                                value={lpjInputs[actor.id] || ""}
                                onChange={(e) => setLpjInputs(prev => ({ ...prev, [actor.id]: e.target.value }))}
                                placeholder="0" 
                                className="pl-9 h-9 rounded-xl font-black text-xs border-slate-200 focus:ring-primary shadow-inner" 
                              />
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              className={cn(
                                "rounded-xl font-black text-xs h-9 px-3 shrink-0",
                                waNumber
                                  ? "border-emerald-500 text-emerald-700 hover:bg-emerald-50"
                                  : "border-slate-200 text-slate-400 cursor-not-allowed"
                              )}
                              disabled={!waNumber}
                              title={waNumber ? `Kirim pesan WhatsApp ke ${actor.fullName} (${actorPhone})` : "Nomor WhatsApp tidak tersedia"}
                              onClick={() => handleSendWhatsApp(actor)}
                            >
                              <MessageCircle className="w-3.5 h-3.5 mr-1.5" /> WA
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="rounded-xl font-black text-xs border-amber-300 text-amber-600 hover:bg-amber-50 h-9 px-3 shrink-0"
                              title="Batalkan LPJ dan kembalikan data ke tahapan sebelumnya (Rekening Bank)"
                              onClick={() => handleRevertToPrevStage(actor.id, actor.fullName)}
                            >
                              <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> KEMBALI
                            </Button>
                            <Button 
                              size="sm" 
                              className="bg-primary hover:bg-primary/90 font-black text-xs rounded-xl px-4 h-9 shadow-lg shadow-primary/20 shrink-0"
                              onClick={() => handleSaveLPJ(actor.id, actor.fullName)}
                            >
                              <Save className="w-3.5 h-3.5 mr-1.5" /> SIMPAN
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
                {(!actors || actors.length === 0) && (
                  <div className="text-center py-16 opacity-30">
                    {searchQuery.trim() ? (
                      <>
                        <Search className="w-12 h-12 mx-auto mb-2" />
                        <p className="font-black uppercase tracking-widest text-xs">DATA &quot;{searchQuery.trim()}&quot; TIDAK DITEMUKAN</p>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-12 h-12 mx-auto mb-2" />
                        <p className="font-black uppercase tracking-widest text-xs">SEMUA DATA LPJ TELAH DISELESAIKAN</p>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block print:block w-full overflow-x-auto">
                <Table className="w-full text-xs">
                  <TableHeader className="bg-slate-50">
                    <TableRow>
                      <TableHead className="px-2.5 sm:px-2.5 md:px-3 font-black uppercase text-[10px] tracking-wider text-slate-400 whitespace-nowrap">Status / Durasi</TableHead>
                      <TableHead className="px-2.5 sm:px-2.5 md:px-3 font-black uppercase text-[10px] tracking-wider text-slate-400 whitespace-nowrap">Batas Waktu</TableHead>
                      <TableHead className="px-2.5 sm:px-2.5 md:px-3 font-black uppercase text-[10px] tracking-wider text-slate-400">Nama Lengkap</TableHead>
                      <TableHead className="px-2.5 sm:px-2.5 md:px-3 font-black uppercase text-[10px] tracking-wider text-slate-400 whitespace-nowrap">NIK / Rekening Bank</TableHead>
                      <TableHead className="px-2.5 sm:px-2.5 md:px-3 font-black uppercase text-[10px] tracking-wider text-slate-400 whitespace-nowrap">Nominal LPJ</TableHead>
                      <TableHead className="px-2.5 sm:px-2.5 md:px-3 text-right font-black uppercase text-[10px] tracking-wider text-slate-400 whitespace-nowrap">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {actors?.slice(0, pageLimit).map((actor) => {
                      const { deadlineDate, daysInLPJ, isOverdue, countdownLabel } = getLpjCountdownInfo(actor.lpjEntryDate, nowMs)
                      const isBlacklisted = actor.status === 'blacklist' || (isOverdue && actor.status === 'finish')
                      const statusLabel = isBlacklisted ? "BLACKLIST" : "Menunggu LPJ"
                      const actorPhone = getActorPhone(actor)
                      const waNumber = normalizeWaNumber(actorPhone)

                      return (
                        <TableRow key={actor.id} className={cn("hover:bg-slate-50 transition-colors", isBlacklisted && "bg-red-50/50")}>
                          <TableCell className="px-2.5 py-2.5 sm:p-2.5 md:p-2.5 lg:px-3 whitespace-nowrap">
                             <div className="flex flex-col gap-1">
                               <Badge variant={isBlacklisted ? "destructive" : "outline"} className={cn(
                                  "w-fit font-black text-[9px] uppercase tracking-wider px-2 py-0.5 whitespace-nowrap",
                                  !isBlacklisted && "border-primary text-primary"
                               )}>
                                 {statusLabel}
                               </Badge>
                               <div className="flex items-center gap-1 text-[9px] font-bold text-slate-400 whitespace-nowrap">
                                  <Clock className="w-3 h-3 shrink-0" /> {daysInLPJ} hari di LPJ
                               </div>
                             </div>
                          </TableCell>
                          <TableCell className="px-2.5 py-2.5 sm:p-2.5 md:p-2.5 lg:px-3 whitespace-nowrap">
                              <div className="flex flex-col gap-0.5">
                                  <span className={cn(
                                      "font-black text-xs whitespace-nowrap",
                                      isOverdue ? "text-destructive" : "text-primary"
                                  )}>
                                      {deadlineDate.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}
                                  </span>
                                  <span className={cn(
                                      "text-[10px] font-mono font-black tabular-nums whitespace-nowrap",
                                      isOverdue ? "text-destructive" : "text-amber-600"
                                  )}>
                                      Sisa: {countdownLabel}
                                  </span>
                                  <span className="text-[9px] font-bold text-slate-400 uppercase tracking-tighter whitespace-nowrap">
                                      {isOverdue ? "WAKTU HABIS" : "PENYERAHAN TERAKHIR"}
                                  </span>
                              </div>
                          </TableCell>
                          <TableCell className="px-2.5 py-2.5 sm:p-2.5 md:p-2.5 lg:px-3 font-black text-xs text-slate-700 uppercase min-w-[110px] max-w-[170px] leading-snug">{actor.fullName}</TableCell>
                          <TableCell className="px-2.5 py-2.5 sm:p-2.5 md:p-2.5 lg:px-3 whitespace-nowrap">
                            <div className="flex flex-col text-[10px] leading-snug">
                              <span className="font-mono text-slate-400">{actor.nik}</span>
                              <span className="font-bold text-slate-600 uppercase">{actor.bankName} - {actor.bankNumber}</span>
                            </div>
                          </TableCell>
                          <TableCell className="px-2.5 py-2.5 sm:p-2.5 md:p-2.5 lg:px-3 whitespace-nowrap">
                             {isBlacklisted ? (
                               <div className="flex items-center gap-1.5 text-destructive font-black text-[11px]">
                                 <Ban className="w-3.5 h-3.5 shrink-0" /> DIBLOKIR
                               </div>
                             ) : (
                               <div className="relative w-[108px] lg:w-[128px]">
                                 <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[10px] font-black text-slate-400">RP</span>
                                 <Input 
                                   id={`lpj-${actor.id}`}
                                   value={lpjInputs[actor.id] || ""}
                                   onChange={(e) => setLpjInputs(prev => ({ ...prev, [actor.id]: e.target.value }))}
                                   placeholder="0" 
                                   disabled={isMonitoring}
                                   className="pl-7 pr-2 h-8 rounded-xl font-black text-xs border-slate-200 focus:ring-primary shadow-inner" 
                                 />
                               </div>
                             )}
                          </TableCell>
                          <TableCell className="px-2.5 py-2.5 sm:p-2.5 md:p-2.5 lg:px-3 text-right">
                            <div className="flex flex-wrap xl:flex-nowrap justify-end items-center gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                className={cn(
                                  "rounded-xl font-black text-[10px] h-8 px-2.5 shrink-0",
                                  waNumber
                                    ? "border-emerald-500 text-emerald-700 hover:bg-emerald-50"
                                    : "border-slate-200 text-slate-400 cursor-not-allowed"
                                )}
                                disabled={!waNumber}
                                title={waNumber ? `Kirim pesan WhatsApp ke ${actor.fullName} (${actorPhone})` : "Nomor WhatsApp tidak tersedia"}
                                onClick={() => handleSendWhatsApp(actor)}
                              >
                                <MessageCircle className="w-3.5 h-3.5 mr-1 shrink-0" /> WA
                              </Button>
                              {isBlacklisted ? (
                                isAdmin ? (
                                  <>
                                    <Button size="sm" variant="outline" className="rounded-xl font-black text-[10px] border-red-200 text-red-600 hover:bg-red-50 h-8 px-2.5 shrink-0 whitespace-nowrap" onClick={() => handleUnblacklist(actor.id, actor.fullName)}>
                                        AKTIFKAN KEMBALI
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="rounded-xl font-black text-[10px] border-amber-300 text-amber-600 hover:bg-amber-50 h-8 px-2.5 shrink-0 whitespace-nowrap"
                                      title="Batalkan LPJ dan kembalikan data ke tahapan sebelumnya (Rekening Bank)"
                                      onClick={() => handleRevertToPrevStage(actor.id, actor.fullName)}
                                    >
                                      <RotateCcw className="w-3.5 h-3.5 mr-1 shrink-0" /> KEMBALI
                                    </Button>
                                  </>
                                ) : (
                                  <span className="text-[9px] font-black text-red-400 uppercase bg-red-50 px-2.5 py-1.5 rounded-lg whitespace-nowrap">HUBUNGI ADMIN</span>
                                )
                              ) : (
                                !isMonitoring && (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="rounded-xl font-black text-[10px] border-amber-300 text-amber-600 hover:bg-amber-50 h-8 px-2.5 shrink-0 whitespace-nowrap"
                                      title="Batalkan LPJ dan kembalikan data ke tahapan sebelumnya (Rekening Bank)"
                                      onClick={() => handleRevertToPrevStage(actor.id, actor.fullName)}
                                    >
                                      <RotateCcw className="w-3.5 h-3.5 mr-1 shrink-0" /> KEMBALI
                                    </Button>
                                    <Button 
                                      size="sm" 
                                      title="Simpan LPJ"
                                      className="bg-primary hover:bg-primary/90 font-black text-[10px] rounded-xl px-3 h-8 shadow-md shadow-primary/20 shrink-0 whitespace-nowrap"
                                      onClick={() => handleSaveLPJ(actor.id, actor.fullName)}
                                    >
                                      <Save className="w-3.5 h-3.5 mr-1 shrink-0" /> SIMPAN<span className="hidden 2xl:inline ml-1">LPJ</span>
                                    </Button>
                                  </>
                                )
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                    {(!actors || actors.length === 0) && (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-24">
                          <div className="flex flex-col items-center opacity-20">
                            {searchQuery.trim() ? (
                              <>
                                <Search className="w-16 h-16 mb-4" />
                                <p className="font-black uppercase tracking-widest text-xs">DATA &quot;{searchQuery.trim()}&quot; TIDAK DITEMUKAN</p>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-16 h-16 mb-4" />
                                <p className="font-black uppercase tracking-widest text-xs">SEMUA DATA LPJ TELAH DISELESAIKAN</p>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
              {actors && actors.length > pageLimit && (
                <div className="p-4 flex justify-center border-t bg-slate-50">
                  <Button 
                    variant="outline" 
                    onClick={() => setPageLimit(prev => prev + 50)} 
                    className="font-bold border-primary text-primary hover:bg-primary/10 text-xs"
                  >
                    Tampilkan Lebih Banyak Data (+50)
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
      
      {/* Legend / Info */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-amber-50 border border-amber-100 p-4 rounded-2xl flex gap-3 items-start">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
                <p className="text-xs font-black text-amber-900 uppercase tracking-tight">ATURAN TENGGAT WAKTU</p>
                <p className="text-[10px] font-medium text-amber-700 leading-relaxed mt-1">
                    Pelaku usaha wajib menyerahkan LPJ maksimal 14 hari setelah dana masuk ke rekening. Jika melewati batas, sistem akan otomatis memblokir (Blacklist) data tersebut.
                </p>
            </div>
        </div>
        <div className="bg-blue-50 border border-blue-100 p-4 rounded-2xl flex gap-3 items-start">
            <ShieldAlert className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
            <div>
                <p className="text-xs font-black text-blue-900 uppercase tracking-tight">WEWENANG PEMULIHAN</p>
                <p className="text-[10px] font-medium text-blue-700 leading-relaxed mt-1">
                    Hanya Administrator (Superadmin) yang dapat memulihkan data yang telah ter-blacklist karena keterlambatan LPJ.
                </p>
            </div>
        </div>
      </div>

      {/* PRINT SECTION */}
      <div className="hidden print:block p-4">
        <div className="text-center space-y-2 mb-8">
          <h1 className="text-2xl font-black uppercase border-b-2 border-black pb-2">REKAPAN LPJ</h1>
          <div className="flex justify-between items-center text-xs font-bold uppercase pt-2">
            <span>Koordinator: {filterCoordinator === "all" ? "SEMUA" : filterCoordinator}</span>
            <span>Tanggal: {printDate}</span>
          </div>
        </div>

        <table className="w-full border-collapse border border-black text-[10px]">
          <thead>
            <tr className="bg-slate-100">
              <th className="border border-black p-2 font-black uppercase text-center w-10">No</th>
              <th className="border border-black p-2 font-black uppercase text-center">No. Registrasi</th>
              <th className="border border-black p-2 font-black uppercase text-left">Nama Lengkap</th>
              <th className="border border-black p-2 font-black uppercase text-center">NIK</th>
              <th className="border border-black p-2 font-black uppercase text-center">No. KK</th>
              <th className="border border-black p-2 font-black uppercase text-left">Koordinator</th>
              <th className="border border-black p-2 font-black uppercase text-center w-32">Tanda Tangan</th>
            </tr>
          </thead>
          <tbody>
            {actors.map((actor, index) => (
              <tr key={actor.id}>
                <td className="border border-black p-2 text-center font-bold">{index + 1}</td>
                <td className="border border-black p-2 text-center font-mono">{actor.registrationCode || "-"}</td>
                <td className="border border-black p-2 font-black uppercase">{actor.fullName}</td>
                <td className="border border-black p-2 text-center font-mono">{actor.nik}</td>
                <td className="border border-black p-2 text-center font-mono">{actor.noKK}</td>
                <td className="border border-black p-2 uppercase text-[9px]">{actor.coordinator || "-"}</td>
                <td className="border border-black p-2 h-16 relative">
                  <span className="absolute top-1 left-1 text-[8px] text-slate-300 font-bold">{index + 1}.</span>
                </td>
              </tr>
            ))}
            {actors.length === 0 && (
              <tr>
                <td colSpan={7} className="border border-black p-10 text-center font-bold uppercase italic">Tidak ada data untuk dicetak.</td>
              </tr>
            )}
          </tbody>
        </table>

        <div className="mt-12 flex justify-end">
          <div className="text-center space-y-16">
            <p className="text-xs font-bold uppercase">Petugas Verifikasi,</p>
            <div className="border-t border-black w-48 pt-2">
              <p className="text-xs font-black uppercase">{userProfile?.fullName || user?.email?.split('@')[0] || "..........................."}</p>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={showUnblacklistDialog}
        onOpenChange={setShowUnblacklistDialog}
        icon={<RotateCcw className="w-6 h-6" />}
        title="Pulihkan dari Blacklist"
        description="Kembalikan data ini dari Blacklist ke antrean LPJ?"
        confirmText="Ya, Lanjutkan"
        confirmIcon={<RotateCcw className="w-4 h-4" />}
        variant="default"
        onConfirm={confirmUnblacklist}
      />

      <ConfirmDialog
        open={showRevertDialog}
        onOpenChange={(open) => {
          if (!isReverting) {
            setShowRevertDialog(open)
            if (!open) setRevertPending(null)
          }
        }}
        icon={<RotateCcw className="w-6 h-6 text-amber-600" />}
        title="Kembalikan ke Tahap Sebelumnya"
        description={`Batalkan proses LPJ dan kembalikan data ${revertPending?.fullName ?? ""} ke tahapan Rekening Bank?`}
        cancelText="Batal"
        confirmText="Ya, Kembalikan"
        confirmIcon={<RotateCcw className="w-4 h-4" />}
        variant="default"
        isLoading={isReverting}
        onConfirm={confirmRevertToPrevStage}
      />
    </div>
  )
}
