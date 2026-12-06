"use client"

import React, { useState } from "react"
import { useDatabase, useList, useMemoFirebase, useUser, useObject } from "@/firebase"
import { ref } from "firebase/database"
import { logActivity, getDeviceType } from "@/lib/logger"
import { addTunasBangsaHeader } from "@/lib/pdf-header"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { 
  SearchCheck, 
  Loader2, 
  CheckCircle2, 
  XCircle, 
  Info, 
  Database, 
  UserSearch, 
  User, 
  Eye, 
  FileText, 
  ShieldAlert,
  AlertTriangle,
  Table as TableIcon,
  FileDown
} from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { cn, formatCurrency } from "@/lib/utils"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

export default function CheckDataCollectivePage() {
  const { user, userProfile } = useUser()
  const database = useDatabase()
  const [loading, setLoading] = useState(false)
  const [searchDone, setSearchDone] = useState(false)
  const [inputValue, setInputValue] = useState("")
  const [selectedResult, setSelectedResult] = useState<any | null>(null)
  const [results, setResults] = useState<any[]>([])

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
  const isPetugas = userProfile?.role === 'petugas_survey' || userProfile?.role === 'petugas'
  const hasAccess = isAdmin || isPetugas

  if (isAdminLoading) {
    return (
      <div className="h-screen flex items-center justify-center">
        <Loader2 className="animate-spin text-primary" />
      </div>
    )
  }

  if (!hasAccess) {
    return (
      <div className="p-20 flex flex-col items-center justify-center space-y-4 text-center">
        <ShieldAlert className="w-16 h-16 text-destructive" />
        <h1 className="text-2xl font-bold">Akses Ditolak</h1>
        <p className="text-muted-foreground max-w-md mx-auto">
          Hanya Administrator dan Petugas yang dapat mengakses menu Master Data ini.
        </p>
      </div>
    )
  }

  const handleCheck = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!inputValue.trim()) return
    
    setLoading(true)
    setSearchDone(false)
    const kks = inputValue
      .split(/\n|,/)
      .map(kk => kk.trim())
      .filter(kk => kk.length > 0)
      .slice(0, 20)

    try {
      const allMatches: any[] = []
      
      const fetchPromises = kks.map(async (kk) => {
        try {
          const res = await fetch(`/api/cek-data?type=noKK&q=${encodeURIComponent(kk)}`)
          const json = await res.json()
          const matches = json.success && Array.isArray(json.results) ? json.results : []
          return { kk, matches }
        } catch {
          return { kk, matches: [] }
        }
      })

      const responses = await Promise.all(fetchPromises)

      responses.forEach(({ kk, matches }) => {
        if (matches.length > 0) {
          matches.forEach((match: any) => {
            allMatches.push({
              ...match,
              _searchKk: kk,
              _isMultiple: matches.length > 1,
              nama: match._displayName || match.nama || match.fullName,
              nik: match._displayNik || match.nik,
              usaha: match._displayBusiness || match.usaha || match.businessName,
              statusLpj: match.statusLpj || match._displayStatus || match.status || 'PENDING',
              nominal: match._displayNominal || match.nominal || match.lpjNominal || 0,
            })
          })
        } else {
          allMatches.push({
            noKK: kk,
            _searchKk: kk,
            _notFound: true
          })
        }
      })

      setResults(allMatches)
      setSearchDone(true)

      logActivity({
        query: `CEK DATA KOLEKTIF: ${kks.length} KK`,
        results: `Ditemukan ${allMatches.filter(m => !m._notFound).length} Data`,
        device: getDeviceType(navigator.userAgent),
        source: 'Web',
        method: 'CEK DATA KOLEKTIF',
        userId: user?.email || user?.uid || 'Admin'
      }, database || undefined).catch(err => console.error("Log error:", err))

    } catch (err) {
      console.error("Error in collective check:", err)
      setResults([])
      setSearchDone(true)
    } finally {
      setLoading(false)
    }
  }

  const resetSearch = () => {
    setSearchDone(false)
    setResults([])
    setInputValue("")
  }

  const handleExportPdf = () => {
    import('jspdf').then(({ default: jsPDF }) => {
      import('jspdf-autotable').then(({ default: autoTable }) => {
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
        const pageWidth = doc.internal.pageSize.getWidth()

        // Header Tunas Bangsa
        addTunasBangsaHeader(doc)
        
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(10)
        doc.setTextColor(0)
        doc.text('HASIL PENGECEKKAN DATA KOLEKTIF', pageWidth - 14, 17, { align: 'right' })
        doc.setFontSize(7)
        doc.setTextColor(150)
        doc.text(`Dicetak pada: ${new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}`, pageWidth - 14, 21, { align: 'right' })
        doc.setTextColor(0)

        const tableBody = results.map((res, index) => [
          index + 1,
          res.noKK || res._searchKk || '-',
          (res.nama || res.fullName || (res._notFound ? 'TIDAK DITEMUKAN' : '-')).toUpperCase(),
          (res.coordinator || '-').toUpperCase(),
          (res._source || '-').toUpperCase(),
          (res.statusLpj || (res._notFound ? '-' : 'PENDING')).toUpperCase()
        ])

        const margin = 14
        const usableWidth = pageWidth - margin * 2

        autoTable(doc, {
          startY: 30,
          margin: { left: margin, right: margin },
          tableWidth: usableWidth,
          head: [['No', 'Nomor KK', 'Nama Pelaku Usaha', 'Koordinator', 'Nama Sheet', 'Status']],
          body: tableBody,
          styles: { font: 'helvetica', fontSize: 8, cellPadding: 2, halign: 'center' },
          headStyles: { fillColor: [79, 70, 229], textColor: 255, fontStyle: 'bold', halign: 'center' },
          columnStyles: {
            0: { cellWidth: 10 },
            1: { cellWidth: 35 },
            2: { halign: 'left', cellWidth: 'auto' },
            3: { halign: 'left', cellWidth: 30 },
            4: { cellWidth: 30 },
            5: { cellWidth: 25 },
          },
          didParseCell: (data: any) => {
             if (data.section === 'body' && data.column.index === 2 && data.cell.raw === 'TIDAK DITEMUKAN') {
               data.cell.styles.textColor = [220, 38, 38]
               data.cell.styles.fontStyle = 'italic'
             }
          }
        })

        doc.save(`Hasil_Cek_Kolektif_${new Date().toISOString().slice(0, 10)}.pdf`)
        
        logActivity({
          query: `CETAK PDF: Hasil Cek Data Kolektif`,
          results: "Berhasil",
          device: getDeviceType(navigator.userAgent),
          source: 'Web',
          method: 'CEK DATA KOLEKTIF',
          userId: user?.email || user?.uid || 'Admin'
        })
      })
    })
  }

  return (
    <div className="p-0.5 sm:p-4 md:p-8 max-w-[95rem] mx-auto space-y-5 sm:space-y-8">
      <div className="text-center space-y-3">
        <div className="flex items-center justify-center gap-3">
          <SidebarTrigger className="text-primary hover:bg-primary/10 transition-colors" />
          <div className="inline-flex items-center justify-center p-3 bg-primary/10 rounded-2xl">
            <SearchCheck className="w-8 h-8 text-primary" />
          </div>
          <h1 className="text-xl sm:text-3xl md:text-4xl font-black text-primary font-headline">Cek Data Kolektif</h1>
        </div>
        <p className="text-muted-foreground max-w-xl mx-auto font-medium">
          Validasi hingga 20 Nomor KK sekaligus terhadap Database Master UMKM dan Daftar Blacklist.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-12">
        <Card className="lg:col-span-3 border border-slate-200/80 dark:border-slate-800 shadow-xl dark:shadow-2xl h-fit bg-white/90 dark:bg-[#0B132B] backdrop-blur-md">
          <CardHeader>
            <CardTitle className="text-lg">Input Nomor KK</CardTitle>
            <CardDescription>Masukkan hingga 20 Nomor KK (satu per baris atau dipisah koma).</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCheck} className="space-y-6">
              <div className="space-y-2">
                <Label htmlFor="inputValue" className="font-bold text-foreground">
                  Daftar Nomor KK
                </Label>
                <Textarea 
                  id="inputValue" 
                  placeholder="Contoh:&#10;1234567890123456&#10;1234567890123457" 
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  className="min-h-[200px] font-mono text-base bg-white dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                  required 
                />
                <p className="text-[10px] text-muted-foreground italic">
                  * Maksimal 20 Nomor KK per pengecekkan.
                </p>
              </div>

              <Button type="submit" className="w-full h-12 bg-primary hover:bg-primary/90 font-bold shadow-lg shadow-primary/20" disabled={loading}>
                {loading ? <Loader2 className="w-5 h-5 mr-2 animate-spin" /> : <SearchCheck className="w-5 h-5 mr-2" />}
                Proses Pengecekkan
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="lg:col-span-9 space-y-6">
          {!searchDone && !loading && (
            <div className="flex flex-col items-center justify-center h-full min-h-[400px] border-2 border-dashed rounded-3xl border-slate-200 dark:border-slate-800 bg-white/40 dark:bg-[#0B132B]/60 backdrop-blur-sm p-8 text-center">
              <div className="bg-white/80 dark:bg-slate-800/80 p-4 rounded-full mb-4 shadow-xs">
                <TableIcon className="w-8 h-8 text-muted-foreground/60 dark:text-slate-400" />
              </div>
              <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 mb-2">Hasil akan ditampilkan di sini</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Masukkan daftar Nomor KK di sebelah kiri untuk memulai validasi massal.
              </p>
            </div>
          )}

          {loading && (
            <div className="flex flex-col items-center justify-center h-full min-h-[400px] bg-white/80 dark:bg-[#0B132B]/80 backdrop-blur-md rounded-3xl shadow-sm border border-slate-200/80 dark:border-slate-800 p-8 text-center">
              <Loader2 className="w-12 h-12 text-primary animate-spin mb-4" />
              <p className="text-primary font-bold animate-pulse">Memeriksa Database...</p>
            </div>
          )}

          {searchDone && !loading && (
            <div className="animate-in fade-in duration-500 space-y-6">
              <Card className="border border-slate-200/80 dark:border-slate-800 shadow-xl bg-white dark:bg-[#0B132B] overflow-hidden rounded-2xl">
                <div className="bg-primary/5 dark:bg-primary/10 p-4 border-b border-primary/10 dark:border-primary/20 flex items-center justify-between">
                  <h3 className="font-black text-primary uppercase flex items-center gap-2">
                    <TableIcon className="w-5 h-5" /> Hasil Pengecekkan Kolektif
                  </h3>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={handleExportPdf} className="font-bold border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 shadow-sm">
                      <FileDown className="w-4 h-4 mr-2" /> Cetak PDF
                    </Button>
                    <Button variant="outline" size="sm" onClick={resetSearch} className="font-bold border-primary/20 hover:bg-primary/5 dark:hover:bg-primary/10">
                      Reset
                    </Button>
                  </div>
                </div>
                {/* Mobile Cards View */}
                <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                  {results.map((res, idx) => (
                    <div
                      key={idx}
                      onClick={() => !res._notFound && setSelectedResult(res)}
                      className={cn(
                        "p-4 transition-colors",
                        !res._notFound && "cursor-pointer active:bg-slate-50 dark:active:bg-slate-800/60",
                        res._notFound && "bg-red-50/30 dark:bg-red-950/20",
                        res._isMultiple && "bg-amber-50/30 dark:bg-amber-950/20"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                            #{idx + 1}
                          </span>
                          <span className="font-mono font-bold text-xs text-primary">
                            {res.noKK || res._searchKk}
                          </span>
                          {res._isMultiple && (
                            <span className="inline-flex items-center gap-0.5 text-[8px] bg-amber-500 text-white px-1.5 py-0.5 rounded-full font-black uppercase">
                              <AlertTriangle className="w-2 h-2" /> GANDA
                            </span>
                          )}
                        </div>
                        {!res._notFound && (
                          <span className={cn(
                            "text-[9px] font-black px-2 py-0.5 rounded uppercase shrink-0",
                            res._source === "DATA BLACKLIST" ? "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300" : "bg-primary/10 text-primary"
                          )}>
                            {res._source}
                          </span>
                        )}
                      </div>

                      <div className="text-sm font-bold uppercase text-slate-900 dark:text-white mb-2">
                        {res._notFound ? (
                          <span className="text-red-500 italic">TIDAK DITEMUKAN</span>
                        ) : (
                          res.nama || res.fullName
                        )}
                      </div>

                      {!res._notFound && (
                        <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 dark:bg-slate-900/60 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800">
                          <div>
                            <div className="text-[10px] text-slate-400 dark:text-slate-500 font-semibold uppercase">Usaha</div>
                            <div className="text-slate-700 dark:text-slate-200 font-medium truncate">{res.usaha || res.businessName || "-"}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-400 dark:text-slate-500 font-semibold uppercase">Koordinator</div>
                            <div className="text-slate-700 dark:text-slate-200 font-medium truncate">{res.coordinator || "-"}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-400 dark:text-slate-500 font-semibold uppercase">Status LPJ</div>
                            <span className={cn(
                              "inline-block text-[9px] font-bold px-2 py-0.5 rounded-full uppercase mt-0.5",
                              res.statusLpj?.toLowerCase().includes("lengkap") || res.statusLpj?.toLowerCase().includes("sudah")
                                ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                                : "bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
                            )}>
                              {res.statusLpj || "PENDING"}
                            </span>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-400 dark:text-slate-500 font-semibold uppercase">Nominal LPJ</div>
                            <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                              {formatCurrency(res.nominal || res.lpjNominal || 0)}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Desktop Table View */}
                <div className="hidden md:block overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-muted/50 dark:bg-slate-900/60">
                      <TableRow className="border-b border-slate-100 dark:border-slate-800">
                        <TableHead className="font-black text-[10px] uppercase text-slate-500 dark:text-slate-400">Nomor KK</TableHead>
                        <TableHead className="font-black text-[10px] uppercase text-slate-500 dark:text-slate-400">Nama Pelaku Usaha</TableHead>
                        <TableHead className="font-black text-[10px] uppercase text-slate-500 dark:text-slate-400">Sumber Sheet</TableHead>
                        <TableHead className="font-black text-[10px] uppercase text-slate-500 dark:text-slate-400">Koordinator</TableHead>
                        <TableHead className="font-black text-[10px] uppercase text-slate-500 dark:text-slate-400">Usaha</TableHead>
                        <TableHead className="font-black text-[10px] uppercase text-slate-500 dark:text-slate-400 text-center">Status LPJ</TableHead>
                        <TableHead className="font-black text-[10px] uppercase text-slate-500 dark:text-slate-400 text-right">Nominal LPJ</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {results.map((res, idx) => (
                        <TableRow 
                          key={idx} 
                          className={cn(
                            "group hover:bg-primary/5 dark:hover:bg-primary/10 transition-colors cursor-pointer border-b border-slate-100 dark:border-slate-800/60",
                            res._notFound && "bg-red-50/30 dark:bg-red-950/20",
                            res._isMultiple && "bg-amber-50/30 dark:bg-amber-950/20"
                          )}
                          onClick={() => !res._notFound && setSelectedResult(res)}
                        >
                          <TableCell className="font-mono font-bold text-xs text-primary group-hover:underline">
                            {res.noKK || res._searchKk}
                            {res._isMultiple && (
                              <span className="ml-2 inline-flex items-center gap-1 text-[8px] bg-amber-500 text-white px-1.5 py-0.5 rounded-full font-black uppercase">
                                <AlertTriangle className="w-2 h-2" /> GANDA
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="font-bold text-xs uppercase text-slate-900 dark:text-slate-100">
                            {res._notFound ? <span className="text-red-500 italic">TIDAK DITEMUKAN</span> : (res.nama || res.fullName)}
                          </TableCell>
                          <TableCell>
                            {!res._notFound && (
                              <span className={cn(
                                "text-[9px] font-black px-2 py-1 rounded-lg uppercase",
                                res._source === "DATA BLACKLIST" ? "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300" : "bg-primary/10 text-primary"
                              )}>
                                {res._source}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-[10px] font-medium text-slate-600 dark:text-slate-300">
                            {res.coordinator || "-"}
                          </TableCell>
                          <TableCell className="text-[10px] font-medium text-slate-600 dark:text-slate-300 max-w-[150px] truncate">
                            {res.usaha || res.businessName || "-"}
                          </TableCell>
                          <TableCell className="text-center">
                            {!res._notFound && (
                              <span className={cn(
                                "text-[9px] font-bold px-2 py-0.5 rounded-full uppercase",
                                res.statusLpj?.toLowerCase().includes("lengkap") || res.statusLpj?.toLowerCase().includes("sudah")
                                    ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                                    : "bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
                              )}>
                                {res.statusLpj || "PENDING"}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right font-mono font-bold text-xs text-slate-900 dark:text-slate-100">
                            {res._notFound ? "-" : formatCurrency(res.nominal || res.lpjNominal || 0)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </Card>

              <div className="flex items-center gap-4 p-4 bg-blue-50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/40 rounded-2xl text-blue-800 dark:text-blue-300">
                <Info className="w-5 h-5 shrink-0" />
                <p className="text-xs font-medium">
                  Klik pada baris data untuk melihat informasi lengkap. Data yang disorot <span className="bg-amber-200 dark:bg-amber-900/60 dark:text-amber-200 px-1 rounded">kuning</span> menunjukkan Nomor KK tersebut memiliki lebih dari satu entri data di sistem.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Pop Out Detail */}
      <Dialog open={!!selectedResult} onOpenChange={(open) => !open && setSelectedResult(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] shadow-2xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className={cn(
              "text-2xl font-black uppercase flex items-center gap-2",
              selectedResult?._source === "DATA BLACKLIST" ? "text-red-600" : "text-primary"
            )}>
              <UserSearch className="w-6 h-6" /> 
              {selectedResult?._source}
            </DialogTitle>
            <DialogDescription className="font-bold text-muted-foreground dark:text-slate-400">
              {selectedResult?._source === "DATA BLACKLIST" 
                ? "Informasi Detail Data Pembatalan / Blacklist" 
                : "Informasi Detail Data Pelaku Usaha"}
            </DialogDescription>
          </DialogHeader>
          {selectedResult && (
            <div className="py-4 space-y-6">
              {selectedResult._isMultiple && (
                <Alert className="bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60">
                  <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <AlertTitle className="text-amber-800 dark:text-amber-300 font-bold">Data Ganda Ditemukan</AlertTitle>
                  <AlertDescription className="text-amber-700 dark:text-amber-400 text-xs">
                    Nomor KK ini terdaftar lebih dari satu kali. Pastikan untuk meninjau semua entri yang muncul di tabel hasil.
                  </AlertDescription>
                </Alert>
              )}
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                   { label: "Nomor", value: selectedResult.nomor, icon: FileText },
                   { label: "Nomor KK", value: selectedResult.noKK, icon: FileText },
                   { label: "NIK", value: selectedResult.nik, icon: FileText },
                   { label: "Nama Lengkap", value: selectedResult.nama || selectedResult.fullName, icon: User, full: true },
                   { label: "Usaha", value: selectedResult.usaha || selectedResult.businessName, icon: Database, full: true },
                   { label: "Kategori Status", value: selectedResult.status, icon: Info },
                   { label: "Status LPJ", value: selectedResult.statusLpj, icon: Info },
                   { label: "Nominal", value: formatCurrency(selectedResult.nominal || selectedResult.lpjNominal), icon: SearchCheck },
                   { label: "Tahun Pengajuan", value: selectedResult.tahunPengajuan, icon: SearchCheck },
                   { label: "Kelurahan", value: selectedResult.kelurahan, icon: UserSearch },
                   { label: "Kecamatan", value: selectedResult.kecamatan, icon: UserSearch },
                   { label: "Koordinator", value: selectedResult.coordinator, icon: UserSearch },
                   { label: "Alamat", value: selectedResult.alamat || selectedResult.address, icon: UserSearch, full: true },
                ].map((item, i) => (
                  <div key={i} className={item.full ? "md:col-span-2 space-y-1" : "space-y-1"}>
                    <div className="flex items-center gap-1.5 text-[10px] font-black text-muted-foreground dark:text-slate-400 uppercase tracking-wider">
                      {item.icon && <item.icon className="w-3 h-3" />} {item.label}
                    </div>
                    <div className="p-3 bg-muted/50 dark:bg-slate-900/60 rounded-xl border border-muted dark:border-slate-800 text-sm font-bold text-slate-800 dark:text-slate-100 uppercase">
                      {item.value || "-"}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="pt-4">
            <Button className="w-full font-bold h-12" onClick={() => setSelectedResult(null)}>
              Tutup Detail
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
