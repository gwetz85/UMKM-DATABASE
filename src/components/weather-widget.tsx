"use client"

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { cn } from "@/lib/utils"
import { 
  MapPin, 
  Droplets, 
  Wind, 
  Gauge, 
  Cloud, 
  CloudRain, 
  RefreshCw, 
  Thermometer, 
  Clock,
  Maximize2
} from 'lucide-react'
import { WeatherDetailDialog } from '@/components/weather-detail-dialog'

// Tanjungpinang, Kepulauan Riau coordinates & metadata
const LATITUDE = 0.9186
const LONGITUDE = 104.4586
const CITY_NAME = "TANJUNGPINANG"
const PROVINCE = "KEPULAUAN RIAU, INDONESIA"

export interface AirQualityData {
  aqi: number
  europeanAqi: number
  pm25: number
  pm10: number
  co?: number
  no2?: number
  so2?: number
  o3?: number
}

export interface AqiTier {
  level: number
  category: string
  label: string
  shortAdvice: string
  detailedAdvice: string
  color: string
  bgColor: string
  borderBadge: string
  badgeClass: string
  accentHex: string
}

export function getAqiTier(aqi: number): AqiTier {
  if (aqi <= 50) {
    return {
      level: 1,
      category: "BAIK",
      label: "Baik",
      shortAdvice: "Udara Bersih & Segar",
      detailedAdvice: "Kualitas udara sangat baik. Aman dan ideal untuk seluruh kegiatan luar ruangan.",
      color: "text-emerald-600 dark:text-emerald-400",
      bgColor: "bg-emerald-500/10 dark:bg-emerald-950/40",
      borderBadge: "border-emerald-500/30 dark:border-emerald-700/60",
      badgeClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
      accentHex: "#10B981"
    }
  }
  if (aqi <= 100) {
    return {
      level: 2,
      category: "SEDANG",
      label: "Sedang",
      shortAdvice: "Kualitas Cukup Baik",
      detailedAdvice: "Kualitas udara dapat diterima. Sebagian besar orang dapat beraktivitas normal tanpa keluhan.",
      color: "text-amber-600 dark:text-amber-400",
      bgColor: "bg-amber-500/10 dark:bg-amber-950/40",
      borderBadge: "border-amber-500/30 dark:border-amber-700/60",
      badgeClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
      accentHex: "#F59E0B"
    }
  }
  if (aqi <= 150) {
    return {
      level: 3,
      category: "SENSITIF",
      label: "Kurang Sehat",
      shortAdvice: "Sensitif: Gunakan Masker",
      detailedAdvice: "Kelompok sensitif (anak-anak, lansia, penderita asma/paru) dianjurkan memakai masker di luar.",
      color: "text-orange-600 dark:text-orange-400",
      bgColor: "bg-orange-500/10 dark:bg-orange-950/40",
      borderBadge: "border-orange-500/30 dark:border-orange-700/60",
      badgeClass: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30",
      accentHex: "#F97316"
    }
  }
  if (aqi <= 200) {
    return {
      level: 4,
      category: "TIDAK SEHAT",
      label: "Tidak Sehat",
      shortAdvice: "Kenakan Masker",
      detailedAdvice: "Udara tidak sehat. Seluruh warga disarankan memakai masker dan membatasi aktivitas fisik di luar ruangan.",
      color: "text-rose-600 dark:text-rose-400",
      bgColor: "bg-rose-500/10 dark:bg-rose-950/40",
      borderBadge: "border-rose-500/30 dark:border-rose-700/60",
      badgeClass: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
      accentHex: "#EF4444"
    }
  }
  return {
    level: 5,
    category: "BERBAHAYA",
    label: "Berbahaya",
    shortAdvice: "Hindari Luar Ruang",
    detailedAdvice: "Tingkat polusi berbahaya bagi seluruh populasi. Tetap di dalam ruangan dan tutup ventilasi.",
    color: "text-purple-700 dark:text-purple-400",
    bgColor: "bg-purple-500/15 dark:bg-purple-950/60",
    borderBadge: "border-purple-500/40 dark:border-purple-700/70",
    badgeClass: "bg-purple-500/20 text-purple-700 dark:text-purple-300 border-purple-500/40",
    accentHex: "#881337"
  }
}

interface WeatherData {
  temperature: number
  feelsLike: number
  humidity: number
  windSpeed: number
  windDirection: number
  weatherCode: number
  isDay: boolean
  pressure: number
  cloudCover: number
  precipitation: number
  lastUpdated: Date
}

const DEFAULT_WEATHER: WeatherData = {
  temperature: 25,
  feelsLike: 30,
  humidity: 95,
  windSpeed: 7,
  windDirection: 90,
  weatherCode: 53,
  isDay: true,
  pressure: 1012,
  cloudCover: 91,
  precipitation: 0.2,
  lastUpdated: new Date(),
}

interface WeatherDescription {
  label: string
  icon: string
  color: string
}

function getWeatherDescription(code: number, isDay: boolean): WeatherDescription {
  const descriptions: Record<number, WeatherDescription> = {
    0: { label: "CERAH", icon: isDay ? "sunny" : "clear-night", color: "bg-emerald-500 text-white" },
    1: { label: "CERAH BERAWAN", icon: isDay ? "partly-cloudy" : "partly-cloudy-night", color: "bg-teal-500 text-white" },
    2: { label: "BERAWAN SEBAGIAN", icon: isDay ? "partly-cloudy" : "partly-cloudy-night", color: "bg-teal-600 text-white" },
    3: { label: "MENDUNG", icon: "cloudy", color: "bg-slate-600 text-white" },
    45: { label: "BERKABUT", icon: "foggy", color: "bg-slate-600 text-white" },
    48: { label: "KABUT TEBAL", icon: "foggy", color: "bg-slate-700 text-white" },
    51: { label: "GERIMIS RINGAN", icon: "drizzle", color: "bg-teal-600 text-white" },
    53: { label: "GERIMIS", icon: "drizzle", color: "bg-[#0D7465] text-white" },
    55: { label: "GERIMIS LEBAT", icon: "drizzle", color: "bg-[#0B6356] text-white" },
    61: { label: "HUJAN RINGAN", icon: "rainy", color: "bg-blue-600 text-white" },
    63: { label: "HUJAN SEDANG", icon: "rainy", color: "bg-blue-700 text-white" },
    65: { label: "HUJAN LEBAT", icon: "heavy-rain", color: "bg-blue-800 text-white" },
    80: { label: "HUJAN SINGKAT", icon: "rainy", color: "bg-blue-600 text-white" },
    81: { label: "HUJAN DERAS", icon: "rainy", color: "bg-blue-700 text-white" },
    82: { label: "HUJAN SANGAT DERAS", icon: "heavy-rain", color: "bg-blue-800 text-white" },
    95: { label: "BADAI PETIR", icon: "thunderstorm", color: "bg-amber-600 text-white" },
    96: { label: "BADAI PETIR", icon: "thunderstorm", color: "bg-amber-700 text-white" },
    99: { label: "BADAI PETIR HEBAT", icon: "thunderstorm", color: "bg-rose-700 text-white" },
  }
  return descriptions[code] || { 
    label: "BERAWAN", 
    icon: "cloudy", 
    color: "bg-teal-600 text-white" 
  }
}

function getWindDirectionLabel(deg: number): string {
  const dirs = ["U", "TL", "T", "TG", "S", "BD", "B", "BL"]
  const idx = Math.round(deg / 45) % 8
  return dirs[idx]
}

function WeatherEmblem({ code, isDay, className }: { code: number; isDay: boolean; className?: string }) {
  const isRain = [51, 53, 55, 61, 63, 65, 80, 81, 82].includes(code)
  const isThunder = [95, 96, 99].includes(code)
  const isClear = [0, 1].includes(code)

  return (
    <div className={cn("w-8 h-8 sm:w-8.5 sm:h-8.5 rounded-xl bg-gradient-to-br from-[#065F46] via-[#0D7465] to-teal-700 flex items-center justify-center text-white shadow-sm shrink-0 border border-emerald-400/30", className)}>
      <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {isClear ? (
          <g>
            <circle cx="12" cy="12" r="4" fill="#FDE68A" stroke="#F59E0B" />
            <path d="M12 2v2" stroke="#FDE68A" />
            <path d="M12 20v2" stroke="#FDE68A" />
            <path d="m4.93 4.93 1.41 1.41" stroke="#FDE68A" />
            <path d="m17.66 17.66 1.41 1.41" stroke="#FDE68A" />
            <path d="M2 12h2" stroke="#FDE68A" />
            <path d="M20 12h2" stroke="#FDE68A" />
            <path d="m6.34 17.66-1.41 1.41" stroke="#FDE68A" />
            <path d="m19.07 4.93-1.41 1.41" stroke="#FDE68A" />
          </g>
        ) : isRain ? (
          <g>
            <path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" fill="#FFFFFF" fillOpacity="0.9" stroke="#E0F2FE" />
            <path d="M8 19v2.5" stroke="#38BDF8" strokeWidth="2" />
            <path d="M12 19v2.5" stroke="#38BDF8" strokeWidth="2" />
            <path d="M16 19v2.5" stroke="#38BDF8" strokeWidth="2" />
          </g>
        ) : isThunder ? (
          <g>
            <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" fill="#FFFFFF" fillOpacity="0.85" stroke="#E0F2FE" />
            <path d="m13 14-3 5h4l-2 5" stroke="#FDE68A" fill="#F59E0B" strokeWidth="1.5" />
          </g>
        ) : (
          <g>
            <circle cx="16" cy="8" r="3" fill="#FDE68A" stroke="#F59E0B" />
            <path d="M16 3v1.5" stroke="#FDE68A" />
            <path d="m19.5 4.5-1 1" stroke="#FDE68A" />
            <path d="M21 8h-1.5" stroke="#FDE68A" />
            <path d="M17.5 19H9a6 6 0 1 1 5.9-4.9A4.5 4.5 0 1 1 17.5 19Z" fill="#FFFFFF" fillOpacity="0.95" stroke="#E0F2FE" />
          </g>
        )}
      </svg>
    </div>
  )
}

function IslamicCornerPattern({ className }: { className?: string }) {
  return (
    <svg 
      className={cn("pointer-events-none opacity-40 select-none", className)} 
      viewBox="0 0 100 100" 
      fill="none" 
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d="M0 0 L100 0 L100 15 L15 15 L15 100 L0 100 Z" fill="url(#goldGradWeather)" opacity="0.4" />
      <path d="M20 20 L80 20 L80 30 L30 30 L30 80 L20 80 Z" stroke="url(#goldGradWeather)" strokeWidth="1.5" />
      <circle cx="50" cy="50" r="16" stroke="url(#goldGradWeather)" strokeWidth="1" strokeDasharray="3 3" />
      <polygon points="50,38 54,46 62,50 54,54 50,62 46,54 38,50 46,46" fill="url(#goldGradWeather)" opacity="0.6" />
      <defs>
        <linearGradient id="goldGradWeather" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="50%" stopColor="#D97706" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
    </svg>
  )
}

function MosqueArchWatermark({ className }: { className?: string }) {
  return (
    <svg className={cn("absolute bottom-0 right-0 w-14 h-14 pointer-events-none opacity-[0.06] select-none", className)} viewBox="0 0 100 100" fill="currentColor">
      <path d="M10 100 V40 C10 15, 50 5, 50 5 C50 5, 90 15, 90 40 V100 Z" />
      <path d="M30 100 V60 C30 45, 50 35, 50 35 C50 35, 70 45, 70 60 V100 Z" />
    </svg>
  )
}

function HeroWeatherIcon({ code, className }: { code: number; className?: string }) {
  return (
    <div className={cn("relative w-11 h-11 sm:w-13 sm:h-13 flex items-center justify-center shrink-0", className)}>
      <div className="absolute inset-0 rounded-xl sm:rounded-2xl bg-[#083038] border border-amber-300/40 shadow-inner flex items-center justify-center" />
      <svg className="w-7 h-7 sm:w-8.5 sm:h-8.5 relative z-10 text-white" viewBox="0 0 64 64" fill="none">
        <path 
          d="M20 40 C15 40 12 36 12 31 C12 26 16 23 21 23 C22 17 28 14 34 16 C39 12 47 14 49 20 C54 21 57 25 57 30 C57 35 53 40 47 40 Z" 
          fill="#FFFFFF" 
          filter="drop-shadow(0 2px 4px rgba(0,0,0,0.2))"
        />
        <line x1="22" y1="45" x2="19" y2="52" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" />
        <line x1="30" y1="45" x2="27" y2="52" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" />
        <line x1="38" y1="45" x2="35" y2="52" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" />
        <line x1="46" y1="45" x2="43" y2="52" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    </div>
  )
}

interface WeatherWidgetProps {
  className?: string
}

export function WeatherWidget({ className }: WeatherWidgetProps) {
  const [weather, setWeather] = useState<WeatherData>(DEFAULT_WEATHER)
  const [airQuality, setAirQuality] = useState<AirQualityData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [isDetailOpen, setIsDetailOpen] = useState(false)
  const [nextUpdate, setNextUpdate] = useState(300)
  const [currentTime, setCurrentTime] = useState(new Date())

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date())
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  const fetchWeather = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) setIsRefreshing(true)

    const cacheKey = 'tpi_weather_v2'
    const aqiCacheKey = 'tpi_aqi_v2'

    if (!isManualRefresh) {
      try {
        const cached = localStorage.getItem(cacheKey)
        const cachedAqi = localStorage.getItem(aqiCacheKey)
        if (cached) {
          const parsed = JSON.parse(cached)
          const cacheAge = Date.now() - new Date(parsed.lastUpdated).getTime()
          if (cacheAge < 10 * 60 * 1000) {
            setWeather({ ...parsed, lastUpdated: new Date(parsed.lastUpdated) })
            if (cachedAqi) setAirQuality(JSON.parse(cachedAqi))
            setIsLoading(false)
            return
          }
        }
      } catch {
        // ignore cache error
      }
    }

    try {
      const [weatherRes, aqiRes] = await Promise.all([
        fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${LATITUDE}&longitude=${LONGITUDE}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,surface_pressure,wind_speed_10m,wind_direction_10m,cloud_cover,is_day&timezone=Asia%2FJakarta`
        ),
        fetch(
          `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${LATITUDE}&longitude=${LONGITUDE}&current=us_aqi,european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone&timezone=Asia%2FJakarta`
        ).catch(() => null)
      ])

      if (!weatherRes.ok) throw new Error("Gagal mengambil data cuaca")
      const weatherJson = await weatherRes.json()

      const cur = weatherJson.current
      const newWeather: WeatherData = {
        temperature: Math.round(cur.temperature_2m),
        feelsLike: Math.round(cur.apparent_temperature),
        humidity: cur.relative_humidity_2m,
        windSpeed: Math.round(cur.wind_speed_10m),
        windDirection: cur.wind_direction_10m,
        weatherCode: cur.weather_code,
        isDay: cur.is_day === 1,
        pressure: Math.round(cur.surface_pressure),
        cloudCover: cur.cloud_cover,
        precipitation: cur.precipitation,
        lastUpdated: new Date(),
      }

      setWeather(newWeather)

      if (aqiRes && aqiRes.ok) {
        const aqiJson = await aqiRes.json()
        const aqiCur = aqiJson.current
        const newAqi: AirQualityData = {
          aqi: aqiCur.us_aqi ?? 55,
          europeanAqi: aqiCur.european_aqi ?? 25,
          pm25: Math.round((aqiCur.pm2_5 ?? 11.5) * 10) / 10,
          pm10: Math.round((aqiCur.pm10 ?? 20) * 10) / 10,
          co: aqiCur.carbon_monoxide,
          no2: aqiCur.nitrogen_dioxide,
          so2: aqiCur.sulphur_dioxide,
          o3: aqiCur.ozone,
        }
        setAirQuality(newAqi)
        try { localStorage.setItem(aqiCacheKey, JSON.stringify(newAqi)) } catch {}
      }

      try { localStorage.setItem(cacheKey, JSON.stringify(newWeather)) } catch {}
      setNextUpdate(300)
    } catch {
      // Keep smooth UI
    } finally {
      setIsLoading(false)
      setIsRefreshing(false)
    }
  }, [])

  useEffect(() => {
    fetchWeather()
  }, [fetchWeather])

  useEffect(() => {
    const timer = setInterval(() => {
      setNextUpdate(prev => (prev <= 0 ? 300 : prev - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  const aqiValue = airQuality?.aqi ?? 73
  const tier = getAqiTier(aqiValue)
  const desc = getWeatherDescription(weather.weatherCode, weather.isDay)
  const windDir = getWindDirectionLabel(weather.windDirection)
  const updateMin = Math.floor(nextUpdate / 60)
  const updateSec = nextUpdate % 60
  const meterPos = Math.min(Math.max((aqiValue / 300) * 100, 4), 96)

  const timeString = useMemo(() => {
    const h = String(currentTime.getHours()).padStart(2, "0")
    const m = String(currentTime.getMinutes()).padStart(2, "0")
    const s = String(currentTime.getSeconds()).padStart(2, "0")
    return `${h}:${m}:${s}`
  }, [currentTime])

  return (
    <>
      <div
        className={cn(
          "w-full bg-white/95 dark:bg-slate-900/90 backdrop-blur-md rounded-[22px] border border-white/80 dark:border-slate-800 p-3 sm:p-3.5 shadow-lg shadow-blue-900/5 dark:shadow-none flex flex-col justify-between gap-2 transition-all duration-300 relative group overflow-hidden",
          className
        )}
      >
        {/* ─── 1. HEADER ─── */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4 fill-blue-600/20" />
            </div>
            <h3 className="font-black text-slate-900 dark:text-white text-xs sm:text-[13px] tracking-tight uppercase truncate">
              STASIUN CUACA {CITY_NAME}
            </h3>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/60 text-[9.5px] font-extrabold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              REALTIME
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1 font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              {timeString} WIB
            </span>
            <button
              onClick={() => setIsDetailOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700 text-[10.5px] font-extrabold text-slate-700 dark:text-slate-200 transition-all active:scale-95 cursor-pointer"
            >
              <span>Detail</span>
              <span className="text-slate-400">&rsaquo;</span>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation()
                fetchWeather(true)
              }}
              disabled={isRefreshing}
              className="w-6 h-6 rounded-full bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 transition-all active:scale-95 cursor-pointer"
              title="Perbarui Cuaca & Kualitas Udara"
            >
              <RefreshCw className={cn("w-3 h-3", isRefreshing && "animate-spin text-blue-600")} />
            </button>
          </div>
        </div>

        {/* ─── 2. HERO WEATHER BANNER (Blue Sky + Clean Sunset Coast) ─── */}
        <div className="rounded-2xl overflow-hidden relative shadow-sm border border-blue-200/50 dark:border-slate-700 min-h-[104px] sm:min-h-[112px] flex items-center">
          {/* Clean Sunset Photograph (No baked mockup text) */}
          <div
            className="absolute inset-0 bg-cover bg-center transition-transform duration-700 group-hover:scale-105"
            style={{
              backgroundImage: "url('/images/prayer-hero-mosque.jpg')",
              backgroundPosition: "center 65%"
            }}
          />

          {/* Vibrant Blue-Left to Warm-Sunset-Right Gradient */}
          <div className="absolute inset-0 bg-gradient-to-r from-[#0058c7]/95 via-[#0278e6]/78 via-45% to-[#0a2540]/20 pointer-events-none" />

          {/* Banner Content */}
          <div className="relative z-10 w-full h-full px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2">
            {/* Left: Icon + Temp + Condition + Feels/Rain */}
            <div className="flex items-center gap-3 min-w-0">
              <HeroWeatherIcon code={weather.weatherCode} className="w-11 h-11 sm:w-12 sm:h-12 shrink-0 drop-shadow-md" />

              <div className="flex flex-col shrink-0">
                <div className="flex items-baseline">
                  <span className="text-3xl sm:text-[34px] font-black text-white tracking-tight leading-none drop-shadow-sm">
                    {weather.temperature}
                  </span>
                  <span className="text-lg sm:text-xl font-black text-white/95 ml-0.5 leading-none">
                    °C
                  </span>
                </div>
                <div className="mt-1.5">
                  <span className="inline-block px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-500 text-white shadow-xs">
                    {desc.label}
                  </span>
                </div>
              </div>

              <div className="hidden sm:block w-px h-10 bg-white/25 mx-0.5" />

              <div className="hidden sm:flex flex-col justify-center gap-1.5 text-left text-[11px] font-bold text-white drop-shadow-xs">
                <div className="flex items-center gap-1.5">
                  <Thermometer className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>Terasa {weather.feelsLike}°C</span>
                </div>
                <div className="flex items-center gap-1.5 text-sky-100">
                  <CloudRain className="w-3.5 h-3.5 shrink-0 text-sky-300" />
                  <span>Hujan {weather.precipitation} mm</span>
                </div>
              </div>
            </div>

            {/* Bottom-Right: Air Quality Dark-Blue Pill */}
            <div className="hidden sm:flex flex-col items-end self-end rounded-xl bg-[#0a2540]/80 backdrop-blur-md border border-white/15 px-3 py-1.5 text-right shadow-md shrink-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[10.5px] font-black uppercase tracking-tight text-white">
                  UDARA {tier.category}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-emerald-500 text-white">
                  AQI {aqiValue}
                </span>
              </div>
              <span className="text-[9px] text-sky-100/90 font-semibold mt-0.5">
                PM2.5: {airQuality?.pm25 ?? 10.7} µg/m³ • {tier.shortAdvice}
              </span>
            </div>
          </div>
        </div>

        {/* ─── 3. 4 PARAMETER PILLS ─── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="px-2.5 py-1.5 rounded-2xl bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/80 flex items-center gap-2 hover:border-blue-300 transition-colors">
            <div className="w-7 h-7 rounded-full bg-blue-100/80 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Droplets className="w-3.5 h-3.5" />
            </div>
            <div className="flex flex-col leading-tight min-w-0">
              <span className="text-xs font-black text-slate-900 dark:text-white">{weather.humidity}%</span>
              <span className="text-[8.5px] font-extrabold text-slate-400 uppercase tracking-wider">LEMBAB</span>
            </div>
          </div>

          <div className="px-2.5 py-1.5 rounded-2xl bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/80 flex items-center gap-2 hover:border-emerald-300 transition-colors">
            <div className="w-7 h-7 rounded-full bg-emerald-100/80 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Wind className="w-3.5 h-3.5" />
            </div>
            <div className="flex flex-col leading-tight min-w-0">
              <span className="text-xs font-black text-slate-900 dark:text-white truncate">
                {weather.windSpeed} <span className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400">{windDir}</span>
              </span>
              <span className="text-[8.5px] font-extrabold text-slate-400 uppercase tracking-wider">ANGIN</span>
            </div>
          </div>

          <div className="px-2.5 py-1.5 rounded-2xl bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/80 flex items-center gap-2 hover:border-indigo-300 transition-colors">
            <div className="w-7 h-7 rounded-full bg-indigo-100/80 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Gauge className="w-3.5 h-3.5" />
            </div>
            <div className="flex flex-col leading-tight min-w-0">
              <span className="text-xs font-black text-slate-900 dark:text-white truncate">{weather.pressure} hPa</span>
              <span className="text-[8.5px] font-extrabold text-slate-400 uppercase tracking-wider">TEKANAN</span>
            </div>
          </div>

          <div className="px-2.5 py-1.5 rounded-2xl bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/80 flex items-center gap-2 hover:border-sky-300 transition-colors">
            <div className="w-7 h-7 rounded-full bg-sky-100/80 dark:bg-sky-950/70 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Cloud className="w-3.5 h-3.5" />
            </div>
            <div className="flex flex-col leading-tight min-w-0">
              <span className="text-xs font-black text-slate-900 dark:text-white">{weather.cloudCover}%</span>
              <span className="text-[8.5px] font-extrabold text-slate-400 uppercase tracking-wider">AWAN</span>
            </div>
          </div>
        </div>
      </div>

      {/* Weather Detail Modal Window (Preserved) */}
      <WeatherDetailDialog
        open={isDetailOpen}
        onOpenChange={setIsDetailOpen}
        onRefresh={() => fetchWeather(true)}
      />
    </>
  )
}
