import { useState, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useNavigate } from 'react-router-dom'

// --- DEFINISI TIPE DATA ---
interface Pekan { id_pekan: string; nama_pekan: string; kode_pekan?: string }
interface Sesi { id_sesi: string; sesi: string; hari: string; tanggal: string; id_pekan: string }

interface PesertaDetail {
  id_peserta: string
  id_sesi: string
  id_sesi_asal: string | null
  nomor_antrian: number
  status: string
  waktu_daftar: string
  waktu_selesai: string | null
  waktu_masuk: string | null
  waktu_allocated: string | null
  waktu_called: string | null
  waktu_deferred: string | null
  waktu_waiting: string | null
  deferred_ready: boolean
  keterangan: string
  prefix: string
  is_priority: boolean
  romo_nama?: string
  petugas_nama?: string
  // Dari View v_laporan_peserta_detail
  is_asli: boolean
  sesi_nama: string
  sesi_hari: string
  sesi_tanggal: string
  nama_pekan: string
  kode_pekan: string
  nomor_ruang: number | null
  nama_ruang: string | null
  sesi_asal_nama: string | null
}

interface RekapSesi {
  id_sesi: string
  nama_sesi: string
  hari: string
  tanggal: string
  id_pekan: string
  nama_pekan: string
  kode_pekan: string
  lahir: number
  sekarang: number
  masuk: number
  keluar: number
  dilayani: number
  waiting: number
  sedang_dilayani: number
}

interface RekapRomoDetail {
  id_sesi: string
  nama_romo: string
  nama_tanggal: string
  tanggal: string
  nama_sesi: string
  nama_ruang: string
  nomor_ruang: number
  jumlah: number
}

// --- HELPER ---
const normStatus = (s: string | null | undefined) =>
  (s ?? '').toString().trim().toUpperCase()

const SELESAI_VALUES = ['COMPLETED', 'SELESAI', 'DONE']
const isSelesai = (d: PesertaDetail) =>
  SELESAI_VALUES.includes(normStatus(d.status)) || !!d.waktu_selesai

const isSedangDilayani = (d: PesertaDetail) =>
  !!d.waktu_masuk && !isSelesai(d)

function formatNomorAntrian(d: PesertaDetail): string {
  const prefix = d.is_priority ? 'P' : (d.prefix || 'A')
  const nomor = String(d.nomor_antrian ?? 0).padStart(3, '0')
  return `${prefix}-${nomor}`
}

export function Laporan() {
  const { profile } = useAuth()
  const navigate = useNavigate() 
  const [pekanList, setPekanList] = useState<Pekan[]>([])
  const [sesiList, setSesiList] = useState<Sesi[]>([])
  const [selectedPekanId, setSelectedPekanId] = useState('')
  const [selectedSesiId, setSelectedSesiId] = useState('')

  const [dataPeserta, setDataPeserta] = useState<PesertaDetail[]>([])
  const [rekapSesi, setRekapSesi] = useState<RekapSesi[]>([])
  const [rekapTanggal, setRekapTanggal] = useState<{ nama_tanggal: string; jumlah: number }[]>([])
  const [rekapRomo, setRekapRomo] = useState<{ nama_romo: string; jumlah: number }[]>([])
  const [rekapRomoDetail, setRekapRomoDetail] = useState<RekapRomoDetail[]>([])
  const [rekapRuang, setRekapRuang] = useState<{ nama_ruang: string; nomor_ruang: number; jumlah: number }[]>([])
  const [kartu, setKartu] = useState({ lahir: 0, masuk: 0, keluar: 0, sekarang: 0, waiting: 0, sedang_dilayani: 0, dilayani: 0 })

  const [loading, setLoading] = useState(false)
  const [queryError, setQueryError] = useState<string>('')

  useEffect(() => { fetchPekanAndSesi() }, [])
  useEffect(() => {
    if (sesiList.length > 0) fetchAllData()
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

  async function fetchAllData() {
    setLoading(true)
    setQueryError('')

    try {
      const sesiTarget: string[] = selectedSesiId
        ? [selectedSesiId]
        : selectedPekanId
          ? sesiList.filter(s => s.id_pekan === selectedPekanId).map(s => s.id_sesi)
          : sesiList.map(s => s.id_sesi)

      const targetSet = new Set(sesiTarget)
      const targetArray = Array.from(targetSet)

      // 1. Query Detail Peserta
      const { data: pesertaData, error: pesertaError } = await supabase
        .from('v_laporan_peserta_detail')
        .select('*')
        .eq('tenant_id', profile?.tenant_id)
        .or(`id_sesi.in.(${targetArray.join(',')}),id_sesi_asal.in.(${targetArray.join(',')})`)
        .order('waktu_daftar', { ascending: true })
        .limit(10000)

      if (pesertaError) throw pesertaError

      // 2. Query Rekap per Sesi
      const { data: rekapSesiData, error: rekapSesiError } = await supabase
        .from('v_rekap_per_sesi')
        .select('*')
        .in('id_sesi', targetArray)
        .order('nama_sesi')

      if (rekapSesiError) throw rekapSesiError

      // 3. Query Rekap per Romo Detail (Hanya jika filter "Semua Sesi")
      let rekapRomoDetailData: RekapRomoDetail[] = []
      if (!selectedSesiId) {
        const { data, error } = await supabase
          .from('v_rekap_per_romo_detail')
          .select('*')
          .order('nama_romo')
        
        if (error) throw error
        // Filter manual karena view tidak selalu expose id_sesi dengan benar di RLS
        rekapRomoDetailData = (data || []).filter((item: any) => targetSet.has(item.id_sesi))
        setRekapRomoDetail(rekapRomoDetailData)
      } else {
        setRekapRomoDetail([])
      }

      // 4. Hitung Rekap Tanggal, Romo, Ruang dari data peserta yang selesai di sesi target
      const pesertaSelesai = (pesertaData || []).filter((d: PesertaDetail) => 
        targetSet.has(d.id_sesi) && isSelesai(d) && d.waktu_selesai
      )
      
      const tanggalMap: Record<string, number> = {}
      pesertaSelesai.forEach((d: PesertaDetail) => {
        const tgl = new Date(d.waktu_selesai!).toLocaleDateString('id-ID', {
          weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
        })
        tanggalMap[tgl] = (tanggalMap[tgl] || 0) + 1
      })
      setRekapTanggal(Object.entries(tanggalMap).map(([nama_tanggal, jumlah]) => ({ nama_tanggal, jumlah })))

      const romoMap: Record<string, number> = {}
      pesertaSelesai.forEach((d: PesertaDetail) => {
        const romo = (d.romo_nama && d.romo_nama.trim() !== '' && d.romo_nama !== '-') ? d.romo_nama : 'Tidak Diketahui'
        romoMap[romo] = (romoMap[romo] || 0) + 1
      })
      setRekapRomo(Object.entries(romoMap).map(([nama_romo, jumlah]) => ({ nama_romo, jumlah })))

      const ruangMap: Record<string, { jumlah: number; nomor: number }> = {}
      pesertaSelesai.forEach((d: PesertaDetail) => {
        const ruang = d.nama_ruang || 'Tidak Diketahui'
        const nomor = d.nomor_ruang || 999
        if (!ruangMap[ruang]) ruangMap[ruang] = { jumlah: 0, nomor }
        ruangMap[ruang].jumlah++
      })
      setRekapRuang(Object.entries(ruangMap).map(([nama_ruang, v]) => ({ nama_ruang, nomor_ruang: v.nomor, jumlah: v.jumlah })))

      // 5. Hitung Kartu
      const pesertaSekarang = (pesertaData || []).filter((d: PesertaDetail) => targetSet.has(d.id_sesi))
      const pesertaLahir = (pesertaData || []).filter((d: PesertaDetail) => d.id_sesi_asal && targetSet.has(d.id_sesi_asal))
      const pesertaMasuk = pesertaSekarang.filter((d: PesertaDetail) => d.id_sesi_asal !== d.id_sesi)
      const pesertaKeluar = pesertaLahir.filter((d: PesertaDetail) => d.id_sesi !== d.id_sesi_asal && !targetSet.has(d.id_sesi))

      setDataPeserta((pesertaData || []) as PesertaDetail[])
      setRekapSesi((rekapSesiData || []) as RekapSesi[])
      setKartu({
        lahir: pesertaLahir.length,
        masuk: pesertaMasuk.length,
        keluar: pesertaKeluar.length,
        sekarang: pesertaSekarang.length,
        waiting: pesertaSekarang.filter((d: PesertaDetail) => normStatus(d.status) === 'WAITING').length,
        sedang_dilayani: pesertaSekarang.filter(isSedangDilayani).length,
        dilayani: pesertaSekarang.filter(isSelesai).length
      })
    } catch (err: any) {
      console.error('❌ Laporan error:', err)
      setQueryError(err.message || 'Terjadi kesalahan saat memuat laporan')
    } finally {
      setLoading(false)
    }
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
      'Status', 'Keterangan', 'Deferred Ready',
      'Waktu Daftar', 'Waktu Selesai', 'Durasi Pelayanan'
    ]
    const rows = dataPeserta.map((d: PesertaDetail) => [
      formatCSVCell(d.nama_pekan || '-'),
      formatCSVCell(d.kode_pekan || '-'),
      formatCSVCell(d.sesi_hari || '-'),
      formatCSVCell(d.sesi_tanggal ? new Date(d.sesi_tanggal).toLocaleDateString('id-ID') : '-'),
      formatCSVCell(d.sesi_nama || '-'),
      formatCSVCell(formatNomorAntrian(d)),
      formatCSVCell(d.prefix || 'A'),
      formatCSVCell(d.is_priority ? 'Ya' : 'Tidak'),
      formatCSVCell(d.nama_ruang || '-'),
      formatCSVCell(d.nomor_ruang || '-'),
      formatCSVCell(d.romo_nama || '-'),
      formatCSVCell(d.petugas_nama || '-'),
      formatCSVCell(d.is_asli ? 'ASLI' : 'TRANSFER'),
      formatCSVCell(d.is_asli ? '-' : (d.sesi_asal_nama || 'Tidak diketahui')),
      formatCSVCell(d.status),
      formatCSVCell(d.keterangan || ''),
      formatCSVCell(d.deferred_ready ? 'Ya' : 'Tidak'),
      formatCSVCell(formatTime(d.waktu_daftar)),
      formatCSVCell(formatTime(d.waktu_selesai)),
      formatCSVCell(calculateDuration(d.waktu_masuk, d.waktu_selesai))
    ])
    const csvContent = "\uFEFF" + headers.join(",") + "\n" + rows.map((e: any[]) => e.join(",")).join("\n")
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
        <h2 className="text-2xl font-bold text-gray-900">Laporan & Analisis</h2>
        <button onClick={() => navigate('/admin/laporan-produktivitas')} className="bg-purple-600 hover:bg-purple-700 text-white px-4 py-2 rounded-lg font-medium">
          📊 Laporan Produktivitas
        </button>
        <button onClick={exportToCSV} className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-medium transition flex items-center gap-2">
          📥 Export Detail (CSV)
        </button>
      </div>

      {queryError && (
        <div className="bg-red-100 border-l-4 border-red-500 text-red-700 p-4 rounded-lg text-sm font-medium">⚠️ {queryError}</div>
      )}

      {/* FILTER */}
      <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-200 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Filter per Pekan:</label>
          <select className="w-full border border-gray-300 rounded-lg px-3 py-2" value={selectedPekanId} onChange={(e) => { setSelectedPekanId(e.target.value); setSelectedSesiId('') }}>
            <option value="">-- Semua Pekan --</option>
            {pekanList.map(p => (<option key={p.id_pekan} value={p.id_pekan}>{p.nama_pekan} ({p.kode_pekan})</option>))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Filter per Sesi Spesifik:</label>
          <select className="w-full border border-gray-300 rounded-lg px-3 py-2" value={selectedSesiId} onChange={(e) => setSelectedSesiId(e.target.value)}>
            <option value="">-- Semua Sesi --</option>
            {sesiList.map(s => (<option key={s.id_sesi} value={s.id_sesi}>{s.hari}, {new Date(s.tanggal).toLocaleDateString('id-ID')} - {s.sesi}</option>))}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="text-center py-10 text-gray-500">Memuat laporan dari database...</div>
      ) : (
        <>
          {/* KARTU RINGKASAN */}
          <div className="space-y-4">
            <div className="bg-blue-50 border-l-4 border-blue-500 p-4 text-sm text-blue-700">
              <strong>ℹ️ Info:</strong>
              <ul className="list-disc ml-5 mt-1 space-y-0.5">
                <li><strong>Mendaftar Asli</strong> = peserta yang LAHIR di sesi ini.</li>
                <li><strong>Ditransfer Masuk</strong> = peserta dari sesi lain yang sekarang di sini.</li>
                <li><strong>Ditransfer Keluar</strong> = peserta yang lahir di sini tapi sudah pindah.</li>
                <li><strong>Sekarang di Sesi Ini</strong> = Asli − Keluar + Masuk.</li>
              </ul>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4">
              <div className="bg-gradient-to-br from-blue-500 to-blue-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-blue-100 text-xs font-medium">Mendaftar Asli</p>
                <p className="text-3xl font-bold mt-2">{kartu.lahir}</p>
              </div>
              <div className="bg-gradient-to-br from-orange-500 to-orange-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-orange-100 text-xs font-medium">Ditransfer Masuk</p>
                <p className="text-3xl font-bold mt-2">{kartu.masuk}</p>
              </div>
              <div className="bg-gradient-to-br from-red-500 to-red-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-red-100 text-xs font-medium">Ditransfer Keluar</p>
                <p className="text-3xl font-bold mt-2">{kartu.keluar}</p>
              </div>
              <div className="bg-gradient-to-br from-indigo-500 to-indigo-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-indigo-100 text-xs font-medium">Sekarang di Sesi Ini</p>
                <p className="text-3xl font-bold mt-2">{kartu.sekarang}</p>
              </div>
              <div className="bg-gradient-to-br from-gray-500 to-gray-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-gray-100 text-xs font-medium">Masih Mengantri</p>
                <p className="text-3xl font-bold mt-2">{kartu.waiting}</p>
              </div>
              <div className="bg-gradient-to-br from-green-500 to-green-600 p-5 rounded-xl shadow-lg text-white">
                <p className="text-green-100 text-xs font-medium">Sudah Dilayani</p>
                <p className="text-3xl font-bold mt-2">{kartu.dilayani}</p>
              </div>
            </div>
          </div>

          {/* REKAP PER SESI */}
          <div className="w-full overflow-x-auto pb-4">
            <div className="bg-white rounded-xl shadow-sm border border-gray-200">
              <div className="px-6 py-4 border-b border-gray-200 bg-gray-50"><h3 className="text-lg font-semibold text-gray-900">Rekapitulasi per Sesi</h3></div>
              <table className="min-w-[800px] divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Nama Sesi</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Lahir</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Masuk</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Keluar</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Sekarang</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Dilayani</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Tingkat</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {rekapSesi.length === 0 ? (<tr><td colSpan={7} className="px-6 py-4 text-center text-gray-500">Tidak ada data</td></tr>) : (
                    rekapSesi.map((item, idx) => (
                      <tr key={idx}>
                        <td className="px-6 py-4 text-sm font-medium text-gray-900">{item.nama_sesi}</td>
                        <td className="px-6 py-4 text-sm text-blue-600 font-bold">{item.lahir}</td>
                        <td className="px-6 py-4 text-sm text-orange-600 font-medium">{item.masuk}</td>
                        <td className="px-6 py-4 text-sm text-red-600 font-medium">{item.keluar}</td>
                        <td className="px-6 py-4 text-sm text-gray-700">{item.sekarang}</td>
                        <td className="px-6 py-4 text-sm text-green-600 font-bold">{item.dilayani}</td>
                        <td className="px-6 py-4 text-sm text-gray-500">{item.sekarang > 0 ? Math.round((item.dilayani / item.sekarang) * 100) : 0}%</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* GRID: TANGGAL, ROMO, RUANG */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Tanggal */}
            <div className="w-full overflow-x-auto pb-4">
              <div className="bg-white rounded-xl shadow-sm border border-gray-200">
                <div className="px-6 py-4 border-b border-gray-200 bg-gray-50"><h3 className="text-lg font-semibold text-gray-900">📅 Dilayani per Tanggal</h3></div>
                <table className="min-w-[300px] divide-y divide-gray-200">
                  <tbody className="bg-white divide-y divide-gray-200">
                    {rekapTanggal.length === 0 ? (<tr><td className="px-6 py-4 text-center text-gray-500">Belum ada data</td></tr>) : (
                      rekapTanggal.map((item, idx) => (<tr key={idx}><td className="px-6 py-3 text-sm text-gray-700 whitespace-nowrap">{item.nama_tanggal}</td><td className="px-6 py-3 text-sm font-bold text-green-600 text-right whitespace-nowrap">{item.jumlah}</td></tr>))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Romo - DENGAN LOGIKA KONDISIONAL */}
            <div className="w-full overflow-x-auto pb-4">
              <div className="bg-white rounded-xl shadow-sm border border-gray-200">
                <div className="px-6 py-4 border-b border-gray-200 bg-gray-50"><h3 className="text-lg font-semibold text-gray-900">✝️ Dilayani per Romo</h3></div>
                
                {/* TAMPILAN DETAIL JIKA "SEMUA SESI" */}
                {!selectedSesiId ? (
                  <table className="min-w-[600px] divide-y divide-gray-200">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Romo</th>
                        <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Tanggal</th>
                        <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Sesi</th>
                        <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Ruang</th>
                        <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Jml</th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                      {rekapRomoDetail.length === 0 ? (
                        <tr><td colSpan={5} className="px-6 py-4 text-center text-gray-500">Belum ada data Romo</td></tr>
                      ) : (
                        rekapRomoDetail.map((item, idx) => (
                          <tr key={idx} className="hover:bg-gray-50">
                            <td className="px-4 py-3 text-sm font-medium text-gray-900 whitespace-nowrap">{item.nama_romo}</td>
                            <td className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">{item.nama_tanggal}</td>
                            <td className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">{item.nama_sesi}</td>
                            <td className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">#{item.nomor_ruang} {item.nama_ruang}</td>
                            <td className="px-4 py-3 text-sm font-bold text-blue-600 text-right whitespace-nowrap">{item.jumlah}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                ) : (
                  // TAMPILAN SEDERHANA JIKA FILTER SPESIFIK
                  <table className="min-w-[300px] divide-y divide-gray-200">
                    <tbody className="bg-white divide-y divide-gray-200">
                      {rekapRomo.length === 0 ? (<tr><td className="px-6 py-4 text-center text-gray-500">Belum ada data Romo</td></tr>) : (
                        rekapRomo.map((item, idx) => (<tr key={idx}><td className="px-6 py-3 text-sm text-gray-700 whitespace-nowrap">{item.nama_romo}</td><td className="px-6 py-3 text-sm font-bold text-blue-600 text-right whitespace-nowrap">{item.jumlah}</td></tr>))
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            {/* Ruang */}
            <div className="w-full overflow-x-auto pb-4">
              <div className="bg-white rounded-xl shadow-sm border border-gray-200">
                <div className="px-6 py-4 border-b border-gray-200 bg-gray-50"><h3 className="text-lg font-semibold text-gray-900">🏠 Dilayani per Ruang</h3></div>
                <table className="min-w-[300px] divide-y divide-gray-200">
                  <thead className="bg-gray-50"><tr><th className="px-6 py-2 text-left text-xs font-medium text-gray-500 uppercase">Ruang</th><th className="px-6 py-2 text-right text-xs font-medium text-gray-500 uppercase">Jumlah</th></tr></thead>
                  <tbody className="bg-white divide-y divide-gray-200">
                    {rekapRuang.length === 0 ? (<tr><td colSpan={2} className="px-6 py-4 text-center text-gray-500">Belum ada data Ruang</td></tr>) : (
                      rekapRuang.map((item, idx) => (<tr key={idx} className="hover:bg-gray-50"><td className="px-6 py-3 text-sm text-gray-700 whitespace-nowrap">#{item.nomor_ruang} {item.nama_ruang}</td><td className="px-6 py-3 text-sm font-bold text-purple-600 text-right whitespace-nowrap">{item.jumlah}</td></tr>))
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
                  <p className="text-xs text-gray-500">← Geser horizontal →</p>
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
                          <td className="px-4 py-3 text-sm font-bold text-gray-900 whitespace-nowrap">{formatNomorAntrian(d)}{d.is_priority && <span className="ml-1 text-xs bg-yellow-100 text-yellow-800 px-1 rounded">⭐</span>}</td>
                          <td className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">{d.sesi_nama || '-'}<div className="text-xs text-gray-500">{d.sesi_hari}, {d.sesi_tanggal ? new Date(d.sesi_tanggal).toLocaleDateString('id-ID') : ''}</div></td>
                          <td className="px-4 py-3 text-sm whitespace-nowrap">
                            {d.is_asli ? (<span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-blue-100 text-blue-700">ASLI</span>) : (<span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-orange-100 text-orange-700" title={`Berasal dari: ${d.sesi_asal_nama || 'Tidak diketahui'}`}>TRANSFER dari {d.sesi_asal_nama || 'Tidak diketahui'}</span>)}
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">{d.nama_ruang || '-'}</td>
                          <td className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">{d.romo_nama || '-'}</td>
                          <td className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">{d.petugas_nama || '-'}</td>
                          <td className="px-4 py-3 text-sm whitespace-nowrap"><span className={`px-2 py-1 text-xs font-semibold rounded-full ${isSelesai(d) ? 'bg-green-100 text-green-800' : isSedangDilayani(d) ? 'bg-blue-100 text-blue-800' : d.status === 'WAITING' ? 'bg-gray-100 text-gray-800' : d.status === 'DEFERRED' ? 'bg-yellow-100 text-yellow-800' : 'bg-gray-100 text-gray-800'}`}>{d.status}</span></td>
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