"use client"

import { useState, useMemo, useEffect } from "react"
import { useMemoFirebase, useList, useUser, useDatabase, updateDocumentNonBlocking } from "@/firebase"
import { ref, query, orderByChild, equalTo } from "firebase/database"
import { logActivity, getDeviceType } from "@/lib/logger"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Input } from "@/components/ui/input"
import { Loader2, Search, CreditCard, Building2, User, MapPin, ChevronRight, Printer, Send, CheckCircle2, FileSpreadsheet, MessageCircle, ArrowRightLeft } from "lucide-react"
import { BusinessActor } from "../lib/types"
import { useSearchParams, useRouter } from "next/navigation"
import { Suspense } from "react"
import { Button } from "@/components/ui/button"
import { useToast } from "@/hooks/use-toast"
import { Badge } from "@/components/ui/badge"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { ConfirmDialog } from "@/components/confirm-dialog"

const BANK_LIST = [
  "BCA", "BNI", "BRI", "BRK", "MANDIRI", "BSI", "BTN", "OCBC", "PANIN", "MUAMALAT", "MAYBANK", "BUKOPIN", "DANAMON", "PERMATA", "CIMB NIAGA"
]

function formatWhatsAppPhone(rawPhone?: string): string {
  if (!rawPhone) return ""
  const firstSegment = String(rawPhone).split(/[/,;]/)[0] || ""
  let digits = firstSegment.replace(/\D/g, "")
  if (digits.startsWith("0")) {
    digits = `62${digits.slice(1)}`
  } else if (digits.startsWith("8")) {
    digits = `62${digits}`
  }
  return digits.length >= 9 ? digits : ""
}

function formatIndonesianDate(date: Date): string {
  return date.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  })
}

function buildLpjWhatsAppMessage(
  bankName: string,
  fullName: string,
  bankNumber: string,
  submitDate: Date
): string {
  const bankDisplay = (bankName || "-").toUpperCase().trim()
  const actorName = (fullName || "-").toUpperCase().trim()
  const accountDisplay = (bankNumber || "-").trim()
  const deadlineDate = new Date(submitDate.getTime() + 14 * 24 * 60 * 60 * 1000)

  return [
    "INFO BANTUAN",
    "Bantuan Dana Hibah Bantuan Modal Usaha Yayasan Tunas Bangsa Tahun 2026, telah berhasil kami kirimkan ke rekening pelaku usaha.",
    "Pastikan di cek di rekening yang diserahkan :",
    "",
    `Nama Bank : ${bankDisplay}`,
    `Nama Pelaku Usaha : ${actorName}`,
    `Nomor Rekening : ${accountDisplay}`,
    "Nominal : Rp. 1.000.000,-",
    `Tanggal : ${formatIndonesianDate(submitDate)}`,
    "",
    `Silahkan menyelesaikan Pelaporan Pertanggung Jawaban Dengan menyertakan Fotocopy Lembar LPJ dan Nota Belanja maksimal dalam 14 hari (${formatIndonesianDate(deadlineDate)})`,
    "",
    "Terima kasih",
    "Salam Hormat",
    "",
    "KETUA YAYASAN TUNAS BANGSA",
  ].join("\n")
}

function buildWhatsAppUrl(formattedPhone: string, message: string): string {
  const encodedText = encodeURIComponent(message)
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  if (isMobile) {
    return `https://wa.me/${formattedPhone}?text=${encodedText}`
  }
  return `https://web.whatsapp.com/send?phone=${formattedPhone}&text=${encodedText}`
}

export default function RekeningBankPage() {
  return (
    <Suspense fallback={
      <div className="flex h-screen items-center justify-center bg-background">
        <Loader2 className="w-10 h-10 animate-spin text-primary" />
      </div>
    }>
      <RekeningBankContent />
    </Suspense>
  )
}

function RekeningBankContent() {
  const { user, isUserLoading, userProfile } = useUser()
  const { toast } = useToast()
  const database = useDatabase()
  const [searchQuery, setSearchQuery] = useState("")
  const [isForwarding, setIsForwarding] = useState<string | null>(null)
  const [showForwardDialog, setShowForwardDialog] = useState(false)
  const [forwardPending, setForwardPending] = useState<{ bankName: string; actors: BusinessActor[] } | null>(null)
  const searchParams = useSearchParams()
  const router = useRouter()
  const selectedBank = searchParams.get('bank')

  const isKoordinator = userProfile?.role === 'koordinator'




  // Pre-load cepat dari settings/actors_search (< 100ms)
  const [searchIndexData, setSearchIndexData] = useState<BusinessActor[]>([])
  const [isSearchLoading, setIsSearchLoading] = useState<boolean>(true)

  useEffect(() => {
    try {
      const cached = localStorage.getItem('simpu_rekening_bank_cache')
      if (cached) {
        const parsed = JSON.parse(cached)
        if (Array.isArray(parsed) && parsed.length > 0) {
          setSearchIndexData(parsed)
          setIsSearchLoading(false)
        }
      }
    } catch {}

    if (!database) return
    import("firebase/database").then(({ ref, get }) => {
      get(ref(database, 'settings/actors_search')).then(snap => {
        if (snap.exists()) {
          const val = snap.val() || {}
          const list: BusinessActor[] = Object.entries(val).map(([id, item]: [string, any]) => ({
            ...item,
            id,
          })).filter((a: any) => a.status === 'finish')
          if (list.length > 0) {
            setSearchIndexData(list)
            try { localStorage.setItem('simpu_rekening_bank_cache', JSON.stringify(list)) } catch {}
          }
        }
      }).catch(console.error).finally(() => setIsSearchLoading(false))
    })
  }, [database])

  useEffect(() => {
    if (!database) return
    const handleInvalidation = () => {
      try { localStorage.removeItem('simpu_rekening_bank_cache') } catch {}
      import("firebase/database").then(({ ref, get }) => {
        get(ref(database, 'settings/actors_search')).then(snap => {
          if (snap.exists() && snap.val()) {
            const val = snap.val() || {}
            const list: BusinessActor[] = Object.entries(val).map(([id, item]: [string, any]) => ({
              ...item,
              id,
            })).filter((a: any) => a.status === 'finish')
            setSearchIndexData(list)
            try { localStorage.setItem('simpu_rekening_bank_cache', JSON.stringify(list)) } catch {}
          }
        }).catch(() => {})
      })
    }
    window.addEventListener('simpu_cache_invalidated', handleInvalidation)
    return () => window.removeEventListener('simpu_cache_invalidated', handleInvalidation)
  }, [database])

  const shouldFetchMaster = Boolean(!searchIndexData || searchIndexData.length === 0)
  const memoQuery = useMemoFirebase(() => {
    if (!database || !user || !shouldFetchMaster) return null
    return query(ref(database, 'businessActors'), orderByChild('status'), equalTo('finish'))
  }, [database, user, shouldFetchMaster])



  const { data: allData, isLoading } = useList<BusinessActor>(memoQuery)

  const filteredAndGroupedData = useMemo(() => {
    const sourceList = (allData && allData.length > 0) ? allData : searchIndexData
    if (!sourceList || sourceList.length === 0) return {}

    // Filter actors who are verified (finish) and NOT yet pushed to LPJ
    const verifiedActors = sourceList.filter((a: BusinessActor) => {
      if (!a) return false;
      const basicFilter = (a.status === 'finish') &&
        !a.readyForLPJ &&
        !a.lpjNominal &&
        (
          (a.fullName || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
          (a.bankNumber || "").includes(searchQuery) ||
          (a.businessName || "").toLowerCase().includes(searchQuery.toLowerCase())
        );
      
      if (!basicFilter) return false;

      if (isKoordinator) {
        if (!a.coordinator || !userProfile?.fullName) return false;
        return a.coordinator.toLowerCase() === userProfile.fullName.toLowerCase();
      }
      return true;
    })

    // Grouping by Bank Name
    const groups: Record<string, BusinessActor[]> = {}
    
    // Initialize groups from BANK_LIST to ensure they appear even if empty (or we can skip empty ones)
    // The user said "Menu ini menampilkan Nama Bank dan List Nama", so I'll show only those with data or all from list?
    // I'll show all from the list that have at least one actor.
    
    verifiedActors.forEach((actor: BusinessActor) => {
      const bank = actor.bankName?.toUpperCase().trim() || "LAINNYA"
      // Find matching bank from our official list
      const officialBank = (bank.includes("CIMB") || bank.includes("NIAGA"))
        ? "CIMB NIAGA"
        : (BANK_LIST.find(b => bank.includes(b)) || "LAINNYA")
      
      // If a bank is selected in URL, only include that bank
      if (selectedBank && officialBank !== selectedBank.toUpperCase()) return

      if (!groups[officialBank]) {
        groups[officialBank] = []
      }
      groups[officialBank].push(actor)
    })

    return groups
  }, [allData, searchIndexData, searchQuery, selectedBank, isKoordinator, userProfile])

  const handleForwardToLPJ = (bankName: string, actors: BusinessActor[]) => {
    if (!database) return
    
    // Only forward those who are not ready yet
    const targetActors = actors.filter(a => !a.readyForLPJ)
    if (targetActors.length === 0) {
      toast({ title: "Informasi", description: "Semua data di bank ini sudah diteruskan ke LPJ." })
      return
    }

    setForwardPending({ bankName, actors: targetActors })
    setShowForwardDialog(true)
  }

  const confirmForwardToLPJ = () => {
    if (!database || !forwardPending) return
    const { bankName, actors: targetActors } = forwardPending

    setIsForwarding(bankName)
    
    const now = new Date().toISOString()
    const targetIds = new Set(targetActors.map(a => a.id))
    const searchIndexIds = new Set(searchIndexData.map(item => item.id))

    targetActors.forEach(actor => {
      const actorRef = ref(database, `businessActors/${actor.id}`)
      updateDocumentNonBlocking(actorRef, {
        readyForLPJ: true,
        lpjEntryDate: now,
        lpjNominal: null,
        lpjDoneAt: null
      })

      if (searchIndexIds.has(actor.id)) {
        const searchRef = ref(database, `settings/actors_search/${actor.id}`)
        updateDocumentNonBlocking(searchRef, {
          readyForLPJ: true,
          lpjEntryDate: now,
          lpjNominal: ""
        })
      }
    })

    // Update global stats sequentially so detailedStatus.lpj reflects forwarded data immediately
    import("@/lib/stats-service").then(async ({ updateStatsOnStatusChange }) => {
      for (const actor of targetActors) {
        try {
          const updatedActor = { ...actor, readyForLPJ: true, lpjEntryDate: now, lpjNominal: undefined }
          await updateStatsOnStatusChange(database, actor, updatedActor, updatedActor)
        } catch (e) {
          console.error(e)
        }
      }
    })

    if (searchIndexData.some(item => targetIds.has(item.id))) {
      setSearchIndexData(prev => {
        const updated = prev.map(item =>
          targetIds.has(item.id)
            ? { ...item, readyForLPJ: true, lpjEntryDate: now, lpjNominal: undefined }
            : item
        )
        try {
          localStorage.setItem('simpu_rekening_bank_cache', JSON.stringify(updated))
        } catch {}
        return updated
      })
    }

    logActivity({
      query: `TERUSKAN KE LPJ: ${bankName} (${targetActors.length} DATA)`,
      results: "Berhasil",
      device: getDeviceType(navigator.userAgent),
      source: 'Web',
      method: 'REKENING BANK',
      userId: user?.email || user?.uid || 'Admin'
    })

    toast({ title: "Berhasil Diteruskan", description: `${targetActors.length} data dikirim ke antrean LPJ.` })
    setTimeout(() => setIsForwarding(null), 1000)
    setForwardPending(null)
  }

  const handlePushLPJActor = (actor: BusinessActor, groupBankName: string) => {
    if (!database) return

    const alreadyReady = Boolean(actor.readyForLPJ)
    const bankDisplay = (actor.bankName || groupBankName || "-").toUpperCase().trim()
    const actorName = (actor.fullName || "-").toUpperCase().trim()

    let submitDate: Date
    if (!alreadyReady) {
      const nowIso = new Date().toISOString()
      submitDate = new Date(nowIso)

      const actorRef = ref(database, `businessActors/${actor.id}`)
      updateDocumentNonBlocking(actorRef, {
        readyForLPJ: true,
        lpjEntryDate: nowIso,
        lpjNominal: null,
        lpjDoneAt: null
      })

      if (searchIndexData.some(item => item.id === actor.id)) {
        const searchRef = ref(database, `settings/actors_search/${actor.id}`)
        updateDocumentNonBlocking(searchRef, {
          readyForLPJ: true,
          lpjEntryDate: nowIso,
          lpjNominal: ""
        })
        setSearchIndexData(prev => {
          const updated = prev.map(item =>
            item.id === actor.id
              ? { ...item, readyForLPJ: true, lpjEntryDate: nowIso, lpjNominal: undefined }
              : item
          )
          try {
            localStorage.setItem('simpu_rekening_bank_cache', JSON.stringify(updated))
          } catch {}
          return updated
        })
      }

      import("@/lib/stats-service").then(({ updateStatsOnStatusChange }) => {
        const updatedActor = { ...actor, readyForLPJ: true, lpjEntryDate: nowIso, lpjNominal: undefined }
        updateStatsOnStatusChange(database, actor, updatedActor, updatedActor).catch(e => console.error(e))
      })
    } else {
      const parsed = actor.lpjEntryDate ? new Date(actor.lpjEntryDate) : null
      submitDate = parsed && !isNaN(parsed.getTime()) ? parsed : new Date()
    }

    const message = buildLpjWhatsAppMessage(
      bankDisplay,
      actorName,
      actor.bankNumber || "",
      submitDate
    )
    const rawPhone = actor.phone || actor.surveyData?.noHp || ""
    const formattedPhone = formatWhatsAppPhone(rawPhone)

    if (formattedPhone) {
      const waUrl = buildWhatsAppUrl(formattedPhone, message)
      window.open(waUrl, "_blank", "noopener,noreferrer")
      toast({
        title: alreadyReady ? "Membuka WhatsApp Web" : "Push LPJ Berhasil",
        description: alreadyReady
          ? `Mengirim ulang info LPJ ke ${actorName} (${rawPhone}).`
          : `${actorName} dipindahkan ke menu LPJ & membuka WhatsApp Web (${rawPhone}).`
      })
    } else {
      toast({
        variant: "destructive",
        title: alreadyReady ? "Kontak Tidak Tersedia" : "Dipindahkan ke LPJ, Kontak Kosong",
        description: `Nomor HP/WhatsApp untuk ${actorName} tidak tersedia atau tidak valid.`
      })
    }

    logActivity({
      query: alreadyReady
        ? `KIRIM WA LPJ: ${actorName} (${bankDisplay})`
        : `PUSH LPJ & WA: ${actorName} (${bankDisplay})`,
      results: "Berhasil",
      device: getDeviceType(navigator.userAgent),
      source: 'Web',
      method: 'REKENING BANK',
      userId: user?.email || user?.uid || 'Admin'
    })
  }

  const handlePrint = () => {
    logActivity({
      query: `CETAK HALAMAN: Rekening Bank ${selectedBank || 'Semua'}`,
      results: "Berhasil",
      device: getDeviceType(navigator.userAgent),
      source: 'Web',
      method: 'REKENING BANK',
      userId: user?.email || user?.uid || 'Admin'
    });
    window.print();
  }

  const handleExportExcel = async (actorsToExport?: BusinessActor[], bankTitle?: string) => {
    try {
      let data: BusinessActor[] = []
      let titleBank = bankTitle || (selectedBank ? `Bank ${selectedBank}` : 'Semua Bank')

      if (actorsToExport && actorsToExport.length > 0) {
        data = actorsToExport
      } else {
        // Collect all actors currently displayed across all grouped banks
        Object.values(filteredAndGroupedData).forEach(group => {
          data.push(...group)
        })
      }

      if (data.length === 0) {
        toast({ title: "Tidak Ada Data", description: "Tidak ada data rekening untuk di-export." })
        return
      }

      toast({ title: "⏳ Memproses Excel", description: `Sedang menyiapkan file Excel ${titleBank}...` })

      const ExcelJS = (await import("exceljs")).default || await import("exceljs")
      const workbook = new ExcelJS.Workbook()
      const worksheet = workbook.addWorksheet("Data Rekening Bank")

      // Page Setup: Landscape, A4 (paperSize: 9), Fit to 1 page wide, pas kiri kanan & tengah horizontal
      worksheet.pageSetup = {
        orientation: "landscape",
        paperSize: 9, // A4
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        horizontalCentered: true, // Margin pas rata tengah kiri-kanan saat print
        margins: {
          left: 0.5,
          right: 0.5,
          top: 0.5,
          bottom: 0.5,
          header: 0.3,
          footer: 0.3
        }
      }

      // Title rows
      const titleRow = worksheet.addRow([`DAFTAR REKENING BANK PELAKU USAHA - ${titleBank.toUpperCase()}`])
      titleRow.font = { name: "Tahoma", size: 13, bold: true, color: { argb: "FF1E293B" } }
      titleRow.alignment = { vertical: "middle", horizontal: "left" }
      titleRow.height = 30

      const subTitleRow = worksheet.addRow([`Tanggal Cetak: ${new Date().toLocaleDateString('id-ID', { dateStyle: 'full' })} | Total: ${data.length} Data`])
      subTitleRow.font = { name: "Tahoma", size: 9, italic: true, color: { argb: "FF64748B" } }
      subTitleRow.alignment = { vertical: "middle", horizontal: "left" }
      subTitleRow.height = 20

      worksheet.addRow([]) // Spacer row

      // Header columns specification
      // Requested columns:
      // - No
      // - Nomor Rekening
      // - Nama Pelaku Usaha
      // - Kontak Pelaku Usaha
      // - Nominal
      const headerRow = worksheet.addRow([
        "NO",
        "NOMOR REKENING",
        "NAMA PELAKU USAHA",
        "KONTAK PELAKU USAHA",
        "NOMINAL"
      ])

      // 40 pixel is equivalent to 30 pt in Excel
      headerRow.height = 30
      headerRow.eachCell((cell) => {
        cell.font = { name: "Tahoma", size: 10, bold: true, color: { argb: "FFFFFFFF" } }
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FF0284C7" } // Professional Sky-600 / Primary
        }
        cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true }
        cell.border = {
          top: { style: "thin", color: { argb: "FFCBD5E1" } },
          left: { style: "thin", color: { argb: "FFCBD5E1" } },
          bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
          right: { style: "thin", color: { argb: "FFCBD5E1" } }
        }
      })

      // Column widths (proporsional & pas mengisi lebar kertas landscape A4)
      worksheet.getColumn(1).width = 8   // NO
      worksheet.getColumn(2).width = 28  // NOMOR REKENING
      worksheet.getColumn(3).width = 46  // NAMA PELAKU USAHA
      worksheet.getColumn(4).width = 28  // KONTAK PELAKU USAHA
      worksheet.getColumn(5).width = 26  // NOMINAL

      // Add Data Rows with row height 30 pt (40px)
      data.forEach((actor, index) => {
        const row = worksheet.addRow([
          index + 1,
          String(actor.bankNumber || "-"),
          actor.fullName || "-",
          actor.phone || "-",
          1000000
        ])

        // 40 pixel in Excel is 30 points
        row.height = 30

        row.eachCell((cell, colNumber) => {
          cell.font = { name: "Tahoma", size: 10 }
          cell.border = {
            top: { style: "thin", color: { argb: "FFE2E8F0" } },
            left: { style: "thin", color: { argb: "FFE2E8F0" } },
            bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
            right: { style: "thin", color: { argb: "FFE2E8F0" } }
          }

          // Alternating row background for clean look
          if (index % 2 === 1) {
            cell.fill = {
              type: "pattern",
              pattern: "solid",
              fgColor: { argb: "FFF8FAFC" }
            }
          }

          // Alignment and number formatting
          if (colNumber === 1) {
            cell.alignment = { vertical: "middle", horizontal: "center" }
          } else if (colNumber === 2) {
            // Nomor rekening: formatted as text to avoid scientific notation
            cell.numFmt = "@"
            cell.alignment = { vertical: "middle", horizontal: "center" }
            cell.font = { name: "Tahoma", size: 10, bold: true, color: { argb: "FF0284C7" } }
          } else if (colNumber === 3) {
            cell.alignment = { vertical: "middle", horizontal: "left" }
          } else if (colNumber === 4) {
            cell.numFmt = "@"
            cell.alignment = { vertical: "middle", horizontal: "center" }
          } else if (colNumber === 5) {
            cell.numFmt = '"Rp. "#,##0'
            cell.alignment = { vertical: "middle", horizontal: "right" }
            cell.font = { name: "Tahoma", size: 10, bold: true, color: { argb: "FF16A34A" } }
          }
        })
      })

      // Total Row
      const totalRow = worksheet.addRow([
        "TOTAL",
        "",
        "",
        `${data.length} Orang`,
        data.length * 1000000
      ])
      totalRow.height = 30
      worksheet.mergeCells(`A${totalRow.number}:C${totalRow.number}`)

      totalRow.eachCell((cell, colNumber) => {
        cell.font = { name: "Tahoma", size: 10, bold: true, color: { argb: "FF1E293B" } }
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF1F5F9" }
        }
        cell.border = {
          top: { style: "medium", color: { argb: "FF94A3B8" } },
          left: { style: "thin", color: { argb: "FFE2E8F0" } },
          bottom: { style: "medium", color: { argb: "FF94A3B8" } },
          right: { style: "thin", color: { argb: "FFE2E8F0" } }
        }
        if (colNumber === 1) {
          cell.alignment = { vertical: "middle", horizontal: "center" }
        } else if (colNumber === 4) {
          cell.alignment = { vertical: "middle", horizontal: "center" }
        } else if (colNumber === 5) {
          cell.numFmt = '"Rp. "#,##0'
          cell.alignment = { vertical: "middle", horizontal: "right" }
        }
      })

      // Write to buffer and trigger download
      const buffer = await workbook.xlsx.writeBuffer()
      const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      const sanitizeName = titleBank.replace(/[^a-zA-Z0-9]/g, "_")
      const nowStr = new Date().toISOString().split("T")[0]
      a.href = url
      a.download = `Rekening_Bank_${sanitizeName}_${nowStr}.xlsx`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(url), 5000)

      logActivity({
        query: `EXPORT EXCEL: Rekening Bank ${titleBank} (${data.length} DATA)`,
        results: "Berhasil",
        device: getDeviceType(navigator.userAgent),
        source: "Web",
        method: "REKENING BANK",
        userId: user?.email || user?.uid || "Admin"
      })

      toast({ title: "✅ Export Berhasil", description: `${data.length} data rekening berhasil di-export ke file Excel.` })
    } catch (error: any) {
      console.error("Export Excel Error:", error)
      toast({ variant: "destructive", title: "Gagal Export", description: error?.message || "Terjadi kesalahan saat memproses file Excel." })
    }
  }

  if (isUserLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <Loader2 className="w-10 h-10 animate-spin text-primary" />
      </div>
    )
  }

  if (!user) return null

  return (
    <div className="p-0.5 sm:p-4 md:p-8 space-y-4 sm:space-y-6 md:space-y-8 max-w-7xl mx-auto animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4 print:hidden">
        <div className="space-y-1 relative">
          <div className="flex items-center gap-3">
            <SidebarTrigger className="text-primary hover:bg-primary/10 transition-colors" />
            <h1 className="text-3xl md:text-5xl font-black tracking-tight font-headline text-gradient uppercase drop-shadow-sm flex items-center gap-3">
              <CreditCard className="w-8 h-8 md:w-12 md:h-12 text-primary" /> {selectedBank ? `Bank ${selectedBank}` : 'Rekening Bank'}
            </h1>
          </div>
          <p className="text-xs md:text-sm text-slate-600 font-semibold">
            {selectedBank ? `Daftar rekening untuk bank ${selectedBank} yang telah terverifikasi.` : 'Daftar rekening pelaku usaha yang telah terverifikasi, dikelompokkan per Bank.'}
          </p>
        </div>
        
        <div className="flex flex-col md:flex-row gap-3 w-full md:w-auto">
          <div className="relative w-full md:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground w-3.5 h-3.5" />
            <Input 
              placeholder="Cari..." 
              className="pl-9 h-10 bg-white/50 backdrop-blur-sm border-primary/20 focus-visible:ring-primary rounded-xl"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <button 
            onClick={() => router.push('/hasil-verifikasi?coordinator=BELUM_REKENING')}
            className="h-10 px-4 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl shadow-lg shadow-amber-500/20 hover:scale-105 active:scale-95 transition-all flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            title="Input nomor rekening bagi pelaku usaha yang telah lolos verifikasi"
          >
            <CreditCard className="w-4 h-4" /> INPUT REKENING
          </button>
          <button 
            onClick={() => handleExportExcel()}
            className="h-10 px-5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-lg shadow-emerald-600/20 hover:scale-105 active:scale-95 transition-all flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" /> EXPORT EXCEL
          </button>
          <button 
            onClick={handlePrint}
            className="h-10 px-6 bg-primary text-white font-bold rounded-xl shadow-lg shadow-primary/20 hover:scale-105 active:scale-95 transition-all flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Printer className="w-4 h-4" /> CETAK DATA
          </button>
        </div>
      </div>

      <div className="space-y-8">
        {/* Print Only Header */}
        <div className="hidden print:block text-center space-y-1 mb-8">
          <h1 className="text-2xl font-black uppercase tracking-tight">DAFTAR PELAKU USAHA</h1>
          <h2 className="text-lg font-bold uppercase tracking-widest text-slate-800">
            BANK {selectedBank || 'SEMUA BANK'}
          </h2>
          <div className="w-full h-1 bg-black my-2" />
          <p suppressHydrationWarning className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Dicetak pada: {new Date().toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' })}
          </p>
        </div>

        {isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-4 text-muted-foreground">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
            <p className="font-bold animate-pulse uppercase tracking-widest text-xs">Memuat Data Rekening...</p>
          </div>
        ) : Object.keys(filteredAndGroupedData).length > 0 ? (
          BANK_LIST.concat(["LAINNYA"]).map(bankName => {
            const actors = filteredAndGroupedData[bankName]
            if (!actors || actors.length === 0) return null

            return (
              <div key={bankName} className="space-y-4 animate-in slide-in-from-bottom-4 duration-500 break-inside-avoid">
                <div className="flex items-center gap-3 px-2 print:px-0">
                  <div className="bg-primary text-white p-2 rounded-xl shadow-lg shadow-primary/20 print:hidden">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div className="flex-1">
                    <h2 className="text-xl font-black text-slate-800 uppercase tracking-tight">{bankName}</h2>
                    <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest print:hidden">{actors.length} Pelaku Usaha</p>
                  </div>
                  <Button 
                    size="sm" 
                    variant="outline" 
                    onClick={() => handleExportExcel(actors, bankName)}
                    className="h-8 rounded-lg border-emerald-600/30 text-emerald-700 hover:bg-emerald-600 hover:text-white font-bold text-[10px] px-3 gap-1.5 print:hidden"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    EXPORT EXCEL
                  </Button>
                  <Button 
                    size="sm" 
                    variant="outline" 
                    disabled={isForwarding === bankName || actors.every(a => a.readyForLPJ)}
                    onClick={() => handleForwardToLPJ(bankName, actors)}
                    className="h-8 rounded-lg border-primary/20 text-primary hover:bg-primary hover:text-white font-bold text-[10px] px-3 gap-2 print:hidden"
                  >
                    {isForwarding === bankName ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                    TERUSKAN KE LPJ
                  </Button>
                </div>

                <Card className="glass border-none shadow-xl overflow-hidden rounded-3xl print:shadow-none print:border-2 print:border-black print:rounded-none">
                  <CardContent className="p-0">
                    {/* Mobile Card View */}
                    <div className="md:hidden print:hidden divide-y divide-slate-100 dark:divide-slate-800">
                      {actors.map((actor, index) => (
                        <div key={actor.id} className="p-4 space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <span className="flex items-center justify-center w-6 h-6 rounded-full bg-primary/10 text-primary font-black text-xs shrink-0">
                                {index + 1}
                              </span>
                              <div>
                                {actor.isReplaced && actor.replacementData?.previousData && (
                                  <div className="mb-1 px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[9px] leading-tight">
                                    <span className="font-black uppercase text-amber-700 dark:text-amber-300">Sebelumnya: </span>
                                    <span className="font-bold uppercase text-slate-600 dark:text-slate-300 line-through decoration-amber-500/70">
                                      {actor.replacementData.previousData.fullName || "-"}
                                    </span>
                                    <span className="block font-black text-indigo-700 dark:text-indigo-300 uppercase">
                                      ↓ Digantikan ({actor.replacementData.alasanPenggantian})
                                    </span>
                                  </div>
                                )}
                                <h4 className="font-bold text-sm text-slate-800 dark:text-slate-200 uppercase leading-tight flex items-center gap-1.5 flex-wrap">
                                  <span>{actor.fullName}</span>
                                  {actor.isReplaced && (
                                    <Badge
                                      variant="outline"
                                      className="h-4 text-[8px] font-black uppercase text-indigo-700 bg-indigo-50 border-indigo-200 gap-0.5"
                                      title={`Pengganti dari: ${actor.replacementData?.previousData?.fullName || "-"} (${actor.replacementData?.alasanPenggantian || "-"})`}
                                    >
                                      <ArrowRightLeft className="w-2.5 h-2.5" /> PENGGANTI
                                    </Badge>
                                  )}
                                </h4>
                                <p className="text-[11px] text-muted-foreground uppercase font-medium">
                                  {actor.businessName || "-"}
                                </p>
                              </div>
                            </div>
                            <span className="font-mono font-black text-xs text-emerald-600 dark:text-emerald-400 shrink-0">
                              Rp 1.000.000
                            </span>
                          </div>

                          <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl space-y-1.5 border border-slate-100 dark:border-slate-800">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-muted-foreground font-medium">Nomor Rekening:</span>
                              <span className="font-mono font-bold text-primary dark:text-primary-foreground">
                                {actor.bankNumber || "-"}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-muted-foreground font-medium">Nama Bank:</span>
                              <span className="font-semibold uppercase text-slate-700 dark:text-slate-300">
                                {actor.bankName || bankName}
                              </span>
                            </div>
                            {actor.readyForLPJ && (
                              <div className="pt-1 flex justify-end">
                                <Badge variant="outline" className="h-5 text-[9px] font-black uppercase text-emerald-600 bg-emerald-50 border-emerald-200 gap-1">
                                  <CheckCircle2 className="w-2.5 h-2.5" /> LPJ READY
                                </Badge>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-end gap-2 pt-1">
                            {!actor.readyForLPJ ? (
                              <Button
                                size="sm"
                                onClick={() => handlePushLPJActor(actor, bankName)}
                                title={actor.phone ? `Push ke LPJ & kirim WA ke ${actor.phone}` : "Push ke LPJ (Nomor WA belum tersedia)"}
                                className="h-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] px-3 gap-1.5 shadow-sm shadow-emerald-600/20"
                              >
                                <Send className="w-3 h-3" />
                                PUSH LPJ
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handlePushLPJActor(actor, bankName)}
                                title={actor.phone ? `Kirim ulang pesan WA ke ${actor.phone}` : "Nomor WA belum tersedia"}
                                className="h-8 rounded-lg border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white font-bold text-[10px] px-3 gap-1.5"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                KIRIM WA
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Desktop Table View */}
                    <div className="hidden md:block print:block overflow-x-auto">
                      <Table className="print:border-collapse">
                        <TableHeader className="bg-slate-50/50 print:bg-slate-100">
                          <TableRow className="hover:bg-transparent border-b-slate-100 print:border-b-2 print:border-black">
                            <TableHead className="w-[50px] font-black uppercase text-[10px] tracking-widest py-4 pl-6 print:text-black print:border-r-2 print:border-black">NO</TableHead>
                            <TableHead className="w-[180px] font-black uppercase text-[10px] tracking-widest py-4 print:text-black print:border-r-2 print:border-black text-center">Nomor Rekening</TableHead>
                            <TableHead className="w-[120px] font-black uppercase text-[10px] tracking-widest py-4 print:text-black print:border-r-2 print:border-black text-center">Nama Bank</TableHead>
                            <TableHead className="font-black uppercase text-[10px] tracking-widest py-4 print:text-black print:border-r-2 print:border-black text-center">Nama Pelaku Usaha</TableHead>
                            <TableHead className="w-[150px] font-black uppercase text-[10px] tracking-widest py-4 pr-6 text-right print:text-black text-center">Nominal</TableHead>
                            <TableHead className="w-[150px] font-black uppercase text-[10px] tracking-widest py-4 pr-6 text-center print:hidden">Aksi</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {actors.map((actor, index) => (
                            <TableRow key={actor.id} className="group hover:bg-primary/5 transition-colors border-b-slate-50 print:border-b-2 print:border-black">
                              <TableCell className="py-4 pl-6 font-bold text-xs print:text-black print:border-r-2 print:border-black text-center">
                                {index + 1}
                              </TableCell>
                              <TableCell className="font-mono text-base font-black text-primary py-4 print:text-black print:border-r-2 print:border-black text-center">
                                {actor.bankNumber || "-"}
                              </TableCell>
                              <TableCell className="font-bold text-xs uppercase text-slate-600 print:text-black print:border-r-2 print:border-black text-center">
                                {actor.bankName || bankName}
                              </TableCell>
                              <TableCell className="print:border-r-2 print:border-black pl-4">
                                <div className="flex items-center justify-between gap-4">
                                  <div className="flex flex-col gap-0.5">
                                    {actor.isReplaced && actor.replacementData?.previousData && (
                                      <div className="mb-0.5 px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[9px] leading-tight w-fit print:bg-transparent print:border-black/40">
                                        <span className="font-black uppercase text-amber-700 dark:text-amber-300 print:text-black">Sebelumnya: </span>
                                        <span className="font-bold uppercase text-slate-600 dark:text-slate-300 line-through decoration-amber-500/70 print:text-black">
                                          {actor.replacementData.previousData.fullName || "-"}
                                        </span>
                                        <span className="ml-1 font-bold text-indigo-700 dark:text-indigo-300 print:text-black">
                                          ({actor.replacementData.alasanPenggantian}) ↓
                                        </span>
                                      </div>
                                    )}
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-bold text-slate-800 uppercase text-sm leading-tight print:text-black">
                                        {actor.fullName}
                                      </span>
                                      {actor.isReplaced && (
                                        <Badge
                                          variant="outline"
                                          className="h-4 text-[8px] font-black uppercase text-indigo-700 bg-indigo-50 border-indigo-200 gap-0.5 print:hidden"
                                          title={`Pengganti dari: ${actor.replacementData?.previousData?.fullName || "-"} (${actor.replacementData?.alasanPenggantian || "-"})`}
                                        >
                                          <ArrowRightLeft className="w-2.5 h-2.5" /> PENGGANTI
                                        </Badge>
                                      )}
                                    </div>
                                    <span className="text-[10px] font-bold text-muted-foreground uppercase print:hidden">{actor.businessName}</span>
                                  </div>
                                  {actor.readyForLPJ && (
                                    <Badge variant="outline" className="h-5 text-[8px] font-black uppercase text-emerald-600 bg-emerald-50 border-emerald-200 gap-1 print:hidden">
                                       <CheckCircle2 className="w-2.5 h-2.5" /> LPJ READY
                                    </Badge>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="text-right pr-6 font-mono font-black text-sm text-emerald-600 print:text-black text-center whitespace-nowrap">
                                Rp. 1.000.000
                              </TableCell>
                              <TableCell className="py-4 pr-6 text-center print:hidden whitespace-nowrap">
                                {!actor.readyForLPJ ? (
                                  <Button
                                    size="sm"
                                    onClick={() => handlePushLPJActor(actor, bankName)}
                                    title={actor.phone ? `Push ke LPJ & kirim WA ke ${actor.phone}` : "Push ke LPJ (Nomor WA belum tersedia)"}
                                    className="h-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] px-3 gap-1.5 shadow-sm shadow-emerald-600/20"
                                  >
                                    <Send className="w-3 h-3" />
                                    PUSH LPJ
                                  </Button>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handlePushLPJActor(actor, bankName)}
                                    title={actor.phone ? `Kirim ulang pesan WA ke ${actor.phone}` : "Nomor WA belum tersedia"}
                                    className="h-8 rounded-lg border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white font-bold text-[10px] px-3 gap-1.5"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                    KIRIM WA
                                  </Button>
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )
          })
        ) : (
          <div className="py-32 flex flex-col items-center justify-center text-center space-y-4 glass rounded-3xl border-dashed border-2 border-slate-200">
            <div className="bg-slate-100 p-6 rounded-full">
              <CreditCard className="w-12 h-12 text-slate-300" />
            </div>
            <div className="space-y-1">
              <h3 className="font-black text-xl text-slate-800 uppercase">Tidak Ada Data</h3>
              <p className="text-sm text-muted-foreground font-medium">Belum ada data rekening yang terverifikasi untuk ditampilkan.</p>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={showForwardDialog}
        onOpenChange={setShowForwardDialog}
        icon={<Send className="w-6 h-6" />}
        title="Teruskan ke LPJ"
        description={`Teruskan ${forwardPending?.actors.length ?? 0} data dari ${forwardPending?.bankName ?? ""} ke menu LPJ?`}
        confirmText="Ya, Lanjutkan"
        confirmIcon={<Send className="w-4 h-4" />}
        variant="default"
        onConfirm={confirmForwardToLPJ}
      />
    </div>
  )
}
