import { useState, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'

// --- DEFINISI TIPE DATA ---
interface Pekan { id_pekan: string; nama_pekan: string; kode_pekan?: string }
interface Sesi { id_sesi: string; sesi: string; hari: string; tanggal: string; id_pekan: string }

interface PesertaDetail {
  id_peserta: string
  id_sesi: string              // sesi tempat peserta SEKARANG
  id_sesi_asal: string | null  // sesi tempat peserta LAHIR (jejak asal)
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

// ✅ LOGIKA ASLI: sesi lahir == sesi sekarang
const isDaftarAsli = (d: PesertaDetail) => {
  if (!d.id_sesi_asal) return true
  return d.id_sesi_asal === d.id_sesi
}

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
  const [queryError, setQueryError] = useState<string>('')

  const [rekap, setRekap] = useState({
    totalLahir: 0,
    totalMasuk: 0,
    totalKeluar: 0,
    totalSekarang: 0,
    totalWaiting: 0,
    totalSedangDilayani: 0,
    totalDilayani: 0,
    perSesi: [] as {
      name: string
      lahir: number
      masuk: number
      keluar: number
      sekarang: number
      dilayani: number
    }[],
    perTanggal: [] as { name: string; count: number }[],
    perRomo: [] as { name: string; count: number }[],
    perRuang: [] as { name: string; count: number; nomor: number }[]
  })

  // ✅ Helper: nama sesi dari id (untuk badge "TRANSFER dari ...")
  const getSesiName = (sesiId: string | null | undefined): string => {
    if (!sesiId) return 'Sesi lama (tidak diketahui)'
    const s = sesiList.find(x => x.id_sesi === sesiId)
    return s?.sesi || 'Sesi lama (tidak diketahui)'
  }

  useEffect(() => { fetchPekanAndSesi() }, [])

  // ✅ PERBAIKAN: fetch selalu jalan setelah sesiList siap,
  //    termasuk saat "Semua Pekan" (tanpa filter) → semua sesi ikut dihitung
  useEffect(() => {
    if (sesiList.length > 0) fetchAndCalculate()
  }, [selectedPekanId, selectedSesiId, sesiList])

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

    // ✅ PERBAIKAN: ambil SEMUA peserta tenant (filter sesi dilakukan di JS).
    //    Ini memperbaiki bug "Asli = 0" karena peserta yang lahir di sesi X
    //    tapi sudah pindah ke sesi Y tetap ikut terambil & terhitung lahir di X.
    //    .limit() dinaikkan agar tidak terpotong 1000 baris default.
    const { data, error } = await supabase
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
      .order('waktu_daftar', { ascending: true })
      .limit(10000)

    if (error) {
      console.error('❌ Laporan query error:', error)
      setQueryError(`Query gagal: ${error.message}`)
      setDataPeserta([])
      setLoading(false)
      return
    }

    const typedData = (data || []) as unknown as PesertaDetail[]
    setDataPeserta(typedData)
    calculateRekap(typedData)
    setLoading(false)
  }

  function calculateRekap(data: PesertaDetail[]) {
    // ✅ Tentukan sesi target: sesi spesifik > pekan > semua sesi
    const sesiTarget: string[] = selectedSesiId
      ? [selectedSesiId]
      : selectedPekanId
        ? sesiList.filter(s => s.id_pekan === selectedPekanId).map(s => s.id_sesi)
        : sesiList.map(s => s.id_sesi)

    const targetSet = new Set(sesiTarget)

    // Peserta yang SEKARANG berada di sesi target
    const pesertaSekarang = data.filter(d => targetSet.has(d.id_sesi))
    // Peserta yang LAHIR di sesi target (termasuk yang sudah pindah keluar)
    const pesertaLahir = data.filter(d => d.id_sesi_asal && targetSet.has(d.id_sesi_asal))
    // Masuk: sekarang di target, tapi lahir di luar target
    const pesertaMasuk = pesertaSekarang.filter(d => d.id_sesi_asal !== d.id_sesi)
    // Keluar: lahir di target, tapi sekarang TIDAK di target
    const pesertaKeluar = pesertaLahir.filter(d => d.id_sesi !== d.id_sesi_asal && !targetSet.has(d.id_sesi))

    // ---- Rekap per Sesi (inisialisasi dari daftar sesi, BUKAN dari peserta) ----
    const sesiMap: Record<string, { lahir: number; masuk: number; keluar: number; sekarang: number; dilayani: number }> = {}
    sesiTarget.forEach(sesiId => {
      const info = sesiList.find(s => s.id_sesi === sesiId)
      const name = info?.sesi || 'Unknown'
      sesiMap[name] = { lahir: 0, masuk: 0, keluar: 0, sekarang: 0, dilayani: 0 }
    })

    data.forEach(d => {
      const namaSekarang = sesiList.find(s => s.id_sesi === d.id_sesi)?.sesi
      const namaAsal = d.id_sesi_asal ? sesiList.find(s => s.id_sesi === d.id_sesi_asal)?.sesi : null

      // Sekarang di sesi target → masuk ke bucket "sekarang" sesi itu
      if (namaSekarang && sesiMap[namaSekarang]) {
        sesiMap[namaSekarang].sekarang++
        if (isSelesai(d)) sesiMap[namaSekarang].dilayani++
        if (d.id_sesi_asal !== d.id_sesi) sesiMap[namaSekarang].masuk++
      }
      // Lahir di sesi target → bucket "lahir"
      if (namaAsal && sesiMap[namaAsal]) {
        sesiMap[namaAsal].lahir++
        if (d.id_sesi !== d.id_sesi_asal && !targetSet.has(d.id_sesi)) {
          sesiMap[namaAsal].keluar++
        }
      }
    })

    // ---- Status dihitung dari peserta yang SEKARANG di sesi target ----
    const totalWaiting = pesertaSekarang.filter(d => normStatus(d.status) === 'WAITING').length
    const totalSedangDilayani = pesertaSekarang.filter(isSedangDilayani).length
    const totalDilayani = pesertaSekarang.filter(isSelesai).length

    // ---- Rekap per Tanggal (peserta selesai di sesi target) ----
    const tanggalMap: any = {}
    pesertaSekarang.filter(d => isSelesai(d) && d.waktu_selesai).forEach(d => {
      const tgl = new Date(d.waktu_selesai).toLocaleDateString('id-ID', {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
      })
      tanggalMap[tgl] = (tanggalMap[tgl] || 0) + 1
    })

    // ---- Rekap per Romo ----
    const romoMap: any = {}
    pesertaSekarang.filter(isSelesai).forEach(d => {
      const romoName = (d.romo_nama && d.romo_nama.trim() !== '' && d.romo_nama !== '-')
        ? d.romo_nama : 'Tidak Diketahui'
      romoMap[romoName] = (romoMap[romoName] || 0) + 1
    })

    // ---- Rekap per Ruang ----
    const ruangMap: any = {}
    pesertaSekarang.filter(isSelesai).forEach(d => {
      const ruangName = d.rekonsiliasi_ruang?.nama_ruang || 'Tidak Diketahui'
      const nomorRuang = d.rekonsiliasi_ruang?.nomor_ruang || 999
      if (!ruangMap[ruangName]) ruangMap[ruangName] = { count: 0, nomor: nomorRuang }
      ruangMap[ruangName].count++
    })

    setRekap({
      totalLahir: pesertaLahir.length,
      totalMasuk: pesertaMasuk.length,
      totalKeluar: pesertaKeluar.length,
      totalSekarang: pesertaSekarang.length,
      totalWaiting,
      totalSedangDilayani,
      totalDilayani,
      perSesi: Object.entries(sesiMap)
        .map(([name, v]) => ({ name, ...v }))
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
      'Nama Romo', 'Nama Petugas', 'Asal', 'Sesi Asal',
      'Status Terakhir', 'Keterangan', 'Deferred Ready',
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
        formatCSVCell(isDaftarAsli(d) ? '-' : getSesiName(d.id_sesi_asal)),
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

      {queryError && (
        <div className="bg-red-100 border-l-4 border-red-500 text-red-700 p-4 rounded-lg text-sm font-medium">
          ⚠️ {queryError}
        </div>
      )}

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
            <div className="bg-blue-50 border-l-4 border-blue-500 p-4 text-sm text-blue-700">
              <strong>ℹ️ Info:</strong>
              <ul className="list-disc ml-5 mt-1 space-y-0.5">
                <li><strong>Mendaftar Asli</strong> = peserta yang LAHIR di sesi ini (<code>id_sesi_asal</code> = sesi ini), termasuk yang sudah dipindah keluar.</li>
                <li><strong>Ditransfer Masuk</strong> = peserta dari sesi lain yang sekarang berada di sesi ini.</li>
                <li><strong>Ditransfer Keluar</strong> = peserta yang lahir di sesi ini tapi sudah dipindah ke sesi lain.</li>
                <li><strong>Sekarang di Sesi Ini</strong> = Asli − Keluar + Masuk. Status antrian dihitung dari sini.</li>
              </ul>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4">
              <div className="bg-gradient-to-br from-blue-500 to-blue-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-blue-100 text-xs font-medium">Mendaftar Asli</p>
                <p className="text-3xl font-bold mt-2">{rekap.totalLahir}</p>
                <p className="text-[10px] text-blue-200 mt-1">Lahir di sesi ini</p>
              </div>
              <div className="bg-gradient-to-br from-orange-500 to-orange-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-orange-100 text-xs font-medium">Ditransfer Masuk</p>
                <p className="text-3xl font-bold mt-2">{rekap.totalMasuk}</p>
                <p className="text-[10px] text-orange-200 mt-1">Pindahan ke sesi ini</p>
              </div>
              <div className="bg-gradient-to-br from-red-500 to-red-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-red-100 text-xs font-medium">Ditransfer Keluar</p>
                <p className="text-3xl font-bold mt-2">{rekap.totalKeluar}</p>
                <p className="text-[10px] text-red-200 mt-1">Pindah ke sesi lain</p>
              </div>
              <div className="bg-gradient-to-br from-indigo-500 to-indigo-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-indigo-100 text-xs font-medium">Sekarang di Sesi Ini</p>
                <p className="text-3xl font-bold mt-2">{rekap.totalSekarang}</p>
                <p className="text-[10px] text-indigo-200 mt-1">Asli − Keluar + Masuk</p>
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

            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 text-sm text-yellow-800">
              📊 <strong>{rekap.totalSekarang} orang sekarang di sesi ini</strong> =
              {rekap.totalLahir} lahir − {rekap.totalKeluar} keluar + {rekap.totalMasuk} masuk
            </div>
          </div>

          {/* REKAP PER SESI */}
          <div className="w-full overflow-x-auto pb-4">
            <div className="bg-white rounded-xl shadow-sm border border-gray-200">
              <div className="px-6 py-4 border-b border-gray-200 bg-gray-50">
                <h3 className="text-lg font-semibold text-gray-900">Rekapitulasi per Sesi</h3>
              </div>
              <table className="min-w-[800px] divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Nama Sesi</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Lahir di Sesi Ini</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Transfer Masuk</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Transfer Keluar</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Sekarang</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Dilayani</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Tingkat Pelayanan</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {rekap.perSesi.length === 0 ? (
                    <tr><td colSpan={7} className="px-6 py-4 text-center text-gray-500">Tidak ada data untuk filter ini</td></tr>
                  ) : (
                    rekap.perSesi.map((item, idx) => (
                      <tr key={idx}>
                        <td className="px-6 py-4 text-sm font-medium text-gray-900">{item.name}</td>
                        <td className="px-6 py-4 text-sm text-blue-600 font-bold">{item.lahir}</td>
                        <td className="px-6 py-4 text-sm text-orange-600 font-medium">{item.masuk}</td>
                        <td className="px-6 py-4 text-sm text-red-600 font-medium">{item.keluar}</td>
                        <td className="px-6 py-4 text-sm text-gray-700">{item.sekarang}</td>
                        <td className="px-6 py-4 text-sm text-green-600 font-bold">{item.dilayani}</td>
                        <td className="px-6 py-4 text-sm text-gray-500">
                          {item.sekarang > 0 ? Math.round((item.dilayani / item.sekarang) * 100) : 0}%
                        </td>
                      </tr>
                    ))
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
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Sesi Sekarang</th>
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
                          {/* ✅ PERBAIKAN: badge Asal menampilkan nama sesi asal saat TRANSFER */}
                          <td className="px-4 py-3 text-sm whitespace-nowrap">
                            {isDaftarAsli(d) ? (
                              <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-blue-100 text-blue-700">ASLI</span>
                            ) : (
                              <span
                                className="px-2 py-0.5 text-xs font-semibold rounded-full bg-orange-100 text-orange-700"
                                title={`Berasal dari: ${getSesiName(d.id_sesi_asal)}`}
                              >
                                TRANSFER dari {getSesiName(d.id_sesi_asal)}
                              </span>
                            )}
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