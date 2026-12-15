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

// ✅ FUNGSI BUNYI NOTIFIKASI
function playSound(filename: string, volume: number = 0.3, audioUnlocked: boolean = false): boolean {
  if (!audioUnlocked) return false
  try {
    const audio = new Audio(`/${filename}`)
    audio.volume = volume
    audio.play().catch(err => console.log('Audio play failed:', err))
    return true
  } catch (err) {
    console.log('Audio error:', err)
    return false
  }
}

export function Display() {
  const { profile } = useAuth()
  const [searchParams] = useSearchParams()
  
  const [infoSesi, setInfoSesi] = useState({ nama_paroki: '', sesi: '', hari: '', tanggal: '', jam_mulai: '', jam_selesai: '' })
  const [ruangList, setRuangList] = useState<Ruang[]>([])
  const [deferredList, setDeferredList] = useState<Peserta[]>([])
  const [totalWaiting, setTotalWaiting] = useState(0)
  const [currentTime, setCurrentTime] = useState(new Date())
  const [errorMessage, setErrorMessage] = useState('')

  // ✅ STATE: Audio unlock
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(() => {
    const saved = localStorage.getItem('display_audio_unlocked')
    return saved === 'true'
  })
  const [showAudioPrompt, setShowAudioPrompt] = useState<boolean>(() => {
    const saved = localStorage.getItem('display_audio_unlocked')
    return saved !== 'true'
  })

  // ✅ STATE INTERAKTIF
  const [showHeader, setShowHeader] = useState<boolean>(() => {
    const saved = localStorage.getItem('display_show_header')
    return saved !== 'false'
  })
  const [showTunda, setShowTunda] = useState<boolean>(() => {
    const saved = localStorage.getItem('display_show_tunda')
    return saved !== 'false'
  })

  // ✅ STATE: Ruang yang sedang berkedip (karena ada perubahan)
  const [blinkingRooms, setBlinkingRooms] = useState<Set<string>>(new Set())

  // ✅ TRACKING
  const previousCalledRef = useRef<Set<string>>(new Set())
  const previousAllocatedRef = useRef<Set<string>>(new Set())
  const audioContextRef = useRef<AudioContext | null>(null)

  useEffect(() => { localStorage.setItem('display_show_header', String(showHeader)) }, [showHeader])
  useEffect(() => { localStorage.setItem('display_show_tunda', String(showTunda)) }, [showTunda])
  useEffect(() => { localStorage.setItem('display_audio_unlocked', String(audioUnlocked)) }, [audioUnlocked])

  // ✅ UNLOCK AUDIO
  function unlockAudio() {
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)()
      }
      if (audioContextRef.current.state === 'suspended') {
        audioContextRef.current.resume()
      }
      const testAudio = new Audio('/elevator.mp3')
      testAudio.volume = 0.01
      testAudio.play().then(() => {
        setAudioUnlocked(true)
        setShowAudioPrompt(false)
        console.log('✅ Audio unlocked!')
      }).catch(err => console.log('❌ Audio unlock failed:', err))
    } catch (err) {
      console.log('Audio unlock error:', err)
    }
  }

  // ✅ KEYBOARD SHORTCUT
  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') setShowHeader(prev => !prev)
      if (e.key === 't' || e.key === 'T') setShowTunda(prev => !prev)
      if (e.key === ' ' && !audioUnlocked) {
        e.preventDefault()
        unlockAudio()
      }
    }
    window.addEventListener('keydown', handleKeyPress)
    return () => window.removeEventListener('keydown', handleKeyPress)
  }, [audioUnlocked])

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  // ✅ FUNGSI: Tambahkan ruang ke daftar berkedip, auto-clear setelah 2.5 detik
  function triggerBlink(roomIds: string[]) {
    if (roomIds.length === 0) return
    
    setBlinkingRooms(prev => {
      const newSet = new Set(prev)
      roomIds.forEach(id => newSet.add(id))
      return newSet
    })

    // Auto-clear setelah 2.5 detik (5x kedipan @ 0.5s)
    setTimeout(() => {
      setBlinkingRooms(prev => {
        const newSet = new Set(prev)
        roomIds.forEach(id => newSet.delete(id))
        return newSet
      })
    }, 2500)
  }

  useEffect(() => {
    fetchData() 
    const intervalId = setInterval(() => { fetchData() }, 2000)
    return () => clearInterval(intervalId)
  }, [])

  async function fetchData() {
    setErrorMessage('')
    const currentTenantId = profile?.tenant_id || searchParams.get('tenant_id')

    if (!currentTenantId) {
      setErrorMessage("Akses Ditolak: Tidak ada ID Paroki.")
      return
    }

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
      previousCalledRef.current = new Set()
      previousAllocatedRef.current = new Set()
      return
    }

    if (sesiData && sesiData.length === 1) {
      const sesi = sesiData[0]
      const pekanData = sesi.rekonsiliasi_pekan as any

      const { data: tenantData } = await supabase
        .from('tenants')
        .select('nama_paroki')
        .eq('id', currentTenantId)
        .single()

      const namaParoki = tenantData?.nama_paroki || 'Paroki'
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
        .eq('id_sesi', sesi.id_sesi)
        .eq('status', 'WAITING')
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
          .order('is_priority', { ascending: false })
          .order('nomor_antrian', { ascending: true })

        const { data: deferData } = await supabase
          .from('rekonsiliasi_peserta')
          .select('id_peserta, nomor_antrian, prefix, is_priority, status, id_ruang')
          .eq('id_sesi', sesi.id_sesi)
          .eq('status', 'DEFERRED')
          .order('is_priority', { ascending: false })
          .order('nomor_antrian', { ascending: true })

        const mappedRuang: Ruang[] = ruangData.map((r: any) => ({
          ...r,
          peserta: (pesertaData || []).filter((p: any) => p.id_ruang === r.id_ruang)
        }))

        // ✅ DETEKSI PERUBAHAN
        const currentCalled = new Set<string>()
        const currentAllocated = new Set<string>()
        const newCalledRoomIds = new Set<string>() // ✅ Ruang yang ada CALLED baru
        const newAllocatedRoomIds = new Set<string>() // ✅ Ruang yang ada ALLOCATED baru
        
        pesertaData?.forEach((p: any) => {
          if (p.status === 'CALLED') {
            currentCalled.add(p.id_peserta)
            if (!previousCalledRef.current.has(p.id_peserta)) {
              newCalledRoomIds.add(p.id_ruang) // ✅ Track ruang mana yang berubah
            }
          }
          if (p.status === 'ALLOCATED') {
            currentAllocated.add(p.id_peserta)
            if (!previousAllocatedRef.current.has(p.id_peserta)) {
              newAllocatedRoomIds.add(p.id_ruang) // ✅ Track ruang mana yang berubah
            }
          }
        })

        const prevCalled = previousCalledRef.current
        const prevAllocated = previousAllocatedRef.current

        const hasNewCalled = newCalledRoomIds.size > 0
        const hasNewAllocated = newAllocatedRoomIds.size > 0

        previousCalledRef.current = currentCalled
        previousAllocatedRef.current = currentAllocated

        const isInitialLoad = prevCalled.size === 0 && prevAllocated.size === 0

        // ✅ BUNYI + BERKEDIP (hanya kalau audio unlocked & bukan load pertama)
        if (!isInitialLoad && audioUnlocked) {
          if (hasNewCalled) {
            playSound('elevator.mp3', 0.4, true)
            triggerBlink(Array.from(newCalledRoomIds)) // ✅ Berkedip
          } else if (hasNewAllocated) {
            playSound('dragon.mp3', 0.3, true)
            triggerBlink(Array.from(newAllocatedRoomIds)) // ✅ Berkedip
          }
        } else if (!isInitialLoad && !audioUnlocked) {
          // ✅ Tetap berkedip walau audio belum unlock (visual cue)
          if (hasNewCalled) {
            triggerBlink(Array.from(newCalledRoomIds))
          } else if (hasNewAllocated) {
            triggerBlink(Array.from(newAllocatedRoomIds))
          }
        }

        setRuangList(mappedRuang)
        setDeferredList(deferData || [])
      } else {
        setRuangList([]); setDeferredList([])
        previousCalledRef.current = new Set()
        previousAllocatedRef.current = new Set()
      }
    } else {
      setInfoSesi({ nama_paroki: 'Belum Ada Sesi', sesi: '', hari: '', tanggal: '', jam_mulai: '', jam_selesai: '' })
      setTotalWaiting(0); setRuangList([]); setDeferredList([])
      previousCalledRef.current = new Set()
      previousAllocatedRef.current = new Set()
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

  return (
    <div className="min-h-screen bg-slate-900 text-white flex flex-col overflow-hidden font-sans relative">
      
      {/* ✅ AUDIO UNLOCK PROMPT */}
      {showAudioPrompt && (
        <div className="fixed inset-0 z-[100] bg-slate-900/95 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-800 border-2 border-indigo-600 rounded-2xl p-8 max-w-md text-center shadow-2xl">
            <div className="text-6xl mb-4">🔊</div>
            <h2 className="text-2xl font-bold text-white mb-3">Aktifkan Suara Notifikasi</h2>
            <p className="text-slate-300 mb-6 text-sm">
              Klik tombol di bawah untuk mengaktifkan bunyi saat ada peserta dipanggil atau dialokasikan.
            </p>
            <button
              onClick={unlockAudio}
              className="px-8 py-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-lg rounded-xl shadow-lg transition-all active:scale-95"
            >
              🔊 AKTIFKAN SUARA
            </button>
            <p className="text-xs text-slate-500 mt-4">
              Atau tekan <kbd className="px-2 py-1 bg-slate-700 rounded text-slate-300">SPASI</kbd> di keyboard
            </p>
          </div>
        </div>
      )}

      {/* ✅ HEADER */}
      {showHeader && (
        <header className="bg-slate-800 border-b-2 border-indigo-600 px-4 py-2 flex justify-between items-center shadow-lg">
          <div>
            <h1 className="text-2xl font-bold text-indigo-400">SISTEM ANTRIAN REKONSILIASI</h1>
            <p className="text-sm text-slate-300">{infoSesi.nama_paroki} • {infoSesi.sesi}</p>
            <p className="text-xs text-slate-400">{formatTanggal(infoSesi.tanggal)} | {infoSesi.jam_mulai} - {infoSesi.jam_selesai} WIB</p>
          </div>
          
          <div className="text-right">
            <p className="text-xl font-mono font-semibold text-slate-300 tracking-wider">
              {currentTime.toLocaleTimeString('id-ID')}
            </p>
            <div className="mt-1 flex items-baseline justify-end gap-2">
              <span className="text-sm text-slate-400 font-medium">Sisa Antrian:</span>
              <span className="text-3xl font-extrabold text-yellow-400 drop-shadow-md">
                {totalWaiting}
              </span>
              <span className="text-sm text-slate-400 font-medium">Orang</span>
            </div>
          </div>
        </header>
      )}

      {/* MAIN CONTENT */}
      <main className="flex-1 p-3 flex gap-3 overflow-hidden relative">
        {errorMessage && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/95 backdrop-blur-sm p-8">
            <div className="bg-red-900/50 border-4 border-red-500 rounded-2xl p-8 max-w-2xl text-center shadow-2xl animate-pulse">
              <h2 className="text-3xl font-bold text-red-400 mb-4">⚠️ PERHATIAN</h2>
              <p className="text-xl text-white font-medium">{errorMessage}</p>
            </div>
          </div>
        )}

        {!errorMessage && (
          <div className="flex-1 overflow-y-auto">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3 auto-rows-fr">
              
              {/* === RUANG-RUANG === */}
              {ruangList.length === 0 ? (
                <div className="col-span-full flex items-center justify-center h-48 text-slate-500 text-xl">
                  {infoSesi.nama_paroki === 'Belum Ada Sesi' ? 'Belum ada sesi yang dibuka.' : 'Belum ada ruang aktif.'}
                </div>
              ) : (
                ruangList.map(ruang => {
                  const called = ruang.peserta.filter((p: any) => p.status === 'CALLED')
                  const allocated = ruang.peserta.filter((p: any) => p.status === 'ALLOCATED')
                  const isPaused = ruang.status === 'PAUSE'
                  const isBlinking = blinkingRooms.has(ruang.id_ruang) // ✅ Cek apakah ruang ini sedang berkedip
                  
                  const judulRuang = ruang.nama_ruang && ruang.nama_ruang.trim() !== '' 
                    ? ruang.nama_ruang 
                    : `RUANG ${ruang.nomor_ruang}`
                  
                  return (
                    <div 
                      key={ruang.id_ruang} 
                      className={`rounded-xl p-3 border flex flex-col shadow-lg transition-all duration-300 relative min-h-[200px] ${
                        isBlinking 
                          ? 'animate-blink border-yellow-400' // ✅ Class berkedip
                          : isPaused 
                            ? 'bg-slate-800/50 border-slate-600 opacity-60 grayscale' 
                            : 'bg-slate-800 border-slate-700'
                      }`}
                    >
                      <div className={`absolute top-0 right-0 px-2 py-1 rounded-bl-lg text-xs font-bold ${
                        ruang.status === 'SERVING' ? 'bg-green-600 text-white' : 
                        ruang.status === 'READY' ? 'bg-blue-600 text-white' : 
                        ruang.status === 'PAUSE' ? 'bg-orange-600 text-white' :
                        'bg-slate-600 text-slate-300'
                      }`}>
                        {ruang.status}
                      </div>

                      <div className="mb-2 border-b border-slate-700 pb-2">
                        <h2 className={`text-xl font-bold leading-tight ${isBlinking ? 'text-yellow-400' : 'text-white'}`}>
                          {judulRuang}
                        </h2>
                      </div>

                      {called.length > 0 && (
                        <div className="mb-2">
                          <p className="text-base text-yellow-400 uppercase mb-2 font-bold tracking-wider">DIPANGGIL</p>
                          <div className="flex flex-wrap gap-1">
                            {called.map((p: any) => (
                              <span key={p.id_peserta} className="text-3xl font-bold text-yellow-400 bg-yellow-900/30 border-2 border-yellow-600 px-3 py-1 rounded animate-pulse">
                                {formatNomor(p)}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex-1 min-h-0">
                        <p className="text-base text-blue-400 uppercase mb-2 font-bold tracking-wider">MENUNGGU ({allocated.length})</p>
                        {allocated.length > 0 ? (
                          <div className="flex flex-wrap gap-1 max-h-32 overflow-y-auto">
                            {allocated.map((p: any) => (
                              <span key={p.id_peserta} className="text-2xl font-semibold text-blue-300 bg-blue-900/30 border border-blue-800 px-2 py-1 rounded">
                                {formatNomor(p)}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-slate-600 text-xs">-</p>
                        )}
                      </div>
                    </div>
                  )
                })
              )}

              {/* === KOLOM TUNDA === */}
              {showTunda && (
                <div className="rounded-xl p-3 border border-emerald-700 bg-slate-800 flex flex-col shadow-lg relative min-h-[200px]">
                  <div className="absolute top-0 right-0 px-2 py-1 rounded-bl-lg text-xs font-bold bg-emerald-600 text-white">
                    ✅ TUNDA
                  </div>
                  
                  <div className="mb-2 border-b border-slate-700 pb-2">
                    <h2 className="text-xl font-bold text-white">Hubungi Petugas Pintu</h2>
                    <p className="text-xl font-bold text-white mt-1">TUNDA</p>
                  </div>

                  <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
                    {deferredList.length === 0 ? (
                      <div className="flex items-center justify-center h-32 text-slate-600 text-sm text-center">
                        Tidak ada
                      </div>
                    ) : (
                      deferredList.map((p: any) => (
                        <div key={p.id_peserta} className="bg-emerald-900/30 border-2 border-emerald-600 rounded-lg p-3 text-center">
                          <span className="text-3xl font-bold text-emerald-400">{formatNomor(p)}</span>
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

      {/* FOOTER */}
      <footer className="bg-indigo-900 text-white py-2 overflow-hidden">
        <div className="whitespace-nowrap animate-marquee text-sm font-medium">
          Silentium Sacrum • Harap mempersiapkan hati dan menjaga ketenangan. • Pastikan nomor antrian Anda sudah terpanggil sebelum memasuki ruang. • Tuhan memberkati.
        </div>
      </footer>

      <style>{`
        @keyframes marquee { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
        .animate-marquee { animation: marquee 30s linear infinite; }
        
        /* ✅ ANIMASI BERKEDIP untuk ruang yang berubah */
        @keyframes blink {
          0%, 100% { 
            border-color: #eab308; 
            box-shadow: 0 0 20px rgba(234, 179, 8, 0.6), 0 0 40px rgba(234, 179, 8, 0.3);
            background-color: rgba(234, 179, 8, 0.1);
          }
          50% { 
            border-color: transparent; 
            box-shadow: none;
            background-color: rgba(30, 41, 59, 1);
          }
        }
        .animate-blink {
          animation: blink 0.5s ease-in-out 5;
        }
      `}</style>
    </div>
  )
}