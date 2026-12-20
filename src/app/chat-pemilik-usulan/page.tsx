"use client"

import { useMemoFirebase, useList, useUser, useDatabase } from "@/firebase"
import { ref, query, orderByChild, equalTo } from "firebase/database"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Loader2, MessageCircle, Eye, ShieldAlert, Search, Send } from "lucide-react"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { useToast } from "@/hooks/use-toast"
import { useState, useEffect, useMemo } from "react"
import { BusinessActor } from "../lib/types"
import { normalizeCoordinator } from "@/lib/coordinator-utils"

const LPJ_DEADLINE_MS = 14 * 24 * 60 * 60 * 1000

function getCountdown(entryDateStr?: string, nowMs: number = Date.now()) {
  const parsed = entryDateStr ? new Date(entryDateStr) : null
  const entry = parsed && !isNaN(parsed.getTime()) ? parsed : new Date(nowMs)
  const remainingMs = Math.max(0, entry.getTime() + LPJ_DEADLINE_MS - nowMs)
  if (remainingMs <= 0) return "0 hari 00:00:00 (Waktu Habis)"
  const pad = (n: number) => String(n).padStart(2, "0")
  const d = Math.floor(remainingMs / 86400000)
  const h = Math.floor((remainingMs / 3600000) % 24)
  const m = Math.floor((remainingMs / 60000) % 60)
  const s = Math.floor((remainingMs / 1000) % 60)
  return `${d} hari ${pad(h)}:${pad(m)}:${pad(s)}`
}

function toWaNumber(raw?: string | null) {
  let clean = String(raw || "").replace(/\D/g, "")
  if (!clean) return ""
  if (clean.startsWith("0")) clean = "62" + clean.slice(1)
  else if (!clean.startsWith("62")) clean = "62" + clean
  return clean
}

const keyOf = (name?: string | null) => normalizeCoordinator(name).toUpperCase()

export default function ChatPemilikUsulanPage() {
  const { user, userProfile } = useUser()
  const { toast } = useToast()
  const database = useDatabase()
  const [mounted, setMounted] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [search, setSearch] = useState("")
  const [viewCoord, setViewCoord] = useState<string | null>(null)

  useEffect(() => {
    setMounted(true)
    const t = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const roleStr = String(userProfile?.role || "").toLowerCase().trim()
  const isAdmin = user?.email?.toLowerCase() === "agus@umkm.id" || ["admin", "administrator", "superadmin"].includes(roleStr)
  const canAccess = isAdmin || ["monitoring", "staff", "petugas", "petugas_survey"].includes(roleStr)

  const kuotaQuery = useMemoFirebase(() => (database ? ref(database, "koordinator_kuotas") : null), [database])
  const { data: kuotaData, isLoading: kuotaLoading } = useList<any>(kuotaQuery)

  const actorQuery = useMemoFirebase(() => {
    if (!database) return null
    return query(ref(database, "businessActors"), orderByChild("status"), equalTo("finish"))
  }, [database])
  const { data: actorsRaw, isLoading: actorsLoading } = useList<BusinessActor>(actorQuery)

  // Pelaku usaha yang belum menyelesaikan LPJ, dikelompokkan per koordinator
  const pendingByCoord = useMemo(() => {
    const map: Record<string, BusinessActor[]> = {}
    for (const a of actorsRaw || []) {
      if (!a || a.status !== "finish" || !a.readyForLPJ || a.lpjNominal) continue
      const k = keyOf(a.coordinator)
      if (!k) continue
      ;(map[k] ||= []).push(a)
    }
    return map
  }, [actorsRaw])

  const coordinators = useMemo(() => {
    return (kuotaData || [])
      .filter((i: any) => i && i.name)
      .map((i: any) => ({
        id: i.id,
        name: String(i.name).trim(),
        phone: i.phone as string | undefined,
        pending: pendingByCoord[keyOf(i.name)] || [],
      }))
      .filter((c: any) => c.name.toLowerCase().includes(search.toLowerCase()))
      .sort((a: any, b: any) => a.name.localeCompare(b.name))
  }, [kuotaData, pendingByCoord, search])

  const handleSendWA = (c: { name: string; phone?: string; pending: BusinessActor[] }) => {
    const wa = toWaNumber(c.phone)
    if (!wa) {
      toast({ variant: "destructive", title: "Kontak Tidak Ada", description: `Nomor WA koordinator ${c.name} belum diisi di menu Kuota Usulan.` })
      return
    }
    if (c.pending.length === 0) {
      toast({ title: "Tidak Ada Tunggakan", description: `Semua pelaku usaha koordinator ${c.name} sudah menyelesaikan LPJ.` })
      return
    }
    const list = c.pending
      .map((a, i) => {
        return `${i + 1}. ${a.fullName}\n    WA: ${a.phone || "-"}\n    Countdown: ${getCountdown(a.lpjEntryDate)}`
      })
      .join("\n\n")
    const text =
      `*INFO LPJ*\n\n` +
      `Terima kasih atas kerjasamanya dalam pengumpulan dan melengkapi pemberkasan UMKM Tahun 2026\n\n` +
      `Ini merupakan reminder Otomatis yang tersinkron ke layanan SIMPU ( Sistem Informasi Managemen Pelaku Usaha Tahun 2026 )\n\n` +
      `Berikut di ingatkan kembali bagi Koordinator untuk mengingatkan pelaku usaha agar segera menyelesaikan pelaporan penggunaan dana, adapun data pelaku usaha yang belum menyelesaikan adalah :\n\n` +
      `${list}`
    window.open(`https://web.whatsapp.com/send?phone=${wa}&text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer")
  }

  if (!mounted) return null

  if (!canAccess) {
    return (
      <div className="p-20 flex flex-col items-center justify-center space-y-4 text-center text-destructive">
        <ShieldAlert className="w-16 h-16" />
        <h1 className="text-2xl font-bold uppercase tracking-tighter">Akses Ditolak</h1>
      </div>
    )
  }

  const viewing = coordinators.find((c: any) => c.name === viewCoord)
  const isLoading = kuotaLoading || actorsLoading

  return (
    <div className="p-0.5 sm:p-4 md:p-8 space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-3">
          <SidebarTrigger className="text-primary hover:bg-primary/10 transition-colors" />
          <h1 className="text-3xl font-black text-primary font-headline uppercase tracking-tight flex items-center gap-3">
            <MessageCircle className="w-8 h-8" /> Chat Pemilik Usulan Data
          </h1>
        </div>
        <p className="text-muted-foreground font-medium">Kirim reminder LPJ ke Koordinator melalui WhatsApp Web.</p>
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari koordinator..." className="pl-9 rounded-xl" />
      </div>

      <Card className="border-none shadow-xl bg-white/80 backdrop-blur-md rounded-3xl overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="py-20 flex justify-center"><Loader2 className="animate-spin text-primary" /></div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="w-12 font-black uppercase text-[10px] text-slate-400">No</TableHead>
                    <TableHead className="font-black uppercase text-[10px] text-slate-400">Nama Koordinator</TableHead>
                    <TableHead className="font-black uppercase text-[10px] text-slate-400">Kontak WA</TableHead>
                    <TableHead className="font-black uppercase text-[10px] text-slate-400">Belum LPJ</TableHead>
                    <TableHead className="text-right font-black uppercase text-[10px] text-slate-400">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {coordinators.map((c: any, i: number) => (
                    <TableRow key={c.id || c.name}>
                      <TableCell className="font-bold">{i + 1}</TableCell>
                      <TableCell className="font-black uppercase text-slate-700">{c.name}</TableCell>
                      <TableCell className="font-mono text-xs">{c.phone || "-"}</TableCell>
                      <TableCell>
                        <Badge variant={c.pending.length ? "destructive" : "outline"} className="font-black">
                          {c.pending.length} Pelaku Usaha
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button size="sm" variant="outline" className="rounded-xl font-black text-[10px]" onClick={() => setViewCoord(c.name)}>
                            <Eye className="w-3.5 h-3.5 mr-1.5" /> View
                          </Button>
                          <Button size="sm" className="rounded-xl font-black text-[10px] bg-green-600 hover:bg-green-700" onClick={() => handleSendWA(c)}>
                            <Send className="w-3.5 h-3.5 mr-1.5" /> Send WA
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {coordinators.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-16 text-xs font-black uppercase opacity-40">Tidak ada koordinator</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!viewCoord} onOpenChange={(o) => !o && setViewCoord(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="uppercase font-black">Belum LPJ — {viewCoord}</DialogTitle>
            <DialogDescription>Daftar pelaku usaha yang belum menyelesaikan LPJ.</DialogDescription>
          </DialogHeader>
          {viewing && viewing.pending.length > 0 ? (
            <ol className="space-y-2">
              {viewing.pending.map((a: BusinessActor, i: number) => (
                <li key={a.id} className="rounded-xl border p-3 text-sm">
                  <div className="font-black uppercase">{i + 1}. {a.fullName}</div>
                  <div className="text-xs text-muted-foreground">WA: {a.phone || "-"}</div>
                  <div className="text-xs font-mono font-bold text-amber-600 tabular-nums">Countdown: {getCountdown(a.lpjEntryDate, nowMs)}</div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-center py-8 text-xs font-black uppercase opacity-40">Semua LPJ sudah selesai</p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
