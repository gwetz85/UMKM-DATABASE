"use client"

import React, { useState, useMemo, useEffect, Suspense } from "react"
import { 
  useUser, 
  useDatabase, 
  useMemoFirebase, 
  useList, 
  useObject,
  updateDocumentNonBlocking 
} from "@/firebase"
import { ref, update } from "firebase/database"
import { logActivity, getDeviceType } from "@/lib/logger"
import { useToast } from "@/hooks/use-toast"
import { useSoundEffect } from "@/hooks/use-sound-effect"
import { BusinessActor } from "../lib/types"
import { normalizeCoordinator } from "@/lib/coordinator-utils"
import { invalidateAllActorCaches } from "@/lib/stats-service"
import { cn } from "@/lib/utils"

// UI Components
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription, 
  DialogFooter 
} from "@/components/ui/dialog"
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { Input } from "@/components/ui/input"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { SidebarTrigger } from "@/components/ui/sidebar"

// Icons
import {
  ExternalLink,
  ClipboardCheck,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  Search,
  ShieldCheck,
  ShieldAlert,
  Eye,
  EyeOff,
  Copy,
  Printer,
  FileSpreadsheet,
  Users,
  UserCheck,
  Check,
  RotateCcw,
  Sparkles,
  Loader2,
  MapPin,
  Building2,
  HelpCircle,
  FileText,
  ArrowLeft,
  Calendar,
  Layers,
  SlidersHorizontal,
  Filter,
  RefreshCw,
  Edit,
  ScanLine,
  History,
  QrCode,
  CheckSquare,
  SearchCheck,
  Plus,
  Trash2,
  UploadCloud,
  FileUp,
  Download,
  Camera
} from "lucide-react"

import { KtpKkScannerDialog } from "@/components/ktp-kk-scanner-dialog"

// Tipe Status Kehadiran
export type AttendanceStatus = 'hadir' | 'belum_hadir' | 'izin' | 'sakit';

// Helper Penentu Data yang TERVERIFIKASI
const isCancelDinas = (actorData: any): boolean => {
  if (!actorData) return false;
  const status = (actorData.status || "").toLowerCase();
  return (status === 'verified_dinas' && actorData.hasilVerifikasiDinas === 'Tidak Lolos') || Boolean(actorData.alasanCancelDinas);
};

const isActorVerified = (actorData: any): boolean => {
  if (!actorData) return false;
  if (isCancelDinas(actorData)) return false;
  const status = (actorData.status || "").toLowerCase();
  // Hanya data yang telah melewati verifikasi resmi (Admin / Dinas / Pencairan / Finish)
  return ['verified_actor', 'verified_dinas', 'bank_pending', 'lpj_pending', 'finish', 'dihapus_dinas'].includes(status);
};

// Indonesian Days and Months Helpers for Tanggal Pertemuan
const DAYS_INDO_NAMES = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"]
const MONTHS_INDO_NAMES = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember"
]
const MONTHS_INDO_SHORT_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des"
]

const formatDateIndoDisplay = (rawDate?: string): string => {
  if (!rawDate || !rawDate.trim()) return ""
  const trimmed = rawDate.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    try {
      const [y, m, d] = trimmed.split("-").map(Number)
      const dateObj = new Date(y, m - 1, d)
      if (!isNaN(dateObj.getTime())) {
        const day = DAYS_INDO_NAMES[dateObj.getDay()]
        const month = MONTHS_INDO_NAMES[dateObj.getMonth()]
        return `${day}, ${d} ${month} ${y}`
      }
    } catch {}
  }
  return trimmed
}

const formatDateIndoShort = (rawDate?: string): string => {
  if (!rawDate || !rawDate.trim()) return ""
  const trimmed = rawDate.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    try {
      const [y, m, d] = trimmed.split("-").map(Number)
      const dateObj = new Date(y, m - 1, d)
      if (!isNaN(dateObj.getTime())) {
        const day = DAYS_INDO_NAMES[dateObj.getDay()].slice(0, 3)
        const month = MONTHS_INDO_SHORT_NAMES[dateObj.getMonth()]
        return `${day}, ${d} ${month} ${y}`
      }
    } catch {}
  }
  return trimmed
}

export default function DaftarHadirPage() {
  return (
    <Suspense fallback={
      <div className="flex h-screen items-center justify-center bg-background">
        <Loader2 className="w-10 h-10 animate-spin text-primary" />
      </div>
    }>
      <DaftarHadirContent />
    </Suspense>
  )
}

function DaftarHadirContent() {
  const { user, isUserLoading, userProfile } = useUser()
  const database = useDatabase()
  const { toast } = useToast()
  const { playSound } = useSoundEffect()

  // State Mode Tampilan: Khusus Petugas Absensi selalu 'scanner', Admin bisa beralih
  const [viewMode, setViewMode] = useState<'scanner' | 'table'>('table')

  // ─── STATE IMPORT EXCEL JADWAL & POSISI MEJA ───
  // ─── MEJA ABSENSI MANAGEMENT (FIREBASE & DYNAMIC DESKS) ───
  const desksRef = useMemoFirebase(() => {
    if (!database) return null
    return ref(database, 'settings/attendance_desks')
  }, [database])
  const { data: rawSavedDesks } = useObject(desksRef)

  const savedDesksList: string[] = useMemo(() => {
    if (!rawSavedDesks) return []
    if (Array.isArray(rawSavedDesks)) {
      return rawSavedDesks.filter(d => typeof d === 'string' && d.trim().length > 0)
    }
    if (typeof rawSavedDesks === 'object') {
      return Object.values(rawSavedDesks).filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
    }
    return []
  }, [rawSavedDesks])

  const [showAddDeskModal, setShowAddDeskModal] = useState(false)
  const [newDeskInput, setNewDeskInput] = useState("")
  const [applyDeskTarget, setApplyDeskTarget] = useState<'list_only' | 'filtered_actors'>('list_only')
  const [showClearDeskDialog, setShowClearDeskDialog] = useState(false)
  const [deskModalActor, setDeskModalActor] = useState<BusinessActor | null>(null)
  const [selectedSingleDesk, setSelectedSingleDesk] = useState("")

  // ─── SESI KEHADIRAN MANAGEMENT (FIREBASE & DYNAMIC SESSIONS) ───
  const sessionsRef = useMemoFirebase(() => {
    if (!database) return null
    return ref(database, 'settings/attendance_sessions')
  }, [database])
  const { data: rawSavedSessions } = useObject(sessionsRef)

  const savedSessionsList: string[] = useMemo(() => {
    if (!rawSavedSessions) return []
    if (Array.isArray(rawSavedSessions)) {
      return rawSavedSessions.filter(s => typeof s === 'string' && s.trim().length > 0)
    }
    if (typeof rawSavedSessions === 'object') {
      return Object.values(rawSavedSessions).filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    }
    return []
  }, [rawSavedSessions])

  const [showAddSessionModal, setShowAddSessionModal] = useState(false)
  const [newSessionInput, setNewSessionInput] = useState("")
  const [applySessionTarget, setApplySessionTarget] = useState<'list_only' | 'filtered_actors'>('list_only')
  const [showClearScheduleDialog, setShowClearScheduleDialog] = useState(false)
  const [sessionModalActor, setSessionModalActor] = useState<BusinessActor | null>(null)
  const [selectedSingleSession, setSelectedSingleSession] = useState("")

  // ─── TANGGAL PERTEMUAN MANAGEMENT (FIREBASE & DYNAMIC DATES) ───
  const datesRef = useMemoFirebase(() => {
    if (!database) return null
    return ref(database, 'settings/attendance_dates')
  }, [database])
  const { data: rawSavedDates } = useObject(datesRef)

  const savedDatesList: string[] = useMemo(() => {
    if (!rawSavedDates) return []
    if (Array.isArray(rawSavedDates)) {
      return rawSavedDates.filter(d => typeof d === 'string' && d.trim().length > 0)
    }
    if (typeof rawSavedDates === 'object') {
      return Object.values(rawSavedDates).filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
    }
    return []
  }, [rawSavedDates])

  const [showAddDateModal, setShowAddDateModal] = useState(false)
  const [newDateInput, setNewDateInput] = useState("")
  const [applyDateTarget, setApplyDateTarget] = useState<'list_only' | 'filtered_actors'>('list_only')
  const [showClearDateDialog, setShowClearDateDialog] = useState(false)
  const [selectedDateFilter, setSelectedDateFilter] = useState("semua")

  const [showImportExcelModal, setShowImportExcelModal] = useState(false)
  const [importExcelFile, setImportExcelFile] = useState<File | null>(null)
  const [isProcessingImport, setIsProcessingImport] = useState(false)
  const [importSummary, setImportSummary] = useState<{
    totalRows: number
    matchedCount: number
    unmatchedCount: number
    parsedData: Array<{
      rowNum: number
      rawNik: string
      schedule: string
      desk: string
      date?: string
      actor: BusinessActor | null
      status: 'matched' | 'unmatched'
    }>
  } | null>(null)
  const [importDeskMode, setImportDeskMode] = useState<'excel_or_kecamatan' | 'auto_kecamatan' | 'fixed' | 'keep'>('excel_or_kecamatan')
  const [importSelectedFixedDesk, setImportSelectedFixedDesk] = useState('Meja 1 (Kec. Tanjungpinang Barat)')
  const fileInputRef = React.useRef<HTMLInputElement | null>(null)

  // Scanner NIK States (Mode Khusus Petugas Absensi)
  const [scannerNikInput, setScannerNikInput] = useState("")
  const [scannerResult, setScannerResult] = useState<BusinessActor | null>(null)
  const [scannerStatus, setScannerStatus] = useState<'idle' | 'found' | 'not_found'>('idle')
  const [suggestedActors, setSuggestedActors] = useState<{ actor: BusinessActor; diffCount: number; reason: string }[]>([])
  const [isKtpScannerOpen, setIsKtpScannerOpen] = useState(false)
  const inputScannerRef = React.useRef<HTMLInputElement | null>(null)

  // 1. Role-Based Access Control (RBAC)
  const adminRef = useMemoFirebase(() => {
    if (!user || !database) return null
    return ref(database, `roles_admin/${user.uid}`)
  }, [user, database])
  const { data: adminRole, isLoading: isAdminLoading } = useObject(adminRef)

  const roleStr = String(userProfile?.role || '').toLowerCase().trim()
  const isAdmin = !!adminRole || 
    (user?.email?.toLowerCase() === 'agus@umkm.id') || 
    roleStr === 'admin' || 
    roleStr === 'administrator' || 
    roleStr === 'superadmin'

  const isPetugasAbsensi = 
    roleStr === 'petugas_absensi' || 
    roleStr === 'petugas absensi' || 
    roleStr === 'absensi'

  // Akses diizinkan HANYA untuk Admin dan Petugas Absensi
  const isAuthorized = isAdmin || isPetugasAbsensi

  // Otomatis aktifkan Mode Scanner jika role adalah Petugas Absensi (tanpa akses admin)
  React.useEffect(() => {
    if (isPetugasAbsensi && !isAdmin) {
      setViewMode('scanner')
    }
  }, [isPetugasAbsensi, isAdmin])

  // 2. Fetch Real-time Business Actors Data
  const actorsQuery = useMemoFirebase(() => {
    if (!database || !user) return null
    return ref(database, 'businessActors')
  }, [database, user])

  const { data: rawActors, isLoading: isActorsLoading } = useList<BusinessActor>(actorsQuery)

  // Pre-load data terverifikasi cepat dari settings/actors_search (< 100ms)
  const [fastIndexActors, setFastIndexActors] = useState<BusinessActor[]>([])
  const [isFastLoading, setIsFastLoading] = useState<boolean>(true)

  useEffect(() => {
    try {
      const cached = localStorage.getItem('simpu_daftar_hadir_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setFastIndexActors(parsed);
          setIsFastLoading(false);
        }
      }
    } catch {}

    if (!database) return;
    import("firebase/database").then(({ ref, get }) => {
      get(ref(database, 'settings/actors_search')).then(snap => {
        if (snap.exists()) {
          const val = snap.val() || {};
          const list: BusinessActor[] = Object.entries(val).map(([id, item]: [string, any]) => ({
            ...item,
            id,
          })).filter(a => isActorVerified(a));
          if (list.length > 0) {
            setFastIndexActors(list);
            try {
              localStorage.setItem('simpu_daftar_hadir_cache', JSON.stringify(list));
            } catch {}
          }
        }
      }).catch(console.error).finally(() => setIsFastLoading(false));
    });
  }, [database]);

  // 3. States Filter, Search, Tab, Pagination, Sensitive Data
  const [activeTab, setActiveTab] = useState<'semua' | 'hadir' | 'belum_hadir' | 'izin' | 'sakit'>('semua')
  const [searchQuery, setSearchQuery] = useState("")
  const [pageLimit, setPageLimit] = useState(50)

  // Filter Meja, Sesi & Kecamatan
  const [selectedDeskFilter, setSelectedDeskFilter] = useState("semua")
  const [selectedScheduleFilter, setSelectedScheduleFilter] = useState("semua")
  const [selectedKecamatanFilter, setSelectedKecamatanFilter] = useState("semua")
  const [selectedCoordinatorFilter, setSelectedCoordinatorFilter] = useState("semua")

  // State Pembagian Per Koordinator
  const [selectedBatchCoord, setSelectedBatchCoord] = useState("")
  const [batchCoordDesk, setBatchCoordDesk] = useState("Meja 1")
  const [batchCoordSchedule, setBatchCoordSchedule] = useState("")
  const [batchCoordDate, setBatchCoordDate] = useState("")

  // NIK Sensitive Data Protection State
  const [showAllNik, setShowAllNik] = useState(false)
  const [unmaskedNiks, setUnmaskedNiks] = useState<Record<string, boolean>>({})

  // Modal Dialogs State (Presensi Individual)
  const [notesModalActor, setNotesModalActor] = useState<BusinessActor | null>(null)
  const [customStatus, setCustomStatus] = useState<AttendanceStatus>('hadir')
  const [customNotes, setCustomNotes] = useState("")
  const [customDesk, setCustomDesk] = useState("")
  const [customSchedule, setCustomSchedule] = useState("")
  const [customDate, setCustomDate] = useState("")
  const [customCoordinator, setCustomCoordinator] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Modal Dialog Atur Jadwal & Meja (Batch / Massal)
  const [showScheduleModal, setShowScheduleModal] = useState(false)
  const [batchTab, setBatchTab] = useState("auto_kecamatan")
  const [batchSessionName, setBatchSessionName] = useState("")
  const [batchDate, setBatchDate] = useState("")
  const [evenSplitCount, setEvenSplitCount] = useState<number>(3)
  const [evenSplitDate, setEvenSplitDate] = useState("")
  const [customBatchDesk, setCustomBatchDesk] = useState("Meja 1 (Kec. Tanjungpinang Barat)")
  const [customBatchSchedule, setCustomBatchSchedule] = useState("")
  const [customBatchDate, setCustomBatchDate] = useState("")

  // Batch action confirm dialogs
  const [showMarkAllDialog, setShowMarkAllDialog] = useState(false)
  const [showResetDialog, setShowResetDialog] = useState(false)
  const [showResetScheduleDialog, setShowResetScheduleDialog] = useState(false)

  // Sensor NIK Masking Function
  const formatMaskedNik = (nik: string, actorId: string): string => {
    if (!nik) return "-"
    const cleanNik = nik.trim()
    const isUnmasked = showAllNik || !!unmaskedNiks[actorId]
    if (isUnmasked || cleanNik.length < 10) return cleanNik
    return `${cleanNik.slice(0, 6)}******${cleanNik.slice(-4)}`
  }

  const toggleSingleNik = (actorId: string) => {
    setUnmaskedNiks(prev => ({
      ...prev,
      [actorId]: !prev[actorId]
    }))
  }

  const handleCopyNik = (nik: string) => {
    if (!nik) return
    navigator.clipboard.writeText(nik.trim())
    toast({
      title: "NIK Disalin",
      description: "Nomor Induk Kependudukan berhasil disalin ke clipboard."
    })
  }

  // Helper Format Kategori Usaha agar Rapi & Tidak Tumpuk
  const formatCategoryBadge = (cat?: string): string => {
    if (!cat) return "-"
    const upper = cat.trim().toUpperCase()
    if (upper.startsWith("BUKAN KULINER") || upper.startsWith("NON KULINER")) return "BUKAN KULINER"
    if (upper.startsWith("KULINER") || upper.includes("MAKANAN") || upper.includes("MINUMAN")) return "KULINER"
    if (upper.includes("WARUNG") || upper.includes("JAHIT") || upper.includes("SALON") || upper.includes("LAUNDRY") || upper.includes("BENGKEL")) return "BUKAN KULINER"
    return cat.trim().toUpperCase()
  }

  // Helper Format Waktu Indonesia
  const formatTimeIndo = (isoString?: string) => {
    if (!isoString) return "-"
    try {
      const date = new Date(isoString)
      return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + " WIB"
    } catch {
      return "-"
    }
  }

  const formatDateTimeIndo = (isoString?: string) => {
    if (!isoString) return "-"
    try {
      const date = new Date(isoString)
      return date.toLocaleDateString('id-ID', { 
        day: 'numeric', 
        month: 'short', 
        year: 'numeric',
        hour: '2-digit', 
        minute: '2-digit' 
      }) + " WIB"
    } catch {
      return "-"
    }
  }

  // 4. Update Attendance Real-Time Function
  const handleUpdateAttendance = async (
    actor: BusinessActor, 
    newStatus: AttendanceStatus, 
    notes: string = "",
    desk?: string,
    schedule?: string,
    coordinator?: string,
    date?: string
  ) => {
    if (!database || !user) return
    setIsSubmitting(true)

    const officerName = userProfile?.fullName || user?.email || (isAdmin ? "Administrator" : "Petugas Absensi")
    const nowIso = new Date().toISOString()

    const updatePayload: any = {
      attendanceStatus: newStatus,
      attendanceUpdatedAt: nowIso,
      attendanceUpdatedBy: officerName,
    }

    if (notes.trim()) {
      updatePayload.attendanceNotes = notes.trim()
    } else if (newStatus === 'belum_hadir') {
      updatePayload.attendanceNotes = null
    }

    if (desk !== undefined) {
      updatePayload.attendanceDesk = desk.trim() || null
      updatePayload.attendanceNoAbsen = desk.trim() || null
    }
    if (schedule !== undefined) {
      updatePayload.attendanceSchedule = schedule.trim() || null
    }
    if (date !== undefined) {
      updatePayload.attendanceDate = date.trim() || null
    }
    if (coordinator !== undefined && coordinator.trim() && isAdmin) {
      updatePayload.coordinator = coordinator.trim()
    }

    try {
      const actorRef = ref(database, `businessActors/${actor.id}`)
      await update(actorRef, updatePayload)

      const attendanceLogRef = ref(database, `daftar_hadir/${actor.id}`)
      await update(attendanceLogRef, {
        actorId: actor.id,
        fullName: actor.fullName,
        nik: actor.nik,
        businessName: actor.businessName || "",
        status: newStatus,
        notes: notes.trim() || null,
        desk: desk?.trim() || null,
        schedule: schedule?.trim() || null,
        attendanceDate: date !== undefined ? (date.trim() || null) : ((actor as any).attendanceDate || null),
        updatedAt: nowIso,
        updatedBy: officerName,
      })

      if (fastIndexActors.some(a => a.id === actor.id)) {
        update(ref(database, `settings/actors_search/${actor.id}`), {
          attendanceStatus: newStatus,
          attendanceUpdatedAt: nowIso,
          attendanceUpdatedBy: officerName,
          ...(date !== undefined ? { attendanceDate: date.trim() || "" } : {}),
        }).catch(() => {})
      }
      invalidateAllActorCaches()

      // Jika ada tanggal baru yang diatur, simpan juga ke settings/attendance_dates
      if (date && date.trim() && !savedDatesList.includes(date.trim())) {
        await update(ref(database, 'settings'), {
          attendance_dates: [...savedDatesList, date.trim()]
        })
      }

      logActivity({
        query: `ABSENSI: ${actor.fullName} -> ${newStatus.toUpperCase()}${desk ? ` (Meja: ${desk})` : ''}`,
        results: `Presensi berhasil diubah`,
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'MODUL DAFTAR HADIR',
        userId: officerName
      })

      toast({
        title: newStatus === 'hadir' ? "Berhasil Hadir!" : "Presensi Diperbarui",
        description: `${actor.fullName} ditandai sebagai: ${
          newStatus === 'hadir' ? 'HADIR' : 
          newStatus === 'izin' ? 'IZIN' : 
          newStatus === 'sakit' ? 'SAKIT' : 'BELUM HADIR'
        }${desk ? ` • ${desk}` : ''}.`
      })
    } catch (error) {
      console.error("Gagal update presensi:", error)
      toast({
        variant: "destructive",
        title: "Gagal Update",
        description: "Terjadi kesalahan saat menyimpan presensi."
      })
    } finally {
      setIsSubmitting(false)
      setNotesModalActor(null)
    }
  }

  // ─── HELPER: PENENTUAN POSISI MEJA BERDASARKAN KECAMATAN ───
  const getDeskByKecamatan = (kecamatan?: string) => {
    const kec = (kecamatan || "").toLowerCase()
    if (kec.includes("barat")) return "Meja 1 (Kec. Tanjungpinang Barat)"
    if (kec.includes("timur")) return "Meja 2 (Kec. Tanjungpinang Timur)"
    if (kec.includes("bestari")) return "Meja 3 (Kec. Bukit Bestari)"
    if (kec.includes("kota")) return "Meja 4 (Kec. Tanjungpinang Kota)"
    return "Meja 1 (Kec. Tanjungpinang Barat)"
  }

  // ─── FUNGSI BACA DAN PROSES FILE EXCEL ───
  const handleProcessImportExcelFile = async (file: File) => {
    setIsProcessingImport(true)
    setImportExcelFile(file)
    try {
      const XLSX = await import("xlsx")
      const buffer = await file.arrayBuffer()
      const wb = XLSX.read(buffer, { type: "array" })
      if (!wb.SheetNames || wb.SheetNames.length === 0) {
        throw new Error("File Excel tidak memiliki sheet yang valid.")
      }
      const ws = wb.Sheets[wb.SheetNames[0]]
      const rows2d: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: false })

      if (!rows2d || rows2d.length === 0) {
        throw new Error("Sheet Excel kosong.")
      }

      // Deteksi Header jika ada
      let headerRowIdx = -1
      let colNik = -1
      let colSchedule: number | null = null
      let colDesk: number | null = null
      let colDate: number | null = null
      let colName: number | null = null

      // Scan 6 baris pertama untuk mencari baris header
      for (let r = 0; r < Math.min(rows2d.length, 6); r++) {
        const row = rows2d[r] || []
        const rowText = row.map((c: any) => String(c || '').toLowerCase().trim())
        const nikIdx = rowText.findIndex((c: string) => c === 'nik' || c.includes('no. nik') || c.includes('nomor nik') || c.includes('no nik'))
        if (nikIdx !== -1) {
          headerRowIdx = r
          colNik = nikIdx
          // Cari kolom No Absen / Meja / Loket
          const deskIdx = rowText.findIndex((c: string) => 
            c === 'no absen' || c === 'no. absen' || c === 'nomor absen' || 
            c.includes('absen') || c === 'no' || c === 'no.' || c === 'nomor' || 
            c.includes('meja') || c.includes('loket') || c.includes('posisi')
          )
          if (deskIdx !== -1) colDesk = deskIdx
          // Cari kolom Nama Pelaku Usaha / Peserta
          const nameIdx = rowText.findIndex((c: string) => c.includes('nama') || c.includes('peserta') || c.includes('pelaku'))
          if (nameIdx !== -1) colName = nameIdx
          // Cari kolom Jadwal / Sesi
          const schIdx = rowText.findIndex((c: string) => c.includes('jadwal') || c.includes('sesi') || c.includes('waktu') || c.includes('jam'))
          if (schIdx !== -1) colSchedule = schIdx
          // Cari kolom Tanggal Pertemuan
          const dateIdx = rowText.findIndex((c: string) => c.includes('tanggal') || c.includes('tgl') || c.includes('date') || c.includes('pertemuan'))
          if (dateIdx !== -1) colDate = dateIdx
          break
        }
      }

      // Jika header tidak memiliki NIK eksplisit, scan 4 baris pertama mencari kolom 16 digit NIK
      if (colNik === -1) {
        for (let r = 0; r < Math.min(rows2d.length, 4); r++) {
          const row = rows2d[r] || []
          const foundNik = row.findIndex((c: any) => {
            const clean = String(c || '').replace(/\D/g, '')
            return clean.length >= 15 && clean.length <= 17
          })
          if (foundNik !== -1) {
            colNik = foundNik
            headerRowIdx = r > 0 ? r - 1 : -1
            break
          }
        }
        if (colNik === -1) colNik = 0 // Default Kolom A (0)
      }

      // Deteksi Kolom No. Absen & Nama khusus Sheet Pembanding (Gambar 2):
      // Kolom A = NIK (0), Kolom B = No Absen (1, mulai B2), Kolom C = Nama (2)
      const dataStartRow = headerRowIdx !== -1 ? headerRowIdx + 1 : 0
      if (colDesk === null) {
        if (colNik === 0 && rows2d.length > dataStartRow) {
          const sampleVal = String(rows2d[dataStartRow]?.[1] || "").trim()
          if (/^\d+$/.test(sampleVal) || sampleVal === "") {
            colDesk = 1 // Kolom B
          }
        }
        // Jika masih null, cek kolom yang berisi kata 'absen' atau 'meja'
        if (colDesk === null) {
          for (let r = dataStartRow; r < Math.min(rows2d.length, dataStartRow + 10); r++) {
            const row = rows2d[r] || []
            if (String(row[1] || "").toLowerCase().includes('absen')) { colDesk = 1; break }
            if (String(row[6] || "").toLowerCase().includes('meja')) { colDesk = 6; break }
            if (String(row[3] || "").toLowerCase().includes('meja')) { colDesk = 3; break }
            if (String(row[5] || "").toLowerCase().includes('meja')) { colDesk = 5; break }
          }
        }
      }

      if (colName === null) {
        if (colNik === 0 && colDesk === 1) {
          colName = 2 // Kolom C = Nama
        }
      }

      const startRow = dataStartRow
      const parsed: Array<{
        rowNum: number
        rawNik: string
        schedule: string
        desk: string
        date?: string
        actor: BusinessActor | null
        status: 'matched' | 'unmatched'
      }> = []

      let matched = 0
      let unmatched = 0

      // Lookup Map untuk O(1) matching NIK & Nama
      const actorMapByNik = new Map<string, BusinessActor>()
      const actorMapByName = new Map<string, BusinessActor>()
      verifiedActorsList.forEach(a => {
        const cleanA = (a.nik || "").trim().replace(/\D/g, '')
        if (cleanA) actorMapByNik.set(cleanA, a)
        const cleanName = (a.fullName || "").trim().toLowerCase().replace(/\s+/g, ' ')
        if (cleanName) actorMapByName.set(cleanName, a)
      })

      for (let r = startRow; r < rows2d.length; r++) {
        const row = rows2d[r] || []
        const rawNik = String(row[colNik] || "").trim()
        const cleanNik = rawNik.replace(/\D/g, '')
        const rawName = colName !== null ? String(row[colName] || "").trim() : ""
        const cleanName = rawName.toLowerCase().replace(/\s+/g, ' ')

        // Lewati jika baris kosong
        if (!cleanNik && !cleanName) continue
        if (cleanNik && cleanNik.length < 8 && !cleanName) continue

        const rawSchedule = colSchedule !== null ? String(row[colSchedule] || "").trim() : ""
        const rawDeskVal = colDesk !== null ? String(row[colDesk] || "").trim() : ""
        const rawDateVal = colDate !== null ? String(row[colDate] || "").trim() : ""

        // Matching dengan database: 1. NIK, 2. Nama, 3. Partial/Fuzzy
        let matchedActor = cleanNik && cleanNik.length >= 10 ? actorMapByNik.get(cleanNik) : null
        if (!matchedActor && cleanName) {
          matchedActor = actorMapByName.get(cleanName) || null
        }
        if (!matchedActor) {
          matchedActor = verifiedActorsList.find(a => {
            const c = (a.nik || "").replace(/\D/g, '')
            if (cleanNik && cleanNik.length >= 12 && c.includes(cleanNik)) return true
            if (cleanName && cleanName.length >= 4) {
              const aName = (a.fullName || "").trim().toLowerCase().replace(/\s+/g, ' ')
              return aName === cleanName || aName.includes(cleanName) || cleanName.includes(aName)
            }
            return false
          }) || null
        }

        // Tentukan Posisi No. Absen
        let finalDesk = rawDeskVal
        if (matchedActor) {
          if (importDeskMode === 'auto_kecamatan') {
            finalDesk = getDeskByKecamatan(matchedActor.kecamatan)
          } else if (importDeskMode === 'fixed') {
            finalDesk = importSelectedFixedDesk
          } else if (importDeskMode === 'keep') {
            finalDesk = (matchedActor as any).attendanceNoAbsen || (matchedActor as any).attendanceDesk || ""
          } else {
            // excel_or_kecamatan: jika excel berisi No. Absen, selalu prioritaskan dari Excel
            if (!finalDesk) {
              finalDesk = (matchedActor as any).attendanceNoAbsen || (matchedActor as any).attendanceDesk || ""
            }
          }
        }

        if (matchedActor) {
          matched++
          parsed.push({
            rowNum: r + 1,
            rawNik: rawNik || matchedActor.nik,
            schedule: rawSchedule || ((matchedActor as any).attendanceSchedule || ""),
            desk: finalDesk,
            date: rawDateVal || ((matchedActor as any).attendanceDate || ""),
            actor: matchedActor,
            status: 'matched'
          })
        } else {
          unmatched++
          parsed.push({
            rowNum: r + 1,
            rawNik: rawNik || "-",
            schedule: rawSchedule,
            desk: finalDesk,
            date: rawDateVal,
            actor: null,
            status: 'unmatched'
          })
        }
      }

      setImportSummary({
        totalRows: parsed.length,
        matchedCount: matched,
        unmatchedCount: unmatched,
        parsedData: parsed
      })

      toast({
        title: "File Excel Berhasil Dibaca",
        description: `Ditemukan ${parsed.length} baris data (${matched} cocok dengan Daftar Hadir, ${unmatched} tidak ditemukan).`
      })
    } catch (err: any) {
      console.error("Gagal membaca Excel:", err)
      toast({
        variant: "destructive",
        title: "Gagal Membaca File Excel",
        description: err.message || "Pastikan format file Excel valid (.xlsx atau .xls)."
      })
      setImportSummary(null)
    } finally {
      setIsProcessingImport(false)
    }
  }

  // ─── RE-EVALUATE NO ABSEN KETIKA MODE DIUBAH PADA PREVIEW ───
  const handleUpdateImportDeskMode = (newMode: 'excel_or_kecamatan' | 'auto_kecamatan' | 'fixed' | 'keep', newFixedDesk?: string) => {
    setImportDeskMode(newMode)
    const fixedDesk = newFixedDesk || importSelectedFixedDesk
    if (newFixedDesk) setImportSelectedFixedDesk(newFixedDesk)

    if (importSummary) {
      const updatedParsed = importSummary.parsedData.map(item => {
        if (!item.actor) return item
        let finalDesk = item.desk
        if (newMode === 'auto_kecamatan') {
          finalDesk = getDeskByKecamatan(item.actor.kecamatan)
        } else if (newMode === 'fixed') {
          finalDesk = fixedDesk
        } else if (newMode === 'keep') {
          finalDesk = (item.actor as any).attendanceNoAbsen || (item.actor as any).attendanceDesk || ""
        }
        return {
          ...item,
          desk: finalDesk
        }
      })

      setImportSummary({
        ...importSummary,
        parsedData: updatedParsed
      })
    }
  }

  // ─── FUNGSI SINKRONISASI HASIL IMPORT KE REALTIME DATABASE ───
  const handleApplyImportExcel = async () => {
    if (!database || !user || !importSummary) return
    const matched = importSummary.parsedData.filter(p => p.status === 'matched' && p.actor)
    if (matched.length === 0) {
      toast({ variant: "destructive", title: "Tidak Ada Data Cocok", description: "Tidak ada data NIK yang cocok untuk disinkronkan." })
      return
    }

    setIsSubmitting(true)
    const officerName = userProfile?.fullName || user?.email || (isAdmin ? "Administrator" : "Petugas Absensi")
    const nowIso = new Date().toISOString()

    try {
      const updates: Record<string, any> = {}

      matched.forEach(item => {
        const actor = item.actor!
        if (item.schedule && item.schedule.trim()) {
          updates[`businessActors/${actor.id}/attendanceSchedule`] = item.schedule.trim()
        }
        if (item.desk && item.desk.trim()) {
          updates[`businessActors/${actor.id}/attendanceDesk`] = item.desk.trim()
          updates[`businessActors/${actor.id}/attendanceNoAbsen`] = item.desk.trim()
        }
        if (item.date && item.date.trim()) {
          updates[`businessActors/${actor.id}/attendanceDate`] = item.date.trim()
        }
      })

      if (Object.keys(updates).length > 0) {
        const entries = Object.entries(updates)
        const chunkSize = 400
        for (let i = 0; i < entries.length; i += chunkSize) {
          const chunk = Object.fromEntries(entries.slice(i, i + chunkSize))
          await update(ref(database), chunk)
        }
      }

      logActivity({
        query: `IMPORT EXCEL JADWAL & NO ABSEN: Sinkronisasi ${matched.length} peserta`,
        results: `Total baris: ${importSummary.totalRows}, Cocok: ${matched.length}`,
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'IMPORT EXCEL DAFTAR HADIR',
        userId: officerName
      })

      playSound('success', 0.5)

      toast({
        title: "✓ Berhasil Sinkronisasi!",
        description: `Berhasil memperbarui Jadwal & Nomor Absen untuk ${matched.length} peserta ke Daftar Hadir.`
      })

      setShowImportExcelModal(false)
      setImportExcelFile(null)
      setImportSummary(null)
    } catch (err: any) {
      console.error("Gagal sinkronisasi data:", err)
      toast({
        variant: "destructive",
        title: "Gagal Menyimpan Data",
        description: err.message || "Terjadi kesalahan saat menyimpan data ke database."
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  // ─── FUNGSI UNDUH FORMAT TEMPLATE EXCEL ───
  const handleDownloadImportTemplate = async () => {
    try {
      const ExcelJS = (await import("exceljs")).default
      const workbook = new ExcelJS.Workbook()
      const worksheet = workbook.addWorksheet("Template Jadwal & No Absen")

      worksheet.columns = [
        { header: "NO", key: "no", width: 8 },
        { header: "NAMA LENGKAP", key: "fullName", width: 30 },
        { header: "NIK", key: "nik", width: 24 }, // Kolom C
        { header: "KECAMATAN", key: "kecamatan", width: 25 },
        { header: "TANGGAL PERTEMUAN", key: "date", width: 25 },
        { header: "JADWAL SESI", key: "schedule", width: 32 },
        { header: "KOORDINATOR", key: "coordinator", width: 25 },
        { header: "NO ABSEN", key: "desk", width: 20 }
      ]

      const headerRow = worksheet.getRow(1)
      headerRow.height = 28
      headerRow.eachCell((cell) => {
        cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFFFFFFF" } }
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0284C7" } }
        cell.alignment = { vertical: "middle", horizontal: "center" }
      })

      verifiedActorsList.forEach((actor, index) => {
        worksheet.addRow({
          no: index + 1,
          fullName: actor.fullName,
          nik: actor.nik,
          kecamatan: actor.kecamatan || "-",
          date: (actor as any).attendanceDate || "",
          schedule: (actor as any).attendanceSchedule || "",
          coordinator: normalizeCoordinator(actor.coordinator) || "-",
          desk: (actor as any).attendanceNoAbsen || (actor as any).attendanceDesk || ""
        })
      })

      worksheet.getColumn(3).numFmt = '@'

      const buffer = await workbook.xlsx.writeBuffer()
      const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `TEMPLATE_JADWAL_DAN_NO_ABSEN_DAFTAR_HADIR.xlsx`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)

      toast({
        title: "Template Terunduh",
        description: "Buka file template, ubah kolom Jadwal & No Absen, lalu upload kembali melalui tombol Import Excel."
      })
    } catch (err) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal", description: "Tidak dapat mengunduh template Excel." })
    }
  }

  // ─── FUNGSI TAMBAH DAN KELOLA NO ABSEN ───
  const handleAddDesk = async () => {
    const deskName = newDeskInput.trim()
    if (!deskName) {
      toast({ variant: "destructive", title: "Nomor Absen Kosong", description: "Silakan masukkan nomor absen atau pilih dari pilihan." })
      return
    }
    if (!database || !user) return

    setIsSubmitting(true)
    try {
      // 1. Simpan ke settings/attendance_desks
      const currentList = Array.from(new Set([...savedDesksList, deskName]))
      await update(ref(database, 'settings'), {
        attendance_desks: currentList
      })

      // 2. Jika dipilih untuk diterapkan ke data yang tampil
      if (applyDeskTarget === 'filtered_actors' && filteredActors.length > 0) {
        const updates: Record<string, any> = {}
        filteredActors.forEach(actor => {
          updates[`businessActors/${actor.id}/attendanceDesk`] = deskName
          updates[`businessActors/${actor.id}/attendanceNoAbsen`] = deskName
        })

        const entries = Object.entries(updates)
        const chunkSize = 400
        for (let i = 0; i < entries.length; i += chunkSize) {
          const chunk = Object.fromEntries(entries.slice(i, i + chunkSize))
          await update(ref(database), chunk)
        }

        toast({
          title: "Nomor Absen Berhasil Diterapkan!",
          description: `Nomor Absen "${deskName}" diterapkan ke ${filteredActors.length} pelaku usaha.`
        })
      } else {
        toast({
          title: "Nomor Absen Ditambahkan",
          description: `Nomor Absen "${deskName}" berhasil ditambahkan ke daftar pilihan.`
        })
      }

      playSound('success', 0.4)
      setNewDeskInput("")
      setShowAddDeskModal(false)
    } catch (err: any) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal Menambahkan Nomor Absen", description: err.message || "Terjadi kesalahan." })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDeleteSavedDesk = async (deskToDelete: string) => {
    if (!database || !user) return
    setIsSubmitting(true)
    try {
      const updated = savedDesksList.filter(d => d !== deskToDelete)
      await update(ref(database, 'settings'), {
        attendance_desks: updated
      })
      toast({ title: "Nomor Absen Dihapus", description: `Nomor Absen "${deskToDelete}" dihapus dari daftar.` })
    } catch (err: any) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal", description: err.message })
    } finally {
      setIsSubmitting(false)
    }
  }

  // ─── FUNGSI KOSONGKAN SELURUH NO ABSEN ───
  const executeClearAllDesks = async () => {
    if (!database || !user) return
    setIsSubmitting(true)
    setShowClearDeskDialog(false)

    try {
      const updates: Record<string, any> = {}
      verifiedActorsList.forEach(actor => {
        if ((actor as any).attendanceDesk || (actor as any).attendanceNoAbsen) {
          updates[`businessActors/${actor.id}/attendanceDesk`] = null
          updates[`businessActors/${actor.id}/attendanceNoAbsen`] = null
        }
      })

      // Kosongkan juga daftar meja tersimpan di settings
      await update(ref(database, 'settings'), {
        attendance_desks: null
      })

      if (Object.keys(updates).length > 0) {
        const entries = Object.entries(updates)
        const chunkSize = 400
        for (let i = 0; i < entries.length; i += chunkSize) {
          const chunk = Object.fromEntries(entries.slice(i, i + chunkSize))
          await update(ref(database), chunk)
        }
      }

      logActivity({
        query: `KOSONGKAN NO ABSEN: Seluruh nomor absen dibersihkan untuk ${verifiedActorsList.length} peserta`,
        results: "Berhasil",
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'MODUL DAFTAR HADIR',
        userId: userProfile?.fullName || user?.email || "Admin"
      })

      playSound('success', 0.5)

      toast({
        title: "Seluruh Nomor Absen Dikosongkan!",
        description: "Seluruh penetapan nomor absen peserta dan daftar pilihan telah dikosongkan."
      })
      setSelectedDeskFilter('semua')
    } catch (err: any) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal", description: err.message || "Gagal mengosongkan nomor absen." })
    } finally {
      setIsSubmitting(false)
    }
  }

  // ─── FUNGSI SIMPAN NO ABSEN UNTUK 1 PESERTA TERTENTU ───
  const handleSaveSingleActorDesk = async () => {
    if (!database || !user || !deskModalActor) return
    setIsSubmitting(true)
    try {
      const val = selectedSingleDesk.trim() || null
      await update(ref(database, `businessActors/${deskModalActor.id}`), {
        attendanceDesk: val,
        attendanceNoAbsen: val
      })
      
      if (val && !savedDesksList.includes(val)) {
        await update(ref(database, 'settings'), {
          attendance_desks: [...savedDesksList, val]
        })
      }

      toast({
        title: val ? "Nomor Absen Diatur" : "Nomor Absen Dikosongkan",
        description: `${deskModalActor.fullName}: ${val || 'Tanpa Nomor Absen'}`
      })
      playSound('success', 0.4)
      setDeskModalActor(null)
    } catch (err: any) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal", description: err.message })
    } finally {
      setIsSubmitting(false)
    }
  }

  // ─── FUNGSI TAMBAH DAN KELOLA SESI ───
  const handleAddSession = async () => {
    const sessionName = newSessionInput.trim()
    if (!sessionName) {
      toast({ variant: "destructive", title: "Nama Sesi Kosong", description: "Silakan masukkan nama sesi atau pilih dari tombol pintas." })
      return
    }
    if (!database || !user) return

    setIsSubmitting(true)
    try {
      // 1. Simpan ke settings/attendance_sessions
      const currentList = Array.from(new Set([...savedSessionsList, sessionName]))
      await update(ref(database, 'settings'), {
        attendance_sessions: currentList
      })

      // 2. Jika dipilih untuk diterapkan ke data yang tampil
      if (applySessionTarget === 'filtered_actors' && filteredActors.length > 0) {
        const updates: Record<string, any> = {}
        filteredActors.forEach(actor => {
          updates[`businessActors/${actor.id}/attendanceSchedule`] = sessionName
        })

        const entries = Object.entries(updates)
        const chunkSize = 400
        for (let i = 0; i < entries.length; i += chunkSize) {
          const chunk = Object.fromEntries(entries.slice(i, i + chunkSize))
          await update(ref(database), chunk)
        }

        toast({
          title: "Sesi Berhasil Diterapkan!",
          description: `Sesi "${sessionName}" diterapkan ke ${filteredActors.length} pelaku usaha.`
        })
      } else {
        toast({
          title: "Sesi Ditambahkan",
          description: `Sesi "${sessionName}" berhasil ditambahkan ke daftar pilihan.`
        })
      }

      playSound('success', 0.4)
      setNewSessionInput("")
      setShowAddSessionModal(false)
    } catch (err: any) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal Menambahkan Sesi", description: err.message || "Terjadi kesalahan." })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDeleteSavedSession = async (sessionToDelete: string) => {
    if (!database || !user) return
    setIsSubmitting(true)
    try {
      const updated = savedSessionsList.filter(s => s !== sessionToDelete)
      await update(ref(database, 'settings'), {
        attendance_sessions: updated
      })
      toast({ title: "Sesi Dihapus", description: `Sesi "${sessionToDelete}" dihapus dari daftar.` })
    } catch (err: any) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal", description: err.message })
    } finally {
      setIsSubmitting(false)
    }
  }

  // ─── FUNGSI KOSONGKAN SELURUH SESI KEHADIRAN ───
  const executeClearAllSchedules = async () => {
    if (!database || !user) return
    setIsSubmitting(true)
    setShowClearScheduleDialog(false)

    try {
      const updates: Record<string, any> = {}
      verifiedActorsList.forEach(actor => {
        if ((actor as any).attendanceSchedule) {
          updates[`businessActors/${actor.id}/attendanceSchedule`] = null
        }
      })

      // Kosongkan juga daftar sesi tersimpan di settings
      await update(ref(database, 'settings'), {
        attendance_sessions: null
      })

      if (Object.keys(updates).length > 0) {
        const entries = Object.entries(updates)
        const chunkSize = 400
        for (let i = 0; i < entries.length; i += chunkSize) {
          const chunk = Object.fromEntries(entries.slice(i, i + chunkSize))
          await update(ref(database), chunk)
        }
      }

      logActivity({
        query: `KOSONGKAN SESI: Seluruh jadwal sesi dibersihkan untuk ${verifiedActorsList.length} peserta`,
        results: "Berhasil",
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'MODUL DAFTAR HADIR',
        userId: userProfile?.fullName || user?.email || "Admin"
      })

      playSound('success', 0.5)

      toast({
        title: "Seluruh Sesi Dikosongkan!",
        description: "Seluruh jadwal sesi kehadiran peserta dan daftar pilihan sesi telah dikosongkan."
      })
      setSelectedScheduleFilter('semua')
    } catch (err: any) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal", description: err.message || "Gagal mengosongkan sesi." })
    } finally {
      setIsSubmitting(false)
    }
  }

  // ─── FUNGSI SIMPAN SESI UNTUK 1 PESERTA TERTENTU ───
  const handleSaveSingleActorSession = async () => {
    if (!database || !user || !sessionModalActor) return
    setIsSubmitting(true)
    try {
      const val = selectedSingleSession.trim() || null
      await update(ref(database, `businessActors/${sessionModalActor.id}`), {
        attendanceSchedule: val
      })
      
      // Jika ada nilai baru dan belum ada di savedSessionsList, simpan juga ke settings
      if (val && !savedSessionsList.includes(val)) {
        await update(ref(database, 'settings'), {
          attendance_sessions: [...savedSessionsList, val]
        })
      }

      toast({
        title: val ? "Sesi Berhasil Diatur" : "Sesi Dikosongkan",
        description: `${sessionModalActor.fullName}: ${val || 'Tanpa Sesi'}`
      })
      playSound('success', 0.4)
      setSessionModalActor(null)
    } catch (err: any) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal", description: err.message })
    } finally {
      setIsSubmitting(false)
    }
  }

  // ─── FUNGSI TAMBAH DAN KELOLA TANGGAL PERTEMUAN ───
  const handleAddDate = async () => {
    const dateVal = newDateInput.trim()
    if (!dateVal) {
      toast({ variant: "destructive", title: "Tanggal Kosong", description: "Silakan pilih atau masukkan tanggal pertemuan." })
      return
    }
    if (!database || !user) return

    setIsSubmitting(true)
    try {
      // 1. Simpan ke settings/attendance_dates
      const currentList = Array.from(new Set([...savedDatesList, dateVal]))
      await update(ref(database, 'settings'), {
        attendance_dates: currentList
      })

      // 2. Jika dipilih untuk diterapkan ke data yang tampil
      if (applyDateTarget === 'filtered_actors' && filteredActors.length > 0) {
        const updates: Record<string, any> = {}
        filteredActors.forEach(actor => {
          updates[`businessActors/${actor.id}/attendanceDate`] = dateVal
        })

        const entries = Object.entries(updates)
        const chunkSize = 400
        for (let i = 0; i < entries.length; i += chunkSize) {
          const chunk = Object.fromEntries(entries.slice(i, i + chunkSize))
          await update(ref(database), chunk)
        }

        toast({
          title: "Tanggal Berhasil Diterapkan!",
          description: `Tanggal "${formatDateIndoDisplay(dateVal)}" diterapkan ke ${filteredActors.length} pelaku usaha.`
        })
      } else {
        toast({
          title: "Tanggal Ditambahkan",
          description: `Tanggal "${formatDateIndoDisplay(dateVal)}" berhasil ditambahkan ke daftar pilihan.`
        })
      }

      playSound('success', 0.4)
      setNewDateInput("")
      setShowAddDateModal(false)
    } catch (err: any) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal Menambahkan Tanggal", description: err.message || "Terjadi kesalahan." })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDeleteSavedDate = async (dateToDelete: string) => {
    if (!database || !user) return
    setIsSubmitting(true)
    try {
      const updated = savedDatesList.filter(d => d !== dateToDelete)
      await update(ref(database, 'settings'), {
        attendance_dates: updated
      })
      toast({ title: "Tanggal Dihapus", description: `Tanggal "${formatDateIndoDisplay(dateToDelete)}" dihapus dari daftar.` })
    } catch (err: any) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal", description: err.message })
    } finally {
      setIsSubmitting(false)
    }
  }

  // ─── FUNGSI KOSONGKAN SELURUH TANGGAL PERTEMUAN ───
  const executeClearAllDates = async () => {
    if (!database || !user) return
    setIsSubmitting(true)
    setShowClearDateDialog(false)

    try {
      const updates: Record<string, any> = {}
      verifiedActorsList.forEach(actor => {
        if ((actor as any).attendanceDate) {
          updates[`businessActors/${actor.id}/attendanceDate`] = null
        }
      })

      // Kosongkan juga daftar tanggal tersimpan di settings
      await update(ref(database, 'settings'), {
        attendance_dates: null
      })

      if (Object.keys(updates).length > 0) {
        const entries = Object.entries(updates)
        const chunkSize = 400
        for (let i = 0; i < entries.length; i += chunkSize) {
          const chunk = Object.fromEntries(entries.slice(i, i + chunkSize))
          await update(ref(database), chunk)
        }
      }

      logActivity({
        query: `KOSONGKAN TANGGAL: Seluruh tanggal pertemuan dibersihkan untuk ${verifiedActorsList.length} peserta`,
        results: "Berhasil",
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'MODUL DAFTAR HADIR',
        userId: userProfile?.fullName || user?.email || "Admin"
      })

      playSound('success', 0.5)

      toast({
        title: "Seluruh Tanggal Dikosongkan!",
        description: "Seluruh tanggal pertemuan peserta dan daftar pilihan tanggal telah dikosongkan."
      })
      setSelectedDateFilter('semua')
    } catch (err: any) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal", description: err.message || "Gagal mengosongkan tanggal." })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Quick Toggle Hadir / Belum Hadir
  const handleQuickToggleHadir = (actor: BusinessActor) => {
    const current = (actor as any).attendanceStatus as AttendanceStatus
    const nextStatus: AttendanceStatus = current === 'hadir' ? 'belum_hadir' : 'hadir'
    handleUpdateAttendance(actor, nextStatus, (actor as any).attendanceNotes || "")
  }

  // 5. Data Terverifikasi yang tampil di Daftar Hadir (Urutan identik dengan Data Pelaku Usaha: Koordinator A-Z, lalu Nama A-Z)
  const verifiedActorsList = useMemo(() => {
    const sourceList = (rawActors && rawActors.length > 0) ? rawActors : fastIndexActors;
    if (!sourceList || sourceList.length === 0) return []
    return sourceList
      .filter(a => a && isActorVerified(a))
      .sort((a, b) => {
        const coordA = String(a.coordinator || "Tanpa Koordinator").trim().toUpperCase()
        const coordB = String(b.coordinator || "Tanpa Koordinator").trim().toUpperCase()
        const coordCompare = coordA.localeCompare(coordB)
        if (coordCompare !== 0) return coordCompare
        return String(a.fullName || "").trim().localeCompare(String(b.fullName || "").trim())
      })
  }, [rawActors, fastIndexActors])

// ─── FUNGSI SCANNER NIK (KHUSUS ROLE PETUGAS ABSENSI) ───
  const handleSearchScanner = (overrideNik?: string) => {
    const rawQuery = overrideNik !== undefined ? overrideNik : scannerNikInput
    const query = rawQuery.trim().replace(/\D/g, '')

    if (!query) {
      setScannerResult(null)
      setScannerStatus('idle')
      return
    }

    // Cari di verifiedActorsList
    const found = verifiedActorsList.find(a => {
      const cleanNik = (a.nik || "").trim().replace(/\D/g, '')
      return cleanNik === query || (query.length >= 12 && cleanNik.includes(query))
    })

    if (found) {
      setScannerResult(found)
      setScannerStatus('found')
      if ((found as any).attendanceStatus === 'hadir') {
        playSound('click', 0.4)
      } else {
        playSound('select', 0.4)
      }
    } else {
      setScannerResult(null)
      setScannerStatus('not_found')
      playSound('error', 0.45)
    }
  }

  // ─── HANDLER SELESAI SCAN KTP (OCR KAMERA) ───
  const handleKtpScanComplete = (extractedNumber: string) => {
    setIsKtpScannerOpen(false)
    const cleanNik = extractedNumber.trim().replace(/\D/g, '').slice(0, 16)
    if (!cleanNik) return

    setScannerNikInput(cleanNik)
    setSearchQuery(cleanNik)

    // Cari di verifiedActorsList
    const found = verifiedActorsList.find(a => {
      const cleanActorNik = (a.nik || "").trim().replace(/\D/g, '')
      return cleanActorNik === cleanNik || (cleanNik.length >= 12 && cleanActorNik.includes(cleanNik))
    })

    if (found) {
      setScannerResult(found)
      setScannerStatus('found')
      if ((found as any).attendanceStatus === 'hadir') {
        playSound('click', 0.4)
      } else {
        playSound('success', 0.5)
      }

      toast({
        title: "KTP Berhasil Terbaca!",
        description: `NIK: ${cleanNik} • ${found.fullName} (${(found as any).attendanceStatus === 'hadir' ? 'Sudah Hadir' : 'Belum Hadir'})`,
      })

      // Otomatis aktifkan mode scanner agar petugas langsung melihat kartu kehadiran dan tombol presensi
      setViewMode('scanner')
    } else {
      setScannerResult(null)
      setScannerStatus('not_found')
      playSound('error', 0.45)

      toast({
        variant: "destructive",
        title: "KTP Tidak Ditemukan",
        description: `NIK ${cleanNik} dari hasil scan KTP tidak terdaftar dalam Daftar Hadir atau belum lolos verifikasi dinas.`,
      })

      setViewMode('scanner')
    }
  }

  const handleScannerMarkHadir = async (actor: BusinessActor) => {
    if (!database || !user) return
    setIsSubmitting(true)
    const officerName = userProfile?.fullName || user?.email || (isAdmin ? "Administrator" : "Petugas Absensi")
    const nowIso = new Date().toISOString()

    try {
      const actorRef = ref(database, `businessActors/${actor.id}`)
      await update(actorRef, {
        attendanceStatus: 'hadir',
        attendanceUpdatedAt: nowIso,
        attendanceUpdatedBy: officerName,
      })

      await update(ref(database, `daftar_hadir/${actor.id}`), {
        actorId: actor.id,
        fullName: actor.fullName,
        nik: actor.nik,
        businessName: actor.businessName || "",
        status: 'hadir',
        updatedAt: nowIso,
        updatedBy: officerName,
      })

      if (fastIndexActors.some(a => a.id === actor.id)) {
        update(ref(database, `settings/actors_search/${actor.id}`), {
          attendanceStatus: 'hadir',
          attendanceUpdatedAt: nowIso,
          attendanceUpdatedBy: officerName,
        }).catch(() => {})
      }
      invalidateAllActorCaches()

      logActivity({
        query: `PRESENSI NIK: ${actor.nik} (${actor.fullName}) -> HADIR`,
        results: `Presensi berhasil dicatat oleh ${officerName}`,
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'PETUGAS ABSENSI SCANNER',
        userId: officerName
      })

      playSound('success', 0.5)

      // Update state scannerResult realtime
      setScannerResult({
        ...actor,
        attendanceStatus: 'hadir',
        attendanceUpdatedAt: nowIso,
        attendanceUpdatedBy: officerName
      } as any)

      toast({
        title: "✓ Presensi Berhasil!",
        description: `${actor.fullName} berhasil ditandai HADIR oleh ${officerName}.`
      })
    } catch (err) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal Update", description: "Terjadi kesalahan saat menyimpan presensi." })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleScannerCancelHadir = async (actor: BusinessActor) => {
    if (!database || !user) return
    setIsSubmitting(true)

    try {
      const nowIso = new Date().toISOString()
      const actorRef = ref(database, `businessActors/${actor.id}`)
      await update(actorRef, {
        attendanceStatus: 'belum_hadir',
        attendanceUpdatedAt: null,
        attendanceUpdatedBy: null,
      })

      await update(ref(database, `daftar_hadir/${actor.id}`), {
        actorId: actor.id,
        fullName: actor.fullName,
        nik: actor.nik,
        businessName: actor.businessName || "",
        status: 'belum_hadir',
        updatedAt: nowIso,
        updatedBy: userProfile?.fullName || user?.email || "Petugas Absensi",
      })

      if (fastIndexActors.some(a => a.id === actor.id)) {
        update(ref(database, `settings/actors_search/${actor.id}`), {
          attendanceStatus: 'belum_hadir',
          attendanceUpdatedAt: '',
          attendanceUpdatedBy: '',
        }).catch(() => {})
      }
      invalidateAllActorCaches()

      setScannerResult({
        ...actor,
        attendanceStatus: 'belum_hadir',
        attendanceUpdatedAt: null,
        attendanceUpdatedBy: null
      } as any)

      toast({
        title: "Status Dibatalkan",
        description: `Presensi ${actor.fullName} dikembalikan ke BELUM HADIR.`
      })
    } catch (err) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal", description: "Terjadi kesalahan saat membatalkan presensi." })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleScannerReset = () => {
    setScannerNikInput('')
    setScannerResult(null)
    setScannerStatus('idle')
    setSuggestedActors([])
    setTimeout(() => {
      inputScannerRef.current?.focus()
    }, 50)
  }

  // Riwayat 5 Presensi Terakhir oleh Petugas
  const recentOfficerScans = useMemo(() => {
    return verifiedActorsList
      .filter(a => (a as any).attendanceStatus === 'hadir' && (a as any).attendanceUpdatedAt)
      .sort((a, b) => new Date((b as any).attendanceUpdatedAt).getTime() - new Date((a as any).attendanceUpdatedAt).getTime())
      .slice(0, 5)
  }, [verifiedActorsList])

  // Distinct Desks / No Absen (Daftar Nomor Absen Dinamis, Terurut Numerik)
  const distinctDesks = useMemo(() => {
    const set = new Set<string>()

    // 1. Ambil dari no absen yang pernah disimpan di settings/attendance_desks
    savedDesksList.forEach(d => {
      if (d && d.trim()) set.add(d.trim())
    })

    // 2. Ambil dari peserta yang memiliki attendanceNoAbsen atau attendanceDesk aktif
    verifiedActorsList.forEach(a => {
      const d = (a as any).attendanceNoAbsen || (a as any).attendanceDesk
      if (d && typeof d === 'string' && d.trim()) {
        set.add(d.trim())
      }
    })

    return Array.from(set).sort((a, b) => {
      const numA = parseInt(a.replace(/\D/g, '') || "0", 10)
      const numB = parseInt(b.replace(/\D/g, '') || "0", 10)
      if (numA && numB && numA !== numB) return numA - numB
      return a.localeCompare(b, undefined, { numeric: true })
    })
  }, [savedDesksList, verifiedActorsList])

  // Distinct Coordinators list with counts, current desks & schedules
  const coordinatorStats = useMemo(() => {
    const map = new Map<string, { count: number; desks: Set<string>; schedules: Set<string> }>()
    verifiedActorsList.forEach(a => {
      const koor = normalizeCoordinator(a.coordinator) || "TANPA KOORDINATOR"
      if (!map.has(koor)) {
        map.set(koor, { count: 0, desks: new Set(), schedules: new Set() })
      }
      const item = map.get(koor)!
      item.count++
      const d = (a as any).attendanceNoAbsen || (a as any).attendanceDesk
      if (d && typeof d === 'string' && d.trim()) item.desks.add(d.trim())
      const s = (a as any).attendanceSchedule
      if (s && typeof s === 'string' && s.trim()) item.schedules.add(s.trim())
    })
    return Array.from(map.entries())
      .map(([name, data]) => ({ 
        name, 
        count: data.count,
        desks: Array.from(data.desks),
        schedules: Array.from(data.schedules)
      }))
      .sort((a, b) => b.count - a.count)
  }, [verifiedActorsList])

  // Distinct Schedules (Daftar Sesi Dinamis - Kosong secara default sampai ditambahkan user)
  const distinctSchedules = useMemo(() => {
    const set = new Set<string>()

    // 1. Ambil dari sesi yang pernah disimpan di settings/attendance_sessions
    savedSessionsList.forEach(s => {
      if (s && s.trim()) set.add(s.trim())
    })

    // 2. Ambil dari peserta yang memiliki jadwal sesi aktif
    verifiedActorsList.forEach(a => {
      const s = (a as any).attendanceSchedule
      if (s && typeof s === 'string' && s.trim()) {
        set.add(s.trim())
      }
    })
    return Array.from(set)
  }, [savedSessionsList, verifiedActorsList])

  // Distinct Dates (Daftar Tanggal Pertemuan Dinamis)
  const distinctDates = useMemo(() => {
    const set = new Set<string>()

    // 1. Ambil dari tanggal yang pernah disimpan di settings/attendance_dates
    savedDatesList.forEach(d => {
      if (d && d.trim()) set.add(d.trim())
    })

    // 2. Ambil dari peserta yang memiliki attendanceDate aktif
    verifiedActorsList.forEach(a => {
      const d = (a as any).attendanceDate
      if (d && typeof d === 'string' && d.trim()) {
        set.add(d.trim())
      }
    })
    return Array.from(set).sort()
  }, [savedDatesList, verifiedActorsList])

  // Hitung jumlah per-kategori tab kehadiran
  const counts = useMemo(() => {
    let hadir = 0
    let belumHadir = 0
    let izin = 0
    let sakit = 0

    verifiedActorsList.forEach(a => {
      const st = ((a as any).attendanceStatus || 'belum_hadir') as AttendanceStatus
      if (st === 'hadir') hadir++
      else if (st === 'izin') izin++
      else if (st === 'sakit') sakit++
      else belumHadir++
    })

    return {
      semua: verifiedActorsList.length,
      hadir,
      belumHadir,
      izin,
      sakit
    }
  }, [verifiedActorsList])

  // Filter gabungan Tab Kehadiran, Meja, Sesi, Kecamatan & Search
  const filteredActors = useMemo(() => {
    return verifiedActorsList.filter(actor => {
      const attendance = ((actor as any).attendanceStatus || 'belum_hadir') as AttendanceStatus

      // 1. Filter Tab Kehadiran
      if (activeTab !== 'semua' && attendance !== activeTab) {
        return false
      }

      // 2. Filter No Absen / Meja
      if (selectedDeskFilter !== 'semua') {
        const desk = (((actor as any).attendanceNoAbsen || (actor as any).attendanceDesk || "") as string).trim()
        if (selectedDeskFilter === 'belum_diatur') {
          if (desk) return false
        } else {
          if (desk !== selectedDeskFilter) return false
        }
      }

      // 3. Filter Sesi
      if (selectedScheduleFilter !== 'semua') {
        const sch = ((actor as any).attendanceSchedule || "").trim()
        if (selectedScheduleFilter === 'belum_diatur') {
          if (sch) return false
        } else {
          if (sch !== selectedScheduleFilter) return false
        }
      }

      // 4. Filter Tanggal Pertemuan
      if (selectedDateFilter !== 'semua') {
        const d = ((actor as any).attendanceDate || "").trim()
        if (selectedDateFilter === 'belum_diatur') {
          if (d) return false
        } else {
          if (d !== selectedDateFilter) return false
        }
      }

      // 5. Filter Kecamatan
      if (selectedKecamatanFilter !== 'semua') {
        const kec = (actor.kecamatan || "").toLowerCase().trim()
        const target = selectedKecamatanFilter.toLowerCase().trim()
        if (!kec.includes(target) && !target.includes(kec)) {
          return false
        }
      }

      // 6. Filter Koordinator
      if (selectedCoordinatorFilter !== 'semua') {
        const koor = normalizeCoordinator(actor.coordinator) || "TANPA KOORDINATOR"
        if (koor.toLowerCase() !== selectedCoordinatorFilter.toLowerCase()) {
          return false
        }
      }

      // 7. Search Query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim()
        const matchName = (actor.fullName || "").toLowerCase().includes(query)
        const matchNik = (actor.nik || "").toLowerCase().includes(query)
        const matchBusiness = (actor.businessName || "").toLowerCase().includes(query)
        const matchKelurahan = (actor.kelurahan || "").toLowerCase().includes(query)
        const matchCoordinator = (actor.coordinator || "").toLowerCase().includes(query)
        const matchDesk = (((actor as any).attendanceNoAbsen || (actor as any).attendanceDesk || "") as string).toLowerCase().includes(query)
        const matchSchedule = ((actor as any).attendanceSchedule || "").toLowerCase().includes(query)
        const matchDate = ((actor as any).attendanceDate || "").toLowerCase().includes(query) || formatDateIndoDisplay((actor as any).attendanceDate).toLowerCase().includes(query)

        if (!matchName && !matchNik && !matchBusiness && !matchKelurahan && !matchCoordinator && !matchDesk && !matchSchedule && !matchDate) {
          return false
        }
      }

      return true
    })
    .sort((a, b) => {
      const coordA = String(a.coordinator || "Tanpa Koordinator").trim().toUpperCase()
      const coordB = String(b.coordinator || "Tanpa Koordinator").trim().toUpperCase()
      const coordCompare = coordA.localeCompare(coordB)
      if (coordCompare !== 0) return coordCompare
      return String(a.fullName || "").trim().localeCompare(String(b.fullName || "").trim())
    })
  }, [verifiedActorsList, activeTab, selectedDeskFilter, selectedScheduleFilter, selectedDateFilter, selectedKecamatanFilter, selectedCoordinatorFilter, searchQuery])

  // ─── FUNGSI BATCH PEMBAGIAN JADWAL & MEJA SECARA CEPAT (ATOMIC MULTI-PATH RTDB) ───
  
  // 1. Pembagian Otomatis Berdasarkan 4 Kecamatan
  const executeAutoDistrictAssignment = async (assignSchedule: string = "", assignDate: string = "") => {
    if (!database || !user) return
    setIsSubmitting(true)

    try {
      const updates: Record<string, any> = {}
      let baratCount = 0, timurCount = 0, bestariCount = 0, kotaCount = 0

      verifiedActorsList.forEach(actor => {
        const kec = (actor.kecamatan || "").toLowerCase().trim()
        let targetDesk = "Meja 1 (Kec. Tanjungpinang Barat)"

        if (kec.includes("barat")) {
          targetDesk = "Meja 1 (Kec. Tanjungpinang Barat)"
          baratCount++
        } else if (kec.includes("timur")) {
          targetDesk = "Meja 2 (Kec. Tanjungpinang Timur)"
          timurCount++
        } else if (kec.includes("bestari")) {
          targetDesk = "Meja 3 (Kec. Bukit Bestari)"
          bestariCount++
        } else if (kec.includes("kota")) {
          targetDesk = "Meja 4 (Kec. Tanjungpinang Kota)"
          kotaCount++
        } else {
          targetDesk = "Meja 1 (Kec. Tanjungpinang Barat)"
          baratCount++
        }

        updates[`businessActors/${actor.id}/attendanceDesk`] = targetDesk
        updates[`businessActors/${actor.id}/attendanceNoAbsen`] = targetDesk
        if (assignSchedule) {
          updates[`businessActors/${actor.id}/attendanceSchedule`] = assignSchedule
        }
        if (assignDate) {
          updates[`businessActors/${actor.id}/attendanceDate`] = assignDate
        }
      })

      if (assignDate && !savedDatesList.includes(assignDate)) {
        await update(ref(database, 'settings'), {
          attendance_dates: [...savedDatesList, assignDate]
        })
      }

      if (Object.keys(updates).length > 0) {
        await update(ref(database), updates)
      }

      logActivity({
        query: `PEMBAGIAN JADWAL & MEJA: Otomatis 4 Kecamatan (${verifiedActorsList.length} peserta)`,
        results: `Barat: ${baratCount}, Timur: ${timurCount}, Bestari: ${bestariCount}, Kota: ${kotaCount}`,
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'MODUL DAFTAR HADIR',
        userId: userProfile?.fullName || user?.email || "Admin"
      })

      toast({
        title: "Pembagian Meja Selesai!",
        description: `Berhasil membagi ${verifiedActorsList.length} pelaku usaha ke Meja 1 s.d Meja 4 berdasarkan kecamatan.`
      })
      setShowScheduleModal(false)
    } catch (err) {
      console.error("Gagal auto-assign meja:", err)
      toast({ variant: "destructive", title: "Gagal Pembagian", description: "Terjadi kesalahan saat menyimpan data." })
    } finally {
      setIsSubmitting(false)
    }
  }

  // 1b. Pembagian Berdasarkan Koordinator
  const executeCoordinatorAssignment = async (coordName: string, desk: string, schedule: string, date: string = "") => {
    if (!database || !user || !coordName) {
      toast({ variant: "destructive", title: "Pilih Koordinator", description: "Silakan pilih salah satu koordinator terlebih dahulu." })
      return
    }
    setIsSubmitting(true)

    try {
      const updates: Record<string, any> = {}
      let count = 0

      verifiedActorsList.forEach(actor => {
        const actorKoor = normalizeCoordinator(actor.coordinator) || "TANPA KOORDINATOR"
        if (actorKoor.toLowerCase() === coordName.toLowerCase()) {
          if (desk.trim()) {
            updates[`businessActors/${actor.id}/attendanceDesk`] = desk.trim()
            updates[`businessActors/${actor.id}/attendanceNoAbsen`] = desk.trim()
          }
          if (schedule.trim()) {
            updates[`businessActors/${actor.id}/attendanceSchedule`] = schedule.trim()
          }
          if (date.trim()) {
            updates[`businessActors/${actor.id}/attendanceDate`] = date.trim()
          }
          count++
        }
      })

      if (date && date.trim() && !savedDatesList.includes(date.trim())) {
        await update(ref(database, 'settings'), {
          attendance_dates: [...savedDatesList, date.trim()]
        })
      }

      if (Object.keys(updates).length > 0) {
        await update(ref(database), updates)
      }

      logActivity({
        query: `PEMBAGIAN KOORDINATOR: ${coordName} (${count} peserta) -> Meja: ${desk || '-'}, Sesi: ${schedule || '-'}, Tanggal: ${date || '-'}`,
        results: "Berhasil",
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'MODUL DAFTAR HADIR',
        userId: userProfile?.fullName || user?.email || "Admin"
      })

      toast({
        title: "Penetapan Koordinator Berhasil!",
        description: `Berhasil menetapkan ${desk ? `Meja: ${desk}` : ''}${desk && schedule ? ' • ' : ''}${schedule ? `Sesi: ${schedule}` : ''}${date ? ` • Tanggal: ${formatDateIndoDisplay(date)}` : ''} untuk ${count} peserta di bawah Koordinator ${coordName}.`
      })
    } catch (err) {
      console.error("Gagal assign koordinator:", err)
      toast({ variant: "destructive", title: "Gagal", description: "Terjadi kesalahan saat menyimpan data." })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Bagi Rata Seluruh Koordinator ke Meja 1 s.d Meja 4
  const executeAutoDistributeAllCoordinators = async (deskCount: number = 4) => {
    if (!database || !user || coordinatorStats.length === 0) return
    setIsSubmitting(true)

    try {
      const updates: Record<string, any> = {}
      const deskLoads = Array.from({ length: deskCount }, (_, i) => ({ deskIndex: i + 1, totalPeople: 0 }))
      const coordToDeskMap = new Map<string, string>()

      coordinatorStats.forEach(coord => {
        deskLoads.sort((a, b) => a.totalPeople - b.totalPeople)
        const targetDesk = `Meja ${deskLoads[0].deskIndex}`
        deskLoads[0].totalPeople += coord.count
        coordToDeskMap.set(coord.name.toLowerCase(), targetDesk)
      })

      verifiedActorsList.forEach(actor => {
        const koor = (normalizeCoordinator(actor.coordinator) || "TANPA KOORDINATOR").toLowerCase()
        const assignedDesk = coordToDeskMap.get(koor) || "Meja 1"
        updates[`businessActors/${actor.id}/attendanceDesk`] = assignedDesk
        updates[`businessActors/${actor.id}/attendanceNoAbsen`] = assignedDesk
      })

      if (Object.keys(updates).length > 0) {
        await update(ref(database), updates)
      }

      toast({
        title: "Koordinator Berhasil Dibagi!",
        description: `Berhasil membagi seimbang ${coordinatorStats.length} koordinator ke Meja 1 s.d Meja ${deskCount}.`
      })
      setShowScheduleModal(false)
    } catch (err) {
      console.error("Gagal auto distribute koordinator:", err)
      toast({ variant: "destructive", title: "Gagal", description: "Terjadi kesalahan saat membagi koordinator." })
    } finally {
      setIsSubmitting(false)
    }
  }

  // 2. Pembagian Rata Berdasarkan Sesi Waktu
  const executeEvenSessionSplit = async (sessionCount: number, assignDate: string = "") => {
    if (!database || !user || verifiedActorsList.length === 0) return
    setIsSubmitting(true)

    const sessionLabels = [
      "Sesi 1 (08.00 - 10.00 WIB)",
      "Sesi 2 (10.00 - 12.00 WIB)",
      "Sesi 3 (13.00 - 15.00 WIB)",
      "Sesi 4 (15.00 - 17.00 WIB)"
    ]

    try {
      const updates: Record<string, any> = {}
      const total = verifiedActorsList.length
      const chunkSize = Math.ceil(total / sessionCount)

      verifiedActorsList.forEach((actor, index) => {
        const sessionIndex = Math.min(Math.floor(index / chunkSize), sessionCount - 1)
        const chosenSession = sessionLabels[sessionIndex] || `Sesi ${sessionIndex + 1}`
        updates[`businessActors/${actor.id}/attendanceSchedule`] = chosenSession
        if (assignDate) {
          updates[`businessActors/${actor.id}/attendanceDate`] = assignDate
        }
      })

      if (assignDate && !savedDatesList.includes(assignDate)) {
        await update(ref(database, 'settings'), {
          attendance_dates: [...savedDatesList, assignDate]
        })
      }

      if (Object.keys(updates).length > 0) {
        await update(ref(database), updates)
      }

      logActivity({
        query: `PEMBAGIAN SESI: Bagi rata ${sessionCount} sesi (${total} peserta)${assignDate ? `, Tanggal: ${assignDate}` : ''}`,
        results: "Berhasil",
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'MODUL DAFTAR HADIR',
        userId: userProfile?.fullName || user?.email || "Admin"
      })

      toast({
        title: "Sesi Waktu Berhasil Dibagi!",
        description: `Berhasil membagi rata ${total} pelaku usaha ke dalam ${sessionCount} sesi waktu${assignDate ? ` pada tanggal ${formatDateIndoDisplay(assignDate)}` : ''}.`
      })
      setShowScheduleModal(false)
    } catch (err) {
      console.error("Gagal bagi sesi:", err)
      toast({ variant: "destructive", title: "Gagal", description: "Terjadi kesalahan saat membagi sesi." })
    } finally {
      setIsSubmitting(false)
    }
  }

  // 3. Atur Massal untuk Data yang Sedang Terfilter
  const executeCustomBatchAssignment = async (desk: string, schedule: string, date: string = "") => {
    if (!database || !user || filteredActors.length === 0) return
    setIsSubmitting(true)

    try {
      const updates: Record<string, any> = {}
      filteredActors.forEach(actor => {
        if (desk.trim()) {
          updates[`businessActors/${actor.id}/attendanceDesk`] = desk.trim()
          updates[`businessActors/${actor.id}/attendanceNoAbsen`] = desk.trim()
        }
        if (schedule.trim()) {
          updates[`businessActors/${actor.id}/attendanceSchedule`] = schedule.trim()
        }
        if (date.trim()) {
          updates[`businessActors/${actor.id}/attendanceDate`] = date.trim()
        }
      })

      if (date && date.trim() && !savedDatesList.includes(date.trim())) {
        await update(ref(database, 'settings'), {
          attendance_dates: [...savedDatesList, date.trim()]
        })
      }

      if (Object.keys(updates).length > 0) {
        await update(ref(database), updates)
      }

      toast({
        title: "Berhasil Diperbarui!",
        description: `Berhasil menerapkan penetapan ke ${filteredActors.length} peserta terpilih.`
      })
      setShowScheduleModal(false)
    } catch (err) {
      console.error("Gagal custom assign:", err)
      toast({ variant: "destructive", title: "Gagal", description: "Terjadi kesalahan saat menyimpan." })
    } finally {
      setIsSubmitting(false)
    }
  }

  // 4. Reset Seluruh Jadwal & No Absen
  const executeResetScheduleAndDesk = async () => {
    if (!database || !user) return
    setIsSubmitting(true)
    setShowResetScheduleDialog(false)

    try {
      const updates: Record<string, any> = {}
      verifiedActorsList.forEach(actor => {
        updates[`businessActors/${actor.id}/attendanceDesk`] = null
        updates[`businessActors/${actor.id}/attendanceNoAbsen`] = null
        updates[`businessActors/${actor.id}/attendanceSchedule`] = null
        updates[`businessActors/${actor.id}/attendanceDate`] = null
      })

      if (Object.keys(updates).length > 0) {
        await update(ref(database), updates)
      }

      toast({
        title: "Jadwal, Tanggal & No. Absen Dikosongkan",
        description: "Seluruh penetapan nomor absen, tanggal dan sesi kehadiran berhasil dikosongkan."
      })
      setShowScheduleModal(false)
    } catch (err) {
      console.error("Gagal reset nomor absen & sesi:", err)
      toast({ variant: "destructive", title: "Gagal", description: "Terjadi kesalahan saat mereset data." })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Batch Mark All Filtered as Hadir
  const executeBatchMarkHadir = async () => {
    if (!database || !user || filteredActors.length === 0) return
    setIsSubmitting(true)
    setShowMarkAllDialog(false)

    const officerName = userProfile?.fullName || user?.email || "Petugas Absensi"
    const nowIso = new Date().toISOString()

    try {
      const updates: Record<string, any> = {}
      let count = 0

      const fastIndexIds = new Set(fastIndexActors.map(a => a.id))
      for (const actor of filteredActors) {
        const current = (actor as any).attendanceStatus
        if (current !== 'hadir') {
          updates[`businessActors/${actor.id}/attendanceStatus`] = 'hadir'
          updates[`businessActors/${actor.id}/attendanceUpdatedAt`] = nowIso
          updates[`businessActors/${actor.id}/attendanceUpdatedBy`] = officerName
          updates[`daftar_hadir/${actor.id}/actorId`] = actor.id
          updates[`daftar_hadir/${actor.id}/fullName`] = actor.fullName
          updates[`daftar_hadir/${actor.id}/nik`] = actor.nik
          updates[`daftar_hadir/${actor.id}/businessName`] = actor.businessName || ""
          updates[`daftar_hadir/${actor.id}/status`] = 'hadir'
          updates[`daftar_hadir/${actor.id}/updatedAt`] = nowIso
          updates[`daftar_hadir/${actor.id}/updatedBy`] = officerName
          if (fastIndexIds.has(actor.id)) {
            updates[`settings/actors_search/${actor.id}/attendanceStatus`] = 'hadir'
            updates[`settings/actors_search/${actor.id}/attendanceUpdatedAt`] = nowIso
            updates[`settings/actors_search/${actor.id}/attendanceUpdatedBy`] = officerName
          }
          count++
        }
      }

      if (Object.keys(updates).length > 0) {
        await update(ref(database), updates)
        invalidateAllActorCaches()
      }

      toast({
        title: "Presensi Massal Berhasil!",
        description: `${count} pelaku usaha berhasil ditandai HADIR secara bersamaan.`
      })
    } catch (e) {
      console.error(e)
      toast({ variant: "destructive", title: "Gagal", description: "Terjadi kesalahan saat update massal." })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Reset Seluruh Kehadiran ke Belum Hadir
  const executeResetAttendance = async () => {
    if (!database || !user || !isAdmin) return
    setIsSubmitting(true)
    setShowResetDialog(false)

    try {
      const updates: Record<string, any> = {}
      const nowIso = new Date().toISOString()
      const officerName = userProfile?.fullName || user?.email || "Administrator"
      const fastIndexIds = new Set(fastIndexActors.map(a => a.id))
      for (const actor of verifiedActorsList) {
        updates[`businessActors/${actor.id}/attendanceStatus`] = 'belum_hadir'
        updates[`businessActors/${actor.id}/attendanceUpdatedAt`] = null
        updates[`businessActors/${actor.id}/attendanceUpdatedBy`] = null
        updates[`businessActors/${actor.id}/attendanceNotes`] = null
        updates[`daftar_hadir/${actor.id}/status`] = 'belum_hadir'
        updates[`daftar_hadir/${actor.id}/notes`] = null
        updates[`daftar_hadir/${actor.id}/updatedAt`] = nowIso
        updates[`daftar_hadir/${actor.id}/updatedBy`] = officerName
        if (fastIndexIds.has(actor.id)) {
          updates[`settings/actors_search/${actor.id}/attendanceStatus`] = 'belum_hadir'
          updates[`settings/actors_search/${actor.id}/attendanceUpdatedAt`] = ''
          updates[`settings/actors_search/${actor.id}/attendanceUpdatedBy`] = ''
        }
      }

      if (Object.keys(updates).length > 0) {
        await update(ref(database), updates)
        invalidateAllActorCaches()
      }

      toast({
        title: "Kehadiran Direset",
        description: "Seluruh status kehadiran berhasil dikembalikan ke BELUM HADIR."
      })
    } catch (e) {
      console.error(e)
      toast({ variant: "destructive", title: "Gagal", description: "Terjadi kesalahan saat reset." })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Export to Excel Function
  const handleExportExcel = async () => {
    if (filteredActors.length === 0) {
      toast({ variant: "destructive", title: "Data Kosong", description: "Tidak ada data untuk diekspor." })
      return
    }

    try {
      const ExcelJS = (await import("exceljs")).default
      const workbook = new ExcelJS.Workbook()
      const worksheet = workbook.addWorksheet("Daftar Hadir Terverifikasi")

      worksheet.pageSetup = {
        orientation: "landscape",
        paperSize: 9, // A4
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 }
      }

      // Title rows
      worksheet.mergeCells("A1:K1")
      const titleCell = worksheet.getCell("A1")
      titleCell.value = "DAFTAR HADIR PELAKU USAHA TERVERIFIKASI DINAS KOPERASI DAN UKM"
      titleCell.font = { name: "Arial", size: 14, bold: true, color: { argb: "FF0F172A" } }
      titleCell.alignment = { horizontal: "center", vertical: "middle" }

      worksheet.mergeCells("A2:K2")
      const subTitleCell = worksheet.getCell("A2")
      subTitleCell.value = `Tanggal Ekspor: ${new Date().toLocaleDateString('id-ID', { dateStyle: 'full' })} | Total: ${filteredActors.length} Pelaku Usaha Terverifikasi`
      subTitleCell.font = { name: "Arial", size: 10, italic: true, color: { argb: "FF475569" } }
      subTitleCell.alignment = { horizontal: "center", vertical: "middle" }

      worksheet.addRow([])

      // Header Table
      const headerRow = worksheet.addRow([
        "NO",
        "NAMA LENGKAP",
        "NIK",
        "KATEGORI",
        "USAHA",
        "KOORDINATOR",
        "NO ABSEN",
        "TANGGAL PERTEMUAN",
        "JADWAL SESI",
        "STATUS VERIFIKASI",
        "STATUS KEHADIRAN"
      ])

      headerRow.height = 28
      headerRow.eachCell((cell) => {
        cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFFFFFFF" } }
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FF0284C7" } // Sky-600
        }
        cell.alignment = { vertical: "middle", horizontal: "center" }
        cell.border = {
          top: { style: "thin", color: { argb: "FFCBD5E1" } },
          left: { style: "thin", color: { argb: "FFCBD5E1" } },
          bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
          right: { style: "thin", color: { argb: "FFCBD5E1" } }
        }
      })

      // Column widths
      worksheet.getColumn(1).width = 6
      worksheet.getColumn(2).width = 28
      worksheet.getColumn(3).width = 22
      worksheet.getColumn(4).width = 14
      worksheet.getColumn(5).width = 24
      worksheet.getColumn(6).width = 18
      worksheet.getColumn(7).width = 22
      worksheet.getColumn(8).width = 22
      worksheet.getColumn(9).width = 20
      worksheet.getColumn(10).width = 18
      worksheet.getColumn(11).width = 16

      // Rows Data
      filteredActors.forEach((actor, index) => {
        const attStatus = ((actor as any).attendanceStatus || 'belum_hadir').toUpperCase()
        const attDate = (actor as any).attendanceDate ? formatDateIndoDisplay((actor as any).attendanceDate) : "-"

        const row = worksheet.addRow([
          index + 1,
          actor.fullName ? actor.fullName.toUpperCase() : "-",
          actor.nik ? `'${actor.nik.trim()}` : "-",
          actor.businessCategory || "-",
          actor.businessName || "-",
          normalizeCoordinator(actor.coordinator),
          (actor as any).attendanceNoAbsen || (actor as any).attendanceDesk || "-",
          attDate,
          (actor as any).attendanceSchedule || "-",
          formatVerificationLabel(actor.status),
          attStatus === 'HADIR' ? 'HADIR' : attStatus === 'IZIN' ? 'IZIN' : attStatus === 'SAKIT' ? 'SAKIT' : 'BELUM HADIR'
        ])

        row.height = 22
        row.eachCell((cell, colIndex) => {
          cell.font = { name: "Arial", size: 9 }
          cell.alignment = { 
            vertical: "middle", 
            horizontal: colIndex === 1 || colIndex === 3 || colIndex === 7 || colIndex === 8 || colIndex === 9 || colIndex === 10 || colIndex === 11 ? "center" : "left" 
          }
          cell.border = {
            top: { style: "thin", color: { argb: "FFE2E8F0" } },
            left: { style: "thin", color: { argb: "FFE2E8F0" } },
            bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
            right: { style: "thin", color: { argb: "FFE2E8F0" } }
          }
        })
      })

      const buffer = await workbook.xlsx.writeBuffer()
      const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `DAFTAR_HADIR_TERVERIFIKASI_${new Date().toISOString().split('T')[0]}.xlsx`
      a.click()
      window.URL.revokeObjectURL(url)

      toast({
        title: "Ekspor Berhasil",
        description: "File Excel Daftar Hadir Terverifikasi berhasil diunduh."
      })
    } catch (err) {
      console.error(err)
      toast({ variant: "destructive", title: "Gagal Ekspor", description: "Terjadi kesalahan saat membuat file Excel." })
    }
  }

  // Print Function
  const handlePrint = () => {
    window.print()
  }

  // Loading screen
  if (isUserLoading || isAdminLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <Loader2 className="w-10 h-10 animate-spin text-primary" />
      </div>
    )
  }

  // 6. Security Check / Access Denied Screen (RBAC)
  if (!isAuthorized) {
    return (
      <div className="min-h-[85vh] flex items-center justify-center p-4">
        <Card className="max-w-md w-full border border-destructive/20 shadow-xl bg-white dark:bg-zinc-900 rounded-3xl overflow-hidden text-center p-8 space-y-5">
          <div className="w-20 h-20 mx-auto rounded-full bg-destructive/10 dark:bg-destructive/20 flex items-center justify-center text-destructive">
            <ShieldAlert className="w-10 h-10" />
          </div>
          <div>
            <span className="text-xs font-mono font-bold tracking-widest text-destructive uppercase bg-destructive/10 px-2.5 py-1 rounded-full">
              AKSES DITOLAK (403)
            </span>
            <h1 className="mt-3 text-2xl font-black text-slate-900 dark:text-slate-100">
              Akses Terbatas
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Modul <strong className="text-primary font-bold">Daftar Hadir</strong> ini memiliki proteksi ketat dan hanya dapat diakses oleh Administrator dan Petugas Absensi.
            </p>
          </div>
          <Button 
            onClick={() => window.location.href = '/dashboard'}
            className="w-full bg-primary hover:bg-primary/90 font-bold"
          >
            Kembali ke Dashboard
          </Button>
        </Card>
      </div>
    )
  }

  // ─── TAMPILAN KHUSUS MODE SCANNER NIK (ROLE PETUGAS ABSENSI / ADMIN SCAN MODE) ───
  if (viewMode === 'scanner' || (isPetugasAbsensi && !isAdmin)) {
    return (
      <div className="w-full p-2 sm:p-3 max-w-4xl mx-auto space-y-2.5">
        {/* Top Header Card */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 bg-white dark:bg-zinc-900 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl border border-slate-200 dark:border-zinc-800 shadow-2xs">
          <div className="flex items-center gap-2.5">
            <SidebarTrigger className="text-primary hover:bg-primary/10 transition-colors" />
            <div>
              <div className="flex items-center gap-1.5">
                <span className="p-1 rounded-md bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300">
                  <ScanLine className="w-4 h-4" />
                </span>
                <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-100 font-headline leading-tight">
                  Presensi Kehadiran Pelaku Usaha
                </h1>
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Petugas: <strong className="text-slate-800 dark:text-slate-200">{userProfile?.fullName || user?.email}</strong> 
                <span className="mx-1">•</span>
                <span className="inline-flex items-center px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 uppercase">
                  {isAdmin ? "Administrator" : "Petugas Absensi"}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto justify-end">
            {/* Quick stats mini */}
            <div className="flex items-center gap-1.5 text-xs bg-slate-50 dark:bg-zinc-800/80 px-2.5 py-1 rounded-lg border border-slate-200/80 dark:border-zinc-700">
              <span className="text-slate-500 font-medium text-[11px]">Hadir:</span>
              <span className="font-black text-emerald-600 dark:text-emerald-400">{counts.hadir}</span>
              <span className="text-slate-300 dark:text-zinc-600">/</span>
              <span className="font-bold text-slate-700 dark:text-slate-300">{counts.semua}</span>
            </div>

            {/* Tombol Scan KTP Kamera */}
            <Button
              type="button"
              size="sm"
              onClick={() => setIsKtpScannerOpen(true)}
              className="h-8 text-xs font-bold gap-1 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white shadow-2xs px-2.5"
              title="Buka Kamera untuk Membaca NIK KTP (OCR)"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Scan KTP</span>
            </Button>

            {/* Tombol Buka Layar Landscape Petugas */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => window.open('/cek-daftar-hadir', '_blank')}
              className="h-8 text-xs font-bold gap-1 border-sky-300 text-sky-700 bg-sky-50 hover:bg-sky-100 px-2.5"
              title="Buka Layar Pengecekan Petugas Orientasi Landscape"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Layar Landscape</span>
            </Button>

            {/* Jika admin, bisa beralih kembali ke mode tabel */}
            {isAdmin && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setViewMode('table')}
                className="h-8 text-xs font-bold gap-1 border-slate-300 px-2.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Mode Tabel</span>
              </Button>
            )}
          </div>
        </div>

        {/* ─── PENCARIAN NIK & SCAN KTP (KOMPAK) ─── */}
        <Card className="border border-primary/20 shadow-xs bg-white dark:bg-zinc-900 rounded-xl overflow-hidden">
          <CardContent className="p-2.5 sm:p-3 space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="scanner-nik-input" className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <SearchCheck className="w-3.5 h-3.5 text-primary" />
                <span>Pencarian NIK (Nomor Induk Kependudukan)</span>
              </label>
              <span className="text-[11px] font-mono font-bold text-muted-foreground">
                {scannerNikInput.replace(/\D/g, '').length} / 16 Digit
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Input
                  id="scanner-nik-input"
                  ref={inputScannerRef}
                  type="text"
                  maxLength={50}
                  placeholder="Ketik 16 Digit NIK atau Nama..."
                  value={scannerNikInput}
                  onChange={(e) => {
                    const val = e.target.value
                    setScannerNikInput(val)
                    const clean = val.replace(/\D/g, '')
                    if (clean.length === 16) {
                      handleSearchScanner(clean)
                    } else if (val.trim().length === 0) {
                      setScannerResult(null)
                      setScannerStatus('idle')
                      setSuggestedActors([])
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleSearchScanner()
                    }
                  }}
                  className="h-10 pl-9 pr-14 text-sm sm:text-base font-mono font-bold tracking-wider rounded-lg border-2 border-primary/30 focus-visible:border-primary bg-slate-50/50 dark:bg-zinc-800/50"
                  autoFocus
                />
                <div className="absolute left-2.5 top-1/2 -translate-y-1/2 text-primary">
                  <ScanLine className="w-4 h-4 animate-pulse" />
                </div>

                {scannerNikInput && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleScannerReset}
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-7 px-2 text-xs text-muted-foreground hover:text-slate-900"
                  >
                    Batal
                  </Button>
                )}
              </div>

              <Button
                type="button"
                size="sm"
                onClick={() => handleSearchScanner()}
                className="h-10 px-4 text-xs font-bold bg-primary hover:bg-primary/90 text-white rounded-lg shadow-xs shrink-0"
              >
                <Search className="w-3.5 h-3.5 mr-1" /> Cari
              </Button>

              <Button
                type="button"
                size="sm"
                onClick={() => setIsKtpScannerOpen(true)}
                className="h-10 px-3.5 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white font-bold text-xs rounded-lg shadow-xs gap-1.5 shrink-0"
                title="Buka Kamera untuk Membaca NIK KTP (OCR)"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Scan KTP</span>
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* ─── HASIL PENGECEKAN NIK ─── */}
        {scannerStatus === 'found' && scannerResult && (
          <Card className="border border-slate-200 dark:border-zinc-800 shadow-sm rounded-xl overflow-hidden bg-white dark:bg-zinc-900 animate-in fade-in-50 zoom-in-95 duration-200">
            {/* Status Header Banner */}
            {((scannerResult as any).attendanceStatus === 'hadir') ? (
              <div className="p-2.5 sm:p-3 bg-emerald-600 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 shadow-inner">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-5 h-5 text-white" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-black uppercase tracking-wider bg-white/20 px-2 py-0.5 rounded-full inline-block">
                        STATUS: TELAH HADIR
                      </span>
                      <span className="text-xs sm:text-sm font-black truncate">
                        Pelaku Usaha Sudah Presensi
                      </span>
                    </div>
                    <p className="text-[11px] text-emerald-100 flex items-center gap-1 mt-0.5 truncate">
                      <Clock className="w-3 h-3 shrink-0" />
                      Diverifikasi: <strong>{(scannerResult as any).attendanceUpdatedBy || "Petugas"}</strong> • {formatDateTimeIndo((scannerResult as any).attendanceUpdatedAt)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleScannerCancelHadir(scannerResult)}
                    disabled={isSubmitting}
                    className="h-8 px-2.5 bg-white/10 hover:bg-white/20 text-white border-white/30 text-xs font-bold"
                  >
                    Batal Hadir
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      handleScannerReset();
                      setIsKtpScannerOpen(true);
                    }}
                    className="h-8 px-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold gap-1 shadow-xs border border-white/20"
                    title="Buka Kamera untuk Memindai KTP Berikutnya"
                  >
                    <Camera className="w-3 h-3" />
                    <span>Scan KTP Lain</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleScannerReset}
                    className="h-8 px-2.5 bg-white text-emerald-800 hover:bg-emerald-50 text-xs font-black shadow-xs"
                  >
                    Cari NIK Lain
                  </Button>
                </div>
              </div>
            ) : (
              <div className="p-2.5 sm:p-3 bg-amber-500 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 shadow-inner">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5 text-white" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-black uppercase tracking-wider bg-white/20 px-2 py-0.5 rounded-full inline-block">
                        STATUS: BELUM HADIR
                      </span>
                      <span className="text-xs sm:text-sm font-black truncate">
                        Siap Presensi
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-100 mt-0.5 truncate">
                      Periksa meja & jadwal di bawah, lalu klik tombol Tandai Hadir.
                    </p>
                  </div>
                </div>

                <div className="shrink-0 w-full sm:w-auto flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleScannerMarkHadir(scannerResult)}
                    disabled={isSubmitting}
                    className="w-full sm:w-auto h-9 sm:h-10 px-4 sm:px-5 bg-white text-emerald-800 hover:bg-emerald-50 text-xs sm:text-sm font-black shadow-md gap-1.5"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Check className="w-4 h-4 text-emerald-600" />
                    )}
                    <span>TANDAI HADIR</span>
                  </Button>
                </div>
              </div>
            )}

            <CardContent className="p-2.5 sm:p-3 space-y-2.5">
              {/* Highlight Tiga Kotak: TANGGAL, POSISI MEJA & JADWAL SESI */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {/* Tanggal Pertemuan */}
                <div className="p-2 sm:p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
                    <Calendar className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="text-[9.5px] font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300 block">
                      TANGGAL PERTEMUAN
                    </span>
                    <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100 truncate">
                      {(scannerResult as any).attendanceDate ? (
                        formatDateIndoDisplay((scannerResult as any).attendanceDate)
                      ) : (
                        <span className="text-amber-600 dark:text-amber-400 italic font-semibold">
                          Belum Ditentukan
                        </span>
                      )}
                    </h3>
                  </div>
                </div>
                {/* Nomor Absen */}
                <div className="p-2 sm:p-2.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0 shadow-2xs font-mono font-bold text-xs">
                    #
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="text-[9.5px] font-black uppercase tracking-wider text-sky-700 dark:text-sky-300 block">
                      NO. ABSEN
                    </span>
                    <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100 truncate">
                      {(scannerResult as any).attendanceNoAbsen || (scannerResult as any).attendanceDesk ? (
                        `${(scannerResult as any).attendanceNoAbsen || (scannerResult as any).attendanceDesk}`.toLowerCase().includes("absen")
                          ? `${(scannerResult as any).attendanceNoAbsen || (scannerResult as any).attendanceDesk}`
                          : `No. Absen ${(scannerResult as any).attendanceNoAbsen || (scannerResult as any).attendanceDesk}`
                      ) : (
                        <span className="text-amber-600 dark:text-amber-400 italic font-semibold">
                          Belum Ditentukan
                        </span>
                      )}
                    </h3>
                  </div>
                </div>

                {/* Jadwal Absensi (Sesi) */}
                <div className="p-2 sm:p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="text-[9.5px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-300 block">
                      JADWAL ABSENSI (SESI / WAKTU)
                    </span>
                    <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100 truncate">
                      {(scannerResult as any).attendanceSchedule || (
                        <span className="text-amber-600 dark:text-amber-400 italic font-semibold">
                          Belum Ditentukan
                        </span>
                      )}
                    </h3>
                  </div>
                </div>
              </div>

              {/* Data Lengkap Pelaku Usaha */}
              <div className="border border-slate-200 dark:border-zinc-800 rounded-lg p-2.5 bg-slate-50/60 dark:bg-zinc-800/40 space-y-2">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-700 pb-1">
                  <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-primary" />
                    Biodata Pelaku Usaha
                  </h4>
                  <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[9.5px] font-bold py-0 h-4.5">
                    ✓ Lolos Verifikasi Dinas
                  </Badge>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 text-[10px] font-bold block">NAMA LENGKAP</span>
                    <span className="font-black text-slate-900 dark:text-slate-100 text-xs sm:text-sm block truncate">{scannerResult.fullName}</span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 text-[10px] font-bold block">NOMOR NIK</span>
                    <span className="font-mono font-black text-primary text-xs sm:text-sm tracking-wider block">{scannerResult.nik}</span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 text-[10px] font-bold block">NAMA USAHA</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 block truncate">{scannerResult.businessName || "-"}</span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 text-[10px] font-bold block">BIDANG / KATEGORI</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 block truncate">{scannerResult.businessCategory || "-"}</span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 text-[10px] font-bold block">WILAYAH (KEC / KEL)</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 block truncate">
                      {scannerResult.kecamatan || "-"} / {scannerResult.kelurahan || "-"}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 text-[10px] font-bold block">KOORDINATOR</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 block truncate">{normalizeCoordinator(scannerResult.coordinator) || "-"}</span>
                  </div>

                  <div className="col-span-2 sm:col-span-3">
                    <span className="text-slate-500 dark:text-slate-400 text-[10px] font-bold block">ALAMAT USAHA / DOMISILI</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 block truncate">
                      {scannerResult.address || "-"} {scannerResult.rtRw ? `(${scannerResult.rtRw})` : ""}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bottom Quick Action if not yet hadir */}
              {((scannerResult as any).attendanceStatus !== 'hadir') && (
                <div className="pt-0.5 flex justify-center">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleScannerMarkHadir(scannerResult)}
                    disabled={isSubmitting}
                    className="w-full sm:w-auto h-9 px-6 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm rounded-lg shadow-xs gap-1.5"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    <span>KLIK UNTUK TANDAI HADIR</span>
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* ─── HASIL TIDAK DITEMUKAN ─── */}
        {scannerStatus === 'not_found' && (
          <Card className="border border-destructive/30 bg-destructive/5 p-4 rounded-xl text-center space-y-3">
            <div className="w-10 h-10 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
              <XCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-black text-destructive">
                NIK Tidak Ditemukan!
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 max-w-md mx-auto">
                Nomor <strong className="font-mono font-bold text-slate-900 dark:text-white">"{scannerNikInput}"</strong> tidak terdaftar dalam Daftar Hadir atau belum lolos verifikasi dinas.
              </p>
            </div>

            {/* ── SARAN REKOMENDASI CERDAS (JIKA 1-2 DIGIT SALAH BACA OCR) ── */}
            {suggestedActors.length > 0 && (
              <div className="text-left bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 rounded-xl p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300 font-black text-xs">
                  <Sparkles className="w-3.5 h-3.5 text-amber-600 animate-bounce shrink-0" />
                  <span>Ditemukan Data Sangat Mirip (Kemungkinan Salah Baca OCR):</span>
                </div>
                <div className="space-y-1.5">
                  {suggestedActors.map(({ actor, diffCount, reason }) => (
                    <div 
                      key={actor.id} 
                      className="p-2 bg-white dark:bg-zinc-900 rounded-lg border border-amber-200 dark:border-amber-800/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 shadow-2xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-black text-slate-900 dark:text-slate-100 text-xs">{actor.fullName}</span>
                          <Badge className="bg-amber-100 text-amber-900 border-amber-300 text-[9px] font-bold py-0 h-4">
                            Beda {diffCount} Angka
                          </Badge>
                        </div>
                        <p className="text-xs font-mono font-black text-primary tracking-wide">
                          NIK Database: {actor.nik}
                        </p>
                        <p className="text-[10px] text-amber-800 dark:text-amber-400 font-medium">
                          {reason}
                        </p>
                        <p className="text-[10px] text-muted-foreground truncate">
                          {actor.businessName || "-"} • Kel: {actor.kelurahan || "-"} • Koord: {normalizeCoordinator(actor.coordinator) || "-"}
                        </p>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          setScannerNikInput(actor.nik)
                          handleSearchScanner(actor.nik)
                        }}
                        className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs h-8 px-3 rounded-lg gap-1 shadow-2xs shrink-0"
                      >
                        <Check className="w-3 h-3" />
                        <span>Gunakan Data & Absen</span>
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleScannerReset}
                className="h-8 text-xs font-bold border-destructive/30 text-destructive hover:bg-destructive/10"
              >
                Coba Cari NIK Lain
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  handleScannerReset();
                  setIsKtpScannerOpen(true);
                }}
                className="h-8 text-xs font-bold bg-primary hover:bg-primary/90 text-white gap-1"
              >
                <Camera className="w-3 h-3" />
                <span>Scan Ulang KTP</span>
              </Button>
            </div>
          </Card>
        )}

        {/* ─── IDLE STATE: PETUNJUK & RIWAYAT TERAKHIR ─── */}
        {scannerStatus === 'idle' && (
          <div className="space-y-2.5">
            <Card className="border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-xl p-4 text-center space-y-1.5">
              <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto">
                <SearchCheck className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-black text-slate-800 dark:text-slate-100">
                Pencarian NIK Siap Digunakan
              </h3>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Ketik 16 digit NIK atau klik <strong>Scan KTP</strong> untuk membaca otomatis via kamera KTP (OCR).
              </p>
            </Card>

            {/* Riwayat 5 Presensi Terakhir */}
            {recentOfficerScans.length > 0 && (
              <Card className="border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-1.5">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-emerald-600" />
                    Riwayat Presensi Terakhir
                  </h4>
                  <span className="text-[10px] text-muted-foreground">5 Data Terkini</span>
                </div>

                <div className="space-y-1.5">
                  {recentOfficerScans.map((actor) => (
                    <div 
                      key={actor.id}
                      onClick={() => {
                        setScannerNikInput(actor.nik)
                        handleSearchScanner(actor.nik)
                      }}
                      className="p-2 rounded-lg bg-slate-50 dark:bg-zinc-800/60 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors flex items-center justify-between gap-2.5 cursor-pointer border border-slate-200/60 dark:border-zinc-700"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-black text-xs text-slate-900 dark:text-slate-100 truncate">{actor.fullName}</span>
                          <span className="font-mono text-[10px] text-slate-500 font-bold">({actor.nik})</span>
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 text-[10px] text-muted-foreground">
                          <span>
                            {(actor as any).attendanceNoAbsen || (actor as any).attendanceDesk
                              ? `${(actor as any).attendanceNoAbsen || (actor as any).attendanceDesk}`.toLowerCase().includes("absen")
                                ? `${(actor as any).attendanceNoAbsen || (actor as any).attendanceDesk}`
                                : `No. Absen ${(actor as any).attendanceNoAbsen || (actor as any).attendanceDesk}`
                              : "Tanpa No. Absen"}
                          </span>
                          <span>•</span>
                          <span>{(actor as any).attendanceSchedule || "Tanpa Sesi"}</span>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                          <Check className="w-2.5 h-2.5" />
                          {formatTimeIndo((actor as any).attendanceUpdatedAt)}
                        </span>
                        <p className="text-[9px] text-muted-foreground mt-0.5">
                          Oleh: {(actor as any).attendanceUpdatedBy || "Petugas"}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </div>
        )}

        {/* ─── DIALOG SCAN KTP KAMERA (OCR) ─── */}
        <KtpKkScannerDialog
          open={isKtpScannerOpen}
          onOpenChange={setIsKtpScannerOpen}
          initialMode="ktp"
          onScanComplete={handleKtpScanComplete}
        />
      </div>
    )
  }

  return (
    // ─── TAMPILAN FULL-WIDTH TANPA PADDING KIRI & KANAN (EDGE TO EDGE) ───
    <div className="w-full p-0 space-y-3 pb-8">
      
      {/* ─── Header & Toolbar Menyatu Satu Baris (Persis Layout Gambar 2) ─── */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-3 px-1 sm:px-2 print:hidden">
        
        {/* Sisi Kiri: SidebarTrigger + Judul + Subtitle */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-3">
            <SidebarTrigger className="text-primary hover:bg-primary/10 transition-colors" />
            <h1 className="text-xl sm:text-3xl font-black text-slate-900 dark:text-slate-100 font-headline tracking-tight">
              Daftar Hadir
            </h1>
          </div>
          <p className="text-muted-foreground mt-0.5 text-xs uppercase font-black tracking-widest">
            Presensi & Kehadiran Pelaku Usaha Terverifikasi
          </p>
        </div>

        {/* Sisi Tengah: Tab Pills Kehadiran (Persis Seperti Tab Gambar 2) */}
        <div className="flex items-center gap-2 bg-slate-100 dark:bg-zinc-800/80 p-1 rounded-xl w-full xl:w-auto overflow-x-auto no-scrollbar shadow-2xs">
          {[
            { id: 'semua', label: 'Semua', count: counts.semua },
            { id: 'hadir', label: 'Hadir', count: counts.hadir },
            { id: 'belum_hadir', label: 'Belum Hadir', count: counts.belumHadir },
            { id: 'izin', label: 'Izin', count: counts.izin },
            { id: 'sakit', label: 'Sakit', count: counts.sakit }
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id as any)
                setPageLimit(50)
              }}
              className={cn(
                "flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-[11px] font-black uppercase transition-all whitespace-nowrap",
                activeTab === tab.id 
                  ? "bg-white dark:bg-zinc-900 text-primary shadow-xs" 
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              <span>{tab.label}</span>
              <span className={cn(
                "px-1.5 py-0.5 rounded-full text-[9px] font-bold",
                activeTab === tab.id 
                  ? "bg-primary text-white" 
                  : "bg-slate-200 dark:bg-zinc-700 text-slate-600 dark:text-slate-300"
              )}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* Sisi Kanan: Search Bar & Tombol Aksi */}
        <div className="flex items-center gap-2 w-full xl:w-auto flex-wrap">
          {/* Input Search seperti Gambar 2 */}
          <div className="relative w-full sm:w-56">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              placeholder="Cari..."
              className="flex h-10 w-full rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 pl-9 text-xs text-slate-900 dark:text-slate-100 placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shadow-2xs"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* Tombol Mode Scan KTP Kamera (OCR) */}
          <Button
            type="button"
            size="sm"
            onClick={() => setIsKtpScannerOpen(true)}
            className="h-10 px-3.5 text-xs font-bold bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white gap-1.5 shadow-2xs rounded-xl transition-all"
            title="Scan NIK KTP menggunakan Kamera (OCR)"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Scan KTP</span>
          </Button>

          {/* Tombol Mode Scan NIK (Pencarian 1 Kolom Petugas) */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setViewMode('scanner')}
            className="h-10 px-3 text-xs font-bold border-primary text-primary hover:bg-primary/10 gap-1.5 shadow-2xs"
            title="Buka Mode Pencarian NIK (Petugas Absensi)"
          >
            <ScanLine className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Mode Scan NIK</span>
          </Button>

          {/* Tombol Layar Landscape Petugas */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => window.open('/cek-daftar-hadir', '_blank')}
            className="h-10 px-3 text-xs font-bold border-sky-300 text-sky-700 bg-sky-50 hover:bg-sky-100 gap-1.5 shadow-2xs"
            title="Buka Layar Pengecekan Petugas Orientasi Landscape"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Layar Landscape</span>
          </Button>

          {/* Tombol Cetak Presensi */}
          <Button
            variant="outline"
            size="sm"
            onClick={handlePrint}
            className="h-10 px-3 text-xs font-bold border-slate-300 dark:border-zinc-700 gap-1.5 shadow-2xs"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cetak</span>
          </Button>

          {/* Tombol Ekspor Excel */}
          <Button
            size="sm"
            onClick={handleExportExcel}
            className="h-10 px-3 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 shadow-2xs"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Ekspor</span>
          </Button>

          {/* Tombol Import Excel Jadwal & No Absen */}
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setShowImportExcelModal(true)
              setImportSummary(null)
              setImportExcelFile(null)
            }}
            className="h-10 px-3 text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white gap-1.5 shadow-2xs"
            title="Import Excel untuk membagi Jadwal Pertemuan & Nomor Absen berdasarkan NIK (Kolom A) dan No. Absen (Kolom B mulai B2)"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>Import Excel</span>
          </Button>

          {/* Tombol Buka/Tutup Sensor NIK Global */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowAllNik(!showAllNik)}
            className={cn(
              "h-10 px-3 text-xs font-bold gap-1.5 shadow-2xs",
              showAllNik 
                ? "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-700" 
                : "border-slate-300 dark:border-zinc-700"
            )}
            title="Buka / Sensor Semua NIK"
          >
            {showAllNik ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{showAllNik ? "Sensor NIK" : "Buka NIK"}</span>
          </Button>

          {/* Batch Mark All */}
          <Button
            type="button"
            size="sm"
            onClick={() => setShowMarkAllDialog(true)}
            disabled={filteredActors.length === 0 || isSubmitting}
            className="h-10 px-3 text-xs font-bold bg-primary hover:bg-primary/90 text-white gap-1.5 shadow-2xs"
            title="Tandai Hadir Semua Yang Tampil"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Hadir Semua ({filteredActors.length})</span>
          </Button>

          {/* Reset Kehadiran (Khusus Admin) */}
          {isAdmin && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setShowResetDialog(true)}
              disabled={isSubmitting}
              className="h-10 w-10 text-destructive hover:bg-destructive/10"
              title="Reset seluruh presensi"
            >
              <RotateCcw className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>

      {/* ─── BARIS FILTER OPERASIONAL: FILTER MEJA, SESI, KECAMATAN & TOMBOL ATUR JADWAL ─── */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-2 py-1.5 bg-slate-50/90 dark:bg-zinc-800/50 rounded-xl border border-slate-200/80 dark:border-zinc-800 print:hidden mx-1 sm:mx-2">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {/* Filter No Absen */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
              <span className="font-mono font-bold text-sky-600 text-xs">#</span>
              <span>No. Absen:</span>
            </span>
            <select
              value={selectedDeskFilter}
              onChange={(e) => {
                setSelectedDeskFilter(e.target.value)
                setPageLimit(50)
              }}
              className="h-8 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer shadow-2xs"
            >
              <option value="semua">Semua No. Absen {distinctDesks.length === 0 ? "(Kosong)" : `(${distinctDesks.length})`}</option>
              {distinctDesks.map(desk => (
                <option key={desk} value={desk}>
                  {desk.toLowerCase().includes("absen") || desk.toLowerCase().includes("no.") ? desk : `No. ${desk}`}
                </option>
              ))}
              <option value="belum_diatur">-- Belum Ditentukan No. Absen --</option>
            </select>
          </div>

          {/* Filter Sesi / Jadwal Waktu */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
              <Clock className="w-3 h-3 text-amber-600" />
              <span>Sesi:</span>
            </span>
            <select
              value={selectedScheduleFilter}
              onChange={(e) => {
                setSelectedScheduleFilter(e.target.value)
                setPageLimit(50)
              }}
              className="h-8 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer shadow-2xs"
            >
              <option value="semua">Semua Sesi {distinctSchedules.length === 0 ? "(Kosong)" : `(${distinctSchedules.length})`}</option>
              {distinctSchedules.map(sch => (
                <option key={sch} value={sch}>{sch}</option>
              ))}
              <option value="belum_diatur">-- Belum Terjadwal Sesi --</option>
            </select>
          </div>

          {/* Filter Tanggal Pertemuan */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
              <Calendar className="w-3 h-3 text-indigo-600" />
              <span>Tanggal:</span>
            </span>
            <select
              value={selectedDateFilter}
              onChange={(e) => {
                setSelectedDateFilter(e.target.value)
                setPageLimit(50)
              }}
              className="h-8 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer shadow-2xs"
            >
              <option value="semua">Semua Tanggal {distinctDates.length === 0 ? "(Kosong)" : `(${distinctDates.length})`}</option>
              {distinctDates.map(date => (
                <option key={date} value={date}>{formatDateIndoDisplay(date)}</option>
              ))}
              <option value="belum_diatur">-- Belum Ditentukan Tanggal --</option>
            </select>
          </div>

          {/* Filter Kecamatan */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
              <Building2 className="w-3 h-3 text-slate-500" />
              <span>Kecamatan:</span>
            </span>
            <select
              value={selectedKecamatanFilter}
              onChange={(e) => {
                setSelectedKecamatanFilter(e.target.value)
                setPageLimit(50)
              }}
              className="h-8 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer shadow-2xs"
            >
              <option value="semua">Semua Kecamatan</option>
              <option value="Tanjungpinang Barat">Tanjungpinang Barat</option>
              <option value="Tanjungpinang Timur">Tanjungpinang Timur</option>
              <option value="Bukit Bestari">Bukit Bestari</option>
              <option value="Tanjungpinang Kota">Tanjungpinang Kota</option>
            </select>
          </div>

          {/* Filter Koordinator */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
              <Users className="w-3 h-3 text-emerald-600" />
              <span>Koordinator:</span>
            </span>
            <select
              value={selectedCoordinatorFilter}
              onChange={(e) => {
                setSelectedCoordinatorFilter(e.target.value)
                setPageLimit(50)
              }}
              className="h-8 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer shadow-2xs max-w-[150px] truncate"
            >
              <option value="semua">Semua Koordinator</option>
              {coordinatorStats.map(c => (
                <option key={c.name} value={c.name}>{c.name} ({c.count})</option>
              ))}
            </select>
          </div>

          {/* Reset Active Filter */}
          {(selectedDeskFilter !== 'semua' || selectedScheduleFilter !== 'semua' || selectedDateFilter !== 'semua' || selectedKecamatanFilter !== 'semua' || selectedCoordinatorFilter !== 'semua') && (
            <button
              onClick={() => {
                setSelectedDeskFilter('semua')
                setSelectedScheduleFilter('semua')
                setSelectedDateFilter('semua')
                setSelectedKecamatanFilter('semua')
                setSelectedCoordinatorFilter('semua')
              }}
              className="text-[11px] font-bold text-rose-600 hover:text-rose-700 underline px-1 cursor-pointer"
            >
              Reset Filter
            </button>
          )}
        </div>

        {/* Tombol Aksi Sesi & Meja */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Tombol Aksi: Tambah Tanggal */}
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setNewDateInput(new Date().toISOString().split("T")[0])
              setShowAddDateModal(true)
            }}
            className="h-8 px-2.5 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white gap-1 rounded-lg cursor-pointer shadow-2xs"
            title="Tambah / Atur Tanggal Pertemuan"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>+ Tambah Tanggal</span>
          </Button>

          {/* Tombol Aksi: Tambah Sesi */}
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setNewSessionInput("")
              setShowAddSessionModal(true)
            }}
            className="h-8 px-2.5 text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white gap-1 rounded-lg cursor-pointer shadow-2xs"
            title="Tambah Sesi Kehadiran"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+ Tambah Sesi</span>
          </Button>

          {/* Tombol Aksi: Tambah No Absen */}
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setNewDeskInput("")
              setShowAddDeskModal(true)
            }}
            className="h-8 px-2.5 text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white gap-1 rounded-lg cursor-pointer shadow-2xs"
            title="Tambah Nomor Absen / Posisi Absensi"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+ Tambah No. Absen</span>
          </Button>

          {/* Tombol Aksi: Kosongkan Tanggal */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowClearDateDialog(true)}
            className="h-8 px-2 text-xs font-bold border-rose-300 text-rose-600 hover:bg-rose-50 dark:border-rose-800 dark:hover:bg-rose-950/40 gap-1 rounded-lg cursor-pointer shadow-2xs"
            title="Kosongkan seluruh tanggal pertemuan peserta"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Kosongkan Tanggal</span>
          </Button>

          {/* Tombol Aksi: Kosongkan Sesi */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowClearScheduleDialog(true)}
            className="h-8 px-2 text-xs font-bold border-rose-300 text-rose-600 hover:bg-rose-50 dark:border-rose-800 dark:hover:bg-rose-950/40 gap-1 rounded-lg cursor-pointer shadow-2xs"
            title="Kosongkan seluruh sesi kehadiran peserta"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Kosongkan Sesi</span>
          </Button>

          {/* Tombol Aksi: Kosongkan No Absen */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowClearDeskDialog(true)}
            className="h-8 px-2 text-xs font-bold border-rose-300 text-rose-600 hover:bg-rose-50 dark:border-rose-800 dark:hover:bg-rose-950/40 gap-1 rounded-lg cursor-pointer shadow-2xs"
            title="Kosongkan seluruh nomor absen peserta"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Kosongkan No. Absen</span>
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={() => setShowScheduleModal(true)}
            className="h-8 px-3 text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white gap-1.5 shadow-2xs rounded-lg cursor-pointer"
            title="Buka pengaturan pembagian jadwal & nomor absen presensi"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Atur Jadwal & No. Absen</span>
          </Button>
        </div>
      </div>

      {/* ─── Header Resmi Dokumen Saat Dicetak (Print Only) ─── */}
      <div className="hidden print:block text-center pb-4 mb-4 border-b-2 border-black">
        <h2 className="text-base font-black uppercase tracking-wider">PEMERINTAH KOTA TANJUNGPINANG</h2>
        <h3 className="text-lg font-black uppercase tracking-wider">DINAS KOPERASI DAN USAHA KECIL MENENGAH</h3>
        <p className="text-xs text-slate-600">Sistem Informasi Manajemen Pelaku Usaha (SIMPU) • Lembar Daftar Hadir</p>
        <div className="mt-2 text-xs font-bold uppercase underline">
          DAFTAR HADIR PESERTA / PELAKU USAHA TERVERIFIKASI
        </div>
        <p className="text-[10px] text-slate-500 mt-1">Dicetak pada: {new Date().toLocaleDateString('id-ID', { dateStyle: 'full' })}</p>
      </div>

      {/* ─── TABEL UTAMA: PERSIS SEPERTI GAMBAR 1 (MENYELURUH FULL-WIDTH DENGAN KOLOM JADWAL & MEJA) ─── */}
      <div className="w-full p-0 m-0 overflow-x-auto bg-white dark:bg-zinc-900 border-y border-slate-200/90 dark:border-zinc-800 shadow-2xs">
        {((isActorsLoading && isFastLoading) && verifiedActorsList.length === 0) ? (
          <div className="p-4 space-y-3 bg-white dark:bg-zinc-900">
            <div className="flex justify-between items-center py-2 px-1">
              <Skeleton className="h-5 w-44 rounded-md" />
              <Skeleton className="h-8 w-28 rounded-lg" />
            </div>
            {[...Array(8)].map((_, i) => (
              <div key={i} className="flex items-center gap-3 py-3 border-b border-slate-100 dark:border-zinc-800">
                <Skeleton className="h-4 w-7 rounded" />
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-4 w-48 rounded" />
                  <Skeleton className="h-3 w-32 rounded" />
                </div>
                <Skeleton className="h-4 w-28 rounded hidden sm:block" />
                <Skeleton className="h-6 w-20 rounded-full" />
                <Skeleton className="h-8 w-24 rounded-xl" />
              </div>
            ))}
          </div>
        ) : filteredActors.length === 0 ? (
          <div className="py-20 text-center text-muted-foreground text-xs font-bold uppercase tracking-wider">
            Tidak ada data pelaku usaha terverifikasi pada filter ini.
          </div>
        ) : (
          <table className="w-full text-xs border-collapse table-auto sm:table-fixed">
            {/* Header Tabel Persis Desain Gambar 1 */}
            <thead className="bg-[#E5E7EB] dark:bg-zinc-800 text-slate-900 dark:text-slate-100 border-b border-slate-300 dark:border-zinc-700">
              <tr className="divide-x divide-slate-300 dark:divide-zinc-700">
                <th className="w-[3.5%] text-center font-bold text-[11px] uppercase py-2.5 px-1">NO</th>
                <th className="w-[14%] text-center font-bold text-[11px] uppercase py-2.5 px-2 leading-tight">NAMA<br/>LENGKAP</th>
                <th className="w-[12%] text-center font-bold text-[11px] uppercase py-2.5 px-1.5">NIK</th>
                <th className="w-[8%] text-center font-bold text-[11px] uppercase py-2.5 px-1">KATEGORI</th>
                <th className="w-[13.5%] text-center font-bold text-[11px] uppercase py-2.5 px-2">USAHA</th>
                <th className="w-[8%] text-center font-bold text-[11px] uppercase py-2.5 px-1">KOORDINATOR</th>
                <th className="w-[15%] text-center font-bold text-[11px] uppercase py-2.5 px-1 leading-tight">TANGGAL, SESI & NO. ABSEN</th>
                <th className="w-[10%] text-center font-bold text-[11px] uppercase py-2.5 px-1 leading-tight">STATUS<br/>VERIFIKASI</th>
                <th className="w-[9%] text-center font-bold text-[11px] uppercase py-2.5 px-1">KEHADIRAN</th>
                <th className="w-[8%] text-center font-bold text-[11px] uppercase py-2.5 px-1">AKSI</th>
                <th className="w-28 font-bold text-[11px] uppercase py-2.5 text-center hidden print:table-cell">TANDA TANGAN</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
              {filteredActors.slice(0, pageLimit).map((actor, index) => {
                const attStatus = ((actor as any).attendanceStatus || 'belum_hadir') as AttendanceStatus
                const isHadir = attStatus === 'hadir'
                const officer = (actor as any).attendanceUpdatedBy
                const time = (actor as any).attendanceUpdatedAt
                const notes = (actor as any).attendanceNotes
                const desk = (actor as any).attendanceNoAbsen || (actor as any).attendanceDesk
                const schedule = (actor as any).attendanceSchedule
                const attDate = (actor as any).attendanceDate
                const rawCoord = (actor.coordinator || "").toUpperCase()
                const isHoldOrPending = rawCoord.includes("HOLD") || rawCoord.includes("PENDING")

                return (
                  <tr 
                    key={actor.id} 
                    className={cn(
                      "hover:bg-primary/5 transition-colors divide-x divide-slate-200 dark:divide-zinc-800",
                      isHadir ? "bg-emerald-50/25 dark:bg-emerald-950/20" : "even:bg-slate-50/40 dark:even:zinc-900/40"
                    )}
                  >
                    {/* 1. NO */}
                    <td className="py-2.5 px-1 text-center font-bold text-xs text-slate-500">
                      {index + 1}
                    </td>

                    {/* 2. NAMA LENGKAP */}
                    <td className="py-2.5 px-2 font-bold text-slate-900 dark:text-slate-100 uppercase text-xs break-words leading-snug overflow-hidden">
                      {actor.fullName || "-"}
                    </td>

                    {/* 3. NIK */}
                    <td className="py-2.5 px-1.5 text-center font-mono text-xs overflow-hidden">
                      <div className="inline-flex items-center gap-1 bg-slate-100/90 dark:bg-zinc-800 px-1.5 py-0.5 rounded border border-slate-200 dark:border-zinc-700 max-w-full">
                        <span className="font-bold text-slate-700 dark:text-slate-200 text-[11px] whitespace-nowrap">
                          {formatMaskedNik(actor.nik, actor.id)}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleSingleNik(actor.id)}
                          className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors print:hidden cursor-pointer shrink-0"
                          title={unmaskedNiks[actor.id] ? "Sensor NIK" : "Buka Sensor NIK"}
                        >
                          {unmaskedNiks[actor.id] ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyNik(actor.nik)}
                          className="p-0.5 rounded text-slate-400 hover:text-primary transition-colors print:hidden cursor-pointer shrink-0"
                          title="Salin NIK"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                      </div>
                    </td>

                    {/* 4. KATEGORI */}
                    <td className="py-2.5 px-1 text-center overflow-hidden">
                      <span 
                        className="inline-block max-w-full bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-slate-300 font-bold px-1.5 py-0.5 rounded text-[9.5px] uppercase tracking-wider truncate"
                        title={actor.businessCategory || "-"}
                      >
                        {formatCategoryBadge(actor.businessCategory)}
                      </span>
                    </td>

                    {/* 5. USAHA */}
                    <td className="py-2.5 px-2 overflow-hidden">
                      <div className="space-y-0.5 break-words">
                        <p className="font-semibold text-xs text-slate-800 dark:text-slate-200 uppercase leading-snug break-words" title={actor.businessName || "-"}>
                          {actor.businessName || "-"}
                        </p>
                        {actor.kelurahan && (
                          <p className="text-[10px] text-slate-400 flex items-center gap-0.5 truncate" title={actor.kelurahan}>
                            <MapPin className="w-2.5 h-2.5 inline shrink-0" /> {actor.kelurahan}
                          </p>
                        )}
                      </div>
                    </td>

                    {/* 6. KOORDINATOR */}
                    <td className="py-2.5 px-1 text-center font-bold text-xs uppercase text-slate-700 dark:text-slate-300 overflow-hidden">
                      {isHoldOrPending ? (
                        <span 
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950 dark:text-amber-300 cursor-pointer max-w-full truncate"
                          onClick={() => {
                            setNotesModalActor(actor)
                            setCustomStatus(attStatus)
                            setCustomNotes(notes || "")
                            setCustomDesk(desk || "")
                            setCustomSchedule(schedule || "")
                            setCustomCoordinator(actor.coordinator || "")
                          }}
                          title="Label arsip (Klik untuk sesuaikan koordinator)"
                        >
                          <AlertTriangle className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                          <span className="truncate">{normalizeCoordinator(actor.coordinator)}</span>
                        </span>
                      ) : (
                        <span className="truncate block max-w-full" title={normalizeCoordinator(actor.coordinator)}>
                          {normalizeCoordinator(actor.coordinator)}
                        </span>
                      )}
                    </td>

                    {/* 7. JADWAL, TANGGAL & POSISI ABSENSI (MEJA) */}
                    <td className="py-2 px-1 text-center">
                      <div className="inline-flex flex-col items-center gap-1 max-w-full">
                        {/* Tanggal Pertemuan Badge */}
                        {attDate ? (
                          <span 
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9.5px] font-bold bg-indigo-50 text-indigo-900 border border-indigo-200 dark:bg-indigo-950/70 dark:text-indigo-300 dark:border-indigo-800 whitespace-nowrap cursor-pointer hover:bg-indigo-100 transition-colors"
                            onClick={() => {
                              setNotesModalActor(actor)
                              setCustomStatus(attStatus)
                              setCustomNotes(notes || "")
                              setCustomDesk(desk || "")
                              setCustomSchedule(schedule || "")
                              setCustomDate(attDate || "")
                              setCustomCoordinator(actor.coordinator || "")
                            }}
                            title="Klik untuk ubah Tanggal / Jadwal"
                          >
                            <Calendar className="w-2.5 h-2.5 text-indigo-600 shrink-0" />
                            <span className="truncate max-w-[130px]">{formatDateIndoShort(attDate)}</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setNotesModalActor(actor)
                              setCustomStatus(attStatus)
                              setCustomNotes(notes || "")
                              setCustomDesk(desk || "")
                              setCustomSchedule(schedule || "")
                              setCustomDate("")
                              setCustomCoordinator(actor.coordinator || "")
                            }}
                            className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 hover:text-indigo-600 font-medium transition-colors cursor-pointer"
                            title="Klik untuk tentukan tanggal pertemuan"
                          >
                            <span>+ Atur Tanggal</span>
                          </button>
                        )}

                        {/* No. Absen Badge */}
                        {desk ? (
                          <span 
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-sky-50 text-sky-800 border border-sky-200 dark:bg-sky-950/70 dark:text-sky-300 dark:border-sky-800 whitespace-nowrap cursor-pointer hover:bg-sky-100 transition-colors"
                            onClick={() => {
                              setNotesModalActor(actor)
                              setCustomStatus(attStatus)
                              setCustomNotes(notes || "")
                              setCustomDesk(desk || "")
                              setCustomSchedule(schedule || "")
                              setCustomDate(attDate || "")
                              setCustomCoordinator(actor.coordinator || "")
                            }}
                            title="Klik untuk ubah No. Absen / Jadwal"
                          >
                            <span className="text-[10px] font-black text-sky-600">#</span>
                            <span className="truncate max-w-[130px] font-mono font-bold">
                              {desk.toLowerCase().includes("absen") || desk.toLowerCase().includes("no.") 
                                ? desk 
                                : `No. Absen ${desk}`}
                            </span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setNotesModalActor(actor)
                              setCustomStatus(attStatus)
                              setCustomNotes(notes || "")
                              setCustomDesk("")
                              setCustomSchedule(schedule || "")
                              setCustomDate(attDate || "")
                              setCustomCoordinator(actor.coordinator || "")
                            }}
                            className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 hover:text-primary font-medium transition-colors cursor-pointer"
                            title="Klik untuk tentukan nomor absen"
                          >
                            <span>+ Atur No. Absen</span>
                          </button>
                        )}

                        {/* Jadwal / Sesi Badge */}
                        {schedule ? (
                          <span 
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9.5px] font-bold bg-amber-50 text-amber-900 border border-amber-200 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800 whitespace-nowrap cursor-pointer hover:bg-amber-100 transition-colors"
                            onClick={() => {
                              setNotesModalActor(actor)
                              setCustomStatus(attStatus)
                              setCustomNotes(notes || "")
                              setCustomDesk(desk || "")
                              setCustomSchedule(schedule || "")
                              setCustomDate(attDate || "")
                              setCustomCoordinator(actor.coordinator || "")
                            }}
                            title="Klik untuk ubah Meja / Jadwal"
                          >
                            <Clock className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                            <span className="truncate max-w-[130px]">{schedule}</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setNotesModalActor(actor)
                              setCustomStatus(attStatus)
                              setCustomNotes(notes || "")
                              setCustomDesk(desk || "")
                              setCustomSchedule("")
                              setCustomDate(attDate || "")
                              setCustomCoordinator(actor.coordinator || "")
                            }}
                            className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 hover:text-primary font-medium transition-colors cursor-pointer"
                            title="Klik untuk tentukan sesi"
                          >
                            <span>+ Atur Sesi</span>
                          </button>
                        )}
                      </div>
                    </td>

                    {/* 8. STATUS VERIFIKASI */}
                    <td className="py-2.5 px-1 text-center whitespace-nowrap">
                      <VerificationBadge status={actor.status} />
                    </td>

                    {/* 9. KEHADIRAN (Badge + Waktu & Petugas) */}
                    <td className="py-2.5 px-1 text-center">
                      <div className="inline-flex flex-col items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleQuickToggleHadir(actor)}
                          className="focus:outline-hidden transition-transform active:scale-95 print:pointer-events-none cursor-pointer"
                          title="Klik untuk mengubah Hadir/Belum Hadir"
                        >
                          <AttendanceBadge status={attStatus} />
                        </button>
                        {time && (
                          <div className="flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                              {formatTimeIndo(time)}
                            </span>
                            {officer && <span className="truncate max-w-[80px]" title={officer}>• {officer}</span>}
                          </div>
                        )}
                        {notes && (
                          <span className="text-[9.5px] italic text-slate-500 max-w-[110px] truncate" title={notes}>
                            &ldquo;{notes}&rdquo;
                          </span>
                        )}
                      </div>
                    </td>

                    {/* 10. AKSI */}
                    <td className="py-2.5 px-1 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          size="sm"
                          variant={isHadir ? "outline" : "default"}
                          onClick={() => handleQuickToggleHadir(actor)}
                          className={cn(
                            "h-7 px-2 text-xs font-bold gap-1 rounded-lg cursor-pointer",
                            isHadir 
                              ? "border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-zinc-700 dark:text-slate-300 dark:hover:bg-zinc-800"
                              : "bg-emerald-600 hover:bg-emerald-700 text-white"
                          )}
                        >
                          {isHadir ? (
                            <>
                              <RotateCcw className="w-3 h-3" />
                              <span>Batal</span>
                            </>
                          ) : (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Hadir</span>
                            </>
                          )}
                        </Button>

                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => {
                            setNotesModalActor(actor)
                            setCustomStatus(attStatus)
                            setCustomNotes(notes || "")
                            setCustomDesk(desk || "")
                            setCustomSchedule(schedule || "")
                            setCustomCoordinator(actor.coordinator || "")
                          }}
                          className="h-7 w-7 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                          title="Atur Catatan, Meja, Sesi & Opsi Kehadiran"
                        >
                          <FileText className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </td>

                    {/* Kolom Tanda Tangan Cetak (Print View Only) */}
                    <td className="py-2.5 text-center hidden print:table-cell text-xs text-slate-400 border border-black h-10">
                      {isHadir ? "HADIR" : "................"}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}

        {/* Pagination / Tampilkan Lebih Banyak Data */}
        {filteredActors.length > pageLimit && (
          <div className="p-4 flex justify-center border-t border-slate-100 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/50 print:hidden">
            <Button
              variant="outline"
              onClick={() => setPageLimit(prev => prev + 50)}
              className="text-xs font-bold border-primary text-primary hover:bg-primary/10 cursor-pointer"
            >
              Tampilkan 50 Data Lagi (Menampilkan {Math.min(pageLimit, filteredActors.length)} dari {filteredActors.length})
            </Button>
          </div>
        )}
      </div>

      {/* ─── MODAL DIALOG 1: ATUR JADWAL & POSISI ABSENSI MASSAL (BATCH) ─── */}
      <Dialog open={showScheduleModal} onOpenChange={setShowScheduleModal}>
        <DialogContent className="max-w-2xl rounded-2xl p-5 sm:p-6 max-h-[92vh] overflow-y-auto">
          <DialogHeader className="pr-8">
            <DialogTitle className="text-primary font-black uppercase text-sm sm:text-base flex items-center gap-2">
              <Calendar className="w-5 h-5 text-sky-600 shrink-0" />
              <span>Pengaturan Jadwal & Posisi Absensi</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 mt-1">
              Bagikan kuota <strong>{verifiedActorsList.length} pelaku usaha terverifikasi</strong> ke dalam posisi meja loket dan sesi kedatangan agar proses presensi tertib dan lancar.
            </DialogDescription>
          </DialogHeader>

          <Tabs value={batchTab} onValueChange={setBatchTab} className="w-full mt-2">
            <TabsList className="grid grid-cols-2 sm:grid-cols-4 w-full bg-slate-100 dark:bg-zinc-800 h-auto p-1 gap-1">
              <TabsTrigger value="auto_kecamatan" className="text-xs font-bold py-1.5">1. Per Kecamatan</TabsTrigger>
              <TabsTrigger value="by_coordinator" className="text-xs font-bold py-1.5">2. Per Koordinator</TabsTrigger>
              <TabsTrigger value="even_sessions" className="text-xs font-bold py-1.5">3. Bagi Rata Sesi</TabsTrigger>
              <TabsTrigger value="custom_filter" className="text-xs font-bold py-1.5">4. Data Terfilter</TabsTrigger>
            </TabsList>

            {/* TAB 1: Pembagian Otomatis Berdasarkan 4 Kecamatan */}
            <TabsContent value="auto_kecamatan" className="space-y-4 pt-3">
              <div className="bg-sky-50 dark:bg-sky-950/40 p-3.5 rounded-xl border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200 space-y-2">
                <p className="font-bold">
                  Sistem akan otomatis mengelompokkan peserta ke 4 Meja sesuai Kecamatan:
                </p>
                <div className="grid grid-cols-2 gap-2 text-[11px] font-medium">
                  <div className="bg-white dark:bg-zinc-900 p-2 rounded-lg border border-sky-100 dark:border-zinc-700">
                    <strong className="text-sky-700 block">Meja 1:</strong> Kec. Tanjungpinang Barat
                  </div>
                  <div className="bg-white dark:bg-zinc-900 p-2 rounded-lg border border-sky-100 dark:border-zinc-700">
                    <strong className="text-sky-700 block">Meja 2:</strong> Kec. Tanjungpinang Timur
                  </div>
                  <div className="bg-white dark:bg-zinc-900 p-2 rounded-lg border border-sky-100 dark:border-zinc-700">
                    <strong className="text-sky-700 block">Meja 3:</strong> Kec. Bukit Bestari
                  </div>
                  <div className="bg-white dark:bg-zinc-900 p-2 rounded-lg border border-sky-100 dark:border-zinc-700">
                    <strong className="text-sky-700 block">Meja 4:</strong> Kec. Tanjungpinang Kota
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Tetapkan Sesi Waktu Default (Opsional)
                </label>
                <select
                  value={batchSessionName}
                  onChange={(e) => setBatchSessionName(e.target.value)}
                  className="w-full h-9 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-xs font-semibold"
                >
                  <option value="">-- Jangan Ubah Sesi Waktu --</option>
                  <option value="Sesi 1 (08.00 - 10.00 WIB)">Sesi 1 (08.00 - 10.00 WIB)</option>
                  <option value="Sesi 2 (10.00 - 12.00 WIB)">Sesi 2 (10.00 - 12.00 WIB)</option>
                  <option value="Sesi 3 (13.00 - 15.00 WIB)">Sesi 3 (13.00 - 15.00 WIB)</option>
                  <option value="Sesi 4 (15.00 - 17.00 WIB)">Sesi 4 (15.00 - 17.00 WIB)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Tetapkan Tanggal Pertemuan Default (Opsional)
                </label>
                <div className="flex items-center gap-1.5">
                  <Input
                    type="date"
                    value={/^\d{4}-\d{2}-\d{2}$/.test(batchDate) ? batchDate : ""}
                    onChange={(e) => setBatchDate(e.target.value)}
                    className="text-xs h-9 font-medium w-auto cursor-pointer"
                  />
                  <Input
                    type="text"
                    value={batchDate}
                    onChange={(e) => setBatchDate(e.target.value)}
                    placeholder="Pilih atau ketik tanggal pertemuan..."
                    className="text-xs h-9 font-medium flex-1"
                  />
                </div>
              </div>

              <Button
                type="button"
                disabled={isSubmitting}
                onClick={() => executeAutoDistrictAssignment(batchSessionName, batchDate)}
                className="w-full bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs h-10 gap-2 cursor-pointer shadow-sm"
              >
                {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Layers className="w-4 h-4" />}
                Terapkan Pembagian Meja Otomatis (4 Kecamatan)
              </Button>
            </TabsContent>

            {/* TAB 2: Pembagian Berdasarkan Koordinator */}
            <TabsContent value="by_coordinator" className="space-y-4 pt-3">
              <div className="bg-emerald-50 dark:bg-emerald-950/40 p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 space-y-1.5">
                <p className="font-bold flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-emerald-700" />
                  <span>Pembagian Posisi Meja & Sesi Berdasarkan Koordinator:</span>
                </p>
                <p className="text-[11px] leading-relaxed">
                  Pilih koordinator penanggung jawab di bawah untuk menetapkan meja loket absensi dan sesi kedatangan rombongan peserta mereka.
                </p>
              </div>

              {/* Form Input Per Koordinator */}
              <div className="space-y-3 bg-white dark:bg-zinc-900 p-3 rounded-xl border border-slate-200 dark:border-zinc-800">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Pilih Koordinator ({coordinatorStats.length} Koordinator Aktif)
                  </label>
                  <select
                    value={selectedBatchCoord}
                    onChange={(e) => {
                      const name = e.target.value
                      setSelectedBatchCoord(name)
                      const stat = coordinatorStats.find(c => c.name === name)
                      if (stat?.desks[0]) setBatchCoordDesk(stat.desks[0])
                      if (stat?.schedules[0]) setBatchCoordSchedule(stat.schedules[0])
                    }}
                    className="w-full h-9 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-xs font-bold text-slate-900 dark:text-slate-100"
                  >
                    <option value="">-- Pilih Salah Satu Koordinator --</option>
                    {coordinatorStats.map(c => (
                      <option key={c.name} value={c.name}>
                        {c.name} ({c.count} orang)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Posisi Meja / Loket</label>
                    <Input
                      value={batchCoordDesk}
                      onChange={(e) => setBatchCoordDesk(e.target.value)}
                      placeholder="Contoh: Meja 1 atau Loket A"
                      className="text-xs h-9 font-medium"
                    />
                    <div className="flex flex-wrap gap-1">
                      {["Meja 1", "Meja 2", "Meja 3", "Meja 4", "Meja 5"].map(m => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setBatchCoordDesk(m)}
                          className="text-[9px] font-bold bg-slate-100 dark:bg-zinc-800 hover:bg-sky-100 hover:text-sky-800 px-1.5 py-0.5 rounded cursor-pointer transition-colors"
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Jadwal / Sesi Waktu</label>
                    <Input
                      value={batchCoordSchedule}
                      onChange={(e) => setBatchCoordSchedule(e.target.value)}
                      placeholder="Contoh: Sesi 1 (08.00 - 10.00 WIB)"
                      className="text-xs h-9 font-medium"
                    />
                    <div className="flex flex-wrap gap-1">
                      {["Sesi 1 (08.00 - 10.00 WIB)", "Sesi 2 (10.00 - 12.00 WIB)", "Sesi 3 (13.00 - 15.00 WIB)"].map(s => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setBatchCoordSchedule(s)}
                          className="text-[9px] font-bold bg-slate-100 dark:bg-zinc-800 hover:bg-amber-100 hover:text-amber-900 px-1.5 py-0.5 rounded cursor-pointer transition-colors"
                        >
                          {s.split(" ")[0]} {s.split(" ")[1]}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Tanggal Pertemuan (Opsional)</label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="date"
                      value={/^\d{4}-\d{2}-\d{2}$/.test(batchCoordDate) ? batchCoordDate : ""}
                      onChange={(e) => setBatchCoordDate(e.target.value)}
                      className="text-xs h-9 font-medium w-auto cursor-pointer"
                    />
                    <Input
                      value={batchCoordDate}
                      onChange={(e) => setBatchCoordDate(e.target.value)}
                      placeholder="Pilih atau ketik tanggal pertemuan..."
                      className="text-xs h-9 font-medium flex-1"
                    />
                  </div>
                </div>

                <Button
                  type="button"
                  disabled={isSubmitting || !selectedBatchCoord}
                  onClick={() => executeCoordinatorAssignment(selectedBatchCoord, batchCoordDesk, batchCoordSchedule, batchCoordDate)}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-9 gap-2 cursor-pointer shadow-sm"
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  Terapkan ke Peserta Koordinator {selectedBatchCoord || "..."}
                </Button>
              </div>

              {/* Opsi Cepat: Bagi Rata Semua Koordinator ke Meja 1-4 */}
              <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 flex flex-col gap-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Opsi Cepat Otomatis:
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isSubmitting}
                    onClick={() => executeAutoDistributeAllCoordinators(4)}
                    className="text-xs font-bold text-emerald-700 border-emerald-300 hover:bg-emerald-50 h-8 gap-1.5 cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Bagi Rata Seluruh Koordinator ke Meja 1 - 4
                  </Button>
                </div>

                {/* Ringkasan Tabel Koordinator */}
                <div className="max-h-48 overflow-y-auto border border-slate-200 dark:border-zinc-800 rounded-lg">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-100 dark:bg-zinc-800 sticky top-0 font-bold text-slate-700 dark:text-slate-300">
                      <tr>
                        <th className="py-1.5 px-2 text-left">Koordinator</th>
                        <th className="py-1.5 px-2 text-center">Peserta</th>
                        <th className="py-1.5 px-2 text-center">Meja</th>
                        <th className="py-1.5 px-2 text-center">Sesi</th>
                        <th className="py-1.5 px-2 text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {coordinatorStats.map((c) => (
                        <tr key={c.name} className="hover:bg-slate-50 dark:hover:bg-zinc-800/50">
                          <td className="py-1 px-2 font-bold uppercase">{c.name}</td>
                          <td className="py-1 px-2 text-center font-mono font-bold text-slate-600 dark:text-slate-300">{c.count}</td>
                          <td className="py-1 px-2 text-center">
                            {c.desks[0] ? (
                              <span className="bg-sky-100 text-sky-800 px-1.5 py-0.5 rounded text-[9.5px] font-bold">
                                {c.desks[0].split(" ")[0]} {c.desks[0].split(" ")[1] || ""}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[10px]">-</span>
                            )}
                          </td>
                          <td className="py-1 px-2 text-center">
                            {c.schedules[0] ? (
                              <span className="bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded text-[9.5px] font-bold">
                                {c.schedules[0].split(" ")[0]} {c.schedules[0].split(" ")[1] || ""}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[10px]">-</span>
                            )}
                          </td>
                          <td className="py-1 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedBatchCoord(c.name)
                                if (c.desks[0]) setBatchCoordDesk(c.desks[0])
                                if (c.schedules[0]) setBatchCoordSchedule(c.schedules[0])
                              }}
                              className="text-[10px] font-bold text-primary hover:underline cursor-pointer"
                            >
                              Pilih
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </TabsContent>

            {/* TAB 2: Bagi Rata Sesi Waktu */}
            <TabsContent value="even_sessions" className="space-y-4 pt-3">
              <div className="bg-amber-50 dark:bg-amber-950/40 p-3.5 rounded-xl border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                <p className="font-bold">
                  Bagi rata {verifiedActorsList.length} peserta secara proporsional ke beberapa sesi waktu:
                </p>
                <p className="text-[11px] leading-relaxed">
                  Peserta akan dibagi secara berurutan agar jumlah kehadiran per sesi berimbang dan tidak terjadi penumpukan antrean.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Pilih Jumlah Sesi Kehadiran
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[2, 3, 4].map(num => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setEvenSplitCount(num)}
                      className={cn(
                        "py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer",
                        evenSplitCount === num 
                          ? "bg-amber-500 text-white border-amber-600 shadow-xs" 
                          : "bg-white dark:bg-zinc-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-zinc-700"
                      )}
                    >
                      {num} Sesi ({Math.ceil(verifiedActorsList.length / num)} org/sesi)
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Tetapkan Tanggal Pertemuan (Opsional)
                </label>
                <div className="flex items-center gap-1.5">
                  <Input
                    type="date"
                    value={/^\d{4}-\d{2}-\d{2}$/.test(evenSplitDate) ? evenSplitDate : ""}
                    onChange={(e) => setEvenSplitDate(e.target.value)}
                    className="text-xs h-9 font-medium w-auto cursor-pointer"
                  />
                  <Input
                    value={evenSplitDate}
                    onChange={(e) => setEvenSplitDate(e.target.value)}
                    placeholder="Pilih atau ketik tanggal pertemuan..."
                    className="text-xs h-9 font-medium flex-1"
                  />
                </div>
              </div>

              <Button
                type="button"
                disabled={isSubmitting}
                onClick={() => executeEvenSessionSplit(evenSplitCount, evenSplitDate)}
                className="w-full bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs h-10 gap-2 cursor-pointer shadow-sm"
              >
                {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Clock className="w-4 h-4" />}
                Bagi Rata ke {evenSplitCount} Sesi Waktu
              </Button>
            </TabsContent>

            {/* TAB 3: Atur Massal Data Terfilter */}
            <TabsContent value="custom_filter" className="space-y-4 pt-3">
              <div className="bg-slate-50 dark:bg-zinc-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs text-slate-700 dark:text-slate-300 space-y-1">
                <p className="font-bold">
                  Terapkan Meja & Jadwal ke data yang sedang tampil/terfilter:
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Saat ini terdapat <strong>{filteredActors.length} pelaku usaha</strong> yang memenuhi kriteria filter pencarian Anda.
                </p>
              </div>

              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Pilih / Ketik Posisi Meja</label>
                  <Input
                    value={customBatchDesk}
                    onChange={(e) => setCustomBatchDesk(e.target.value)}
                    placeholder="Contoh: Meja 1 (Kec. Barat) atau Loket A"
                    className="text-xs h-9"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Pilih / Ketik Jadwal Sesi</label>
                  <Input
                    value={customBatchSchedule}
                    onChange={(e) => setCustomBatchSchedule(e.target.value)}
                    placeholder="Contoh: Sesi 1 (08.00 - 10.00 WIB)"
                    className="text-xs h-9"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Pilih / Ketik Tanggal Pertemuan</label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="date"
                      value={/^\d{4}-\d{2}-\d{2}$/.test(customBatchDate) ? customBatchDate : ""}
                      onChange={(e) => setCustomBatchDate(e.target.value)}
                      className="text-xs h-9 font-medium w-auto cursor-pointer"
                    />
                    <Input
                      value={customBatchDate}
                      onChange={(e) => setCustomBatchDate(e.target.value)}
                      placeholder="Pilih atau ketik tanggal pertemuan..."
                      className="text-xs h-9 font-medium flex-1"
                    />
                  </div>
                </div>
              </div>

              <Button
                type="button"
                disabled={isSubmitting || filteredActors.length === 0}
                onClick={() => executeCustomBatchAssignment(customBatchDesk, customBatchSchedule, customBatchDate)}
                className="w-full bg-primary hover:bg-primary/90 text-white font-bold text-xs h-10 gap-2 cursor-pointer shadow-sm"
              >
                {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                Terapkan ke {filteredActors.length} Data Terfilter
              </Button>
            </TabsContent>
          </Tabs>

          <DialogFooter className="border-t pt-3 flex items-center justify-between">
            {isAdmin && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowResetScheduleDialog(true)}
                className="text-xs text-destructive hover:bg-destructive/10 cursor-pointer"
              >
                Kosongkan No. Absen & Sesi
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowScheduleModal(false)}
              className="text-xs font-bold cursor-pointer"
            >
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL DIALOG 2: UBAH STATUS KEHADIRAN, CATATAN, NO ABSEN & SESI PER ORANG ─── */}
      <Dialog open={!!notesModalActor} onOpenChange={(open) => { if (!open) setNotesModalActor(null) }}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-primary font-black uppercase text-base flex items-center gap-2">
              <ClipboardCheck className="w-5 h-5" /> Presensi Pelaku Usaha
            </DialogTitle>
            <DialogDescription className="text-xs">
              Atur status presensi, nomor absen, dan jadwal untuk <strong className="text-slate-900 dark:text-slate-100">{notesModalActor?.fullName}</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-1">
            {/* Status Kehadiran */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Status Kehadiran</label>
              <Select value={customStatus} onValueChange={(val) => setCustomStatus(val as AttendanceStatus)}>
                <SelectTrigger className="font-semibold text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="hadir">Hadir (Terverifikasi di Lokasi)</SelectItem>
                  <SelectItem value="belum_hadir">Belum Hadir</SelectItem>
                  <SelectItem value="izin">Izin (Ada Pemberitahuan)</SelectItem>
                  <SelectItem value="sakit">Sakit (Keterangan Medis)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Nomor Absen */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                <span className="font-mono font-bold text-sky-600 text-xs">#</span>
                <span>Nomor Absen Presensi</span>
              </label>
              <div className="space-y-1">
                <Input
                  value={customDesk}
                  onChange={(e) => setCustomDesk(e.target.value)}
                  placeholder="Contoh: 1 atau No. Absen 1"
                  className="text-xs h-9 font-medium"
                />
                {/* Quick Presets */}
                {distinctDesks.length > 0 && (
                  <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto pt-1">
                    {distinctDesks.slice(0, 16).map(m => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setCustomDesk(m)}
                        className="text-[9px] font-bold bg-slate-100 dark:bg-zinc-800 hover:bg-sky-100 hover:text-sky-800 px-1.5 py-0.5 rounded cursor-pointer transition-colors"
                      >
                        {m.toLowerCase().includes("absen") || m.toLowerCase().includes("no.") ? m : `No. ${m}`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Jadwal Sesi */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                <span>Jadwal / Sesi Waktu Kedatangan</span>
              </label>
              <div className="space-y-1">
                <Input
                  value={customSchedule}
                  onChange={(e) => setCustomSchedule(e.target.value)}
                  placeholder="Contoh: Sesi 1 (08.00 - 10.00 WIB)"
                  className="text-xs h-9 font-medium"
                />
                {/* Quick Presets */}
                <div className="flex flex-wrap gap-1">
                  {[
                    "Sesi 1 (08.00 - 10.00 WIB)",
                    "Sesi 2 (10.00 - 12.00 WIB)",
                    "Sesi 3 (13.00 - 15.00 WIB)",
                    "Sesi 4 (15.00 - 17.00 WIB)"
                  ].map(s => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setCustomSchedule(s)}
                      className="text-[9px] font-bold bg-slate-100 dark:bg-zinc-800 hover:bg-amber-100 hover:text-amber-900 px-1.5 py-0.5 rounded cursor-pointer transition-colors"
                    >
                      {s.split(" ")[0]} {s.split(" ")[1]}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Tanggal Pertemuan */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Tanggal Pertemuan / Pelaksanaan</span>
                </span>
                {customDate && (
                  <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                    {formatDateIndoDisplay(customDate)}
                  </span>
                )}
              </label>
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <Input
                    type="date"
                    value={/^\d{4}-\d{2}-\d{2}$/.test(customDate) ? customDate : ""}
                    onChange={(e) => setCustomDate(e.target.value)}
                    className="text-xs h-9 font-medium w-auto cursor-pointer"
                  />
                  <Input
                    type="text"
                    value={customDate}
                    onChange={(e) => setCustomDate(e.target.value)}
                    placeholder="Atau ketik tanggal bebas..."
                    className="text-xs h-9 font-medium flex-1"
                  />
                </div>
                {/* Quick Presets for Date */}
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setCustomDate(new Date().toISOString().split("T")[0])}
                    className="text-[9px] font-bold bg-slate-100 dark:bg-zinc-800 hover:bg-indigo-100 hover:text-indigo-900 px-1.5 py-0.5 rounded cursor-pointer transition-colors"
                  >
                    Hari Ini
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date()
                      d.setDate(d.getDate() + 1)
                      setCustomDate(d.toISOString().split("T")[0])
                    }}
                    className="text-[9px] font-bold bg-slate-100 dark:bg-zinc-800 hover:bg-indigo-100 hover:text-indigo-900 px-1.5 py-0.5 rounded cursor-pointer transition-colors"
                  >
                    Besok
                  </button>
                  {savedDatesList.map(dt => (
                    <button
                      key={dt}
                      type="button"
                      onClick={() => setCustomDate(dt)}
                      className="text-[9px] font-bold bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300 hover:bg-indigo-100 px-1.5 py-0.5 rounded cursor-pointer transition-colors"
                    >
                      {formatDateIndoShort(dt)}
                    </button>
                  ))}
                  {customDate && (
                    <button
                      type="button"
                      onClick={() => setCustomDate("")}
                      className="text-[9px] font-bold text-rose-500 hover:text-rose-700 px-1 py-0.5 cursor-pointer"
                    >
                      Hapus Tanggal
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Sesuaikan Nama Koordinator (Khusus Admin bila ada ketidaksinkronan data seperti Sulastri) */}
            {isAdmin && (
              <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-zinc-800">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                  <span>Nama Koordinator</span>
                  <span className="text-[10px] text-muted-foreground font-normal">(Opsional sinkronisasi nama)</span>
                </label>
                <Input
                  value={customCoordinator}
                  onChange={(e) => setCustomCoordinator(e.target.value)}
                  placeholder="Nama Koordinator"
                  className="text-xs h-9 uppercase font-semibold"
                />
              </div>
            )}

            {/* Catatan Khusus */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Catatan Khusus (Opsional)</label>
              <Textarea
                value={customNotes}
                onChange={(e) => setCustomNotes(e.target.value)}
                placeholder="Contoh: Diwakili keluarga, dokumen dibawa lengkap, dll."
                className="text-xs min-h-[60px]"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setNotesModalActor(null)}
              className="w-full sm:w-auto font-bold text-xs cursor-pointer"
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                if (notesModalActor) {
                  handleUpdateAttendance(
                    notesModalActor, 
                    customStatus, 
                    customNotes, 
                    customDesk, 
                    customSchedule,
                    customCoordinator,
                    customDate
                  )
                }
              }}
              className="w-full sm:w-auto font-bold text-xs bg-primary hover:bg-primary/90 cursor-pointer"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}
              Simpan Presensi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL DIALOG: IMPORT EXCEL JADWAL & NO ABSEN ─── */}
      <Dialog open={showImportExcelModal} onOpenChange={setShowImportExcelModal}>
        <DialogContent className="max-w-3xl rounded-2xl p-5 sm:p-6 max-h-[92vh] overflow-y-auto">
          <DialogHeader className="pr-8">
            <DialogTitle className="text-primary font-black uppercase text-sm sm:text-base flex items-center gap-2">
              <UploadCloud className="w-5 h-5 text-teal-600 shrink-0" />
              <span>Import Excel Jadwal & Nomor Absen</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 mt-1">
              Upload file Excel untuk membagi <strong>Jadwal Pertemuan</strong> dan <strong>Nomor Absen</strong> dengan pembacaan otomatis berdasarkan <strong>NIK / Nama Pelaku Usaha</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 mt-2">
            {/* Box Petunjuk & Tombol Template */}
            <div className="bg-teal-50 dark:bg-teal-950/40 p-3.5 rounded-xl border border-teal-200 dark:border-teal-800 text-xs text-teal-900 dark:text-teal-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <p className="font-bold">Format Kolom Excel yang Didukung Sistem:</p>
                <div className="text-[11px] text-teal-800 dark:text-teal-200 mt-1 space-y-0.5">
                  <p>• <strong>Format Sheet Pembanding:</strong> Kolom A = NIK | Kolom B = No. Absen (mulai B2) | Kolom C = Nama Peserta</p>
                  <p>• <strong>Format Template Sistem:</strong> Kolom C = NIK | Kolom E = Sesi | Kolom G = No. Absen</p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDownloadImportTemplate}
                className="shrink-0 bg-white dark:bg-zinc-900 text-teal-700 dark:text-teal-300 border-teal-300 dark:border-teal-700 text-xs font-bold gap-1.5 shadow-2xs hover:bg-teal-100"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh Format Template</span>
              </Button>
            </div>

            {/* Input Dropzone File */}
            <div className="border-2 border-dashed border-slate-300 dark:border-zinc-700 hover:border-teal-500 dark:hover:border-teal-500 rounded-xl p-6 text-center bg-slate-50/50 dark:bg-zinc-800/50 transition-colors">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx, .xls, .csv"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) handleProcessImportExcelFile(f)
                }}
                className="hidden"
                id="excel-file-import-input"
              />
              <label htmlFor="excel-file-import-input" className="cursor-pointer block space-y-2">
                <div className="w-12 h-12 rounded-full bg-teal-100 dark:bg-teal-950 text-teal-600 flex items-center justify-center mx-auto">
                  {isProcessingImport ? (
                    <Loader2 className="w-6 h-6 animate-spin" />
                  ) : (
                    <FileUp className="w-6 h-6" />
                  )}
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {importExcelFile ? importExcelFile.name : "Klik atau seret file Excel (.xlsx / .xls) ke sini"}
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Mendukung format Microsoft Excel .xlsx, .xls, dan CSV
                  </p>
                </div>
              </label>
            </div>

            {/* Opsi Pengisian Posisi Meja / Nomor Absen */}
            <div className="p-3.5 bg-slate-50 dark:bg-zinc-800/60 rounded-xl border border-slate-200 dark:border-zinc-700 space-y-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                Pengaturan Nomor Absen Presensi:
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <label className="flex items-center gap-2 p-2 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 cursor-pointer">
                  <input
                    type="radio"
                    name="deskMode"
                    value="excel_or_kecamatan"
                    checked={importDeskMode === 'excel_or_kecamatan'}
                    onChange={() => handleUpdateImportDeskMode('excel_or_kecamatan')}
                    className="accent-teal-600"
                  />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Gunakan No. Absen dari Excel (Sesuai Kolom File)
                  </span>
                </label>

                <label className="flex items-center gap-2 p-2 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 cursor-pointer">
                  <input
                    type="radio"
                    name="deskMode"
                    value="keep"
                    checked={importDeskMode === 'keep'}
                    onChange={() => handleUpdateImportDeskMode('keep')}
                    className="accent-teal-600"
                  />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Pertahankan No. Absen Saat Ini (Hanya Jadwal)
                  </span>
                </label>

                <label className="flex items-center gap-2 p-2 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 cursor-pointer">
                  <input
                    type="radio"
                    name="deskMode"
                    value="auto_kecamatan"
                    checked={importDeskMode === 'auto_kecamatan'}
                    onChange={() => handleUpdateImportDeskMode('auto_kecamatan')}
                    className="accent-teal-600"
                  />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Otomatis 4 Meja sesuai Kecamatan (Mode Legacy)
                  </span>
                </label>

                <label className="flex items-center gap-2 p-2 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 cursor-pointer">
                  <input
                    type="radio"
                    name="deskMode"
                    value="fixed"
                    checked={importDeskMode === 'fixed'}
                    onChange={() => handleUpdateImportDeskMode('fixed')}
                    className="accent-teal-600"
                  />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Tetapkan Semua ke No. Tertentu
                  </span>
                </label>
              </div>

              {importDeskMode === 'fixed' && (
                <div className="pt-2">
                  <Input
                    value={importSelectedFixedDesk}
                    onChange={(e) => handleUpdateImportDeskMode('fixed', e.target.value)}
                    placeholder="Contoh: 1 atau No. Absen 1"
                    className="h-9 w-full text-xs font-semibold"
                  />
                </div>
              )}
            </div>

            {/* Hasil Ringkasan & Pratinjau Data */}
            {importSummary && (
              <div className="space-y-3">
                {/* Stats Bar */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-slate-100 dark:bg-zinc-800 p-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 text-center">
                    <p className="text-[10px] uppercase font-bold text-muted-foreground">Total Baris</p>
                    <p className="text-base sm:text-lg font-black text-slate-800 dark:text-slate-100">{importSummary.totalRows}</p>
                  </div>
                  <div className="bg-emerald-50 dark:bg-emerald-950/40 p-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800 text-center">
                    <p className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-300">Cocok di Daftar Hadir</p>
                    <p className="text-base sm:text-lg font-black text-emerald-600 dark:text-emerald-400">{importSummary.matchedCount}</p>
                  </div>
                  <div className="bg-rose-50 dark:bg-rose-950/40 p-2.5 rounded-xl border border-rose-200 dark:border-rose-800 text-center">
                    <p className="text-[10px] uppercase font-bold text-rose-700 dark:text-rose-300">Tidak Ditemukan</p>
                    <p className="text-base sm:text-lg font-black text-rose-600 dark:text-rose-400">{importSummary.unmatchedCount}</p>
                  </div>
                </div>

                {/* Tabel Preview (15 baris pertama) */}
                <div className="border border-slate-200 dark:border-zinc-700 rounded-xl overflow-x-auto max-h-56 overflow-y-auto">
                  <table className="w-full text-[11px] text-left">
                    <thead className="bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-slate-300 font-bold sticky top-0">
                      <tr>
                        <th className="p-2 text-center w-10">No</th>
                        <th className="p-2">NIK</th>
                        <th className="p-2">Nama Peserta</th>
                        <th className="p-2">Tgl Pertemuan</th>
                        <th className="p-2">Jadwal Sesi</th>
                        <th className="p-2">No. Absen</th>
                        <th className="p-2 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {importSummary.parsedData.slice(0, 15).map((row, idx) => (
                        <tr key={idx} className={row.status === 'matched' ? "hover:bg-slate-50 dark:hover:bg-zinc-900" : "bg-rose-50/50 dark:bg-rose-950/20"}>
                          <td className="p-2 text-center font-bold text-muted-foreground">{idx + 1}</td>
                          <td className="p-2 font-mono font-bold text-primary">{row.rawNik}</td>
                          <td className="p-2 font-bold truncate max-w-[150px]">{row.actor ? row.actor.fullName : <span className="text-muted-foreground italic">-</span>}</td>
                          <td className="p-2 font-semibold text-indigo-700 dark:text-indigo-300 truncate max-w-[130px]">{row.date ? formatDateIndoShort(row.date) : "-"}</td>
                          <td className="p-2 font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[140px]">{row.schedule || "-"}</td>
                          <td className="p-2 font-semibold text-sky-700 dark:text-sky-300 truncate max-w-[140px]">
                            {row.desk ? (row.desk.toLowerCase().includes("absen") ? row.desk : `No. ${row.desk}`) : "-"}
                          </td>
                          <td className="p-2 text-center">
                            {row.status === 'matched' ? (
                              <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[9px] font-bold">
                                ✓ Cocok
                              </Badge>
                            ) : (
                              <Badge className="bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 text-[9px] font-bold">
                                ✗ NIK Tidak Ada
                              </Badge>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {importSummary.parsedData.length > 15 && (
                  <p className="text-[10px] text-muted-foreground text-center italic">
                    Menampilkan 15 dari {importSummary.parsedData.length} baris data yang dibaca dari Excel.
                  </p>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="mt-4 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowImportExcelModal(false)}
              className="text-xs font-bold"
            >
              Batal
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleApplyImportExcel}
              disabled={!importSummary || importSummary.matchedCount === 0 || isSubmitting}
              className="text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white gap-1.5 shadow-xs"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>Sinkronkan ke Daftar Hadir ({importSummary ? importSummary.matchedCount : 0} Data)</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL DIALOG: TAMBAH & KELOLA NO ABSEN ─── */}
      <Dialog open={showAddDeskModal} onOpenChange={setShowAddDeskModal}>
        <DialogContent className="max-w-md rounded-2xl p-5 sm:p-6">
          <DialogHeader className="pr-8">
            <DialogTitle className="text-sky-700 dark:text-sky-400 font-black uppercase text-sm sm:text-base flex items-center gap-2">
              <span className="font-mono font-bold text-sky-600 text-base">#</span>
              <span>Tambah Nomor Absen</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 mt-1">
              Tambahkan nomor absen baru ke dalam sistem atau terapkan langsung ke peserta yang sedang tampil.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 mt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Nomor Absen Baru
              </label>
              <Input
                value={newDeskInput}
                onChange={(e) => setNewDeskInput(e.target.value)}
                placeholder="Contoh: 1 atau No. Absen 1"
                className="text-xs font-semibold h-10"
                autoFocus
              />

              {/* Tombol Pintas Preset Standar */}
              <div className="pt-1.5">
                <span className="text-[10px] text-muted-foreground font-bold uppercase block mb-1">
                  Pilihan Pintas (Klik untuk mengisi):
                </span>
                <div className="flex flex-wrap gap-1">
                  {[
                    "1", "2", "3", "4", "5", "6", "7", "8", "9", "10",
                    "No. Absen 1", "No. Absen 2", "No. Absen 3", "No. Absen 4"
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setNewDeskInput(preset)}
                      className="text-[10px] font-bold bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 px-2 py-1 rounded-md transition-colors cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Pilihan Penerapan */}
            <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                Target Penerapan:
              </label>
              <div className="space-y-2 text-xs">
                <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-700 cursor-pointer">
                  <input
                    type="radio"
                    name="applyDeskTarget"
                    value="list_only"
                    checked={applyDeskTarget === 'list_only'}
                    onChange={() => setApplyDeskTarget('list_only')}
                    className="accent-sky-600"
                  />
                  <span>Hanya simpan ke daftar pilihan nomor absen (peserta tetap kosong)</span>
                </label>

                <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-700 cursor-pointer">
                  <input
                    type="radio"
                    name="applyDeskTarget"
                    value="filtered_actors"
                    checked={applyDeskTarget === 'filtered_actors'}
                    onChange={() => setApplyDeskTarget('filtered_actors')}
                    className="accent-sky-600"
                  />
                  <span>Terapkan langsung ke <strong>{filteredActors.length} pelaku usaha</strong> yang sedang tampil</span>
                </label>
              </div>
            </div>

            {/* Daftar No Absen yang Saat Ini Tersimpan */}
            {savedDesksList.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 space-y-1.5">
                <span className="text-[10px] text-muted-foreground font-bold uppercase block">
                  Daftar Nomor Absen Tersimpan ({savedDesksList.length}):
                </span>
                <div className="max-h-28 overflow-y-auto space-y-1 divide-y divide-slate-100 dark:divide-zinc-800 border rounded-lg p-1.5">
                  {savedDesksList.map(d => (
                    <div key={d} className="flex items-center justify-between text-xs py-1 px-1">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{d}</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteSavedDesk(d)}
                        className="text-rose-500 hover:text-rose-700 text-[10px] font-bold px-1.5 py-0.5 rounded hover:bg-rose-50"
                      >
                        Hapus
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="mt-4 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowAddDeskModal(false)}
              className="text-xs font-bold"
            >
              Batal
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleAddDesk}
              disabled={!newDeskInput.trim() || isSubmitting}
              className="text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white gap-1.5 shadow-xs"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>Simpan Nomor Absen</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL DIALOG: ATUR NO ABSEN SATUAN (PER PESERTA) ─── */}
      <Dialog open={Boolean(deskModalActor)} onOpenChange={(open) => { if (!open) setDeskModalActor(null) }}>
        <DialogContent className="max-w-md rounded-2xl p-5 sm:p-6">
          <DialogHeader className="pr-8">
            <DialogTitle className="text-sky-700 dark:text-sky-400 font-black uppercase text-sm flex items-center gap-2">
              <span className="font-mono font-bold text-sky-600 text-base">#</span>
              <span>Atur Nomor Absen Peserta</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 mt-1">
              Pilih atau ketik nomor absen untuk <strong>{deskModalActor?.fullName}</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 mt-2">
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Pilih atau Ketik Nomor Absen:
              </label>
              <Input
                value={selectedSingleDesk}
                onChange={(e) => setSelectedSingleDesk(e.target.value)}
                placeholder="Contoh: 1 atau No. Absen 1"
                className="text-xs font-semibold h-10"
              />
            </div>

            {/* Pilihan Nomor Absen yang Tersedia */}
            {distinctDesks.length > 0 && (
              <div className="space-y-1">
                <span className="text-[10px] text-muted-foreground font-bold uppercase block">
                  Pilihan Nomor Absen Tersedia:
                </span>
                <div className="flex flex-wrap gap-1 max-h-36 overflow-y-auto">
                  {distinctDesks.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setSelectedSingleDesk(d)}
                      className={cn(
                        "text-[10.5px] font-bold px-2 py-1 rounded-md border transition-all cursor-pointer",
                        selectedSingleDesk === d
                          ? "bg-sky-600 text-white border-sky-600"
                          : "bg-slate-50 dark:bg-zinc-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-zinc-700 hover:bg-sky-50 hover:border-sky-300"
                      )}
                    >
                      {d.toLowerCase().includes("absen") || d.toLowerCase().includes("no.") ? d : `No. ${d}`}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="mt-4 gap-2 flex-row justify-between sm:justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSelectedSingleDesk("")
                handleSaveSingleActorDesk()
              }}
              className="text-xs font-bold text-rose-600 hover:bg-rose-50 border-rose-200"
            >
              Kosongkan No. Absen Ini
            </Button>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDeskModalActor(null)}
                className="text-xs font-bold"
              >
                Batal
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSaveSingleActorDesk}
                disabled={isSubmitting}
                className="text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white gap-1.5 shadow-xs"
              >
                {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>Simpan No. Absen</span>
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── CONFIRM DIALOG: KOSONGKAN SELURUH NO ABSEN ─── */}
      <ConfirmDialog
        open={showClearDeskDialog}
        onOpenChange={setShowClearDeskDialog}
        title="Kosongkan Seluruh Nomor Absen"
        description="Apakah Anda yakin ingin mengosongkan seluruh penetapan nomor absen untuk semua peserta? Seluruh data nomor absen dan daftar pilihan nomor absen akan dibersihkan kembali ke kondisi kosong."
        onConfirm={executeClearAllDesks}
        confirmText="Ya, Kosongkan Semua Nomor Absen"
        variant="destructive"
        icon={<Trash2 className="w-8 h-8 text-destructive" />}
      />

      {/* ─── MODAL DIALOG: TAMBAH & KELOLA TANGGAL PERTEMUAN ─── */}
      <Dialog open={showAddDateModal} onOpenChange={setShowAddDateModal}>
        <DialogContent className="max-w-md rounded-2xl p-5 sm:p-6">
          <DialogHeader className="pr-8">
            <DialogTitle className="text-indigo-600 dark:text-indigo-400 font-black uppercase text-sm sm:text-base flex items-center gap-2">
              <Calendar className="w-5 h-5 shrink-0" />
              <span>Tambah Tanggal Pertemuan</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 mt-1">
              Tambahkan tanggal pertemuan baru ke dalam sistem atau terapkan langsung ke peserta yang sedang tampil.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 mt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Pilih atau Ketik Tanggal Pertemuan
              </label>
              <div className="flex items-center gap-2">
                <Input
                  type="date"
                  value={/^\d{4}-\d{2}-\d{2}$/.test(newDateInput) ? newDateInput : ""}
                  onChange={(e) => setNewDateInput(e.target.value)}
                  className="text-xs font-semibold h-10 w-auto cursor-pointer"
                />
                <Input
                  value={newDateInput}
                  onChange={(e) => setNewDateInput(e.target.value)}
                  placeholder="Contoh: 2024-11-20 atau ketik tanggal..."
                  className="text-xs font-semibold h-10 flex-1"
                />
              </div>

              {newDateInput && (
                <div className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 p-2 rounded-lg border border-indigo-200 dark:border-indigo-800">
                  Format: {formatDateIndoDisplay(newDateInput)}
                </div>
              )}

              {/* Tombol Pintas Preset Tanggal */}
              <div className="pt-1.5">
                <span className="text-[10px] text-muted-foreground font-bold uppercase block mb-1">
                  Pilihan Pintas (Klik untuk mengisi):
                </span>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setNewDateInput(new Date().toISOString().split("T")[0])}
                    className="text-[10px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 px-2 py-1 rounded-md transition-colors cursor-pointer"
                  >
                    Hari Ini ({new Date().toISOString().split("T")[0]})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date()
                      d.setDate(d.getDate() + 1)
                      setNewDateInput(d.toISOString().split("T")[0])
                    }}
                    className="text-[10px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 px-2 py-1 rounded-md transition-colors cursor-pointer"
                  >
                    Besok
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date()
                      d.setDate(d.getDate() + 2)
                      setNewDateInput(d.toISOString().split("T")[0])
                    }}
                    className="text-[10px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 px-2 py-1 rounded-md transition-colors cursor-pointer"
                  >
                    Lusa
                  </button>
                </div>
              </div>
            </div>

            {/* Pilihan Penerapan */}
            <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                Target Penerapan:
              </label>
              <div className="space-y-2 text-xs">
                <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-700 cursor-pointer">
                  <input
                    type="radio"
                    name="applyDateTarget"
                    value="list_only"
                    checked={applyDateTarget === 'list_only'}
                    onChange={() => setApplyDateTarget('list_only')}
                    className="accent-indigo-600"
                  />
                  <span>Hanya simpan ke daftar pilihan tanggal (peserta tetap tidak berubah)</span>
                </label>

                <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-700 cursor-pointer">
                  <input
                    type="radio"
                    name="applyDateTarget"
                    value="filtered_actors"
                    checked={applyDateTarget === 'filtered_actors'}
                    onChange={() => setApplyDateTarget('filtered_actors')}
                    className="accent-indigo-600"
                  />
                  <span>Terapkan langsung ke <strong>{filteredActors.length} pelaku usaha</strong> yang sedang tampil</span>
                </label>
              </div>
            </div>

            {/* Daftar Tanggal yang Saat Ini Tersimpan */}
            {savedDatesList.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 space-y-1.5">
                <span className="text-[10px] text-muted-foreground font-bold uppercase block">
                  Daftar Tanggal Tersimpan ({savedDatesList.length}):
                </span>
                <div className="max-h-28 overflow-y-auto space-y-1 divide-y divide-slate-100 dark:divide-zinc-800 border rounded-lg p-1.5">
                  {savedDatesList.map(d => (
                    <div key={d} className="flex items-center justify-between text-xs py-1 px-1">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {formatDateIndoDisplay(d)} <span className="text-[10px] text-muted-foreground">({d})</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteSavedDate(d)}
                        className="text-rose-500 hover:text-rose-700 text-[10px] font-bold px-1.5 py-0.5 rounded hover:bg-rose-50 cursor-pointer"
                      >
                        Hapus
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="mt-4 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowAddDateModal(false)}
              className="text-xs font-bold"
            >
              Batal
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleAddDate}
              disabled={!newDateInput.trim() || isSubmitting}
              className="text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5 shadow-xs cursor-pointer"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>Simpan Tanggal</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── CONFIRM DIALOG: KOSONGKAN SELURUH TANGGAL ─── */}
      <ConfirmDialog
        open={showClearDateDialog}
        onOpenChange={setShowClearDateDialog}
        title="Kosongkan Seluruh Tanggal Pertemuan"
        description="Apakah Anda yakin ingin mengosongkan seluruh penetapan tanggal pertemuan untuk semua peserta? Seluruh data tanggal dan daftar pilihan tanggal akan dibersihkan kembali ke kondisi kosong."
        onConfirm={executeClearAllDates}
        confirmText="Ya, Kosongkan Semua Tanggal"
        variant="destructive"
        icon={<Trash2 className="w-8 h-8 text-destructive" />}
      />

      {/* ─── MODAL DIALOG: TAMBAH & KELOLA SESI ─── */}
      <Dialog open={showAddSessionModal} onOpenChange={setShowAddSessionModal}>
        <DialogContent className="max-w-md rounded-2xl p-5 sm:p-6">
          <DialogHeader className="pr-8">
            <DialogTitle className="text-amber-600 dark:text-amber-400 font-black uppercase text-sm sm:text-base flex items-center gap-2">
              <Clock className="w-5 h-5 shrink-0" />
              <span>Tambah Sesi Kehadiran</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 mt-1">
              Tambahkan sesi kehadiran baru ke dalam sistem atau terapkan langsung ke peserta yang sedang tampil.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 mt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Nama Sesi / Jadwal Waktu
              </label>
              <Input
                value={newSessionInput}
                onChange={(e) => setNewSessionInput(e.target.value)}
                placeholder="Contoh: Sesi 1 (08.00 - 10.00 WIB)"
                className="text-xs font-semibold h-10"
                autoFocus
              />

              {/* Tombol Pintas Preset Sesi Standar */}
              <div className="pt-1.5">
                <span className="text-[10px] text-muted-foreground font-bold uppercase block mb-1">
                  Pilihan Pintas (Klik untuk mengisi):
                </span>
                <div className="flex flex-wrap gap-1">
                  {[
                    "Sesi 1 (08.00 - 10.00 WIB)",
                    "Sesi 2 (10.00 - 12.00 WIB)",
                    "Sesi 3 (13.00 - 15.00 WIB)",
                    "Sesi 4 (15.00 - 17.00 WIB)",
                    "Sesi Pagi (08.30 - 11.30 WIB)",
                    "Sesi Siang (13.30 - 16.30 WIB)"
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setNewSessionInput(preset)}
                      className="text-[10px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 px-2 py-1 rounded-md transition-colors cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Pilihan Penerapan */}
            <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                Target Penerapan:
              </label>
              <div className="space-y-2 text-xs">
                <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-700 cursor-pointer">
                  <input
                    type="radio"
                    name="applySessionTarget"
                    value="list_only"
                    checked={applySessionTarget === 'list_only'}
                    onChange={() => setApplySessionTarget('list_only')}
                    className="accent-amber-600"
                  />
                  <span>Hanya simpan ke daftar pilihan sesi (peserta tetap kosong)</span>
                </label>

                <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-700 cursor-pointer">
                  <input
                    type="radio"
                    name="applySessionTarget"
                    value="filtered_actors"
                    checked={applySessionTarget === 'filtered_actors'}
                    onChange={() => setApplySessionTarget('filtered_actors')}
                    className="accent-amber-600"
                  />
                  <span>Terapkan langsung ke <strong>{filteredActors.length} pelaku usaha</strong> yang sedang tampil</span>
                </label>
              </div>
            </div>

            {/* Daftar Sesi yang Saat Ini Tersimpan */}
            {savedSessionsList.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 space-y-1.5">
                <span className="text-[10px] text-muted-foreground font-bold uppercase block">
                  Daftar Sesi Tersimpan ({savedSessionsList.length}):
                </span>
                <div className="max-h-28 overflow-y-auto space-y-1 divide-y divide-slate-100 dark:divide-zinc-800 border rounded-lg p-1.5">
                  {savedSessionsList.map(s => (
                    <div key={s} className="flex items-center justify-between text-xs py-1 px-1">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{s}</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteSavedSession(s)}
                        className="text-rose-500 hover:text-rose-700 text-[10px] font-bold px-1.5 py-0.5 rounded hover:bg-rose-50"
                      >
                        Hapus
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="mt-4 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowAddSessionModal(false)}
              className="text-xs font-bold"
            >
              Batal
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleAddSession}
              disabled={!newSessionInput.trim() || isSubmitting}
              className="text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white gap-1.5 shadow-xs"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>Simpan Sesi</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL DIALOG: ATUR SESI SATUAN (PER PESERTA) ─── */}
      <Dialog open={Boolean(sessionModalActor)} onOpenChange={(open) => { if (!open) setSessionModalActor(null) }}>
        <DialogContent className="max-w-md rounded-2xl p-5 sm:p-6">
          <DialogHeader className="pr-8">
            <DialogTitle className="text-amber-600 dark:text-amber-400 font-black uppercase text-sm flex items-center gap-2">
              <Clock className="w-4 h-4 shrink-0" />
              <span>Atur Sesi Peserta</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 mt-1">
              Pilih atau ketik jadwal sesi kehadiran untuk <strong>{sessionModalActor?.fullName}</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 mt-2">
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Pilih atau Ketik Sesi Waktu:
              </label>
              <Input
                value={selectedSingleSession}
                onChange={(e) => setSelectedSingleSession(e.target.value)}
                placeholder="Contoh: Sesi 1 (08.00 - 10.00 WIB)"
                className="text-xs font-semibold h-10"
              />
            </div>

            {/* Pilihan Sesi yang Tersedia */}
            <div className="space-y-1">
              <span className="text-[10px] text-muted-foreground font-bold uppercase block">
                Pilihan Cepat Sesi:
              </span>
              <div className="flex flex-wrap gap-1">
                {Array.from(new Set([
                  ...distinctSchedules,
                  "Sesi 1 (08.00 - 10.00 WIB)",
                  "Sesi 2 (10.00 - 12.00 WIB)",
                  "Sesi 3 (13.00 - 15.00 WIB)",
                  "Sesi 4 (15.00 - 17.00 WIB)"
                ])).map((sch) => (
                  <button
                    key={sch}
                    type="button"
                    onClick={() => setSelectedSingleSession(sch)}
                    className={cn(
                      "text-[10.5px] font-bold px-2 py-1 rounded-md border transition-all cursor-pointer",
                      selectedSingleSession === sch
                        ? "bg-amber-600 text-white border-amber-600"
                        : "bg-slate-50 dark:bg-zinc-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-zinc-700 hover:bg-amber-50 hover:border-amber-300"
                    )}
                  >
                    {sch}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter className="mt-4 gap-2 flex-row justify-between sm:justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSelectedSingleSession("")
                handleSaveSingleActorSession()
              }}
              className="text-xs font-bold text-rose-600 hover:bg-rose-50 border-rose-200"
            >
              Kosongkan Sesi Ini
            </Button>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSessionModalActor(null)}
                className="text-xs font-bold"
              >
                Batal
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSaveSingleActorSession}
                disabled={isSubmitting}
                className="text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white gap-1.5 shadow-xs"
              >
                {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>Simpan Sesi</span>
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── CONFIRM DIALOG: KOSONGKAN SELURUH SESI ─── */}
      <ConfirmDialog
        open={showClearScheduleDialog}
        onOpenChange={setShowClearScheduleDialog}
        title="Kosongkan Seluruh Sesi Kehadiran"
        description="Apakah Anda yakin ingin mengosongkan seluruh jadwal sesi kehadiran untuk semua peserta? Seluruh data sesi dan daftar pilihan sesi akan dibersihkan kembali ke kondisi kosong."
        onConfirm={executeClearAllSchedules}
        confirmText="Ya, Kosongkan Semua Sesi"
        variant="destructive"
        icon={<Trash2 className="w-8 h-8 text-destructive" />}
      />

      {/* ─── CONFIRM DIALOG: TANDAI HADIR SEMUA ─── */}
      <ConfirmDialog
        open={showMarkAllDialog}
        onOpenChange={setShowMarkAllDialog}
        title="Tandai Hadir Seluruh Data Terfilter"
        description={`Apakah Anda yakin ingin menandai ${filteredActors.length} pelaku usaha terverifikasi sebagai HADIR secara bersamaan?`}
        onConfirm={executeBatchMarkHadir}
        confirmText="Ya, Tandai Hadir"
        variant="default"
        icon={<CheckCircle2 className="w-8 h-8 text-emerald-600" />}
      />

      {/* ─── CONFIRM DIALOG: RESET KEHADIRAN ─── */}
      <ConfirmDialog
        open={showResetDialog}
        onOpenChange={setShowResetDialog}
        title="Reset Seluruh Presensi"
        description="Apakah Anda yakin ingin mereset seluruh status kehadiran ke 'BELUM HADIR'? Tindakan ini akan mengosongkan seluruh riwayat presensi hari ini."
        onConfirm={executeResetAttendance}
        confirmText="Ya, Reset Semua"
        variant="destructive"
        icon={<RotateCcw className="w-8 h-8 text-destructive" />}
      />

      {/* ─── CONFIRM DIALOG: RESET JADWAL & NO ABSEN ─── */}
      <ConfirmDialog
        open={showResetScheduleDialog}
        onOpenChange={setShowResetScheduleDialog}
        title="Kosongkan Seluruh Jadwal & No. Absen"
        description="Apakah Anda yakin ingin mengosongkan seluruh penetapan nomor absen dan sesi kehadiran untuk seluruh pelaku usaha?"
        onConfirm={executeResetScheduleAndDesk}
        confirmText="Ya, Kosongkan Semua"
        variant="destructive"
        icon={<AlertTriangle className="w-8 h-8 text-destructive" />}
      />

      {/* ─── DIALOG SCAN KTP KAMERA (OCR) ─── */}
      <KtpKkScannerDialog
        open={isKtpScannerOpen}
        onOpenChange={setIsKtpScannerOpen}
        initialMode="ktp"
        onScanComplete={handleKtpScanComplete}
      />

    </div>
  )
}

// ─── Sub-Komponen Badge Status Kehadiran Berkualitas Kontras Tinggi ───
function AttendanceBadge({ status }: { status: AttendanceStatus }) {
  switch (status) {
    case 'hadir':
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-900 border border-emerald-300 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700 shadow-2xs">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 animate-pulse" />
          <CheckCircle2 className="w-3.5 h-3.5" />
          Hadir
        </span>
      )
    case 'izin':
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-950 border border-amber-300 dark:bg-amber-950/80 dark:text-amber-300 dark:border-amber-700 shadow-2xs">
          <Clock className="w-3.5 h-3.5" />
          Izin
        </span>
      )
    case 'sakit':
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-sky-100 text-sky-950 border border-sky-300 dark:bg-sky-950/80 dark:text-sky-300 dark:border-sky-700 shadow-2xs">
          <AlertTriangle className="w-3.5 h-3.5" />
          Sakit
        </span>
      )
    case 'belum_hadir':
    default:
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-300 dark:bg-zinc-800 dark:text-slate-300 dark:border-zinc-700 shadow-2xs">
          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
          Belum Hadir
        </span>
      )
  }
}

// ─── Sub-Komponen Badge Status Verifikasi Pelaku Usaha ───
function VerificationBadge({ status }: { status?: string }) {
  const st = (status || 'pending').toLowerCase()

  if (st === 'verified_dinas') {
    return (
      <Badge className="bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700 text-[10px] font-bold uppercase gap-1">
        <CheckCircle2 className="w-3 h-3" /> Verifikasi Dinas
      </Badge>
    )
  }

  if (st === 'verified_actor') {
    return (
      <Badge className="bg-blue-100 text-blue-900 border-blue-300 dark:bg-blue-950/80 dark:text-blue-300 dark:border-blue-700 text-[10px] font-bold uppercase gap-1">
        <ShieldCheck className="w-3 h-3" /> Verifikasi Admin
      </Badge>
    )
  }

  if (st === 'finish') {
    return (
      <Badge className="bg-purple-100 text-purple-900 border-purple-300 dark:bg-purple-950/80 dark:text-purple-300 dark:border-purple-700 text-[10px] font-bold uppercase gap-1">
        <CheckCircle2 className="w-3 h-3" /> Selesai
      </Badge>
    )
  }

  if (st === 'bank_pending') {
    return (
      <Badge className="bg-teal-100 text-teal-900 border-teal-300 dark:bg-teal-950/80 dark:text-teal-300 dark:border-teal-700 text-[10px] font-bold uppercase gap-1">
        <Building2 className="w-3 h-3" /> Rekening Bank
      </Badge>
    )
  }

  if (st === 'lpj_pending') {
    return (
      <Badge className="bg-indigo-100 text-indigo-900 border-indigo-300 dark:bg-indigo-950/80 dark:text-indigo-300 dark:border-indigo-700 text-[10px] font-bold uppercase gap-1">
        <FileText className="w-3 h-3" /> Tahap LPJ
      </Badge>
    )
  }

  return (
    <Badge className="bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700 text-[10px] font-bold uppercase gap-1">
      <CheckCircle2 className="w-3 h-3" /> Terverifikasi
    </Badge>
  )
}

function formatVerificationLabel(status?: string): string {
  const st = (status || '').toLowerCase()
  if (st === 'verified_dinas') return 'Terverifikasi Dinas'
  if (st === 'verified_actor') return 'Terverifikasi Admin'
  if (st === 'finish') return 'Selesai'
  if (st === 'bank_pending') return 'Pencairan Bank'
  if (st === 'lpj_pending') return 'Tahap LPJ'
  return 'Terverifikasi'
}
