import { useState, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'

// --- DEFINISI TIPE DATA ---
interface Pekan { id_pekan: string; nama_pekan: string; kode_pekan?: string }
interface Sesi { id_sesi: string; sesi: string; hari: string; tanggal: string; id_pekan: string }

interface PesertaDetail {
  id_peserta: string
  id_sesi: string              // ✅ sesi tempat peserta SEKARANG
  id_sesi_asal: string | null  // ✅ sesi tempat peserta LAHIR (jejak asal)
  nomor_antrian: number
  status: string
  waktu_daftar: string
  waktu_waiting: string
  waktu_allocated: string
  waktu_called: string
  waktu_masuk: string
  waktu_deferred: string
  waktu_selesai: string
  deferred_ready: boolean
  keterangan: string
  prefix: string
  is_priority: boolean
  romo_nama?: string
  petugas_nama?: string
  id_petugas_sesi?: string
  rekonsiliasi_sesi: {
    sesi: string; hari: string; tanggal: string;
    rekonsiliasi_pekan: { nama_pekan: string; kode_pekan: string } | null
  } | null
  rekonsiliasi_ruang: {
    nomor_ruang: number; nama_ruang: string
  } | null
}

// --- HELPER NORMALISASI STATUS ---
const normStatus = (s: string | null | undefined) =>
  (s ?? '').toString().trim().toUpperCase()

const SELESAI_VALUES = ['COMPLETED', 'SELESAI', 'DONE']

const isSelesai = (d: PesertaDetail) =>
  SELESAI_VALUES.includes(normStatus(d.status)) || !!d.waktu_selesai

const isSedangDilayani = (d: PesertaDetail) =>
  !!d.waktu_masuk && !isSelesai(d)

// ✅ SATU-SATUNYA LOGIKA ASLI: sesi lahir == sesi sekarang
const isDaftarAsli = (d: PesertaDetail) => {
  if (!d.id_sesi_asal) return true // fallback data tanpa jejak
  return d.id_sesi_asal === d.id_sesi
}

// --- HELPER FORMAT NOMOR ANTRIAN DENGAN PREFIX ---
function formatNomorAntrian(d: PesertaDetail): string {
  const prefix = d.is_priority ? 'P' : (d.prefix || 'A')
  const nomor = String(d.nomor_antrian ?? 0).padStart(3, '0')
  return `${prefix}-${nomor}`
}

export function Laporan() {
  const { profile } = useAuth()
  const [pekanList, setPekanList] = useState<Pekan[]>([])
  const [sesiList, setSesiList] = useState<Sesi[]>([])
  const [selectedPekanId, setSelectedPekanId] = useState('')
  const [selectedSesiId, setSelectedSesiId] = useState('')

  const [dataPeserta, setDataPeserta] = useState<PesertaDetail[]>([])
  const [loading, setLoading] = useState(false)
const [queryError, setQueryError] = useState<string>('')   // ✅ BARU
  const [rekap, setRekap] = useState({
    totalDaftar: 0,
    totalTransfer: 0,
    totalSemua: 0,
    totalWaiting: 0,
    totalDilayani: 0,
    totalSedangDilayani: 0,
    perSesi: [] as { name: string; daftar: number; transfer: number; dilayani: number }[],
    perTanggal: [] as { name: string; count: number }[],
    perRomo: [] as { name: string; count: number }[],
    perRuang: [] as { name: string; count: number; nomor: number }[]
  })

  useEffect(() => { fetchPekanAndSesi() }, [])
  useEffect(() => {
    if (selectedPekanId || selectedSesiId) fetchAndCalculate()
  }, [selectedPekanId, selectedSesiId])

  async function fetchPekanAndSesi() {
    const { data: pekanData } = await supabase
      .from('rekonsiliasi_pekan')
      .select('id_pekan, nama_pekan, kode_pekan')
      .eq('tenant_id', profile?.tenant_id)
      .order('created_at', { ascending: false })

    const { data: sesiData } = await supabase
      .from('rekonsiliasi_sesi')
      .select('id_sesi, sesi, hari, tanggal, id_pekan')
      .eq('tenant_id', profile?.tenant_id)
      .order('tanggal', { ascending: false })

    if (pekanData) setPekanList(pekanData)
    if (sesiData) setSesiList(sesiData)
  }

  async function fetchAndCalculate() {
    setLoading(true)
    setQueryError('')
    
    console.log('🔍 [DEBUG] Filter:', { selectedPekanId, selectedSesiId, tenantId: profile?.tenant_id })
    
    let query = supabase
      .from('rekonsiliasi_peserta')
      .select(`
        id_peserta, id_sesi, id_sesi_asal,
        nomor_antrian, status, waktu_daftar, waktu_waiting, waktu_allocated,
        waktu_called, waktu_masuk, waktu_deferred, waktu_selesai, deferred_ready, keterangan,
        prefix, is_priority, romo_nama, petugas_nama, id_petugas_sesi,
        rekonsiliasi_sesi!rekonsiliasi_peserta_id_sesi_fkey (sesi, hari, tanggal, rekonsiliasi_pekan (nama_pekan, kode_pekan)),
        rekonsiliasi_ruang (nomor_ruang, nama_ruang)
      `)
      .eq('tenant_id', profile?.tenant_id)

    if (selectedSesiId) {
      console.log('🔍 [DEBUG] Filter by sesi:', selectedSesiId)
      query = query.eq('id_sesi', selectedSesiId)
    } else if (selectedPekanId) {
      const sesiDiPekan = sesiList
        .filter(s => s.id_pekan === selectedPekanId)
        .map(s => s.id_sesi)
      console.log('🔍 [DEBUG] Filter by pekan, sesi IDs:', sesiDiPekan)
      if (sesiDiPekan.length > 0) {
        query = query.in('id_sesi', sesiDiPekan)
      } else {
        console.log('⚠️ [DEBUG] Tidak ada sesi di pekan ini')
        setDataPeserta([])
        setRekap({
          totalDaftar: 0, totalTransfer: 0, totalSemua: 0, totalWaiting: 0,
          totalDilayani: 0, totalSedangDilayani: 0,
          perSesi: [], perTanggal: [], perRomo: [], perRuang: []
        })
        setLoading(false)
        return
      }
    } else {
      console.log('⚠️ [DEBUG] Tidak ada filter yang dipilih')
      setDataPeserta([])
      setRekap({
        totalDaftar: 0, totalTransfer: 0, totalSemua: 0, totalWaiting: 0,
        totalDilayani: 0, totalSedangDilayani: 0,
        perSesi: [], perTanggal: [], perRomo: [], perRuang: []
      })
      setLoading(false)
      return
    }

    const { data, error } = await query.order('waktu_daftar', { ascending: true })

    console.log('🔍 [DEBUG] Query result:', { dataCount: data?.length, error })

    if (error) {
      console.error('❌ [DEBUG] Query error:', error)
      setQueryError(`Query gagal: ${error.message}`)
      setDataPeserta([])
      setRekap({
        totalDaftar: 0, totalTransfer: 0, totalSemua: 0, totalWaiting: 0,
        totalDilayani: 0, totalSedangDilayani: 0,
        perSesi: [], perTanggal: [], perRomo: [], perRuang: []
      })
      setLoading(false)
      return
    }

    setQueryError('')
    const typedData = data as unknown as PesertaDetail[]
    console.log('🔍 [DEBUG] Data sample:', typedData[0])
    setDataPeserta(typedData)
    calculateRekap(typedData)
    setLoading(false)
  }

  function calculateRekap(data: PesertaDetail[]) {
    const pesertaAsli = data.filter(isDaftarAsli)
    const pesertaTransfer = data.filter(d => !isDaftarAsli(d))

    const totalDaftar = pesertaAsli.length
    const totalTransfer = pesertaTransfer.length
    const totalSemua = data.length

    // ✅ PERBAIKAN: status dihitung dari SEMUA peserta (asli + transfer),
    //    karena yang mengantri/dilayani di sesi ini ya semua yang ada di sini.
    const totalWaiting = data.filter(d => normStatus(d.status) === 'WAITING').length
    const totalDilayani = data.filter(isSelesai).length
    const totalSedangDilayani = data.filter(isSedangDilayani).length

    // Rekap per Sesi
    const sesiMap: any = {}
    data.forEach(d => {
      const sesiName = d.rekonsiliasi_sesi?.sesi || 'Unknown'
      if (!sesiMap[sesiName]) sesiMap[sesiName] = { daftar: 0, transfer: 0, dilayani: 0 }
      if (isDaftarAsli(d)) sesiMap[sesiName].daftar++
      else sesiMap[sesiName].transfer++
      if (isSelesai(d)) sesiMap[sesiName].dilayani++
    })

    // Rekap per Tanggal
    const tanggalMap: any = {}
    data.forEach(d => {
      if (isSelesai(d) && d.waktu_selesai) {
        const tgl = new Date(d.waktu_selesai).toLocaleDateString('id-ID', {
          weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
        })
        tanggalMap[tgl] = (tanggalMap[tgl] || 0) + 1
      }
    })

    // Rekap per Romo (snapshot peserta, hanya COMPLETED)
    const romoMap: any = {}
    data.forEach(d => {
      if (isSelesai(d)) {
        const romoName = (d.romo_nama && d.romo_nama.trim() !== '' && d.romo_nama !== '-')
          ? d.romo_nama : 'Tidak Diketahui'
        romoMap[romoName] = (romoMap[romoName] || 0) + 1
      }
    })

    // Rekap per Ruang
    const ruangMap: any = {}
    data.forEach(d => {
      if (isSelesai(d)) {
        const ruangName = d.rekonsiliasi_ruang?.nama_ruang || 'Tidak Diketahui'
        const nomorRuang = d.rekonsiliasi_ruang?.nomor_ruang || 999
        if (!ruangMap[ruangName]) ruangMap[ruangName] = { count: 0, nomor: nomorRuang }
        ruangMap[ruangName].count++
      }
    })

    setRekap({
      totalDaftar, totalTransfer, totalSemua, totalWaiting, totalDilayani, totalSedangDilayani,
      perSesi: Object.entries(sesiMap)
        .map(([key, val]) => ({ name: key, ...(val as any) }))
        .sort((a, b) => a.name.localeCompare(b.name, 'id-ID')),
      perTanggal: Object.entries(tanggalMap)
        .map(([key, val]) => ({ name: key, count: val as number }))
        .sort((a, b) => new Date(b.name).getTime() - new Date(a.name).getTime()),
      perRomo: Object.entries(romoMap)
        .map(([key, val]) => ({ name: key, count: val as number }))
        .sort((a, b) => a.name.localeCompare(b.name, 'id-ID')),
      perRuang: Object.entries(ruangMap)
        .map(([key, val]: [string, any]) => ({ name: key, count: val.count, nomor: val.nomor }))
        .sort((a, b) => a.nomor - b.nomor)
    })
  }

  // --- HELPER CSV ---
  const formatCSVCell = (value: any) => {
    if (value === null || value === undefined) return '""'
    const str = String(value).replace(/"/g, '""')
    return `"${str}"`
  }
  const formatTime = (timeStr: string | null) => {
    if (!timeStr) return ''
    return new Date(timeStr).toLocaleString('id-ID')
  }
  const calculateDuration = (start: string | null, end: string | null) => {
    if (!start || !end) return ''
    const diffMs = new Date(end).getTime() - new Date(start).getTime()
    if (diffMs < 0) return ''
    const diffMins = Math.floor(diffMs / 60000)
    const mins = diffMins % 60
    const hours = Math.floor(diffMins / 60)
    return hours > 0 ? `${hours}j ${mins}m` : `${mins}m`
  }

  function exportToCSV() {
    if (dataPeserta.length === 0) return alert('Tidak ada data untuk diexport')
    const headers = [
      'Nama Pekan', 'Kode Pekan', 'Hari', 'Tanggal Sesi', 'Nama Sesi',
      'No. Antrian', 'Prefix', 'Priority', 'Nama Ruang', 'No. Ruang',
      'Nama Romo', 'Nama Petugas',
      'Asal', 'Status Terakhir', 'Keterangan', 'Deferred Ready',
      'Waktu Daftar', 'Waktu Waiting', 'Waktu Allocated', 'Waktu Called',
      'Waktu Masuk', 'Waktu Deferred', 'Waktu Selesai', 'Durasi Pelayanan'
    ]
    const rows = dataPeserta.map(d => {
      const formattedAntrian = formatNomorAntrian(d)
      const prefix = d.is_priority ? 'P' : (d.prefix || 'A')
      return [
        formatCSVCell(d.rekonsiliasi_sesi?.rekonsiliasi_pekan?.nama_pekan || '-'),
        formatCSVCell(d.rekonsiliasi_sesi?.rekonsiliasi_pekan?.kode_pekan || '-'),
        formatCSVCell(d.rekonsiliasi_sesi?.hari || '-'),
        formatCSVCell(d.rekonsiliasi_sesi?.tanggal ? new Date(d.rekonsiliasi_sesi.tanggal).toLocaleDateString('id-ID') : '-'),
        formatCSVCell(d.rekonsiliasi_sesi?.sesi || '-'),
        formatCSVCell(formattedAntrian),
        formatCSVCell(prefix),
        formatCSVCell(d.is_priority ? 'Ya' : 'Tidak'),
        formatCSVCell(d.rekonsiliasi_ruang?.nama_ruang || '-'),
        formatCSVCell(d.rekonsiliasi_ruang?.nomor_ruang || '-'),
        formatCSVCell(d.romo_nama || '-'),
        formatCSVCell(d.petugas_nama || '-'),
        formatCSVCell(isDaftarAsli(d) ? 'ASLI' : 'TRANSFER'),
        formatCSVCell(d.status),
        formatCSVCell(d.keterangan || ''),
        formatCSVCell(d.deferred_ready ? 'Ya' : 'Tidak'),
        formatCSVCell(formatTime(d.waktu_daftar)),
        formatCSVCell(formatTime(d.waktu_waiting)),
        formatCSVCell(formatTime(d.waktu_allocated)),
        formatCSVCell(formatTime(d.waktu_called)),
        formatCSVCell(formatTime(d.waktu_masuk)),
        formatCSVCell(formatTime(d.waktu_deferred)),
        formatCSVCell(formatTime(d.waktu_selesai)),
        formatCSVCell(calculateDuration(d.waktu_masuk, d.waktu_selesai))
      ]
    })
    const csvContent = "\uFEFF" + headers.join(",") + "\n" + rows.map(e => e.join(",")).join("\n")
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.setAttribute("href", url)
    link.setAttribute("download", `Laporan_Rekonsiliasi_${new Date().toISOString().split('T')[0]}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-bold text-gray-900">Dashboard Laporan & Analisis</h2>
        <button
          onClick={exportToCSV}
          className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-medium transition flex items-center gap-2"
        >
          📥 Export Detail Lengkap (CSV)
        </button>
      </div>

      {/* FILTER */}
      <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-200 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Filter per Pekan:</label>
          <select
            className="w-full border border-gray-300 rounded-lg px-3 py-2"
            value={selectedPekanId}
            onChange={(e) => { setSelectedPekanId(e.target.value); setSelectedSesiId('') }}
          >
            <option value="">-- Semua Pekan --</option>
            {pekanList.map(p => (
              <option key={p.id_pekan} value={p.id_pekan}>{p.nama_pekan} ({p.kode_pekan})</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Filter per Sesi Spesifik:</label>
          <select
            className="w-full border border-gray-300 rounded-lg px-3 py-2"
            value={selectedSesiId}
            onChange={(e) => setSelectedSesiId(e.target.value)}
          >
            <option value="">-- Semua Sesi --</option>
            {sesiList.map(s => (
              <option key={s.id_sesi} value={s.id_sesi}>
                {s.hari}, {new Date(s.tanggal).toLocaleDateString('id-ID')} - {s.sesi}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="text-center py-10 text-gray-500">Memuat dan menghitung laporan...</div>
      ) : (
        <>
          {/* KARTU RINGKASAN */}
          <div className="space-y-4">
            {queryError && (
              <div className="bg-red-100 border-l-4 border-red-500 text-red-700 p-4 rounded-lg text-sm font-medium">
                ⚠️ {queryError}
              </div>
            )}
            <div className="bg-blue-50 border-l-4 border-blue-500 p-4 text-sm text-blue-700">
              <strong>ℹ️ Info:</strong> "Mendaftar Asli" = peserta yang lahir di sesi ini
              (<code>id_sesi_asal = id_sesi</code>). Peserta hasil transfer dari sesi lain
              dihitung terpisah sebagai "Ditransfer Masuk". Tidak lagi mengandalkan waktu.
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              <div className="bg-gradient-to-br from-blue-500 to-blue-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-blue-100 text-xs font-medium">Mendaftar Asli</p>
                <p className="text-3xl font-bold mt-2">{rekap.totalDaftar}</p>
                <p className="text-[10px] text-blue-200 mt-1">Lahir di sesi ini</p>
              </div>
              <div className="bg-gradient-to-br from-orange-500 to-orange-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-orange-100 text-xs font-medium">Ditransfer Masuk</p>
                <p className="text-3xl font-bold mt-2">{rekap.totalTransfer}</p>
                <p className="text-[10px] text-orange-200 mt-1">Pindahan dari sesi lain</p>
              </div>
              <div className="bg-gradient-to-br from-indigo-500 to-indigo-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-indigo-100 text-xs font-medium">Total di Sesi Ini</p>
                <p className="text-3xl font-bold mt-2">{rekap.totalSemua}</p>
                <p className="text-[10px] text-indigo-200 mt-1">Asli + Transfer</p>
              </div>
              <div className="bg-gradient-to-br from-gray-500 to-gray-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-gray-100 text-xs font-medium">Masih Mengantri</p>
                <p className="text-3xl font-bold mt-2">{rekap.totalWaiting}</p>
                <p className="text-[10px] text-gray-200 mt-1">Belum dilayani</p>
              </div>
              <div className="bg-gradient-to-br from-green-500 to-green-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-green-100 text-xs font-medium">Sudah Dilayani</p>
                <p className="text-3xl font-bold mt-2">{rekap.totalDilayani}</p>
                <p className="text-[10px] text-green-200 mt-1">COMPLETED</p>
              </div>
            </div>

            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 text-sm text-yellow-800 flex justify-between items-center">
              <span>
                📊 <strong>Total peserta di sesi ini:</strong> {rekap.totalSemua} orang
                ({rekap.totalDaftar} mendaftar asli + {rekap.totalTransfer} hasil transfer)
              </span>
            </div>
          </div>

          {/* REKAP PER SESI */}
          <div className="w-full overflow-x-auto pb-4">
            <div className="bg-white rounded-xl shadow-sm border border-gray-200">
              <div className="px-6 py-4 border-b border-gray-200 bg-gray-50">
                <h3 className="text-lg font-semibold text-gray-900">Rekapitulasi per Sesi</h3>
              </div>
              <table className="min-w-[700px] divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Nama Sesi</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Mendaftar Asli</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Ditransfer Masuk</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Total di Sesi</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Dilayani</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Tingkat Pelayanan</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {rekap.perSesi.length === 0 ? (
                    <tr><td colSpan={6} className="px-6 py-4 text-center text-gray-500">Tidak ada data untuk filter ini</td></tr>
                  ) : (
                    rekap.perSesi.map((item, idx) => {
                      const total = item.daftar + item.transfer
                      return (
                        <tr key={idx}>
                          <td className="px-6 py-4 text-sm font-medium text-gray-900">{item.name}</td>
                          <td className="px-6 py-4 text-sm text-blue-600 font-bold">{item.daftar}</td>
                          <td className="px-6 py-4 text-sm text-orange-600 font-medium">{item.transfer}</td>
                          <td className="px-6 py-4 text-sm text-gray-700">{total}</td>
                          <td className="px-6 py-4 text-sm text-green-600 font-bold">{item.dilayani}</td>
                          <td className="px-6 py-4 text-sm text-gray-500">
                            {total > 0 ? Math.round((item.dilayani / total) * 100) : 0}%
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* GRID: TANGGAL, ROMO, RUANG */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="w-full overflow-x-auto pb-4">
              <div className="bg-white rounded-xl shadow-sm border border-gray-200">
                <div className="px-6 py-4 border-b border-gray-200 bg-gray-50">
                  <h3 className="text-lg font-semibold text-gray-900">📅 Dilayani per Tanggal</h3>
                </div>
                <table className="min-w-[300px] divide-y divide-gray-200">
                  <tbody className="bg-white divide-y divide-gray-200">
                    {rekap.perTanggal.length === 0 ? (
                      <tr><td className="px-6 py-4 text-center text-gray-500">Belum ada data</td></tr>
                    ) : (
                      rekap.perTanggal.map((item, idx) => (
                        <tr key={idx}>
                          <td className="px-6 py-3 text-sm text-gray-700 whitespace-nowrap">{item.name}</td>
                          <td className="px-6 py-3 text-sm font-bold text-green-600 text-right whitespace-nowrap">{item.count}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="w-full overflow-x-auto pb-4">
              <div className="bg-white rounded-xl shadow-sm border border-gray-200">
                <div className="px-6 py-4 border-b border-gray-200 bg-gray-50">
                  <h3 className="text-lg font-semibold text-gray-900">✝️ Dilayani per Romo</h3>
                </div>
                <table className="min-w-[300px] divide-y divide-gray-200">
                  <tbody className="bg-white divide-y divide-gray-200">
                    {rekap.perRomo.length === 0 ? (
                      <tr><td className="px-6 py-4 text-center text-gray-500">Belum ada data Romo</td></tr>
                    ) : (
                      rekap.perRomo.map((item, idx) => (
                        <tr key={idx}>
                          <td className="px-6 py-3 text-sm text-gray-700 whitespace-nowrap">{item.name}</td>
                          <td className="px-6 py-3 text-sm font-bold text-blue-600 text-right whitespace-nowrap">{item.count}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="w-full overflow-x-auto pb-4">
              <div className="bg-white rounded-xl shadow-sm border border-gray-200">
                <div className="px-6 py-4 border-b border-gray-200 bg-gray-50">
                  <h3 className="text-lg font-semibold text-gray-900">🏠 Dilayani per Ruang</h3>
                </div>
                <table className="min-w-[300px] divide-y divide-gray-200">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-6 py-2 text-left text-xs font-medium text-gray-500 uppercase">Ruang</th>
                      <th className="px-6 py-2 text-right text-xs font-medium text-gray-500 uppercase">Jumlah</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-200">
                    {rekap.perRuang.length === 0 ? (
                      <tr><td colSpan={2} className="px-6 py-4 text-center text-gray-500">Belum ada data Ruang</td></tr>
                    ) : (
                      rekap.perRuang.map((item, idx) => (
                        <tr key={idx} className="hover:bg-gray-50">
                          <td className="px-6 py-3 text-sm text-gray-700 whitespace-nowrap">
                            <span className="font-bold text-gray-900">#{item.nomor}</span> {item.name}
                          </td>
                          <td className="px-6 py-3 text-sm font-bold text-purple-600 text-right whitespace-nowrap">{item.count}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* TABEL DETAIL PESERTA */}
          {dataPeserta.length > 0 && (
            <div className="w-full pb-4">
              <div className="bg-white rounded-xl shadow-sm border border-gray-200">
                <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex justify-between items-center">
                  <h3 className="text-lg font-semibold text-gray-900">📋 Detail Peserta ({dataPeserta.length} orang)</h3>
                  <p className="text-xs text-gray-500">← Geser horizontal untuk melihat semua kolom →</p>
                </div>
                <div className="overflow-x-auto max-w-full">
                  <table className="min-w-[1400px] divide-y divide-gray-200">
                    <thead className="bg-gray-50 sticky top-0">
                      <tr>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">No. Antrian</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Sesi</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Asal</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Ruang</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Romo</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Petugas</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Waktu Daftar</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Waktu Selesai</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Durasi</th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                      {dataPeserta.map((d) => (
                        <tr key={d.id_peserta} className="hover:bg-gray-50">
                          <td className="px-4 py-3 text-sm font-bold text-gray-900 whitespace-nowrap">
                            {formatNomorAntrian(d)}
                            {d.is_priority && <span className="ml-1 text-xs bg-yellow-100 text-yellow-800 px-1 rounded">⭐</span>}
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">
                            {d.rekonsiliasi_sesi?.sesi || '-'}
                            <div className="text-xs text-gray-500">
                              {d.rekonsiliasi_sesi?.hari}, {d.rekonsiliasi_sesi?.tanggal ? new Date(d.rekonsiliasi_sesi.tanggal).toLocaleDateString('id-ID') : ''}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-sm whitespace-nowrap">
                            <span className={`px-2 py-0.5 text-xs font-semibold rounded-full ${
                              isDaftarAsli(d) ? 'bg-blue-100 text-blue-700' : 'bg-orange-100 text-orange-700'
                            }`}>
                              {isDaftarAsli(d) ? 'ASLI' : 'TRANSFER'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">{d.rekonsiliasi_ruang?.nama_ruang || '-'}</td>
                          <td className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">{d.romo_nama || '-'}</td>
                          <td className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">{d.petugas_nama || '-'}</td>
                          <td className="px-4 py-3 text-sm whitespace-nowrap">
                            <span className={`px-2 py-1 text-xs font-semibold rounded-full ${
                              isSelesai(d) ? 'bg-green-100 text-green-800' :
                              isSedangDilayani(d) ? 'bg-blue-100 text-blue-800' :
                              d.status === 'WAITING' ? 'bg-gray-100 text-gray-800' :
                              d.status === 'DEFERRED' ? 'bg-yellow-100 text-yellow-800' : 'bg-gray-100 text-gray-800'
                            }`}>{d.status}</span>
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-500 whitespace-nowrap">{formatTime(d.waktu_daftar)}</td>
                          <td className="px-4 py-3 text-sm text-gray-500 whitespace-nowrap">{formatTime(d.waktu_selesai)}</td>
                          <td className="px-4 py-3 text-sm text-gray-700 font-medium whitespace-nowrap">{calculateDuration(d.waktu_masuk, d.waktu_selesai)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}