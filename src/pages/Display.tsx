import { useState, useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useSearchParams } from 'react-router-dom'

interface Peserta {
  id_peserta: string
  nomor_antrian: number
  prefix?: string
  is_priority?: boolean
  status: string
  id_ruang?: string
}

interface Ruang {
  id_ruang: string
  nomor_ruang: number
  nama_ruang: string
  status: string
  peserta: Peserta[]
}

// ==========================================================
// DEFINISI 4 TEMA WARNA (CSS Variables)
// ==========================================================
const THEMES = [
  {
    name: 'Midnight Slate',
    vars: {
      '--bg': '#0f172a', '--header-bg': '#1e293b', '--card-bg': '#1e293b',
      '--card-border': '#334155', '--text-main': '#ffffff', '--text-sub': '#94a3b8',
      '--accent': '#818cf8', '--footer-bg': '#312e81',
      '--called-text': '#facc15', '--called-bg': 'rgba(250,204,21,0.12)', '--called-border': '#ca8a04',
      '--waiting-text': '#93c5fd', '--waiting-bg': 'rgba(59,130,246,0.15)', '--waiting-border': '#1e40af',
      '--tunda-text': '#34d399', '--tunda-bg': 'rgba(16,185,129,0.12)', '--tunda-border': '#059669',
      '--blink-color': '#eab308',
    }
  },
  {
    name: 'Royal Navy',
    vars: {
      '--bg': '#0a1628', '--header-bg': '#12233f', '--card-bg': '#12233f',
      '--card-border': '#1e3a5f', '--text-main': '#e0f2fe', '--text-sub': '#7dd3fc',
      '--accent': '#38bdf8', '--footer-bg': '#0c4a6e',
      '--called-text': '#fb923c', '--called-bg': 'rgba(251,146,60,0.12)', '--called-border': '#ea580c',
      '--waiting-text': '#a5f3fc', '--waiting-bg': 'rgba(34,211,238,0.12)', '--waiting-border': '#0891b2',
      '--tunda-text': '#4ade80', '--tunda-bg': 'rgba(74,222,128,0.12)', '--tunda-border': '#16a34a',
      '--blink-color': '#38bdf8',
    }
  },
  {
    name: 'Liturgical Green',
    vars: {
      '--bg': '#052e16', '--header-bg': '#14532d', '--card-bg': '#14532d',
      '--card-border': '#166534', '--text-main': '#f0fdf4', '--text-sub': '#86efac',
      '--accent': '#4ade80', '--footer-bg': '#166534',
      '--called-text': '#fde047', '--called-bg': 'rgba(253,224,71,0.12)', '--called-border': '#ca8a04',
      '--waiting-text': '#bbf7d0', '--waiting-bg': 'rgba(134,239,172,0.12)', '--waiting-border': '#16a34a',
      '--tunda-text': '#5eead4', '--tunda-bg': 'rgba(94,234,212,0.12)', '--tunda-border': '#0d9488',
      '--blink-color': '#fde047',
    }
  },
  {
    name: 'Liturgical Purple',
    vars: {
      '--bg': '#2e1065', '--header-bg': '#4c1d95', '--card-bg': '#4c1d95',
      '--card-border': '#5b21b6', '--text-main': '#f5f3ff', '--text-sub': '#c4b5fd',
      '--accent': '#a78bfa', '--footer-bg': '#5b21b6',
      '--called-text': '#fbbf24', '--called-bg': 'rgba(251,191,36,0.12)', '--called-border': '#d97706',
      '--waiting-text': '#ddd6fe', '--waiting-bg': 'rgba(221,214,254,0.12)', '--waiting-border': '#7c3aed',
      '--tunda-text': '#f0abfc', '--tunda-bg': 'rgba(240,171,252,0.12)', '--tunda-border': '#c026d3',
      '--blink-color': '#a78bfa',
    }
  },
    {
    name: 'Classic White',
    vars: {
      '--bg': '#ffffff', '--header-bg': '#f8fafc', '--card-bg': '#ffffff',
      '--card-border': '#e2e8f0', '--text-main': '#0f172a', '--text-sub': '#64748b',
      '--accent': '#1e3a8a', '--footer-bg': '#1e3a8a',
      '--called-text': '#dc2626', '--called-bg': 'rgba(220,38,38,0.08)', '--called-border': '#991b1b',
      '--waiting-text': '#1e40af', '--waiting-bg': 'rgba(30,64,175,0.08)', '--waiting-border': '#1e3a8a',
      '--tunda-text': '#166534', '--tunda-bg': 'rgba(22,101,52,0.08)', '--tunda-border': '#166534',
      '--blink-color': '#dc2626',
    }
  },
  {
    name: 'Warm Cream',
    vars: {
      '--bg': '#fefce8', '--header-bg': '#fef9c3', '--card-bg': '#fefce8',
      '--card-border': '#eab308', '--text-main': '#422006', '--text-sub': '#713f12',
      '--accent': '#a16207', '--footer-bg': '#713f12',
      '--called-text': '#991b1b', '--called-bg': 'rgba(153,27,27,0.08)', '--called-border': '#7f1d1d',
      '--waiting-text': '#854d0e', '--waiting-bg': 'rgba(133,77,14,0.08)', '--waiting-border': '#713f12',
      '--tunda-text': '#166534', '--tunda-bg': 'rgba(22,101,52,0.08)', '--tunda-border': '#166534',
      '--blink-color': '#a16207',
    }
  },
]

function getInitials(nama: string): string {
  if (!nama || nama === 'Paroki') return 'SAR'
  const words = nama.split(/\s+/).filter(w => w.length > 0)
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase()
  return nama.slice(0, 2).toUpperCase()
}

function playBeep(frequency: number = 800, duration: number = 200, volume: number = 0.3) {
  try {
    const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)()
    const oscillator = audioContext.createOscillator()
    const gainNode = audioContext.createGain()
    oscillator.connect(gainNode)
    gainNode.connect(audioContext.destination)
    oscillator.frequency.value = frequency
    gainNode.gain.value = volume
    oscillator.start()
    setTimeout(() => { oscillator.stop(); audioContext.close() }, duration)
  } catch (err) { console.log('Beep error:', err) }
}

function playMP3(filename: string, volume: number = 0.3): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const audio = new Audio(`/${filename}`)
      audio.volume = volume
      audio.oncanplaythrough = () => { audio.play().then(() => resolve(true)).catch(() => resolve(false)) }
      audio.onerror = () => resolve(false)
    } catch (err) { resolve(false) }
  })
}

export function Display() {
  const { profile } = useAuth()
  const [searchParams] = useSearchParams()

  const [infoSesi, setInfoSesi] = useState({ nama_paroki: '', sesi: '', hari: '', tanggal: '', jam_mulai: '', jam_selesai: '' })
  const [logoUrl, setLogoUrl] = useState<string>('')
  const [ruangList, setRuangList] = useState<Ruang[]>([])
  const [deferredList, setDeferredList] = useState<Peserta[]>([])
  const [totalWaiting, setTotalWaiting] = useState(0)
  const [currentTime, setCurrentTime] = useState(new Date())
  const [errorMessage, setErrorMessage] = useState('')

  const [audioEnabled, setAudioEnabled] = useState<boolean>(() => localStorage.getItem('display_audio_enabled') === 'true')
  const [showHeader, setShowHeader] = useState<boolean>(() => localStorage.getItem('display_show_header') !== 'false')
  const [showTunda, setShowTunda] = useState<boolean>(() => localStorage.getItem('display_show_tunda') !== 'false')
  // ✨ BARU: toggle marquee footer dengan tombol F
  const [showMarquee, setShowMarquee] = useState<boolean>(() => localStorage.getItem('display_show_marquee') !== 'false')

  const [themeIndex, setThemeIndex] = useState<number>(() => {
    const saved = parseInt(localStorage.getItem('display_theme') || '0', 10)
    return isNaN(saved) ? 0 : Math.min(Math.max(saved, 0), THEMES.length - 1)
  })

  const [blinkingRooms, setBlinkingRooms] = useState<Set<string>>(new Set())
  const previousCalledRef = useRef<Set<string>>(new Set())
  const previousAllocatedRef = useRef<Set<string>>(new Set())

  useEffect(() => { localStorage.setItem('display_show_header', String(showHeader)) }, [showHeader])
  useEffect(() => { localStorage.setItem('display_show_tunda', String(showTunda)) }, [showTunda])
  useEffect(() => { localStorage.setItem('display_audio_enabled', String(audioEnabled)) }, [audioEnabled])
  useEffect(() => { localStorage.setItem('display_theme', String(themeIndex)) }, [themeIndex])
  useEffect(() => { localStorage.setItem('display_show_marquee', String(showMarquee)) }, [showMarquee]) // ✨ BARU

  // ✨ KEYBOARD SHORTCUT: H, T, F, 1-4
  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') setShowHeader(prev => !prev)
      if (e.key === 't' || e.key === 'T') setShowTunda(prev => !prev)
      if (e.key === 'f' || e.key === 'F') setShowMarquee(prev => !prev) // ✨ BARU
      const n = parseInt(e.key, 10)
      if (n >= 1 && n <= THEMES.length) setThemeIndex(n - 1)
    }
    window.addEventListener('keydown', handleKeyPress)
    return () => window.removeEventListener('keydown', handleKeyPress)
  }, [])

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  function triggerBlink(roomIds: string[]) {
    if (roomIds.length === 0) return
    setBlinkingRooms(prev => { const s = new Set(prev); roomIds.forEach(id => s.add(id)); return s })
    setTimeout(() => {
      setBlinkingRooms(prev => { const s = new Set(prev); roomIds.forEach(id => s.delete(id)); return s })
    }, 2500)
  }

  async function playNotification(type: 'called' | 'allocated') {
    if (!audioEnabled) return
    if (type === 'called') {
      const ok = await playMP3('elevator.mp3', 0.4)
      if (!ok) playBeep(600, 300, 0.3)
    } else {
      const ok = await playMP3('dragon.mp3', 0.3)
      if (!ok) playBeep(800, 200, 0.2)
    }
  }

  useEffect(() => {
    fetchData()
    const intervalId = setInterval(() => { fetchData() }, 2000)
    return () => clearInterval(intervalId)
  }, [])

  async function fetchData() {
    setErrorMessage('')
    const currentTenantId = profile?.tenant_id || searchParams.get('tenant_id')
    if (!currentTenantId) { setErrorMessage("Akses Ditolak: Tidak ada ID Paroki."); return }

    const { data: sesiData, error } = await supabase
      .from('rekonsiliasi_sesi')
      .select(`id_sesi, hari, tanggal, jam_mulai, jam_selesai, sesi, tenant_id, rekonsiliasi_pekan(nama_pekan)`)
      .eq('status', 'OPEN')
      .eq('tenant_id', currentTenantId)
      .order('tanggal', { ascending: true })

    if (error) { console.error("Error fetching sesi:", error); return }

    if (sesiData && sesiData.length > 1) {
      setErrorMessage("⚠️ PERINGATAN: Ditemukan lebih dari 1 Sesi berstatus OPEN.")
      setRuangList([]); setDeferredList([]); setTotalWaiting(0)
      previousCalledRef.current = new Set(); previousAllocatedRef.current = new Set()
      return
    }

    if (sesiData && sesiData.length === 1) {
      const sesi = sesiData[0]
      const pekanData = sesi.rekonsiliasi_pekan as any

      const { data: tenantData } = await supabase
        .from('tenants')
        .select('nama_paroki, logo_url')
        .eq('id', currentTenantId)
        .single()

      const namaParoki = tenantData?.nama_paroki || 'Paroki'
      setLogoUrl(tenantData?.logo_url || '')
      const namaPekan = pekanData?.nama_pekan || 'Sesi'

      setInfoSesi({
        nama_paroki: namaParoki,
        sesi: `${namaPekan} - ${sesi.sesi || ''}`,
        hari: sesi.hari || '',
        tanggal: sesi.tanggal || '',
        jam_mulai: sesi.jam_mulai || '',
        jam_selesai: sesi.jam_selesai || ''
      })

      const { count } = await supabase
        .from('rekonsiliasi_peserta')
        .select('*', { count: 'exact', head: true })
        .eq('id_sesi', sesi.id_sesi).eq('status', 'WAITING')
      setTotalWaiting(count || 0)

      const { data: ruangData } = await supabase
        .from('rekonsiliasi_ruang')
        .select('id_ruang, nomor_ruang, nama_ruang, status')
        .eq('tenant_id', currentTenantId)
        .in('status', ['READY', 'SERVING', 'PAUSE'])
        .order('nomor_ruang', { ascending: true })

      if (ruangData && ruangData.length > 0) {
        const ruangIds = ruangData.map((r: any) => r.id_ruang)
        const { data: pesertaData } = await supabase
          .from('rekonsiliasi_peserta')
          .select('id_peserta, nomor_antrian, prefix, is_priority, status, id_ruang')
          .in('id_ruang', ruangIds)
          .in('status', ['ALLOCATED', 'CALLED'])
          .order('is_priority', { ascending: false }).order('nomor_antrian', { ascending: true })

        const { data: deferData } = await supabase
          .from('rekonsiliasi_peserta')
          .select('id_peserta, nomor_antrian, prefix, is_priority, status, id_ruang')
          .eq('id_sesi', sesi.id_sesi).eq('status', 'DEFERRED')
          .order('is_priority', { ascending: false }).order('nomor_antrian', { ascending: true })

        const mappedRuang: Ruang[] = ruangData.map((r: any) => ({
          ...r,
          peserta: (pesertaData || []).filter((p: any) => p.id_ruang === r.id_ruang)
        }))

        const currentCalled = new Set<string>()
        const currentAllocated = new Set<string>()
        const newCalledRoomIds = new Set<string>()
        const newAllocatedRoomIds = new Set<string>()
        pesertaData?.forEach((p: any) => {
          if (p.status === 'CALLED') {
            currentCalled.add(p.id_peserta)
            if (!previousCalledRef.current.has(p.id_peserta)) newCalledRoomIds.add(p.id_ruang)
          }
          if (p.status === 'ALLOCATED') {
            currentAllocated.add(p.id_peserta)
            if (!previousAllocatedRef.current.has(p.id_peserta)) newAllocatedRoomIds.add(p.id_ruang)
          }
        })
        const prevCalled = previousCalledRef.current
        const prevAllocated = previousAllocatedRef.current
        const hasNewCalled = newCalledRoomIds.size > 0
        const hasNewAllocated = newAllocatedRoomIds.size > 0
        previousCalledRef.current = currentCalled
        previousAllocatedRef.current = currentAllocated
        const isInitialLoad = prevCalled.size === 0 && prevAllocated.size === 0
        if (!isInitialLoad) {
          if (hasNewCalled) { playNotification('called'); triggerBlink(Array.from(newCalledRoomIds)) }
          else if (hasNewAllocated) { playNotification('allocated'); triggerBlink(Array.from(newAllocatedRoomIds)) }
        }
        setRuangList(mappedRuang)
        setDeferredList(deferData || [])
      } else {
        setRuangList([]); setDeferredList([])
        previousCalledRef.current = new Set(); previousAllocatedRef.current = new Set()
      }
    } else {
      setInfoSesi({ nama_paroki: 'Belum Ada Sesi', sesi: '', hari: '', tanggal: '', jam_mulai: '', jam_selesai: '' })
      setLogoUrl('')
      setTotalWaiting(0); setRuangList([]); setDeferredList([])
      previousCalledRef.current = new Set(); previousAllocatedRef.current = new Set()
    }
  }

  const formatNomor = (peserta: Peserta) => {
    const prefix = peserta.prefix || 'A'
    return `${prefix}-${peserta.nomor_antrian.toString().padStart(3, '0')}`
  }
  const formatTanggal = (dateStr: string) => {
    if (!dateStr) return ''
    return new Date(dateStr).toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
  }

  const theme = THEMES[themeIndex]
  const cssVars = theme.vars as any

  return (
    <div
      className="min-h-screen text-white flex flex-col overflow-hidden font-sans relative transition-colors duration-500"
      style={{ ...cssVars, backgroundColor: 'var(--bg)' }}
    >
      {/* WATERMARK LOGO PAROKI DI TENGAH LAYAR */}
      <div className="absolute inset-0 z-0 flex items-center justify-center pointer-events-none select-none overflow-hidden">
        {logoUrl ? (
          <img src={logoUrl} alt="Logo Paroki" className="w-[45%] max-h-[60%] object-contain" style={{ opacity: 0.07 }} />
        ) : (
          <span className="font-black tracking-tighter" style={{ fontSize: '32vh', opacity: 0.06, color: 'var(--text-sub)', lineHeight: 1 }}>
            {getInitials(infoSesi.nama_paroki)}
          </span>
        )}
      </div>

      {/* HEADER (toggle H) */}
      {showHeader && (
        <header className="relative z-10 border-b-2 px-4 py-2 flex justify-between items-center shadow-lg"
          style={{ backgroundColor: 'var(--header-bg)', borderColor: 'var(--accent)' }}>
          <div>
            <h1 className="text-2xl font-bold" style={{ color: 'var(--accent)' }}>SISTEM ANTRIAN REKONSILIASI</h1>
            <p className="text-sm" style={{ color: 'var(--text-sub)' }}>{infoSesi.nama_paroki} • {infoSesi.sesi}</p>
            <p className="text-xs" style={{ color: 'var(--text-sub)' }}>{formatTanggal(infoSesi.tanggal)} | {infoSesi.jam_mulai} - {infoSesi.jam_selesai} WIB</p>
          </div>
          <div className="text-right">
            <p className="text-xl font-mono font-semibold tracking-wider" style={{ color: 'var(--text-sub)' }}>
              {currentTime.toLocaleTimeString('id-ID')}
            </p>
            <div className="mt-1 flex items-baseline justify-end gap-2">
              <span className="text-sm font-medium" style={{ color: 'var(--text-sub)' }}>Sisa Antrian:</span>
              <span className="text-3xl font-extrabold drop-shadow-md" style={{ color: 'var(--called-text)' }}>{totalWaiting}</span>
              <span className="text-sm font-medium" style={{ color: 'var(--text-sub)' }}>Orang</span>
            </div>
          </div>
        </header>
      )}

      {/* MAIN CONTENT */}
      <main className="relative z-10 flex-1 p-3 flex gap-3 overflow-hidden">
        {errorMessage && (
          <div className="absolute inset-0 z-50 flex items-center justify-center p-8" style={{ backgroundColor: 'var(--bg)' }}>
            <div className="bg-red-900/50 border-4 border-red-500 rounded-2xl p-8 max-w-2xl text-center shadow-2xl animate-pulse">
              <h2 className="text-3xl font-bold text-red-400 mb-4">⚠️ PERHATIAN</h2>
              <p className="text-xl text-white font-medium">{errorMessage}</p>
            </div>
          </div>
        )}

        {!errorMessage && (
          <div className="flex-1 overflow-y-auto">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3 auto-rows-fr">
              {ruangList.length === 0 ? (
                <div className="col-span-full flex items-center justify-center h-48 text-xl" style={{ color: 'var(--text-sub)' }}>
                  {infoSesi.nama_paroki === 'Belum Ada Sesi' ? 'Belum ada sesi yang dibuka.' : 'Belum ada ruang aktif.'}
                </div>
              ) : (
                ruangList.map(ruang => {
                  const called = ruang.peserta.filter((p: any) => p.status === 'CALLED')
                  const allocated = ruang.peserta.filter((p: any) => p.status === 'ALLOCATED')
                  const isPaused = ruang.status === 'PAUSE'
                  const isBlinking = blinkingRooms.has(ruang.id_ruang)
                  const judulRuang = ruang.nama_ruang && ruang.nama_ruang.trim() !== '' ? ruang.nama_ruang : `RUANG ${ruang.nomor_ruang}`

                  return (
                    <div
                      key={ruang.id_ruang}
                      className={`rounded-xl p-3 border flex flex-col shadow-lg transition-all duration-300 relative min-h-[200px] ${
                        isBlinking ? 'animate-blink' : isPaused ? 'opacity-60 grayscale' : ''
                      }`}
                      style={{ backgroundColor: 'var(--card-bg)', borderColor: isBlinking ? 'var(--blink-color)' : 'var(--card-border)' }}
                    >
                      <div className={`absolute top-0 right-0 px-2 py-1 rounded-bl-lg text-xs font-bold ${
                        ruang.status === 'SERVING' ? 'bg-green-600 text-white' :
                        ruang.status === 'READY' ? 'bg-blue-600 text-white' :
                        ruang.status === 'PAUSE' ? 'bg-orange-600 text-white' : 'bg-slate-600 text-slate-300'
                      }`}>{ruang.status}</div>

                      <div className="mb-2 border-b pb-2" style={{ borderColor: 'var(--card-border)' }}>
                        <h2 className="text-xl font-bold leading-tight" style={{ color: isBlinking ? 'var(--blink-color)' : 'var(--text-main)' }}>
                          {judulRuang}
                        </h2>
                      </div>

                      {called.length > 0 && (
                        <div className="mb-2">
                          <p className="text-base uppercase mb-2 font-bold tracking-wider" style={{ color: 'var(--called-text)' }}>DIPANGGIL</p>
                          <div className="flex flex-wrap gap-1">
                            {called.map((p: any) => (
                              <span key={p.id_peserta} className="text-2xl font-extrabold animate-pulse px-2 py-0.5 rounded border"
                                style={{ color: 'var(--called-text)', backgroundColor: 'var(--called-bg)', borderColor: 'var(--called-border)' }}>
                                {formatNomor(p)}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex-1 min-h-0">
                        <p className="text-base uppercase mb-2 font-bold tracking-wider" style={{ color: 'var(--waiting-text)' }}>MENUNGGU ({allocated.length})</p>
                        {allocated.length > 0 ? (
                          <div className="flex flex-wrap gap-1 max-h-32 overflow-y-auto">
                            {allocated.map((p: any) => (
                              <span key={p.id_peserta} className="text-xl font-semibold px-2 py-1 rounded border"
                                style={{ color: 'var(--waiting-text)', backgroundColor: 'var(--waiting-bg)', borderColor: 'var(--waiting-border)' }}>
                                {formatNomor(p)}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs" style={{ color: 'var(--text-sub)' }}>-</p>
                        )}
                      </div>
                    </div>
                  )
                })
              )}

              {showTunda && (
                <div className="rounded-xl p-3 border flex flex-col shadow-lg relative min-h-[200px]"
                  style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--tunda-border)' }}>
                  <div className="absolute top-0 right-0 px-2 py-1 rounded-bl-lg text-xs font-bold text-white" style={{ backgroundColor: 'var(--tunda-border)' }}>
                    ✅ TUNDA
                  </div>
                  <div className="mb-2 border-b pb-2" style={{ borderColor: 'var(--card-border)' }}>
                    <h2 className="text-xl font-bold" style={{ color: 'var(--text-main)' }}>Hubungi Petugas Pintu</h2>
                    <p className="text-xl font-bold mt-1" style={{ color: 'var(--tunda-text)' }}>TUNDA</p>
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
                    {deferredList.length === 0 ? (
                      <div className="flex items-center justify-center h-32 text-sm text-center" style={{ color: 'var(--text-sub)' }}>Tidak ada</div>
                    ) : (
                      deferredList.map((p: any) => (
                        <div key={p.id_peserta} className="border-2 rounded-lg p-3 text-center"
                          style={{ backgroundColor: 'var(--tunda-bg)', borderColor: 'var(--tunda-border)' }}>
                          <span className="text-3xl font-bold" style={{ color: 'var(--tunda-text)' }}>{formatNomor(p)}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* ==========================================================
          ✨ BARU: FOOTER = PANEL KONTROL + MARQUEE OPSIONAL
          ========================================================== */}
      <footer className="relative z-20 flex flex-col" style={{ backgroundColor: 'var(--footer-bg)' }}>

        {/* Baris 1: Marquee teks berjalan (toggle F) */}
        {showMarquee && (
          <div className="overflow-hidden border-b" style={{ borderColor: 'var(--card-border)' }}>
            <div className="whitespace-nowrap animate-marquee text-sm font-medium py-1 px-4" style={{ color: 'var(--text-sub)' }}>
              Silentium Sacrum • Harap mempersiapkan hati dan menjaga ketenangan. • Pastikan nomor antrian Anda sudah terpanggil sebelum memasuki ruang. • Tuhan memberkati.
            </div>
          </div>
        )}

        {/* Baris 2: Panel Kontrol (selalu tampil) */}
        <div className="px-4 py-2 flex flex-wrap items-center justify-between gap-3">

          {/* KIRI: Tombol Tema 1-4 */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] uppercase tracking-wider font-bold" style={{ color: 'var(--text-sub)' }}>Tema:</span>
            {THEMES.map((t, i) => (
              <button
                key={i}
                onClick={() => setThemeIndex(i)}
                title={`${t.name} (tekan ${i + 1})`}
                className={`w-8 h-8 rounded-full text-sm font-bold border-2 transition-all ${
                  themeIndex === i ? 'scale-110 shadow-lg' : 'opacity-50 hover:opacity-90'
                }`}
                style={{
                  background: t.vars['--accent'],
                  color: t.vars['--bg'],
                  borderColor: themeIndex === i ? 'var(--text-main)' : 'transparent'
                }}
              >
                {i + 1}
              </button>
            ))}
          </div>


          {/* TENGAH: Logo Kecil + Tombol Audio */}
          <div className="flex items-center gap-3">
            
            {/* ✨ BARU: Logo Kecil di Tengah */}
            <div 
              className="flex items-center justify-center w-9 h-9 rounded-full overflow-hidden border-2 shadow-sm transition-all" 
              style={{ borderColor: 'var(--accent)', backgroundColor: 'rgba(255,255,255,0.05)' }}
              title={infoSesi.nama_paroki}
            >
              {logoUrl ? (
                <img src={logoUrl} alt="Logo" className="w-full h-full object-cover" />
              ) : (
                <span className="text-[10px] font-black tracking-tighter" style={{ color: 'var(--accent)' }}>
                  {getInitials(infoSesi.nama_paroki)}
                </span>
              )}
            </div>

            {/* Tombol Audio */}
            <button
              onClick={() => setAudioEnabled(!audioEnabled)}
              title={audioEnabled ? 'Audio Aktif (klik untuk mute)' : 'Audio Mati (klik untuk aktifkan)'}
              className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-sm font-bold transition-all border-2 ${
                audioEnabled ? 'border-green-400' : 'border-transparent opacity-60 hover:opacity-90'
              }`}
              style={{ backgroundColor: audioEnabled ? 'rgba(74,222,128,0.2)' : 'rgba(255,255,255,0.1)', color: 'var(--text-main)' }}
            >
              <span className="text-lg">{audioEnabled ? '🔊' : '🔇'}</span>
              <span>{audioEnabled ? 'Suara ON' : 'Suara OFF'}</span>
            </button>
          </div>

          {/* KANAN: Info Ringkas (jam + sisa antrian) — tetap terlihat walau header off */}
          <div className="flex items-center gap-4 text-sm">
            <span className="font-mono font-semibold" style={{ color: 'var(--text-sub)' }}>
              {currentTime.toLocaleTimeString('id-ID')}
            </span>
            <span className="flex items-center gap-1.5" style={{ color: 'var(--text-sub)' }}>
              Sisa:
              <span className="text-xl font-extrabold" style={{ color: 'var(--called-text)' }}>{totalWaiting}</span>
              orang
            </span>
          </div>
        </div>
      </footer>

      <style>{`
        @keyframes marquee { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
        .animate-marquee { animation: marquee 30s linear infinite; }
        @keyframes blink {
          0%, 100% { border-color: var(--blink-color); box-shadow: 0 0 20px var(--blink-color), 0 0 40px var(--blink-color); }
          50% { border-color: var(--card-border); box-shadow: none; }
        }
        .animate-blink { animation: blink 0.5s ease-in-out 5; }
      `}</style>
    </div>
  )
}