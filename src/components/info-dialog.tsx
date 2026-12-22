"use client"

import * as React from "react"
import { useState, useEffect, useMemo } from "react"
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Mail,
  ShieldCheck,
  Zap,
  Sparkles,
  Check,
  Copy,
  Calendar,
  Clock,
  MessageCircle,
  ExternalLink,
  ChevronRight,
  Layers,
  Headphones,
  CheckCircle2,
} from "lucide-react"
import { useDatabase, useObject, useMemoFirebase } from "@/firebase"
import { ref } from "firebase/database"
import { useActiveEvent } from "@/hooks/use-active-event"
import { cn } from "@/lib/utils"

interface InfoDialogProps {
  children: React.ReactNode
}

type InfoTab = "ringkasan" | "pembaruan" | "kontak"

const DEFAULT_UPDATES = [
  "Perombakan Besar di Menu Layanan",
  "Peningkatan Kapasitas Layanan",
  "Peningkatan Performance Layanan",
  "Perbaikan berbagai BUG di aplikasi",
]

function formatEventCountdown(endDateStr?: string, nowMs: number = Date.now()) {
  if (!endDateStr) return null
  const parsed = new Date(endDateStr)
  if (isNaN(parsed.getTime())) return null
  // Include full end day
  const target = new Date(parsed)
  if (endDateStr.length <= 10) target.setHours(23, 59, 59, 999)
  const diff = target.getTime() - nowMs
  if (diff <= 0) return { expired: true, label: "Berakhir" }
  const d = Math.floor(diff / 86400000)
  const h = Math.floor((diff / 3600000) % 24)
  const m = Math.floor((diff / 60000) % 60)
  const s = Math.floor((diff / 1000) % 60)
  const pad = (n: number) => String(n).padStart(2, "0")
  return { expired: false, label: `${d} Hari ${pad(h)}:${pad(m)}:${pad(s)}` }
}

export function InfoDialog({ children }: InfoDialogProps) {
  const database = useDatabase()
  const [open, setOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<InfoTab>("ringkasan")
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    if (!open) return
    setNowMs(Date.now())
    const timer = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [open])

  const configRef = useMemoFirebase(() => {
    if (!database) return null
    return ref(database, "settings/system_config")
  }, [database])
  const { data: config } = useObject(configRef)

  const eventRef = useMemoFirebase(() => {
    if (!database) return null
    return ref(database, "settings/event_info")
  }, [database])
  const { data: eventInfo } = useObject(eventRef)
  const activeEvent = useActiveEvent(eventInfo)

  const appName = config?.appName || "SIMPU"
  const currentVersion = config?.version || "11.0"
  const subText = config?.subText || "SISTEM INFORMASI MANAJEMEN PELAKU USAHA"
  const adminEmail = config?.adminEmail || "simputeam@gmail.com"
  const adminWhatsappRaw = config?.adminWhatsapp || "wa.me/62817319885"
  const copyrightText = config?.copyright || `© ${new Date().getFullYear()} ${appName} — All Rights Reserved`

  const waHref = useMemo(() => {
    const raw = String(adminWhatsappRaw || "").trim()
    if (/^https?:\/\//i.test(raw)) return raw
    if (/^wa\.me\//i.test(raw)) return `https://${raw}`
    let digits = raw.replace(/\D/g, "")
    if (digits.startsWith("0")) digits = "62" + digits.slice(1)
    else if (digits && !digits.startsWith("62")) digits = "62" + digits
    return digits ? `https://wa.me/${digits}` : "https://wa.me/62817319885"
  }, [adminWhatsappRaw])

  const appUpdates: string[] = useMemo(() => {
    if (Array.isArray(config?.appUpdates) && config.appUpdates.length > 0) {
      return config.appUpdates
    }
    return DEFAULT_UPDATES
  }, [config?.appUpdates])

  const eventCountdown = useMemo(
    () => formatEventCountdown(activeEvent?.endDate || activeEvent?.date, nowMs),
    [activeEvent?.endDate, activeEvent?.date, nowMs]
  )

  const handleCopy = (key: string, value: string) => {
    try {
      navigator.clipboard.writeText(value)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800)
    } catch {}
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>

      <DialogContent className="flex flex-col sm:max-w-[520px] w-[calc(100%-1.5rem)] p-0 sm:p-0 gap-0 border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950 overflow-hidden shadow-2xl rounded-3xl">
        {/* ─── HERO BANNER DENGAN LOGO RESMI SIMPU ─── */}
        <div className="relative overflow-hidden bg-gradient-to-br from-primary via-blue-600 to-indigo-700 px-5 pt-6 pb-5 sm:px-6 text-white shrink-0">
          {/* Decorative Glows */}
          <div aria-hidden className="pointer-events-none absolute -top-12 -right-10 w-44 h-44 rounded-full bg-white/15 blur-2xl" />
          <div aria-hidden className="pointer-events-none absolute -bottom-16 -left-10 w-48 h-48 rounded-full bg-cyan-300/20 blur-3xl" />

          <div className="relative z-10 flex items-center gap-4 pr-8">
            {/* Logo Aplikasi SIMPU */}
            <div className="w-16 h-16 sm:w-[70px] sm:h-[70px] rounded-2xl bg-white p-1.5 shadow-xl shadow-black/20 ring-4 ring-white/25 flex items-center justify-center shrink-0 transition-transform duration-300 hover:scale-105">
              <img
                src="/logo.png"
                alt={`Logo ${appName}`}
                className="w-full h-full object-contain rounded-xl"
              />
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-400/25 border border-emerald-300/40 text-[9.5px] font-black uppercase tracking-wider text-emerald-100">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" />
                  Online
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy("version", `${appName} v${currentVersion}`)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-[9.5px] font-black uppercase tracking-wider text-white transition-colors cursor-pointer"
                  title="Klik untuk menyalin versi aplikasi"
                >
                  {copiedKey === "version" ? (
                    <>
                      <Check className="w-2.5 h-2.5 text-emerald-300" /> Disalin
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-2.5 h-2.5 text-amber-300" /> v{currentVersion}
                    </>
                  )}
                </button>
              </div>

              <DialogTitle className="text-lg sm:text-xl font-black tracking-tight text-white uppercase leading-tight pr-0">
                Informasi Aplikasi
              </DialogTitle>
              <p className="text-[10.5px] font-bold text-white/80 uppercase tracking-wider leading-snug line-clamp-2">
                {appName} — {subText}
              </p>
            </div>
          </div>

          {/* ─── INTERACTIVE SEGMENTED TABS ─── */}
          <div className="relative z-10 mt-4 grid grid-cols-3 gap-1 p-1 rounded-2xl bg-black/20 backdrop-blur-md border border-white/15">
            {(
              [
                { id: "ringkasan", label: "Ringkasan", icon: Layers },
                { id: "pembaruan", label: `Pembaruan (${appUpdates.length})`, icon: Zap },
                { id: "kontak", label: "Bantuan", icon: Headphones },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon
              const isActive = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-[11px] font-extrabold transition-all cursor-pointer",
                    isActive
                      ? "bg-white text-primary shadow-md"
                      : "text-white/80 hover:text-white hover:bg-white/10"
                  )}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* ─── BODY CONTENT (INTERACTIVE BY TAB) ─── */}
        <div className="p-5 sm:p-6 space-y-4 max-h-[58vh] overflow-y-auto custom-scrollbar bg-slate-50/60 dark:bg-slate-950">
          {activeTab === "ringkasan" && (
            <div className="space-y-4 animate-in fade-in duration-200">
              {/* Welcome Card */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-2xs space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="text-slate-800 dark:text-slate-100 leading-relaxed font-black text-sm uppercase tracking-tight">
                    {config?.welcomeText ? (
                      <div dangerouslySetInnerHTML={{ __html: config.welcomeText.replace(/\n/g, "<br/>") }} />
                    ) : (
                      <>SELAMAT DATANG DI {appName}</>
                    )}
                  </div>
                  <ShieldCheck className="w-5 h-5 text-primary shrink-0" />
                </div>
                <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  {subText}
                </p>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="rounded-xl bg-blue-50/80 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900/60 px-2.5 py-2 text-center">
                    <span className="text-[9px] font-bold text-slate-400 uppercase block">Versi</span>
                    <span className="text-xs font-black text-blue-700 dark:text-blue-300 font-mono">{currentVersion}</span>
                  </div>
                  <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60 px-2.5 py-2 text-center">
                    <span className="text-[9px] font-bold text-slate-400 uppercase block">Status</span>
                    <span className="text-xs font-black text-emerald-700 dark:text-emerald-300">Aktif</span>
                  </div>
                  <div className="rounded-xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/60 px-2.5 py-2 text-center">
                    <span className="text-[9px] font-bold text-slate-400 uppercase block">Pembaruan</span>
                    <span className="text-xs font-black text-indigo-700 dark:text-indigo-300">{appUpdates.length} Item</span>
                  </div>
                </div>
              </div>

              {/* Active Event Card with Live Countdown */}
              {activeEvent && (
                <div className="relative overflow-hidden p-4 rounded-2xl bg-gradient-to-br from-amber-50 via-orange-50/70 to-amber-100/60 dark:from-amber-950/40 dark:to-orange-950/30 border border-amber-300/70 dark:border-amber-800/70 shadow-xs space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider bg-amber-500 text-white shadow-xs">
                      <span className="relative flex w-1.5 h-1.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-80" />
                        <span className="relative inline-flex rounded-full w-1.5 h-1.5 bg-white" />
                      </span>
                      Agenda Aktif
                    </span>
                    {(activeEvent.endDate || activeEvent.date) && (
                      <span className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-amber-800 dark:text-amber-300">
                        <Calendar className="w-3 h-3" />
                        S.d{" "}
                        {new Date(activeEvent.endDate || activeEvent.date).toLocaleDateString("id-ID", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                    )}
                  </div>

                  <p className="text-xs sm:text-sm font-black text-slate-900 dark:text-white uppercase leading-snug">
                    {activeEvent.description}
                  </p>

                  {eventCountdown && !eventCountdown.expired && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-amber-200 dark:border-amber-800 text-[10.5px] font-mono font-black text-amber-700 dark:text-amber-300">
                      <Clock className="w-3 h-3 text-amber-600" />
                      <span>Sisa Waktu: {eventCountdown.label}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Quick Preview of Latest Updates */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-2xs space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-primary" /> Pembaruan Terbaru
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab("pembaruan")}
                    className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-primary hover:underline cursor-pointer"
                  >
                    Lihat Semua <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="space-y-1.5">
                  {appUpdates.slice(0, 3).map((text, i) => (
                    <div
                      key={i}
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span className="leading-snug">{text}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === "pembaruan" && (
            <div className="space-y-2.5 animate-in fade-in duration-200">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-primary" /> Catatan Rilis & Pembaruan
                </h3>
                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                  v{currentVersion}
                </span>
              </div>

              <div className="space-y-2">
                {appUpdates.map((text, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-3 p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-primary/40 hover:shadow-md transition-all group"
                  >
                    <div className="w-6 h-6 rounded-lg bg-primary/10 text-primary font-black text-[11px] flex items-center justify-center shrink-0 group-hover:bg-primary group-hover:text-white transition-colors">
                      {i + 1}
                    </div>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <p className="text-xs sm:text-[13px] font-bold text-slate-800 dark:text-slate-100 leading-snug">
                        {text}
                      </p>
                    </div>
                    <Zap className="w-3.5 h-3.5 text-primary/60 group-hover:text-primary shrink-0 mt-1 transition-transform group-hover:scale-110" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === "kontak" && (
            <div className="space-y-3 animate-in fade-in duration-200">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">
                Butuh bantuan teknis, reset akun, atau pertanyaan layanan {appName}? Hubungi tim admin langsung:
              </p>

              {/* WhatsApp Admin */}
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-gradient-to-r from-emerald-50 to-teal-50 dark:from-emerald-950/50 dark:to-teal-950/40 border border-emerald-200/80 dark:border-emerald-800 hover:shadow-md hover:-translate-y-0.5 transition-all group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm shrink-0">
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-black text-emerald-900 dark:text-emerald-200 uppercase">WhatsApp Admin</p>
                    <p className="text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-300 truncate">
                      {adminWhatsappRaw}
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-black uppercase shrink-0">
                  Chat <ExternalLink className="w-3 h-3" />
                </span>
              </a>

              {/* Email Admin */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-2xs">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <Mail className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-black text-slate-800 dark:text-white uppercase">Email Dukungan</p>
                    <p className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 truncate">
                      {adminEmail}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopy("email", adminEmail)}
                    className="h-8 px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    {copiedKey === "email" ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    {copiedKey === "email" ? "Disalin" : "Salin"}
                  </button>
                  <a
                    href={`mailto:${adminEmail}`}
                    className="h-8 px-2.5 rounded-xl bg-primary text-white hover:bg-primary/90 text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                  >
                    Kirim
                  </a>
                </div>
              </div>

              {/* Salin Info Sistem */}
              <button
                type="button"
                onClick={() =>
                  handleCopy(
                    "sysinfo",
                    `${appName} v${currentVersion} | ${subText} | ${typeof window !== "undefined" ? window.location.origin : ""}`
                  )
                }
                className="w-full py-2.5 px-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-primary/60 hover:bg-primary/5 text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {copiedKey === "sysinfo" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" /> Informasi Sistem Berhasil Disalin
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Salin Info Sistem untuk Laporan Kendala
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* ─── FOOTER ─── */}
        <div className="bg-white dark:bg-slate-900 px-5 py-3.5 flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <img src="/logo.png" alt={appName} className="w-5 h-5 object-contain rounded-full shrink-0" />
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">
              {copyrightText}
            </p>
          </div>
          <span className="text-[10px] font-mono font-black text-primary bg-primary/10 px-2 py-0.5 rounded-full shrink-0">
            v{currentVersion}
          </span>
        </div>
      </DialogContent>
    </Dialog>
  )
}
