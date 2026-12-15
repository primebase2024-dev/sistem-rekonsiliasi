import { useState, useEffect } from 'react'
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

export function Display() {
  const { profile } = useAuth()
  const [searchParams] = useSearchParams()
  
  const [infoSesi, setInfoSesi] = useState({ nama_paroki: '', sesi: '', hari: '', tanggal: '', jam_mulai: '', jam_selesai: '' })
  const [ruangList, setRuangList] = useState<Ruang[]>([])
  const [deferredList, setDeferredList] = useState<Peserta[]>([])
  const [totalWaiting, setTotalWaiting] = useState(0)
  const [currentTime, setCurrentTime] = useState(new Date())
  const [errorMessage, setErrorMessage] = useState('')

  // ✅ STATE INTERAKTIF (persisten via localStorage)
  const [showHeader, setShowHeader] = useState<boolean>(() => {
    const saved = localStorage.getItem('display_show_header')
    return saved !== 'false' // default true
  })
  const [showTunda, setShowTunda] = useState<boolean>(() => {
    const saved = localStorage.getItem('display_show_tunda')
    return saved !== 'false' // default true
  })

  // Simpan ke localStorage saat berubah
  useEffect(() => { localStorage.setItem('display_show_header', String(showHeader)) }, [showHeader])
  useEffect(() => { localStorage.setItem('display_show_tunda', String(showTunda)) }, [showTunda])

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    fetchData() 
    const intervalId = setInterval(() => { fetchData() }, 2000)
    return () => clearInterval(intervalId)
  }, [])

  async function fetchData() {
    setErrorMessage('')
    const currentTenantId = profile?.tenant_id || searchParams.get('tenant_id')

    if (!currentTenantId) {
      setErrorMessage("Akses Ditolak: Tidak ada ID Paroki. Silakan Login atau gunakan URL dengan parameter ?tenant_id=")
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
      setErrorMessage("⚠️ PERINGATAN: Ditemukan lebih dari 1 Sesi berstatus OPEN. Harap nonaktifkan (CLOSE) salah satu sesi di menu Admin.")
      setRuangList([]); setDeferredList([]); setTotalWaiting(0)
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

        setRuangList(mappedRuang)
        setDeferredList(deferData || [])
      } else {
        setRuangList([]); setDeferredList([])
      }
    } else {
      setInfoSesi({ nama_paroki: 'Belum Ada Sesi', sesi: '', hari: '', tanggal: '', jam_mulai: '', jam_selesai: '' })
      setTotalWaiting(0); setRuangList([]); setDeferredList([])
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
      
      {/* ✅ FLOATING RESTORE BUTTON (muncul saat header di-hide) */}
      {!showHeader && (
        <button
          onClick={() => setShowHeader(true)}
          className="fixed top-3 right-3 z-50 bg-slate-800/90 hover:bg-slate-700 border border-slate-600 text-white px-3 py-2 rounded-lg shadow-2xl transition-all flex items-center gap-2 text-sm font-medium backdrop-blur-sm"
          title="Tampilkan kembali header"
        >
          <span>👁</span>
          <span>Tampilkan Info</span>
        </button>
      )}

      {/* ✅ HEADER (bisa di-hide) */}
      {showHeader && (
        <header className="bg-slate-800 border-b-2 border-indigo-600 px-4 py-2 flex justify-between items-center shadow-lg relative">
          {/* Tombol X untuk hide header */}
          <button
            onClick={() => setShowHeader(false)}
            className="absolute top-2 right-2 w-7 h-7 flex items-center justify-center bg-slate-700/50 hover:bg-red-600 text-slate-400 hover:text-white rounded-full transition-all opacity-40 hover:opacity-100 text-sm font-bold"
            title="Sembunyikan header (tekan tombol mata di pojok untuk kembalikan)"
          >
            ✕
          </button>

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

      {/* MAIN CONTENT - otomatis expand saat header di-hide */}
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
                  
                  // ✅ Hanya nama_ruang yang tampil, nomor_ruang untuk sistem saja
                  const judulRuang = ruang.nama_ruang && ruang.nama_ruang.trim() !== '' 
                    ? ruang.nama_ruang 
                    : `RUANG ${ruang.nomor_ruang}`
                  
                  return (
                    <div 
                      key={ruang.id_ruang} 
                      className={`rounded-xl p-3 border flex flex-col shadow-lg transition-all duration-300 relative min-h-[200px] ${
                        isPaused 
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

                      {/* ✅ HANYA NAMA RUANG (besar & dominan) */}
                      <div className="mb-2 border-b border-slate-700 pb-2">
                        <h2 className="text-xl font-bold text-white leading-tight">{judulRuang}</h2>
                      </div>

                      {called.length > 0 && (
                        <div className="mb-2">
                          <p className="text-base text-yellow-400 uppercase mb-2 font-bold tracking-wider">DIPANGGIL</p>
                          <div className="flex flex-wrap gap-1">
                            {called.map((p: any) => (
                              <span key={p.id_peserta} className="text-3xl font-bold text-yellow-400 bg-yellow-900/30 border-2 border-yellow-600 px-3 py-1 rounded">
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

              {/* === KOLOM TUNDA (bisa di-hide) === */}
              {showTunda && (
                <div className="rounded-xl p-3 border border-emerald-700 bg-slate-800 flex flex-col shadow-lg relative min-h-[200px]">
                  {/* Tombol X untuk hide kotak Tunda */}
                  <button
                    onClick={() => setShowTunda(false)}
                    className="absolute top-0 left-0 w-7 h-7 flex items-center justify-center bg-slate-700/50 hover:bg-red-600 text-slate-400 hover:text-white rounded-br-lg transition-all opacity-40 hover:opacity-100 text-sm font-bold z-10"
                    title="Sembunyikan kotak Tunda"
                  >
                    ✕
                  </button>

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

              {/* ✅ Tombol restore Tunda (muncul saat Tunda di-hide) */}
              {/* ✅ Tombol restore Tunda (muncul saat Tunda di-hide) */}
              {/* ✅ FLOATING SETTINGS MENU - Satu tombol, 2 pilihan */}
              {(!showHeader || !showTunda) && (
                <div className="fixed top-3 right-3 z-50 group">
                  {/* Tombol Settings (selalu terlihat saat ada yang di-hide) */}
                  <button className="w-10 h-10 flex items-center justify-center bg-slate-800/50 hover:bg-slate-700/80 border border-slate-600/50 hover:border-slate-500 text-slate-400/50 hover:text-white rounded-full transition-all backdrop-blur-sm text-lg">
                    ⚙️
                  </button>

                  {/* Menu dropdown (muncul saat hover) */}
                  <div className="absolute top-12 right-0 bg-slate-800/95 border border-slate-600 rounded-lg shadow-2xl p-2 min-w-[180px] opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200">
                    {!showHeader && (
                      <button
                        onClick={() => setShowHeader(true)}
                        className="w-full text-left px-3 py-2 text-slate-300 hover:bg-slate-700 hover:text-white rounded transition-colors text-sm flex items-center gap-2"
                      >
                        <span>👁</span>
                        <span>Tampilkan Info</span>
                      </button>
                    )}
                    {!showTunda && (
                      <button
                        onClick={() => setShowTunda(true)}
                        className="w-full text-left px-3 py-2 text-slate-300 hover:bg-slate-700 hover:text-white rounded transition-colors text-sm flex items-center gap-2"
                      >
                        <span>👁</span>
                        <span>Tampilkan Tunda</span>
                      </button>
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
      `}</style>
    </div>
  )
}