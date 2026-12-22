"use client"

import { useState, useMemo, useEffect, useDeferredValue } from "react"
import { useMemoFirebase, useList, useUser, useDatabase, useObject, updateDocumentNonBlocking, sanitizeForFirebase } from "@/firebase"
import { ref, query, orderByChild, equalTo } from "firebase/database"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Checkbox } from "@/components/ui/checkbox"
import { Progress } from "@/components/ui/progress"
import { 
  ShieldAlert, 
  Loader2, 
  Search, 
  Eye, 
  FileDown, 
  Building2, 
  MapPin, 
  FileText, 
  ClipboardCheck, 
  Check, 
  Calendar, 
  UserCheck, 
  CheckCircle2, 
  ExternalLink, 
  RefreshCw, 
  SlidersHorizontal,
  FileSpreadsheet,
  Edit,
  Phone,
  User,
  Award,
  Layers,
  Sparkles,
  RotateCcw,
  Undo2,
  AlertCircle
} from "lucide-react"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { BusinessActor, PejabatData, SurveyDinasData } from "../lib/types"
import { useToast } from "@/hooks/use-toast"
import { generateBeritaAcaraPDF, formatTanggalIndonesia } from "@/lib/generate-berita-acara-pdf"
import { resolveSurveyorCanonicalName } from "@/lib/surveyor-utils"
import { logActivity, getDeviceType } from "@/lib/logger"
import { Textarea } from "@/components/ui/textarea"

export default function GBASPage() {
  const { user, userProfile } = useUser()
  const { toast } = useToast()
  const database = useDatabase()

  // State pencarian & filter
  const [searchQuery, setSearchQuery] = useState("")
  const deferredSearch = useDeferredValue(searchQuery)
  const [statusFilter, setStatusFilter] = useState<string>("ALL")
  const [kecamatanFilter, setKecamatanFilter] = useState<string>("ALL")
  const [kelurahanFilter, setKelurahanFilter] = useState<string>("ALL")
  const [verifikatorFilter, setVerifikatorFilter] = useState<string>("ALL")
  const [petugasFilter, setPetugasFilter] = useState<string>("ALL")
  const [pageLimit, setPageLimit] = useState(50)

  useEffect(() => {
    setPageLimit(50)
  }, [deferredSearch, statusFilter, kecamatanFilter, kelurahanFilter, verifikatorFilter, petugasFilter])

  // State multi-selection
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  // Modal Download Berita Acara Satuan
  const [printModalActor, setPrintModalActor] = useState<BusinessActor | null>(null)
  const [selectedPrintDate, setSelectedPrintDate] = useState<string>("")
  const [saveDateToSurvey, setSaveDateToSurvey] = useState<boolean>(true)
  const [generatingPdfId, setGeneratingPdfId] = useState<string | null>(null)

  // Modal Detail View
  const [viewingActor, setViewingActor] = useState<BusinessActor | null>(null)

  // Modal Kembali ke Verifikator Dinas
  const [returnVerifikatorActor, setReturnVerifikatorActor] = useState<BusinessActor | null>(null)
  const [returnVerifikatorReason, setReturnVerifikatorReason] = useState<string>("")
  const [isSubmittingReturnVerifikator, setIsSubmittingReturnVerifikator] = useState<boolean>(false)

  // Modal Edit Lengkap Catatan Survey Dinas (khusus surveyData, tidak ubah data induk)
  const [editPejabatActor, setEditPejabatActor] = useState<BusinessActor | null>(null)
  const [pejabatEditForm, setPejabatEditForm] = useState({
    tanggalSurvey: "",
    verifikatorNama: "",
    verifikatorNipppk: "",
    verifikatorPangkat: "",
    verifikatorJabatan: "",
    petugasNama: "",
    petugasNipppk: "",
    petugasPangkat: "",
    petugasJabatan: "",
    namaUsaha: "",
    namaPemilik: "",
    nik: "",
    jenisKelamin: "Laki-Laki",
    status: "Kepala Keluarga",
    alamatUsaha: "",
    alamatRumah: "",
    noHp: "",
    email: "",
    sosmed: "",
    bidangUsaha: "",
    peralatan: "",
    tahunBerdiri: "",
    izin: [] as string[],
    izinLainnya: "",
    modalUsaha: "",
    omset: "",
    dtksMasuk: false,
    dtksJenis: "",
    hibahPernah: false,
    hibahDariMana: "",
    hibahTahun: "",
    rencanaPenggunaan: "",
    hasilSurvey: "",
  })
  const [isSavingPejabat, setIsSavingPejabat] = useState(false)

  // State Batch Download
  const [isBatchDownloading, setIsBatchDownloading] = useState(false)
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number; currentName: string }>({
    current: 0,
    total: 0,
    currentName: ""
  })
  const [cancelBatch, setCancelBatch] = useState(false)

  // Admin Check
  const adminRef = useMemoFirebase(() => {
    if (!user || !database) return null
    return ref(database, `roles_admin/${user.uid}`)
  }, [user, database])
  const { data: adminRole, isLoading: isAdminLoading } = useObject(adminRef)

  const isAdmin = !!adminRole || (user?.email?.toLowerCase() === 'agus@umkm.id') || userProfile?.role === 'admin' || userProfile?.role === 'superadmin'

  // Query system_users untuk lookup data pejabat / verifikator
  const systemUsersRef = useMemoFirebase(() => database ? ref(database, 'system_users') : null, [database])
  const { data: systemUsers } = useList<any>(systemUsersRef)

  // Pre-load data Berita Acara cepat dari settings/actors_search (< 100ms)
  const [fastGbasActors, setFastGbasActors] = useState<BusinessActor[]>([])
  const [isFastGbasLoading, setIsFastGbasLoading] = useState<boolean>(true)

  useEffect(() => {
    try {
      const cached = localStorage.getItem('simpu_gbas_actors_cache')
      if (cached) {
        const parsed = JSON.parse(cached)
        if (Array.isArray(parsed) && parsed.length > 0) {
          setFastGbasActors(parsed)
          setIsFastGbasLoading(false)
        }
      }
    } catch {}

    if (!database) return
    import("firebase/database").then(({ ref, get }) => {
      get(ref(database, 'settings/actors_search')).then(snap => {
        if (snap.exists()) {
          const val = snap.val() || {}
          const list = Object.entries(val).map(([id, item]: [string, any]) => ({
            ...item,
            id,
          }))
          if (list.length > 0) {
            setFastGbasActors(list)
            try { localStorage.setItem('simpu_gbas_actors_cache', JSON.stringify(list)) } catch {}
          }
        }
      }).catch(console.error).finally(() => setIsFastGbasLoading(false))
    })
  }, [database])

  // Hanya ambil data master berat jika index pencarian kosong (hemat 157 MB payload)
  const shouldFetchMaster = Boolean(!fastGbasActors || fastGbasActors.length === 0)
  const actorsRef = useMemoFirebase(() => {
    if (!database || !isAdmin || !shouldFetchMaster) return null
    return ref(database, 'businessActors')
  }, [database, isAdmin, shouldFetchMaster])

  const { data: allActorsRaw, isLoading: isDataLoading } = useList<BusinessActor>(actorsRef)

  // ─────────────────────────────────────────────────────────────────────────────
  // PENGUMPULAN & DEDUP: PASTIKAN TEPAT 1 DATA PER PELAKU USAHA (BY NIK / ID)
  // ─────────────────────────────────────────────────────────────────────────────
  const uniqueGbasActors = useMemo(() => {
    const sourceList = (allActorsRaw && allActorsRaw.length > 0) ? allActorsRaw : fastGbasActors;
    if (!sourceList || sourceList.length === 0) return []

    const eligibleActors = sourceList.filter(a => {
      if (!a) return false
      const s = a.status || ""
      const isLolos = a.hasilVerifikasiDinas === 'Lolos'
      
      // Data yang masuk ke Menu Verifikasi Dinas (baik yang masih di Verifikasi Dinas maupun Hasil Verifikasi)
      if (s === 'verified_dinas' && isLolos) return true
      if ((s === 'finish' || s === 'bank_pending') && isLolos) return true
      
      return false
    })

    // Dedup ketat 1 per Pelaku Usaha berdasarkan NIK unik (atau ID jika NIK kosong)
    const map = new Map<string, BusinessActor>()

    eligibleActors.forEach(actor => {
      const key = (actor.nik && actor.nik.trim() !== "") ? actor.nik.trim() : actor.id
      const existing = map.get(key)

      if (!existing) {
        map.set(key, actor)
      } else {
        const existingScore = (existing.surveyData ? 2 : 0) + 
                              ((existing as any).berkasDinasVerified ? 3 : 0) + 
                              (existing.status === 'verified_dinas' || existing.status === 'finish' ? 2 : 0) +
                              ((existing as any).updatedAt || existing.createdAt ? 1 : 0)
        
        const currentScore = (actor.surveyData ? 2 : 0) + 
                             ((actor as any).berkasDinasVerified ? 3 : 0) + 
                             (actor.status === 'verified_dinas' || actor.status === 'finish' ? 2 : 0) +
                             ((actor as any).updatedAt || actor.createdAt ? 1 : 0)

        if (currentScore > existingScore) {
          map.set(key, actor)
        }
      }
    })

    return Array.from(map.values())
  }, [allActorsRaw, fastGbasActors])

  // Helper untuk menentukan posisi status menu
  const getActorMenuStage = (actor: BusinessActor): { key: 'verifikasi_dinas' | 'hasil_verifikasi' | 'selesai'; label: string; badgeClass: string } => {
    const isBerkasVerified = !!(actor as any).berkasDinasVerified
    const s = actor.status

    if (s === 'finish' || s === 'bank_pending') {
      return {
        key: 'selesai',
        label: 'Selesai / Rekening',
        badgeClass: 'bg-blue-100 text-blue-800 border-blue-200'
      }
    }
    if (isBerkasVerified && actor.hasilVerifikasiDinas === 'Lolos') {
      return {
        key: 'hasil_verifikasi',
        label: 'Hasil Verifikasi',
        badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300'
      }
    }
    return {
      key: 'verifikasi_dinas',
      label: 'Verifikasi Dinas',
      badgeClass: 'bg-purple-100 text-purple-800 border-purple-300'
    }
  }

  // Daftar opsi filter unik
  const kecamatanList = useMemo(() => {
    const setKec = new Set<string>()
    uniqueGbasActors.forEach(a => {
      if (a.kecamatan && a.kecamatan.trim() !== "") setKec.add(a.kecamatan.trim().toUpperCase())
    })
    return Array.from(setKec).sort()
  }, [uniqueGbasActors])

  const kelurahanList = useMemo(() => {
    const setKel = new Set<string>()
    uniqueGbasActors.forEach(a => {
      if (kecamatanFilter === "ALL" || (a.kecamatan && a.kecamatan.trim().toUpperCase() === kecamatanFilter)) {
        if (a.kelurahan && a.kelurahan.trim() !== "") setKel.add(a.kelurahan.trim().toUpperCase())
      }
    })
    return Array.from(setKel).sort()
  }, [uniqueGbasActors, kecamatanFilter])

  const verifikatorList = useMemo(() => {
    const setVerif = new Set<string>()
    uniqueGbasActors.forEach(a => {
      const vNama = a.surveyData?.pejabatData?.verifikator?.nama || (a as any).verifikatorDinas || (a as any).verifiedDinasBy
      if (vNama && String(vNama).trim() !== "" && String(vNama).trim() !== "-") {
        setVerif.add(String(vNama).trim().toUpperCase())
      }
    })
    return Array.from(setVerif).sort()
  }, [uniqueGbasActors])

  const petugasList = useMemo(() => {
    const setPet = new Set<string>()
    uniqueGbasActors.forEach(a => {
      const raw = a.petugasSurvey || a.createdBy || a.surveyData?.pejabatData?.petugas?.nama
      const canonical = resolveSurveyorCanonicalName(raw)
      if (canonical && canonical !== "BELUM ADA") {
        setPet.add(canonical)
      }
    })
    return Array.from(setPet).sort()
  }, [uniqueGbasActors])

  // Filter gabungan
  const filteredActors = useMemo(() => {
    return uniqueGbasActors.filter(actor => {
      const stage = getActorMenuStage(actor)

      if (statusFilter !== "ALL" && stage.key !== statusFilter) return false

      if (kecamatanFilter !== "ALL") {
        const actorKec = (actor.kecamatan || "").trim().toUpperCase()
        if (actorKec !== kecamatanFilter) return false
      }

      if (kelurahanFilter !== "ALL") {
        const actorKel = (actor.kelurahan || "").trim().toUpperCase()
        if (actorKel !== kelurahanFilter) return false
      }

      if (verifikatorFilter !== "ALL") {
        const vNama = (actor.surveyData?.pejabatData?.verifikator?.nama || (actor as any).verifikatorDinas || (actor as any).verifiedDinasBy || "").trim().toUpperCase()
        if (vNama !== verifikatorFilter) return false
      }

      if (petugasFilter !== "ALL") {
        const pNama = resolveSurveyorCanonicalName(actor.petugasSurvey || actor.createdBy || actor.surveyData?.pejabatData?.petugas?.nama)
        if (pNama !== petugasFilter) return false
      }

      if (deferredSearch.trim() !== "") {
        const q = deferredSearch.toLowerCase().trim()
        const matchName = actor.fullName && actor.fullName.toLowerCase().includes(q)
        const matchNik = actor.nik && actor.nik.includes(q)
        const matchBusiness = actor.businessName && actor.businessName.toLowerCase().includes(q)
        const matchPhone = actor.phone && actor.phone.includes(q)
        const matchKel = actor.kelurahan && actor.kelurahan.toLowerCase().includes(q)
        const matchKec = actor.kecamatan && actor.kecamatan.toLowerCase().includes(q)
        const matchPetugas = (actor.petugasSurvey || "").toLowerCase().includes(q)
        const matchVerif = ((actor as any).verifikatorDinas || "").toLowerCase().includes(q)

        return matchName || matchNik || matchBusiness || matchPhone || matchKel || matchKec || matchPetugas || matchVerif
      }

      return true
    })
  }, [uniqueGbasActors, statusFilter, kecamatanFilter, kelurahanFilter, verifikatorFilter, petugasFilter, deferredSearch])

  // Ringkasan Statistik
  const stats = useMemo(() => {
    let totalVerifDinas = 0
    let totalHasilVerif = 0
    let totalSelesai = 0

    uniqueGbasActors.forEach(a => {
      const stage = getActorMenuStage(a)
      if (stage.key === 'verifikasi_dinas') totalVerifDinas++
      else if (stage.key === 'hasil_verifikasi') totalHasilVerif++
      else if (stage.key === 'selesai') totalSelesai++
    })

    return {
      total: uniqueGbasActors.length,
      verifikasiDinas: totalVerifDinas,
      hasilVerifikasi: totalHasilVerif,
      selesai: totalSelesai,
      filtered: filteredActors.length
    }
  }, [uniqueGbasActors, filteredActors])

  // Selection helpers
  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(filteredActors.map(a => a.id))
    } else {
      setSelectedIds([])
    }
  }

  const handleToggleSelect = (id: string) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // RESOLVE PEJABAT DATA UNTUK DOKUMEN PDF
  // ─────────────────────────────────────────────────────────────────────────────
  const resolvePejabatData = async (actor: BusinessActor): Promise<PejabatData | undefined> => {
    const existing = actor.surveyData?.pejabatData || actor.pejabatData
    if (existing?.verifikator?.nama && existing?.verifikator?.nipppk) {
      return existing
    }

    const verifikatorNama = existing?.verifikator?.nama || (actor as any).verifikatorDinas || (actor as any).verifiedDinasBy || "Verifikator Dinas"
    const petugasNama = existing?.petugas?.nama || actor.petugasSurvey || actor.createdBy || "-"

    let resolvedVerifNip = existing?.verifikator?.nipppk || ""
    let resolvedVerifPangkat = existing?.verifikator?.pangkat || ""
    let resolvedVerifJabatan = existing?.verifikator?.jabatan || "Verifikator Dinas"

    if (systemUsers && verifikatorNama && verifikatorNama !== "-") {
      const vUpper = verifikatorNama.toUpperCase().trim()
      const foundU = systemUsers.find((u: any) => u.fullName && String(u.fullName).trim().toUpperCase() === vUpper)
      if (foundU) {
        if (!resolvedVerifNip && foundU.nipppk) resolvedVerifNip = String(foundU.nipppk).trim()
        if (!resolvedVerifPangkat && foundU.pangkat) resolvedVerifPangkat = String(foundU.pangkat).trim()
        if (!resolvedVerifJabatan && foundU.jabatan) resolvedVerifJabatan = String(foundU.jabatan).trim()
      }
    }

    let resolvedPetugasNip = existing?.petugas?.nipppk || ""
    let resolvedPetugasPangkat = existing?.petugas?.pangkat || ""
    let resolvedPetugasJabatan = existing?.petugas?.jabatan || "Petugas Survey"

    if (systemUsers && petugasNama && petugasNama !== "-") {
      const pUpper = petugasNama.toUpperCase().trim()
      const foundP = systemUsers.find((u: any) => u.fullName && String(u.fullName).trim().toUpperCase() === pUpper)
      if (foundP) {
        if (!resolvedPetugasNip && foundP.nipppk) resolvedPetugasNip = String(foundP.nipppk).trim()
        if (!resolvedPetugasPangkat && foundP.pangkat) resolvedPetugasPangkat = String(foundP.pangkat).trim()
        if (!resolvedPetugasJabatan && foundP.jabatan) resolvedPetugasJabatan = String(foundP.jabatan).trim()
      }
    }

    return {
      verifikator: {
        nama: verifikatorNama,
        nipppk: resolvedVerifNip,
        pangkat: resolvedVerifPangkat,
        jabatan: resolvedVerifJabatan
      },
      petugas: {
        nama: petugasNama,
        nipppk: resolvedPetugasNip,
        pangkat: resolvedPetugasPangkat,
        jabatan: resolvedPetugasJabatan
      }
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // GENERATE PDF BERITA ACARA SATUAN
  // ─────────────────────────────────────────────────────────────────────────────
  const handleOpenPrintModal = (actor: BusinessActor) => {
    setPrintModalActor(actor)
    const existingDate = actor.surveyData?.tanggalSurvey || new Date().toISOString().split('T')[0]
    setSelectedPrintDate(existingDate)
    setSaveDateToSurvey(true)
  }

  const handleGeneratePDF = async (actor: BusinessActor, customDate?: string, saveToSurvey?: boolean) => {
    const rawSurvey = actor.surveyData;
    const surveyPhotoCandidate = rawSurvey?.fotoSurveyUrl || actor.photoSurveyUrl;
    const cleanSurveyPhoto = (surveyPhotoCandidate && surveyPhotoCandidate !== actor.comparisonPhotoUrl)
      ? surveyPhotoCandidate
      : undefined;

    const surveyToUse: SurveyDinasData = rawSurvey ? {
      ...rawSurvey,
      fotoSurveyUrl: cleanSurveyPhoto
    } : {
      tanggalSurvey: customDate || new Date().toISOString().split('T')[0],
      namaUsaha: actor.businessName || '',
      namaPemilik: actor.fullName || '',
      jenisKelamin: actor.gender?.toLowerCase().includes('perempuan') ? 'Perempuan' : 'Laki-Laki',
      status: 'Milik Sendiri',
      alamatRumah: actor.address || '',
      noHp: actor.phone || '',
      email: '',
      sosmed: '',
      bidangUsaha: actor.businessCategory || '',
      peralatan: 'Standar Operasional',
      tahunBerdiri: '2020',
      modalUsaha: 'Rp 5.000.000',
      omset: 'Rp 3.000.000',
      rencanaPenggunaan: 'Pengembangan Usaha',
      hasilSurvey: 'Layak',
      dtks: { masuk: false },
      hibah: { pernah: false },
      izin: ['NIB'],
      fotoSurveyUrl: cleanSurveyPhoto
    }

    setGeneratingPdfId(actor.id)
    try {
      const pejabatData = await resolvePejabatData(actor)
      const targetDate = customDate || actor.surveyData?.tanggalSurvey || new Date().toISOString().split('T')[0]
      await generateBeritaAcaraPDF(actor, surveyToUse, pejabatData, targetDate)

      if (saveDateToSurvey && customDate && database) {
        const actorRef = ref(database, `businessActors/${actor.id}`)
        updateDocumentNonBlocking(actorRef, {
          "surveyData/tanggalSurvey": customDate
        })
      }

      logActivity({
        query: `DOWNLOAD GBAS PDF: ${actor.fullName} (${actor.nik})`,
        results: 'Berhasil',
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'DOWNLOAD GBAS PDF',
        userId: user?.email || user?.uid || 'Admin'
      })

      toast({ title: "PDF Berhasil Diunduh", description: `Berita Acara Survey untuk ${actor.fullName} telah siap.` })
      setPrintModalActor(null)
    } catch (err: any) {
      console.error("Error generating PDF:", err)
      toast({ variant: "destructive", title: "Gagal Membuat PDF", description: err?.message || "Terjadi kesalahan saat membuat dokumen PDF Berita Acara." })
    } finally {
      setGeneratingPdfId(null)
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // BATCH DOWNLOAD BERITA ACARA PDF
  // ─────────────────────────────────────────────────────────────────────────────
  const handleBatchDownload = async (targetActors: BusinessActor[]) => {
    if (targetActors.length === 0) {
      toast({ variant: "destructive", title: "Tidak Ada Data", description: "Pilih minimal 1 data untuk didownload." })
      return
    }

    setIsBatchDownloading(true)
    setCancelBatch(false)
    setBatchProgress({ current: 0, total: targetActors.length, currentName: targetActors[0].fullName || "" })

    let successCount = 0
    let failedCount = 0

    for (let i = 0; i < targetActors.length; i++) {
      if (cancelBatch) break

      const actor = targetActors[i]
      setBatchProgress({
        current: i + 1,
        total: targetActors.length,
        currentName: actor.fullName || `Data ke-${i + 1}`
      })

      try {
        const rawSurvey = actor.surveyData;
        const surveyPhotoCandidate = rawSurvey?.fotoSurveyUrl || actor.photoSurveyUrl;
        const cleanSurveyPhoto = (surveyPhotoCandidate && surveyPhotoCandidate !== actor.comparisonPhotoUrl)
          ? surveyPhotoCandidate
          : undefined;

        const surveyToUse: SurveyDinasData = rawSurvey ? {
          ...rawSurvey,
          fotoSurveyUrl: cleanSurveyPhoto
        } : {
          tanggalSurvey: new Date().toISOString().split('T')[0],
          namaUsaha: actor.businessName || '',
          namaPemilik: actor.fullName || '',
          jenisKelamin: actor.gender?.toLowerCase().includes('perempuan') ? 'Perempuan' : 'Laki-Laki',
          status: 'Milik Sendiri',
          alamatRumah: actor.address || '',
          noHp: actor.phone || '',
          email: '',
          sosmed: '',
          bidangUsaha: actor.businessCategory || '',
          peralatan: 'Standar Operasional',
          tahunBerdiri: '2020',
          modalUsaha: 'Rp 5.000.000',
          omset: 'Rp 3.000.000',
          rencanaPenggunaan: 'Pengembangan Usaha',
          hasilSurvey: 'Layak',
          dtks: { masuk: false },
          hibah: { pernah: false },
          izin: ['NIB'],
          fotoSurveyUrl: cleanSurveyPhoto
        }

        const pejabatData = await resolvePejabatData(actor)
        const targetDate = actor.surveyData?.tanggalSurvey || new Date().toISOString().split('T')[0]
        await generateBeritaAcaraPDF(actor, surveyToUse, pejabatData, targetDate)
        successCount++

        await new Promise(res => setTimeout(res, 600))
      } catch (e) {
        console.error("Batch download error on actor:", actor.id, e)
        failedCount++
      }
    }

    setIsBatchDownloading(false)
    toast({
      title: "Batch Download Selesai",
      description: `Berhasil mengunduh ${successCount} file Berita Acara Survey${failedCount > 0 ? `, gagal: ${failedCount}` : ''}.`
    })
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // EXPORT REKAPAN KE EXCEL (.XLSX)
  // ─────────────────────────────────────────────────────────────────────────────
  const handleExportExcel = async () => {
    if (filteredActors.length === 0) {
      toast({ variant: "destructive", title: "Data Kosong", description: "Tidak ada data untuk diekspor ke Excel." })
      return
    }

    const XLSX = await import("xlsx")
    const dataRows = filteredActors.map((actor, idx) => {
      const stage = getActorMenuStage(actor)
      const survey = actor.surveyData
      const pejabats = survey?.pejabatData || actor.pejabatData
      const vNama = pejabats?.verifikator?.nama || (actor as any).verifikatorDinas || (actor as any).verifiedDinasBy || "-"
      const vNip = pejabats?.verifikator?.nipppk || "-"
      const pNama = pejabats?.petugas?.nama || actor.petugasSurvey || actor.createdBy || "-"
      const pNip = pejabats?.petugas?.nipppk || "-"

      return {
        "No": idx + 1,
        "NIK": actor.nik || "-",
        "Nama Pelaku Usaha": actor.fullName || "-",
        "No. HP / WhatsApp": actor.phone || "-",
        "Nama Usaha": actor.businessName || survey?.namaUsaha || "-",
        "Bidang Usaha": actor.businessCategory || survey?.bidangUsaha || "-",
        "Alamat Usaha": actor.address || survey?.alamatRumah || "-",
        "Kelurahan": actor.kelurahan || "-",
        "Kecamatan": actor.kecamatan || "-",
        "Tanggal Survey": survey?.tanggalSurvey ? formatTanggalIndonesia(survey.tanggalSurvey).fullText : "-",
        "Hasil Survey": survey?.hasilSurvey || "Layak",
        "Petugas Survey": pNama,
        "NIPPPK Petugas": pNip,
        "Verifikator Dinas": vNama,
        "NIPPPK Verifikator": vNip,
        "Posisi Menu": stage.label,
        "Status Verifikasi Berkas": (actor as any).berkasDinasVerified ? "Terverifikasi (Lolos)" : "Menunggu Cek Berkas"
      }
    })

    const worksheet = XLSX.utils.json_to_sheet(dataRows)
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, "GBAS_Berita_Acara")

    worksheet["!cols"] = [
      { wch: 6 },  { wch: 18 }, { wch: 25 }, { wch: 16 }, { wch: 25 }, 
      { wch: 20 }, { wch: 30 }, { wch: 16 }, { wch: 16 }, { wch: 22 }, 
      { wch: 14 }, { wch: 22 }, { wch: 20 }, { wch: 22 }, { wch: 20 }, 
      { wch: 18 }, { wch: 25 }
    ]

    const todayStr = new Date().toISOString().split('T')[0]
    XLSX.writeFile(workbook, `Rekap_GBAS_Berita_Acara_Survey_${todayStr}.xlsx`)

    logActivity({
      query: `EXPORT EXCEL GBAS: ${filteredActors.length} records`,
      results: 'Berhasil',
      device: getDeviceType(navigator.userAgent),
      source: 'Web',
      method: 'EXPORT EXCEL GBAS',
      userId: user?.email || user?.uid || 'Admin'
    })

    toast({ title: "Excel Berhasil Diunduh", description: `${filteredActors.length} data Berita Acara Survey diekspor.` })
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // MODAL EDIT LENGKAP CATATAN SURVEY DINAS (ADMIN ONLY — HANYA UBAH surveyData)
  // ─────────────────────────────────────────────────────────────────────────────
  const handleOpenEditPejabat = async (actor: BusinessActor) => {
    setEditPejabatActor(actor)
    let latestSurvey: Partial<SurveyDinasData> = actor.surveyData || {}
    if (database) {
      try {
        const { get } = await import('firebase/database')
        const snap = await get(ref(database, `businessActors/${actor.id}/surveyData`))
        if (snap.exists()) {
          latestSurvey = { ...latestSurvey, ...snap.val() }
        }
      } catch (e) {
        console.warn("Gagal mengambil surveyData terbaru:", e)
      }
    }
    const actorWithLatest = { ...actor, surveyData: latestSurvey as SurveyDinasData }
    setEditPejabatActor(actorWithLatest)
    const pd = await resolvePejabatData(actorWithLatest)
    const sd: Partial<SurveyDinasData> = latestSurvey
    const rawIzin = Array.isArray(sd.izin) ? sd.izin : []
    const stdKeys = ["NIB", "HALAL", "PIRT"]
    const matchedStd = stdKeys.filter((k) => rawIzin.some((r) => String(r).toUpperCase().includes(k)))
    const customIzinList = rawIzin.filter((r) => {
      const up = String(r).toUpperCase()
      return !stdKeys.some((k) => up.includes(k)) && up !== "LAINNYA"
    })
    const hasLainnya = rawIzin.some((r) => String(r).toUpperCase().includes("LAINNYA")) || customIzinList.length > 0
    if (hasLainnya) matchedStd.push("LAINNYA")

    setPejabatEditForm({
      tanggalSurvey: sd.tanggalSurvey || new Date().toISOString().split('T')[0],
      verifikatorNama: pd?.verifikator?.nama || "",
      verifikatorNipppk: pd?.verifikator?.nipppk || "",
      verifikatorPangkat: pd?.verifikator?.pangkat || "",
      verifikatorJabatan: pd?.verifikator?.jabatan || "Verifikator Dinas",
      petugasNama: pd?.petugas?.nama || "",
      petugasNipppk: pd?.petugas?.nipppk || "",
      petugasPangkat: pd?.petugas?.pangkat || "",
      petugasJabatan: pd?.petugas?.jabatan || "Petugas Survey",
      namaUsaha: sd.namaUsaha || actor.businessName || "",
      namaPemilik: sd.namaPemilik || actor.fullName || "",
      nik: sd.nik || actor.nik || "",
      jenisKelamin: sd.jenisKelamin || (actor.gender?.toLowerCase().includes("perempuan") ? "Perempuan" : "Laki-Laki"),
      status: sd.status || actor.statusKeluarga || "Kepala Keluarga",
      alamatUsaha: sd.alamatUsaha || actor.businessLocation || actor.address || "",
      alamatRumah: sd.alamatRumah || actor.address || "",
      noHp: sd.noHp || actor.phone || "",
      email: sd.email || "",
      sosmed: sd.sosmed || "",
      bidangUsaha: sd.bidangUsaha || actor.businessCategory || "",
      peralatan: sd.peralatan || "",
      tahunBerdiri: sd.tahunBerdiri || "",
      izin: matchedStd,
      izinLainnya: customIzinList.join(", "),
      modalUsaha: sd.modalUsaha || "",
      omset: sd.omset || "",
      dtksMasuk: Boolean(sd.dtks?.masuk),
      dtksJenis: sd.dtks?.jenis || "",
      hibahPernah: Boolean(sd.hibah?.pernah),
      hibahDariMana: sd.hibah?.dariMana || "",
      hibahTahun: sd.hibah?.tahun || "",
      rencanaPenggunaan: sd.rencanaPenggunaan || "",
      hasilSurvey: sd.hasilSurvey || "Layak",
    })
  }

  const handleSavePejabatEdit = async () => {
    if (!editPejabatActor || !database || !isAdmin) return
    setIsSavingPejabat(true)

    try {
      const updatedPejabatData: PejabatData = {
        verifikator: {
          nama: pejabatEditForm.verifikatorNama.trim(),
          nipppk: pejabatEditForm.verifikatorNipppk.trim(),
          pangkat: pejabatEditForm.verifikatorPangkat.trim(),
          jabatan: pejabatEditForm.verifikatorJabatan.trim() || "Verifikator Dinas"
        },
        petugas: {
          nama: pejabatEditForm.petugasNama.trim(),
          nipppk: pejabatEditForm.petugasNipppk.trim(),
          pangkat: pejabatEditForm.petugasPangkat.trim(),
          jabatan: pejabatEditForm.petugasJabatan.trim() || "Petugas Survey"
        }
      }

      const finalIzin = [...pejabatEditForm.izin]
      if (pejabatEditForm.izin.includes("LAINNYA") && pejabatEditForm.izinLainnya.trim()) {
        finalIzin.push(pejabatEditForm.izinLainnya.trim())
      }

      // PENTING: Hanya mengubah node `surveyData` (catatan survey dinas baku),
      // TIDAK mengubah data induk pelaku usaha di top-level maupun menu lainnya.
      const existingSurvey = editPejabatActor.surveyData || ({} as Partial<SurveyDinasData>)
      const editedNow = new Date().toISOString()
      const editedBy = userProfile?.fullName || user?.email || user?.uid || 'Admin'
      const updatedSurveyData: SurveyDinasData = {
        ...existingSurvey,
        tanggalSurvey: pejabatEditForm.tanggalSurvey,
        pejabatData: updatedPejabatData,
        namaUsaha: pejabatEditForm.namaUsaha.trim(),
        namaPemilik: pejabatEditForm.namaPemilik.trim(),
        nik: pejabatEditForm.nik.trim(),
        jenisKelamin: pejabatEditForm.jenisKelamin.trim(),
        status: pejabatEditForm.status.trim(),
        alamatUsaha: pejabatEditForm.alamatUsaha.trim(),
        alamatRumah: pejabatEditForm.alamatRumah.trim(),
        noHp: pejabatEditForm.noHp.trim(),
        email: pejabatEditForm.email.trim(),
        sosmed: pejabatEditForm.sosmed.trim(),
        bidangUsaha: pejabatEditForm.bidangUsaha.trim(),
        peralatan: pejabatEditForm.peralatan.trim(),
        tahunBerdiri: pejabatEditForm.tahunBerdiri.trim(),
        izin: finalIzin,
        modalUsaha: pejabatEditForm.modalUsaha.trim(),
        omset: pejabatEditForm.omset.trim(),
        dtks: {
          masuk: pejabatEditForm.dtksMasuk,
          jenis: pejabatEditForm.dtksMasuk ? pejabatEditForm.dtksJenis.trim() : "",
        },
        hibah: {
          pernah: pejabatEditForm.hibahPernah,
          dariMana: pejabatEditForm.hibahPernah ? pejabatEditForm.hibahDariMana.trim() : "",
          tahun: pejabatEditForm.hibahPernah ? pejabatEditForm.hibahTahun.trim() : "",
        },
        rencanaPenggunaan: pejabatEditForm.rencanaPenggunaan.trim(),
        hasilSurvey: pejabatEditForm.hasilSurvey.trim(),
        editedInGbas: true,
        editedInGbasAt: editedNow,
        editedInGbasBy: editedBy,
      }

      const cleanSurvey = sanitizeForFirebase(updatedSurveyData)
      const { update, get } = await import('firebase/database')
      const { extractCleanSurveyData, invalidateAllActorCaches } = await import("@/lib/stats-service")
      const cleanIndexSurvey = sanitizeForFirebase(extractCleanSurveyData(updatedSurveyData))

      // Simpan baku ke businessActors/<id>/surveyData dan sinkronkan HANYA node surveyData di actors_search
      const multiUpdates: Record<string, any> = {
        [`businessActors/${editPejabatActor.id}/surveyData`]: cleanSurvey,
      }
      try {
        const searchSnap = await get(ref(database, `settings/actors_search/${editPejabatActor.id}`))
        if (searchSnap.exists()) {
          multiUpdates[`settings/actors_search/${editPejabatActor.id}/surveyData`] = cleanIndexSurvey
        }
      } catch {}

      await update(ref(database), multiUpdates)
      invalidateAllActorCaches()

      // Segarkan state lokal GBAS & cache agar langsung tercermin tanpa refresh halaman
      setFastGbasActors((prev) => {
        const next = prev.map((a) => (a.id === editPejabatActor.id ? { ...a, surveyData: updatedSurveyData } : a))
        try { localStorage.setItem('simpu_gbas_actors_cache', JSON.stringify(next)) } catch {}
        return next
      })
      if (viewingActor?.id === editPejabatActor.id) {
        setViewingActor({ ...viewingActor, surveyData: updatedSurveyData })
      }

      logActivity({
        query: `UPDATE CATATAN SURVEY GBAS (KHUSUS SURVEY): ${editPejabatActor.fullName}`,
        results: 'Berhasil',
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'UPDATE SURVEY GBAS',
        userId: user?.email || user?.uid || 'Admin'
      })

      toast({
        title: "✅ Catatan Survey Dinas Disimpan",
        description: `Perubahan catatan survey untuk ${editPejabatActor.fullName} tersimpan khusus di data survey dinas (data induk pelaku usaha tidak berubah).`
      })
      setEditPejabatActor(null)
    } catch (err: any) {
      console.error(err)
      toast({
        variant: "destructive",
        title: "Gagal Menyimpan",
        description: err?.message || "Terjadi kesalahan saat menyimpan catatan survey dinas."
      })
    } finally {
      setIsSavingPejabat(false)
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // KEMBALIKAN KE VERIFIKATOR DINAS (RESET NOMOR REKENING / STATUS SELESAI)
  // ─────────────────────────────────────────────────────────────────────────────
  const handleExecuteReturnVerifikator = async () => {
    if (!returnVerifikatorActor || !database || !isAdmin) return
    setIsSubmittingReturnVerifikator(true)

    try {
      const pd = await resolvePejabatData(returnVerifikatorActor)
      const vNama = pd?.verifikator?.nama || (returnVerifikatorActor as any).verifikatorDinas || (returnVerifikatorActor as any).verifiedDinasBy || "Verifikator Dinas"
      const vNip = pd?.verifikator?.nipppk || ""

      const actorRef = ref(database, `businessActors/${returnVerifikatorActor.id}`)
      
      const updates: any = {
        status: 'verified_dinas',
        hasilVerifikasiDinas: 'Lolos',
        berkasDinasVerified: false,
        berkasDinasVerifiedAt: null,
        berkasDinasVerifiedBy: null,
        bankName: null,
        bankNumber: null,
        bankOwner: null,
        readyForLPJ: false,
        lpjNominal: null,
        dikembalikanKeVerifikatorAt: new Date().toISOString(),
        dikembalikanKeVerifikatorBy: userProfile?.fullName || user?.email || user?.uid || 'Administrator',
        dikembalikanKeVerifikatorReason: returnVerifikatorReason.trim() || 'Dikembalikan dari GBAS oleh Admin'
      }

      if (vNama && vNama !== "-" && !returnVerifikatorActor.verifikatorDinas) {
        updates.verifikatorDinas = vNama
      }

      const cleanData = sanitizeForFirebase(updates)
      const { update } = await import('firebase/database')
      await update(actorRef, cleanData)

      // Update global stats (Tahap Selesai -> Tahap Verifikasi Dinas)
      import("@/lib/stats-service").then(({ updateStatsOnStatusChange }) => {
        const updatedActor = { ...returnVerifikatorActor, ...updates }
        updateStatsOnStatusChange(database, returnVerifikatorActor, updatedActor, updatedActor).catch(e => console.error(e))
      })

      logActivity({
        query: `KEMBALIKAN KE VERIFIKATOR (GBAS): ${returnVerifikatorActor.fullName}`,
        results: `Verifikator: ${vNama} (${vNip || '-'}) | Alasan: ${returnVerifikatorReason.trim() || '-'}`,
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'KEMBALIKAN KE VERIFIKATOR',
        userId: user?.email || user?.uid || 'Admin'
      })

      toast({
        title: "✅ Berhasil Dikembalikan",
        description: `Data ${returnVerifikatorActor.fullName} berhasil dikembalikan ke antrean Verifikator Dinas (${vNama}).`
      })

      setReturnVerifikatorActor(null)
      setReturnVerifikatorReason("")
      if (viewingActor?.id === returnVerifikatorActor.id) {
        setViewingActor(null)
      }
    } catch (err: any) {
      console.error("Error returning to verifikator:", err)
      toast({
        variant: "destructive",
        title: "Gagal Mengembalikan Data",
        description: err?.message || "Terjadi kesalahan saat mengembalikan data."
      })
    } finally {
      setIsSubmittingReturnVerifikator(false)
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // CEK HAK AKSES KHUSUS ADMINISTRATOR
  // ─────────────────────────────────────────────────────────────────────────────
  if (!isAdminLoading && !isAdmin) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl shadow-xl border border-red-100 max-w-md w-full text-center space-y-4">
          <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-black text-slate-900">Akses Terbatas: Menu GBAS</h2>
          <p className="text-sm text-slate-600">
            Halaman ini merupakan menu khusus yang hanya dapat diakses oleh petugas dengan role <strong>Administrator</strong>.
          </p>
          <Button 
            className="w-full bg-slate-900 hover:bg-slate-800 text-white font-bold"
            onClick={() => window.location.href = "/dashboard"}
          >
            Kembali ke Dashboard
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-[100dvh] bg-slate-50/50 pb-20 w-full">
      {/* Header Utama - Full Width */}
      <header className="md:sticky md:top-0 z-30 bg-white md:bg-white/95 md:backdrop-blur-md border-b border-slate-200 px-3 sm:px-6 lg:px-8 py-3 sm:py-3.5 shadow-sm rounded-2xl md:rounded-none">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 w-full max-w-[1700px] mx-auto">
          <div className="flex items-center gap-3">
            <SidebarTrigger className="h-9 w-9 text-slate-600 hover:bg-slate-100 rounded-lg shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl md:text-2xl font-black tracking-tight text-slate-900">
                  GBAS
                </h1>
                <Badge className="bg-indigo-600 text-white text-[10px] font-bold px-2 py-0.5 shadow-sm">
                  <ShieldAlert className="w-3 h-3 mr-1" /> ADMINISTRATOR ONLY
                </Badge>
              </div>
              <p className="text-xs text-slate-500 font-medium">
                Pusat Pengelolaan & Download Berita Acara Survey (Verifikasi Dinas & Hasil Verifikasi)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {selectedIds.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                className="bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100 font-bold text-xs"
                onClick={() => {
                  const selectedActors = filteredActors.filter(a => selectedIds.includes(a.id))
                  handleBatchDownload(selectedActors)
                }}
                disabled={isBatchDownloading}
              >
                <FileDown className="w-3.5 h-3.5 mr-1.5" />
                Download Terpilih ({selectedIds.length})
              </Button>
            )}

            <Button
              variant="outline"
              size="sm"
              className="bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs border-slate-300"
              onClick={handleExportExcel}
              disabled={filteredActors.length === 0}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 mr-1.5 text-emerald-600" />
              Export Excel ({filteredActors.length})
            </Button>

            <Button
              size="sm"
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-200"
              onClick={() => handleBatchDownload(filteredActors)}
              disabled={filteredActors.length === 0 || isBatchDownloading}
            >
              <FileDown className="w-3.5 h-3.5 mr-1.5" />
              Download Semua ({filteredActors.length})
            </Button>
          </div>
        </div>
      </header>

      <main className="w-full max-w-[1700px] mx-auto px-3 sm:px-6 lg:px-8 py-5 space-y-5">
        {/* Banner Penjelasan */}
        <div className="bg-gradient-to-r from-indigo-900 via-indigo-800 to-slate-900 rounded-2xl p-4 sm:p-5 text-white shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-400" />
              <h2 className="text-base md:text-lg font-bold">Dokumen Berita Acara Survey Terpadu</h2>
            </div>
            <p className="text-xs text-indigo-200 max-w-3xl leading-relaxed">
              Menu ini menghimpun seluruh dokumen Berita Acara Survey dari tahap <strong>Verifikasi Dinas</strong> dan <strong>Hasil Verifikasi</strong> dalam 1 data unik per pelaku usaha untuk mempermudah cetak dan download dokumen resmi.
            </p>
          </div>
          <div className="flex items-center gap-2 bg-white/10 px-3 py-1.5 rounded-xl border border-white/15 text-xs text-indigo-100 font-mono shrink-0">
            <Layers className="w-4 h-4 text-indigo-300" />
            <span>Tepat 1 Data / Pelaku Usaha</span>
          </div>
        </div>

        {/* Metric Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
          {/* Card 1: Total */}
          <div
            style={{
              borderColor: "#4f46e545",
              boxShadow: "0 4px 18px -2px #4f46e520"
            }}
            className="group relative flex flex-col justify-between p-4 md:p-5 rounded-2xl md:rounded-3xl transition-all duration-300 ease-out overflow-hidden border-2 bg-white dark:bg-slate-900 hover:shadow-xl hover:-translate-y-1"
          >
            <div 
              className="absolute top-0 left-0 right-0 h-1.5 transition-all duration-300 group-hover:h-2 z-10"
              style={{ background: "linear-gradient(90deg, #4f46e5, #6366f1, #818cf8)" }}
            />
            <div 
              className="absolute inset-0 pointer-events-none transition-opacity duration-300 opacity-60 group-hover:opacity-100"
              style={{ background: "linear-gradient(145deg, transparent 35%, #4f46e50d 80%, #4f46e518 100%)" }}
            />
            <div 
              className="absolute -top-10 -right-10 w-24 h-24 rounded-full blur-2xl transition-all duration-700 pointer-events-none opacity-20 group-hover:opacity-45 group-hover:scale-150"
              style={{ backgroundColor: "#4f46e5" }}
            />
            <div 
              className="absolute -bottom-2 -right-2 pointer-events-none transition-all duration-500 ease-out opacity-[0.07] dark:opacity-[0.14] group-hover:opacity-[0.22] group-hover:scale-125 group-hover:-rotate-12 text-indigo-600"
            >
              <ClipboardCheck className="w-20 h-20 stroke-[1.5]" />
            </div>
            <div className="relative z-10 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Total Pelaku Usaha</p>
                <h3 className="text-2xl font-black text-slate-900 dark:text-white mt-1">{stats.total}</h3>
                <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">Memiliki Berita Acara</p>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-indigo-600 text-white flex items-center justify-center font-bold shadow-md transition-all duration-300 group-hover:scale-110">
                <ClipboardCheck className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* Card 2: Verifikasi Dinas */}
          <div
            style={{
              borderColor: "#9333ea45",
              boxShadow: "0 4px 18px -2px #9333ea20"
            }}
            className="group relative flex flex-col justify-between p-4 md:p-5 rounded-2xl md:rounded-3xl transition-all duration-300 ease-out overflow-hidden border-2 bg-white dark:bg-slate-900 hover:shadow-xl hover:-translate-y-1"
          >
            <div 
              className="absolute top-0 left-0 right-0 h-1.5 transition-all duration-300 group-hover:h-2 z-10"
              style={{ background: "linear-gradient(90deg, #9333ea, #a855f7, #c084fc)" }}
            />
            <div 
              className="absolute inset-0 pointer-events-none transition-opacity duration-300 opacity-60 group-hover:opacity-100"
              style={{ background: "linear-gradient(145deg, transparent 35%, #9333ea0d 80%, #9333ea18 100%)" }}
            />
            <div 
              className="absolute -top-10 -right-10 w-24 h-24 rounded-full blur-2xl transition-all duration-700 pointer-events-none opacity-20 group-hover:opacity-45 group-hover:scale-150"
              style={{ backgroundColor: "#9333ea" }}
            />
            <div 
              className="absolute -bottom-2 -right-2 pointer-events-none transition-all duration-500 ease-out opacity-[0.07] dark:opacity-[0.14] group-hover:opacity-[0.22] group-hover:scale-125 group-hover:-rotate-12 text-purple-600"
            >
              <Layers className="w-20 h-20 stroke-[1.5]" />
            </div>
            <div className="relative z-10 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-purple-600 dark:text-purple-400 uppercase tracking-wider">Verifikasi Dinas</p>
                <h3 className="text-2xl font-black text-purple-700 dark:text-purple-300 mt-1">{stats.verifikasiDinas}</h3>
                <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">Menunggu Cek Berkas</p>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-purple-600 text-white flex items-center justify-center font-bold shadow-md transition-all duration-300 group-hover:scale-110">
                <Layers className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* Card 3: Hasil Verifikasi */}
          <div
            style={{
              borderColor: "#05966945",
              boxShadow: "0 4px 18px -2px #05966920"
            }}
            className="group relative flex flex-col justify-between p-4 md:p-5 rounded-2xl md:rounded-3xl transition-all duration-300 ease-out overflow-hidden border-2 bg-white dark:bg-slate-900 hover:shadow-xl hover:-translate-y-1"
          >
            <div 
              className="absolute top-0 left-0 right-0 h-1.5 transition-all duration-300 group-hover:h-2 z-10"
              style={{ background: "linear-gradient(90deg, #059669, #10b981, #34d399)" }}
            />
            <div 
              className="absolute inset-0 pointer-events-none transition-opacity duration-300 opacity-60 group-hover:opacity-100"
              style={{ background: "linear-gradient(145deg, transparent 35%, #0596690d 80%, #05966918 100%)" }}
            />
            <div 
              className="absolute -top-10 -right-10 w-24 h-24 rounded-full blur-2xl transition-all duration-700 pointer-events-none opacity-20 group-hover:opacity-45 group-hover:scale-150"
              style={{ backgroundColor: "#059669" }}
            />
            <div 
              className="absolute -bottom-2 -right-2 pointer-events-none transition-all duration-500 ease-out opacity-[0.07] dark:opacity-[0.14] group-hover:opacity-[0.22] group-hover:scale-125 group-hover:-rotate-12 text-emerald-600"
            >
              <CheckCircle2 className="w-20 h-20 stroke-[1.5]" />
            </div>
            <div className="relative z-10 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">Hasil Verifikasi</p>
                <h3 className="text-2xl font-black text-emerald-700 dark:text-emerald-300 mt-1">{stats.hasilVerifikasi}</h3>
                <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">Berkas Terverifikasi (Lolos)</p>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-bold shadow-md transition-all duration-300 group-hover:scale-110">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* Card 4: Selesai / Lanjut */}
          <div
            style={{
              borderColor: "#0284c745",
              boxShadow: "0 4px 18px -2px #0284c720"
            }}
            className="group relative flex flex-col justify-between p-4 md:p-5 rounded-2xl md:rounded-3xl transition-all duration-300 ease-out overflow-hidden border-2 bg-white dark:bg-slate-900 hover:shadow-xl hover:-translate-y-1"
          >
            <div 
              className="absolute top-0 left-0 right-0 h-1.5 transition-all duration-300 group-hover:h-2 z-10"
              style={{ background: "linear-gradient(90deg, #0284c7, #0ea5e9, #38bdf8)" }}
            />
            <div 
              className="absolute inset-0 pointer-events-none transition-opacity duration-300 opacity-60 group-hover:opacity-100"
              style={{ background: "linear-gradient(145deg, transparent 35%, #0284c70d 80%, #0284c718 100%)" }}
            />
            <div 
              className="absolute -top-10 -right-10 w-24 h-24 rounded-full blur-2xl transition-all duration-700 pointer-events-none opacity-20 group-hover:opacity-45 group-hover:scale-150"
              style={{ backgroundColor: "#0284c7" }}
            />
            <div 
              className="absolute -bottom-2 -right-2 pointer-events-none transition-all duration-500 ease-out opacity-[0.07] dark:opacity-[0.14] group-hover:opacity-[0.22] group-hover:scale-125 group-hover:-rotate-12 text-sky-600"
            >
              <UserCheck className="w-20 h-20 stroke-[1.5]" />
            </div>
            <div className="relative z-10 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-sky-600 dark:text-sky-400 uppercase tracking-wider">Selesai / Lanjut</p>
                <h3 className="text-2xl font-black text-sky-700 dark:text-sky-300 mt-1">{stats.selesai}</h3>
                <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">Tahap Rekening / LPJ</p>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-sky-600 text-white flex items-center justify-center font-bold shadow-md transition-all duration-300 group-hover:scale-110">
                <UserCheck className="w-5 h-5" />
              </div>
            </div>
          </div>
        </div>

        {/* Bar Filter & Pencarian */}
        <Card className="border-slate-200 shadow-sm bg-white">
          <CardContent className="p-4 md:p-5 space-y-4">
            <div className="flex flex-col md:flex-row items-center gap-3">
              <div className="relative flex-1 w-full">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <Input
                  placeholder="Cari NIK, Nama Pelaku Usaha, Nama Usaha, No HP, Kelurahan, Petugas..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-10 bg-slate-50/50 border-slate-200 rounded-xl text-xs focus-visible:ring-indigo-500"
                />
                {searchQuery && (
                  <button 
                    onClick={() => setSearchQuery("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600 font-bold"
                  >
                    Clear
                  </button>
                )}
              </div>

              {/* Status Tab Filter */}
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl w-full md:w-auto overflow-x-auto">
                {[
                  { key: "ALL", label: `Semua (${stats.total})` },
                  { key: "verifikasi_dinas", label: `Verif Dinas (${stats.verifikasiDinas})` },
                  { key: "hasil_verifikasi", label: `Hasil Verif (${stats.hasilVerifikasi})` },
                  { key: "selesai", label: `Selesai (${stats.selesai})` }
                ].map(tab => (
                  <button
                    key={tab.key}
                    onClick={() => setStatusFilter(tab.key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                      statusFilter === tab.key 
                        ? 'bg-white text-indigo-700 shadow-sm' 
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Dropdown Filters */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
              <div>
                <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 block">Kecamatan</Label>
                <Select value={kecamatanFilter} onValueChange={(val) => { setKecamatanFilter(val); setKelurahanFilter("ALL"); }}>
                  <SelectTrigger className="h-8 text-xs bg-slate-50/60 border-slate-200 rounded-lg">
                    <SelectValue placeholder="Semua Kecamatan" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Semua Kecamatan</SelectItem>
                    {kecamatanList.map(kec => (
                      <SelectItem key={kec} value={kec}>{kec}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 block">Kelurahan</Label>
                <Select value={kelurahanFilter} onValueChange={setKelurahanFilter}>
                  <SelectTrigger className="h-8 text-xs bg-slate-50/60 border-slate-200 rounded-lg">
                    <SelectValue placeholder="Semua Kelurahan" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Semua Kelurahan</SelectItem>
                    {kelurahanList.map(kel => (
                      <SelectItem key={kel} value={kel}>{kel}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 block">Verifikator Dinas</Label>
                <Select value={verifikatorFilter} onValueChange={setVerifikatorFilter}>
                  <SelectTrigger className="h-8 text-xs bg-slate-50/60 border-slate-200 rounded-lg">
                    <SelectValue placeholder="Semua Verifikator" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Semua Verifikator</SelectItem>
                    {verifikatorList.map(v => (
                      <SelectItem key={v} value={v}>{v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 block">Petugas Survey</Label>
                <Select value={petugasFilter} onValueChange={setPetugasFilter}>
                  <SelectTrigger className="h-8 text-xs bg-slate-50/60 border-slate-200 rounded-lg">
                    <SelectValue placeholder="Semua Petugas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Semua Petugas</SelectItem>
                    {petugasList.map(p => (
                      <SelectItem key={p} value={p}>{p}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* CONTROLLER HEADER LIST */}
        <div className="flex items-center justify-between px-1 flex-wrap gap-2">
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <Checkbox
                checked={filteredActors.length > 0 && selectedIds.length === filteredActors.length}
                onCheckedChange={(checked) => handleSelectAll(!!checked)}
                aria-label="Pilih Semua"
              />
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Pilih Semua ({filteredActors.length})
              </span>
            </label>
            {selectedIds.length > 0 && (
              <Badge className="bg-indigo-100 text-indigo-700 border-indigo-200 text-[10px] font-bold">
                {selectedIds.length} dipilih
              </Badge>
            )}
          </div>

          {(kecamatanFilter !== "ALL" || kelurahanFilter !== "ALL" || verifikatorFilter !== "ALL" || petugasFilter !== "ALL" || statusFilter !== "ALL" || searchQuery) && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs text-slate-500 hover:text-slate-800"
              onClick={() => {
                setSearchQuery("")
                setStatusFilter("ALL")
                setKecamatanFilter("ALL")
                setKelurahanFilter("ALL")
                setVerifikatorFilter("ALL")
                setPetugasFilter("ALL")
              }}
            >
              Reset Semua Filter
            </Button>
          )}
        </div>

        {/* ───────────────────────────────────────────────────────────────────────────── */}
        {/* TAMPILAN KARTU PELAKU USAHA */}
        {/* ───────────────────────────────────────────────────────────────────────────── */}
        {((isDataLoading && isFastGbasLoading) && uniqueGbasActors.length === 0) ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
            {[...Array(8)].map((_, i) => (
              <div key={i} className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 space-y-3 animate-pulse">
                <div className="flex justify-between items-start">
                  <Skeleton className="h-4 w-28 rounded" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
                <Skeleton className="h-5 w-40 rounded" />
                <Skeleton className="h-3.5 w-32 rounded" />
                <div className="pt-2 border-t flex justify-between items-center">
                  <Skeleton className="h-4 w-20 rounded" />
                  <Skeleton className="h-8 w-24 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredActors.length === 0 ? (
          <div className="py-16 text-center space-y-2 bg-white dark:bg-slate-900 rounded-3xl border border-dashed border-slate-200 dark:border-slate-800 p-8 shadow-sm">
            <ClipboardCheck className="w-8 h-8 text-slate-300 mx-auto" />
            <span className="text-sm font-bold text-slate-700 dark:text-slate-200 block">Tidak ada Berita Acara Survey ditemukan</span>
            <p className="text-xs text-slate-400">Coba sesuaikan kata kunci pencarian atau filter yang dipilih.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
              {filteredActors.slice(0, pageLimit).map((actor, idx) => {
                const stage = getActorMenuStage(actor)
                const survey = actor.surveyData
                const pejabats = survey?.pejabatData || actor.pejabatData
                const vNama = pejabats?.verifikator?.nama || (actor as any).verifikatorDinas || (actor as any).verifiedDinasBy || "-"
                const vNip = pejabats?.verifikator?.nipppk || ""
                const pNama = pejabats?.petugas?.nama || actor.petugasSurvey || actor.createdBy || "-"
                const pNip = pejabats?.petugas?.nipppk || ""
                const isSelected = selectedIds.includes(actor.id)
                const isGeneratingThis = generatingPdfId === actor.id
                const cardTheme = stage.key === 'hasil_verifikasi' 
                  ? '#059669' 
                  : stage.key === 'selesai' 
                    ? '#0284c7' 
                    : '#9333ea';

                return (
                  <Card 
                    key={actor.id} 
                    style={{
                      borderColor: isSelected ? cardTheme : `${cardTheme}45`,
                      boxShadow: isSelected 
                        ? `0 0 0 2px ${cardTheme}, 0 8px 25px -2px ${cardTheme}35` 
                        : `0 4px 20px -2px ${cardTheme}18`
                    }}
                    className="group relative overflow-hidden border-2 hover:shadow-2xl transition-all duration-300 ease-out rounded-3xl bg-white dark:bg-slate-900 hover:-translate-y-1.5 flex flex-col justify-between"
                  >
                    {/* Glowing Top Accent Stripe (normal flow so it never overlaps card content) */}
                    <div 
                      className="h-1.5 w-full shrink-0 relative z-10"
                      style={{ background: `linear-gradient(90deg, ${cardTheme}, ${cardTheme}dd, ${cardTheme}aa)` }} 
                    />

                    {/* Colorful Gradient Wash Overlay */}
                    <div 
                      className="absolute inset-0 pointer-events-none transition-opacity duration-300 opacity-60 group-hover:opacity-100"
                      style={{ background: `linear-gradient(145deg, transparent 35%, ${cardTheme}0d 80%, ${cardTheme}18 100%)` }}
                    />

                    {/* Ambient Soft Glow Orb */}
                    <div 
                      className="absolute -top-10 -right-10 w-28 h-28 rounded-full blur-2xl transition-all duration-700 pointer-events-none opacity-20 group-hover:opacity-40 group-hover:scale-150"
                      style={{ backgroundColor: cardTheme }}
                    />

                    {/* Large Decorative Watermark Icon (Bottom-Right) */}
                    <div 
                      className="absolute -bottom-3 -right-3 pointer-events-none transition-all duration-500 ease-out opacity-[0.06] dark:opacity-[0.12] group-hover:opacity-[0.20] group-hover:scale-125 group-hover:-rotate-12"
                      style={{ color: cardTheme }}
                    >
                      <ClipboardCheck className="w-28 h-28 stroke-[1.5]" />
                    </div>

                    <CardContent className="p-4 pt-4 sm:p-4 sm:pt-4 space-y-3 relative z-10 flex flex-col justify-between flex-1">
                      {/* Header Kartu — Baris 1: Checkbox, Nomor & Badge Status */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={() => handleToggleSelect(actor.id)}
                              aria-label={`Pilih ${actor.fullName}`}
                              className="shrink-0"
                            />
                            <div 
                              className="w-7 h-7 rounded-lg flex items-center justify-center font-black text-xs shrink-0 text-white shadow-sm transition-all duration-300 group-hover:scale-105"
                              style={{ backgroundColor: cardTheme }}
                            >
                              {idx + 1}
                            </div>
                          </div>
                          <Badge 
                            className="text-[9.5px] font-bold border shrink-0 uppercase tracking-tight px-2 py-0.5"
                            style={{
                              backgroundColor: `${cardTheme}15`,
                              color: cardTheme,
                              borderColor: `${cardTheme}35`
                            }}
                          >
                            {stage.label}
                          </Badge>
                        </div>

                        {/* Baris 2: Nama Lengkap & NIK (Full Width, Tidak Terpotong) */}
                        <div className="min-w-0">
                          <h4 className="font-black text-sm text-slate-900 dark:text-slate-100 uppercase leading-snug break-words">
                            {survey?.namaPemilik || actor.fullName}
                          </h4>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 break-all">
                            NIK: {survey?.nik || actor.nik || "-"}
                          </p>
                        </div>
                      </div>

                      {/* Info Usaha (Terbaca Penuh Tanpa Terpotong) */}
                      <div className="bg-slate-50/90 dark:bg-slate-800/60 p-3 rounded-2xl text-xs space-y-2 border border-slate-100 dark:border-slate-800/80 backdrop-blur-xs">
                        <div className="flex justify-between items-start gap-3">
                          <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider shrink-0 pt-0.5">Usaha:</span>
                          <span 
                            className="font-black text-xs uppercase text-right leading-snug break-words"
                            style={{ color: cardTheme }}
                          >
                            {survey?.namaUsaha || actor.businessName || "-"}
                          </span>
                        </div>
                        <div className="flex justify-between items-center gap-3">
                          <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider shrink-0">Kategori:</span>
                          <span 
                            className="text-[10px] font-black px-2 py-0.5 rounded-full uppercase text-right"
                            style={{ backgroundColor: `${cardTheme}15`, color: cardTheme }}
                          >
                            {survey?.bidangUsaha || actor.businessCategory || "-"}
                          </span>
                        </div>
                        <div className="flex justify-between items-start gap-3">
                          <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider shrink-0 pt-0.5">Wilayah:</span>
                          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 text-right leading-snug break-words">
                            {actor.kelurahan || "-"}, {actor.kecamatan || "-"}
                          </span>
                        </div>
                      </div>

                      {/* Info Pejabat & Tanggal (Terbaca Penuh) */}
                      <div className="text-[11px] space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-2.5 text-slate-600 dark:text-slate-400">
                        <div className="flex items-start justify-between gap-2 text-[11px]">
                          <span className="text-muted-foreground font-medium shrink-0">Tgl Survey:</span>
                          <span className="font-bold text-slate-800 dark:text-slate-200 text-right leading-snug">
                            {survey?.tanggalSurvey ? formatTanggalIndonesia(survey.tanggalSurvey).fullText : "-"}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-2 text-[11px]">
                          <span className="text-muted-foreground font-medium shrink-0">Petugas:</span>
                          <span className="font-semibold text-slate-700 dark:text-slate-300 text-right leading-snug break-words">{pNama}</span>
                        </div>
                        <div className="flex items-start justify-between gap-2 text-[11px]">
                          <span className="text-muted-foreground font-medium shrink-0">Verifikator:</span>
                          <span className="font-semibold text-indigo-700 dark:text-indigo-400 text-right leading-snug break-words">{vNama}</span>
                        </div>
                      </div>

                      {/* Tombol Aksi */}
                      <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                        <Button
                          size="sm"
                          style={{ backgroundColor: cardTheme }}
                          className="flex-1 text-white font-bold text-xs h-8 rounded-xl shadow-sm transition-all active:scale-95 hover:opacity-95"
                          onClick={() => handleOpenPrintModal(actor)}
                          disabled={isGeneratingThis}
                        >
                          {isGeneratingThis ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                          ) : (
                            <FileDown className="w-3.5 h-3.5 mr-1" />
                          )}
                          Cetak PDF
                        </Button>

                        <Button
                          size="icon"
                          variant="outline"
                          className="h-8 w-8 rounded-xl border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white transition-colors"
                          title="Lihat Detail"
                          onClick={() => setViewingActor(actor)}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </Button>

                        <Button
                          size="icon"
                          variant="outline"
                          className="h-8 w-8 rounded-xl border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-600 hover:text-white transition-colors"
                          title="Edit Semua Catatan Survey Dinas (GBAS)"
                          onClick={() => handleOpenEditPejabat(actor)}
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </Button>

                        {isAdmin && (
                          <Button
                            size="icon"
                            variant="outline"
                            className="h-8 w-8 rounded-xl border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white transition-colors"
                            title="Kembalikan ke Verifikator Dinas (Reset Rekening)"
                            onClick={() => {
                              setReturnVerifikatorActor(actor)
                              setReturnVerifikatorReason("")
                            }}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>

            {filteredActors.length > pageLimit && (
              <div className="p-4 flex justify-center">
                <Button 
                  variant="outline" 
                  onClick={() => setPageLimit(prev => prev + 50)} 
                  className="font-bold border-indigo-600 text-indigo-700 hover:bg-indigo-50 text-xs"
                >
                  Tampilkan Lebih Banyak Data (+50)
                </Button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* ───────────────────────────────────────────────────────────────────────────── */}
      {/* MODAL DOWNLOAD BERITA ACARA PDF DENGAN PILIHAN TANGGAL */}
      {/* ───────────────────────────────────────────────────────────────────────────── */}
      <Dialog open={!!printModalActor} onOpenChange={(open) => !open && setPrintModalActor(null)}>
        <DialogContent className="max-w-md rounded-2xl p-6">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileDown className="w-5 h-5 text-indigo-600" />
              Download Berita Acara Survey (PDF)
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Pilih tanggal pelaksanaan survey untuk dokumen Berita Acara resmi.
            </DialogDescription>
          </DialogHeader>

          {printModalActor && (
            <div className="space-y-4 pt-2">
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Pelaku Usaha:</span>
                  <span className="font-bold text-slate-800">{printModalActor.fullName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">NIK:</span>
                  <span className="font-mono text-slate-700">{printModalActor.nik}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Nama Usaha:</span>
                  <span className="font-semibold text-slate-800">{printModalActor.businessName || printModalActor.surveyData?.namaUsaha || "-"}</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-indigo-600" /> Tanggal Dokumen Berita Acara
                </Label>
                <Input
                  type="date"
                  value={selectedPrintDate}
                  onChange={(e) => setSelectedPrintDate(e.target.value)}
                  className="h-10 text-xs font-semibold bg-white border-slate-300 rounded-xl"
                />
              </div>

              <div className="bg-indigo-50/70 p-3 rounded-xl border border-indigo-100 space-y-1">
                <span className="text-[10px] font-bold text-indigo-800 uppercase tracking-wider flex items-center gap-1">
                  <Check className="w-3 h-3 text-emerald-600" /> Bunyi Kalimat Pada Berita Acara:
                </span>
                <p className="text-[11px] font-medium text-slate-700 italic leading-relaxed">
                  &ldquo;{formatTanggalIndonesia(selectedPrintDate).formattedText}&rdquo;
                </p>
              </div>

              <div className="flex items-center space-x-2 pt-1">
                <Checkbox
                  id="save-date-gbas"
                  checked={saveDateToSurvey}
                  onCheckedChange={(c) => setSaveDateToSurvey(!!c)}
                />
                <label
                  htmlFor="save-date-gbas"
                  className="text-xs text-slate-600 cursor-pointer select-none font-medium"
                >
                  Simpan tanggal ini ke data survey di database
                </label>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              className="text-xs font-semibold rounded-xl"
              onClick={() => setPrintModalActor(null)}
            >
              Batal
            </Button>
            <Button
              size="sm"
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-md shadow-indigo-200"
              onClick={() => printModalActor && handleGeneratePDF(printModalActor, selectedPrintDate, saveDateToSurvey)}
              disabled={generatingPdfId === printModalActor?.id}
            >
              {generatingPdfId === printModalActor?.id ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  Membuat PDF...
                </>
              ) : (
                <>
                  <FileDown className="w-3.5 h-3.5 mr-1.5" />
                  Download Berita Acara (PDF)
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ───────────────────────────────────────────────────────────────────────────── */}
      {/* MODAL BATCH DOWNLOAD PROGRESS */}
      {/* ───────────────────────────────────────────────────────────────────────────── */}
      <Dialog open={isBatchDownloading} onOpenChange={() => {}}>
        <DialogContent className="max-w-md rounded-2xl p-6 text-center">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center justify-center gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
              Mengunduh Dokumen Berita Acara
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Harap jangan menutup halaman ini sampai proses download selesai.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <div className="flex justify-between text-xs font-bold text-slate-700">
                <span>Progres Download</span>
                <span>{batchProgress.current} dari {batchProgress.total} file</span>
              </div>
              <Progress value={(batchProgress.current / Math.max(1, batchProgress.total)) * 100} className="h-2.5 bg-slate-100" />
            </div>

            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs text-slate-600">
              Sedang memproses: <strong className="text-indigo-700">{batchProgress.currentName}</strong>
            </div>

            <Button
              variant="outline"
              size="sm"
              className="text-xs text-red-600 border-red-200 hover:bg-red-50"
              onClick={() => setCancelBatch(true)}
            >
              Batalkan Sisa Download
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ───────────────────────────────────────────────────────────────────────────── */}
      {/* MODAL DETAIL DATA SURVEY */}
      {/* ───────────────────────────────────────────────────────────────────────────── */}
      <Dialog open={!!viewingActor} onOpenChange={(open) => !open && setViewingActor(null)}>
        <DialogContent className="flex flex-col max-w-2xl w-[calc(100%-1.5rem)] max-h-[88vh] overflow-y-auto overflow-x-hidden rounded-2xl p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ClipboardCheck className="w-5 h-5 text-indigo-600" />
              Detail Berita Acara & Data Survey
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Rincian hasil verifikasi lapangan dan data pejabat penandatangan.
            </DialogDescription>
          </DialogHeader>

          {viewingActor && (
            <div className="w-full min-w-0 space-y-4 pt-1 text-xs">
              {(() => {
                const surveyPhoto = viewingActor.surveyData?.fotoSurveyUrl || viewingActor.photoSurveyUrl;
                const validPhoto = (surveyPhoto && surveyPhoto !== viewingActor.comparisonPhotoUrl) 
                  ? surveyPhoto 
                  : null;
                return validPhoto ? (
                  <div className="space-y-1.5">
                    <Label className="font-bold text-slate-700">Foto Survey Lapangan</Label>
                    <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100 max-h-64 flex items-center justify-center">
                      <img 
                        src={validPhoto} 
                        alt="Foto Survey"
                        className="w-full h-auto object-cover max-h-64"
                      />
                    </div>
                  </div>
                ) : null;
              })()}

              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Nama Pelaku Usaha (Survey)</span>
                  <p className="font-bold text-slate-800 text-sm">{viewingActor.surveyData?.namaPemilik || viewingActor.fullName}</p>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">NIK (Survey)</span>
                  <p className="font-mono font-bold text-slate-800 text-sm">{viewingActor.surveyData?.nik || viewingActor.nik}</p>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Nama Usaha (Survey)</span>
                  <p className="font-semibold text-slate-800">{viewingActor.surveyData?.namaUsaha || viewingActor.businessName || "-"}</p>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Bidang Usaha (Survey)</span>
                  <p className="font-semibold text-indigo-600">{viewingActor.surveyData?.bidangUsaha || viewingActor.businessCategory || "-"}</p>
                </div>
                <div className="col-span-2">
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Alamat Usaha / Rumah (Survey)</span>
                  <p className="text-slate-700">{viewingActor.surveyData?.alamatUsaha || viewingActor.surveyData?.alamatRumah || viewingActor.address || "-"}</p>
                </div>
              </div>

              {viewingActor.surveyData && (
                <div className="space-y-2">
                  <Label className="font-bold text-slate-700">Hasil Kuesioner Survey Dinas</Label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 bg-white p-3.5 rounded-xl border border-slate-200">
                    <div>
                      <span className="text-[10px] text-slate-400 block">Tahun Berdiri</span>
                      <span className="font-semibold text-slate-800">{viewingActor.surveyData.tahunBerdiri || "-"}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Modal Usaha</span>
                      <span className="font-semibold text-slate-800">{viewingActor.surveyData.modalUsaha || "-"}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Omset Bulanan</span>
                      <span className="font-semibold text-slate-800">{viewingActor.surveyData.omset || "-"}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Status Tempat Usaha</span>
                      <span className="font-semibold text-slate-800">{viewingActor.surveyData.status || "-"}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Hasil Kelayakan</span>
                      <span className="font-bold text-emerald-600">{viewingActor.surveyData.hasilSurvey || "Layak"}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Pernah Terima Hibah</span>
                      <span className="font-semibold text-slate-800">{viewingActor.surveyData.hibah?.pernah ? "Pernah" : "Belum Pernah"}</span>
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <Label className="font-bold text-slate-700">Pejabat Penandatangan Berita Acara</Label>
                <div className="grid grid-cols-2 gap-3 bg-indigo-50/50 p-3.5 rounded-xl border border-indigo-100">
                  <div>
                    <span className="text-[10px] font-bold text-indigo-700 uppercase block">Petugas Survey</span>
                    <p className="font-bold text-slate-800">{viewingActor.surveyData?.pejabatData?.petugas?.nama || viewingActor.petugasSurvey || "-"}</p>
                    <p className="text-[10px] font-mono text-slate-500">NIP: {viewingActor.surveyData?.pejabatData?.petugas?.nipppk || "-"}</p>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-indigo-700 uppercase block">Verifikator Dinas</span>
                    <p className="font-bold text-slate-800">{viewingActor.surveyData?.pejabatData?.verifikator?.nama || (viewingActor as any).verifikatorDinas || "-"}</p>
                    <p className="text-[10px] font-mono text-slate-500">NIP: {viewingActor.surveyData?.pejabatData?.verifikator?.nipppk || "-"}</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="w-full pt-3 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-end gap-2 sm:space-x-0">
            {viewingActor && isAdmin && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="bg-amber-50 hover:bg-amber-100 text-amber-700 border-amber-200 font-bold text-xs rounded-xl px-3.5"
                  onClick={() => {
                    const target = viewingActor
                    setViewingActor(null)
                    handleOpenEditPejabat(target)
                  }}
                >
                  <Edit className="w-3.5 h-3.5 mr-1.5 shrink-0" />
                  Edit Data Survey
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 font-bold text-xs rounded-xl px-3.5"
                  onClick={() => {
                    const target = viewingActor
                    setViewingActor(null)
                    setReturnVerifikatorActor(target)
                    setReturnVerifikatorReason("")
                  }}
                >
                  <RotateCcw className="w-3.5 h-3.5 mr-1.5 shrink-0" />
                  Kembalikan ke Verifikator
                </Button>
              </>
            )}
            <Button
              size="sm"
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl px-4"
              onClick={() => {
                const target = viewingActor
                setViewingActor(null)
                if (target) handleOpenPrintModal(target)
              }}
            >
              <FileDown className="w-3.5 h-3.5 mr-1.5 shrink-0" />
              Download Berita Acara (PDF)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ───────────────────────────────────────────────────────────────────────────── */}
      {/* MODAL KONFIRMASI KEMBALIKAN KE VERIFIKATOR DINAS */}
      {/* ───────────────────────────────────────────────────────────────────────────── */}
      <Dialog open={!!returnVerifikatorActor} onOpenChange={(open) => !open && setReturnVerifikatorActor(null)}>
        <DialogContent className="max-w-md rounded-2xl p-6">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <RotateCcw className="w-5 h-5 text-rose-600" />
              Kembalikan ke Verifikator Dinas
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Data akan dikembalikan ke antrean Verifikator Dinas sesuai Berita Acara.
            </DialogDescription>
          </DialogHeader>

          {returnVerifikatorActor && (() => {
            const pejabats = returnVerifikatorActor.surveyData?.pejabatData || returnVerifikatorActor.pejabatData
            const vNama = pejabats?.verifikator?.nama || (returnVerifikatorActor as any).verifikatorDinas || (returnVerifikatorActor as any).verifiedDinasBy || "Verifikator Dinas"
            const vNip = pejabats?.verifikator?.nipppk || "-"
            const pNama = pejabats?.petugas?.nama || returnVerifikatorActor.petugasSurvey || returnVerifikatorActor.createdBy || "-"

            return (
              <div className="space-y-4 pt-2 text-xs">
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Pelaku Usaha:</span>
                    <span className="font-bold text-slate-800">{returnVerifikatorActor.fullName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">NIK:</span>
                    <span className="font-mono text-slate-700">{returnVerifikatorActor.nik}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Nama Usaha:</span>
                    <span className="font-semibold text-slate-800">{returnVerifikatorActor.businessName || returnVerifikatorActor.surveyData?.namaUsaha || "-"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Petugas Survey:</span>
                    <span className="font-medium text-slate-700">{pNama}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-1.5">
                    <span className="text-indigo-700 font-bold">Verifikator Tujuan:</span>
                    <span className="font-bold text-indigo-700">{vNama} {vNip !== '-' ? `(NIP: ${vNip})` : ''}</span>
                  </div>
                </div>

                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-amber-900 space-y-1">
                  <div className="font-bold text-[11px] flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    Informasi Pengembalian:
                  </div>
                  <p className="text-[11px] leading-relaxed text-amber-800">
                    Data lengkap (kuesioner, foto survey, lokasi GPS, biodata) akan kembali utuh ke antrean <strong>Verifikasi Dinas (Cek Berkas)</strong> milik <strong>{vNama}</strong>. Data nomor rekening yang telah diinput sebelumnya akan di-reset.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label className="font-bold text-slate-700">Catatan / Alasan Pengembalian (Opsional)</Label>
                  <Textarea
                    value={returnVerifikatorReason}
                    onChange={(e) => setReturnVerifikatorReason(e.target.value)}
                    placeholder="Contoh: Perbaikan verifikasi berkas oleh verifikator dinas terkait..."
                    className="h-20 text-xs rounded-xl bg-white border-slate-300"
                  />
                </div>
              </div>
            )
          })()}

          <DialogFooter className="gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              className="text-xs font-semibold rounded-xl"
              onClick={() => setReturnVerifikatorActor(null)}
              disabled={isSubmittingReturnVerifikator}
            >
              Batal
            </Button>
            <Button
              size="sm"
              className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-md shadow-rose-200"
              onClick={handleExecuteReturnVerifikator}
              disabled={isSubmittingReturnVerifikator}
            >
              {isSubmittingReturnVerifikator ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  Mengembalikan...
                </>
              ) : (
                <>
                  <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                  Kembalikan ke Verifikator
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ───────────────────────────────────────────────────────────────────────────── */}
      {/* MODAL EDIT LENGKAP CATATAN SURVEY DINAS (HANYA UBAH surveyData) */}
      {/* ───────────────────────────────────────────────────────────────────────────── */}
      <Dialog open={!!editPejabatActor} onOpenChange={(open) => !open && setEditPejabatActor(null)}>
        <DialogContent className="flex flex-col max-w-3xl w-[calc(100%-1.5rem)] max-h-[90vh] overflow-y-auto overflow-x-hidden rounded-2xl p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Edit className="w-5 h-5 text-amber-600" />
              Edit Manual Catatan Survey Dinas (GBAS)
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Ubah seluruh data kuesioner, identitas survey, tanggal, dan pejabat Berita Acara secara manual.
            </DialogDescription>
          </DialogHeader>

          {editPejabatActor && (
            <div className="space-y-4 pt-2 text-xs">
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-amber-900 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p className="text-[11px] leading-relaxed">
                  <strong>Khusus Catatan Survey Dinas:</strong> Perubahan di form ini <strong>hanya disimpan pada catatan survey dinas (`surveyData`)</strong> dan tercetak di Berita Acara Survey PDF. <strong>Data induk pelaku usaha</strong> (Pendaftaran, Data Pelaku Usaha, Rekening Bank, LPJ, Data Selesai) <strong>tidak ikut berubah</strong>.
                </p>
              </div>

              {/* 1. Identitas & Kontak Pelaku Usaha (Catatan Survey) */}
              <div className="space-y-2.5 p-3.5 bg-slate-50 rounded-xl border border-slate-200">
                <span className="font-bold text-slate-800 text-[11px] uppercase tracking-wider block">
                  1. Identitas & Kontak (Catatan Survey)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <Label className="text-[10px] text-slate-500">1. Nama Usaha</Label>
                    <Input
                      value={pejabatEditForm.namaUsaha}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, namaUsaha: e.target.value }))}
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-slate-500">2. Nama Pemilik Usaha</Label>
                    <Input
                      value={pejabatEditForm.namaPemilik}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, namaPemilik: e.target.value }))}
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-slate-500">3. NIK</Label>
                    <Input
                      value={pejabatEditForm.nik}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, nik: e.target.value }))}
                      className="h-8 text-xs bg-white rounded-lg font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-[10px] text-slate-500">4a. Jenis Kelamin</Label>
                      <select
                        value={pejabatEditForm.jenisKelamin}
                        onChange={(e) => setPejabatEditForm(prev => ({ ...prev, jenisKelamin: e.target.value }))}
                        className="w-full h-8 text-xs px-2 rounded-lg border border-input bg-white"
                      >
                        <option value="Laki-Laki">Laki-Laki</option>
                        <option value="Perempuan">Perempuan</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px] text-slate-500">4b. Status Keluarga</Label>
                      <Input
                        value={pejabatEditForm.status}
                        onChange={(e) => setPejabatEditForm(prev => ({ ...prev, status: e.target.value }))}
                        placeholder="Kepala Keluarga / Janda / Duda / Lajang"
                        className="h-8 text-xs bg-white rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[10px] text-slate-500">5. Alamat Usaha</Label>
                    <Input
                      value={pejabatEditForm.alamatUsaha}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, alamatUsaha: e.target.value }))}
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[10px] text-slate-500">6a. Alamat Rumah</Label>
                    <Input
                      value={pejabatEditForm.alamatRumah}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, alamatRumah: e.target.value }))}
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-slate-500">6b. No HP Pemilik Usaha</Label>
                    <Input
                      value={pejabatEditForm.noHp}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, noHp: e.target.value }))}
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-slate-500">6c. Email</Label>
                    <Input
                      value={pejabatEditForm.email}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, email: e.target.value }))}
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[10px] text-slate-500">6d. Account Media Sosial</Label>
                    <Input
                      value={pejabatEditForm.sosmed}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, sosmed: e.target.value }))}
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                  </div>
                </div>
              </div>

              {/* 2. Rincian Kuesioner Usaha, DTKS, Izin, Keuangan & Hibah */}
              <div className="space-y-2.5 p-3.5 bg-emerald-50/40 rounded-xl border border-emerald-200/70">
                <span className="font-bold text-emerald-900 text-[11px] uppercase tracking-wider block">
                  2. Kuesioner Survey Usaha, DTKS, Perizinan & Hibah
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <Label className="text-[10px] text-slate-500">7a. Masuk dalam DTKS?</Label>
                    <select
                      value={pejabatEditForm.dtksMasuk ? "YA" : "TIDAK"}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, dtksMasuk: e.target.value === "YA" }))}
                      className="w-full h-8 text-xs px-2 rounded-lg border border-input bg-white"
                    >
                      <option value="TIDAK">TIDAK</option>
                      <option value="YA">YA</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-slate-500">7b. Kategori DTKS (PKH / BPNT / KIP / LANSIA)</Label>
                    <Input
                      value={pejabatEditForm.dtksJenis}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, dtksJenis: e.target.value }))}
                      disabled={!pejabatEditForm.dtksMasuk}
                      placeholder="Contoh: PKH"
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-slate-500">8. Bidang Usaha</Label>
                    <Input
                      value={pejabatEditForm.bidangUsaha}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, bidangUsaha: e.target.value }))}
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-slate-500">10. Tahun Berdiri</Label>
                    <Input
                      value={pejabatEditForm.tahunBerdiri}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, tahunBerdiri: e.target.value }))}
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[10px] text-slate-500">9. Peralatan Yang Digunakan</Label>
                    <Input
                      value={pejabatEditForm.peralatan}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, peralatan: e.target.value }))}
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label className="text-[10px] text-slate-500">11. Izin Yang Dimiliki</Label>
                    <div className="flex flex-wrap items-center gap-3 bg-white p-2 rounded-lg border border-slate-200">
                      {["NIB", "HALAL", "PIRT", "LAINNYA"].map((iz) => {
                        const checked = pejabatEditForm.izin.includes(iz)
                        return (
                          <label key={iz} className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(c) => {
                                setPejabatEditForm((prev) => ({
                                  ...prev,
                                  izin: c
                                    ? Array.from(new Set([...prev.izin, iz]))
                                    : prev.izin.filter((x) => x !== iz),
                                }))
                              }}
                            />
                            <span>{iz}</span>
                          </label>
                        )
                      })}
                      {pejabatEditForm.izin.includes("LAINNYA") && (
                        <Input
                          value={pejabatEditForm.izinLainnya}
                          onChange={(e) => setPejabatEditForm(prev => ({ ...prev, izinLainnya: e.target.value }))}
                          placeholder="Sebutkan izin lainnya..."
                          className="h-7 text-xs flex-1 min-w-[140px]"
                        />
                      )}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-slate-500">12a. Modal Usaha</Label>
                    <Input
                      value={pejabatEditForm.modalUsaha}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, modalUsaha: e.target.value }))}
                      placeholder="Contoh: 5000000"
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-slate-500">12b. Omset per Bulan</Label>
                    <Input
                      value={pejabatEditForm.omset}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, omset: e.target.value }))}
                      placeholder="Contoh: 3000000"
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-slate-500">13a. Pernah Menerima Dana Hibah?</Label>
                    <select
                      value={pejabatEditForm.hibahPernah ? "YA" : "TIDAK"}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, hibahPernah: e.target.value === "YA" }))}
                      className="w-full h-8 text-xs px-2 rounded-lg border border-input bg-white"
                    >
                      <option value="TIDAK">TIDAK</option>
                      <option value="YA">YA</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-[10px] text-slate-500">13b. Dari Mana</Label>
                      <Input
                        value={pejabatEditForm.hibahDariMana}
                        onChange={(e) => setPejabatEditForm(prev => ({ ...prev, hibahDariMana: e.target.value }))}
                        disabled={!pejabatEditForm.hibahPernah}
                        placeholder="Instansi/Sumber"
                        className="h-8 text-xs bg-white rounded-lg"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px] text-slate-500">13c. Tahun Hibah</Label>
                      <Input
                        value={pejabatEditForm.hibahTahun}
                        onChange={(e) => setPejabatEditForm(prev => ({ ...prev, hibahTahun: e.target.value }))}
                        disabled={!pejabatEditForm.hibahPernah}
                        placeholder="Tahun"
                        className="h-8 text-xs bg-white rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[10px] text-slate-500">14. Rencana Penggunaan Dana Hibah</Label>
                    <Textarea
                      value={pejabatEditForm.rencanaPenggunaan}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, rencanaPenggunaan: e.target.value }))}
                      className="min-h-[54px] text-xs bg-white rounded-lg"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[10px] text-slate-500">15. Hasil Survey / Rekomendasi</Label>
                    <Textarea
                      value={pejabatEditForm.hasilSurvey}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, hasilSurvey: e.target.value }))}
                      className="min-h-[54px] text-xs bg-white rounded-lg"
                    />
                  </div>
                </div>
              </div>

              {/* 3. Tanggal & Pejabat Penandatangan Berita Acara */}
              <div className="space-y-3 p-3.5 bg-indigo-50/50 rounded-xl border border-indigo-100">
                <span className="font-bold text-indigo-900 text-[11px] uppercase tracking-wider block">
                  3. Tanggal Survey & Pejabat Penandatangan Berita Acara
                </span>
                <div className="space-y-1">
                  <Label className="text-[10px] text-slate-600 font-bold">Tanggal Survey / Berita Acara</Label>
                  <Input
                    type="date"
                    value={pejabatEditForm.tanggalSurvey}
                    onChange={(e) => setPejabatEditForm(prev => ({ ...prev, tanggalSurvey: e.target.value }))}
                    className="h-8 text-xs bg-white rounded-lg max-w-xs"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-2 p-2.5 bg-white/80 rounded-xl border border-indigo-100">
                    <span className="font-bold text-indigo-800 text-[10px] uppercase block">Pejabat 1 — Verifikator Dinas</span>
                    <Input
                      value={pejabatEditForm.verifikatorNama}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, verifikatorNama: e.target.value }))}
                      placeholder="Nama Lengkap Verifikator"
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                    <Input
                      value={pejabatEditForm.verifikatorNipppk}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, verifikatorNipppk: e.target.value }))}
                      placeholder="NIPPPK / NIP"
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <Input
                        value={pejabatEditForm.verifikatorPangkat}
                        onChange={(e) => setPejabatEditForm(prev => ({ ...prev, verifikatorPangkat: e.target.value }))}
                        placeholder="Pangkat / Gol"
                        className="h-8 text-xs bg-white rounded-lg"
                      />
                      <Input
                        value={pejabatEditForm.verifikatorJabatan}
                        onChange={(e) => setPejabatEditForm(prev => ({ ...prev, verifikatorJabatan: e.target.value }))}
                        placeholder="Jabatan"
                        className="h-8 text-xs bg-white rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="space-y-2 p-2.5 bg-white/80 rounded-xl border border-slate-200">
                    <span className="font-bold text-slate-700 text-[10px] uppercase block">Pejabat 2 — Petugas Survey</span>
                    <Input
                      value={pejabatEditForm.petugasNama}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, petugasNama: e.target.value }))}
                      placeholder="Nama Petugas Survey"
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                    <Input
                      value={pejabatEditForm.petugasNipppk}
                      onChange={(e) => setPejabatEditForm(prev => ({ ...prev, petugasNipppk: e.target.value }))}
                      placeholder="NIPPPK / NIP"
                      className="h-8 text-xs bg-white rounded-lg"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <Input
                        value={pejabatEditForm.petugasPangkat}
                        onChange={(e) => setPejabatEditForm(prev => ({ ...prev, petugasPangkat: e.target.value }))}
                        placeholder="Pangkat / Gol"
                        className="h-8 text-xs bg-white rounded-lg"
                      />
                      <Input
                        value={pejabatEditForm.petugasJabatan}
                        onChange={(e) => setPejabatEditForm(prev => ({ ...prev, petugasJabatan: e.target.value }))}
                        placeholder="Jabatan"
                        className="h-8 text-xs bg-white rounded-lg"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              className="text-xs rounded-xl"
              onClick={() => setEditPejabatActor(null)}
            >
              Batal
            </Button>
            <Button
              size="sm"
              className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl"
              onClick={handleSavePejabatEdit}
              disabled={isSavingPejabat}
            >
              {isSavingPejabat ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  Menyimpan...
                </>
              ) : (
                "Simpan Catatan Survey"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
