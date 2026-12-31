import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useNavigate } from 'react-router-dom'

//============================================================
// TIPE DATA
// ============================================================
interface PesertaRaw {
  id_peserta: string
  id_sesi: string
  nomor_antrian: number
  prefix: string
  is_priority: boolean
  status: string
  waktu_daftar: string
  waktu_masuk: string | null
  waktu_selesai: string | null
  romo_nama: string | null
  nama_ruang: string | null
  nomor_ruang: number | null
  sesi_nama: string
  sesi_hari: string
  sesi_tanggal: string
  nama_pekan: string
}

interface PesertaProcessed extends PesertaRaw {
  romo_normalisasi: string
  durasi_menit: number | null
  tunggu_menit: number | null
  jeda_menit: number | null
  tanggal_str: string
  hari_str: string
}

interface RekapHarian {
  tanggal: string
  hari: string
  total: number
  selesai: number
  menunggu: number
  batal: number
}

interface StatistikRomoTanggal {
  romo: string
  tanggal: string
  jumlah: number
  rata: number
  median: number
  min: number
  max: number
}

interface StatistikJeda {
  romo: string
  tanggal: string
  jml_transisi: number
  rata: number
  median: number
  min: number
  max: number
  jeda_gt_30: number
}

interface BebanSesi {
  tanggal: string
  sesi: string
  total: number
  selesai: number
  jam_mulai: string
  jam_selesai: string
  durasi_jam: number
}

// ============================================================
// NORMALISASI NAMA ROMO
// ============================================================
const ROMO_MAPPING: Record<string, string> = {
  'PASTOR KONRADUS': 'ROMO KONRADUS',
  'PASTOR GUSTI': 'ROMO GUSTI',
  'PASTOR HERRY': 'ROMO HERRY',
  'PASTOR ROBERT': 'ROMO ROBERT',
  'PASTOR DANIEL': 'ROMO DANIEL',
  'PASTOR STEFANUS': 'ROMO STEFANUS',
  'PASTOR ALKUINIUS': 'ROMO ALKUINIUS',
  'PASTOR VANO': 'ROMO VANO',
  'PASTOR FRANS': 'ROMO FRANS',
  'PATER R1': 'ROMO R1',
  'PATER R A': 'ROMO R A',
  'PATER R AGUNG': 'ROMO R AGUNG',
  'PATER R BOSCO': 'ROMO R BOSCO',
  'PRESBITER 5': 'PRESBITER 5',
  'ROMO PETER': 'ROMO PETER',
  'ROMO PETER RADITYA PUTRANTO': 'ROMO PETER RADITYA PUTRANTO',
}

function normalisasiRomo(nama: string | null): string {
  if (!nama || nama.trim() === '' || nama === '-') return '(Kosong / Tidak Tercatat)'
  const upper = nama.trim().toUpperCase()
  return ROMO_MAPPING[upper] || upper
}

// ============================================================
// HELPER MATEMATIKA
// ============================================================
function diffMenit(start: string | null, end: string | null): number | null {
  if (!start || !end) return null
  const s = new Date(start).getTime()
  const e = new Date(end).getTime()
  const diff = (e - s) / 60000
  return diff < 0 ? null : Math.round(diff * 100) / 100
}

function avg(arr: number[]): number {
  if (arr.length === 0) return 0
  return Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 100) / 100
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0
  const sorted = [...arr].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return Math.round(((sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) * 100) / 100)
}

function minVal(arr: number[]): number {
  return arr.length === 0 ? 0 : Math.round(Math.min(...arr) * 100) / 100
}

function maxVal(arr: number[]): number {
  return arr.length === 0 ? 0 : Math.round(Math.max(...arr) * 100) / 100
}

function formatTanggalID(dateStr: string): string {
  const d = new Date(dateStr)
  return d.toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
}

function formatTanggalShort(dateStr: string): string {
  const d = new Date(dateStr)
  return d.toISOString().split('T')[0]
}

function formatJam(timeStr: string): string {
  if (!timeStr) return '-'
  const d = new Date(timeStr)
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

// ============================================================
// KOMPONEN UTAMA
// ============================================================
export function LaporanProduktivitas() {
  const { profile } = useAuth()
  const navigate = useNavigate()

  const [tanggalMulai, setTanggalMulai] = useState('2026-12-16')
  const [tanggalSelesai, setTanggalSelesai] = useState('2026-12-18')
  const [dataRaw, setDataRaw] = useState<PesertaRaw[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Fetch data
  useEffect(() => {
    fetchData()
  }, [tanggalMulai, tanggalSelesai])

  async function fetchData() {
    setLoading(true)
    setError('')
    try {
      console.log('🔍 Fetching data with:', { 
        tenantId: profile?.tenant_id, 
        mulai: tanggalMulai, 
        selesai: tanggalSelesai 
      })

      const { data, error } = await supabase
        .from('v_laporan_peserta_detail')
        .select('*')
        .eq('tenant_id', profile?.tenant_id)
        .gte('sesi_tanggal', tanggalMulai)
        .lte('sesi_tanggal', tanggalSelesai)
        .order('waktu_daftar', { ascending: true })
        .limit(10000)
      
      console.log('🔍 Query result:', { dataCount: data?.length, error })
      
        if (error) throw error
      setDataRaw((data || []) as PesertaRaw[])
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  // Process data: tambah normalisasi, durasi, tunggu
  const dataProcessed = useMemo(() => {
    return dataRaw.map(p => ({
      ...p,
      romo_normalisasi: normalisasiRomo(p.romo_nama),
      durasi_menit: diffMenit(p.waktu_masuk, p.waktu_selesai),
      tunggu_menit: diffMenit(p.waktu_daftar, p.waktu_masuk),
      jeda_menit: null, // akan dihitung setelah sorting
      tanggal_str: formatTanggalShort(p.sesi_tanggal),
      hari_str: p.sesi_hari,
    }))
  }, [dataRaw])

  // Hitung JEDA: sort per Romo per Tanggal by waktu_masuk, lalu hitung selisih
  const dataDenganJeda = useMemo(() => {
    const result: PesertaProcessed[] = [...dataProcessed]
    
    // Group by romo + tanggal
    const groups: Record<string, PesertaProcessed[]> = {}
    result.forEach(p => {
      const key = `${p.romo_normalisasi}__${p.tanggal_str}`
      if (!groups[key]) groups[key] = []
      groups[key].push(p)
    })

    // Sort each group by waktu_masuk, hitung jeda
    Object.values(groups).forEach(group => {
      group.sort((a, b) => {
        if (!a.waktu_masuk) return 1
        if (!b.waktu_masuk) return -1
        return new Date(a.waktu_masuk).getTime() - new Date(b.waktu_masuk).getTime()
      })
      for (let i = 1; i < group.length; i++) {
        const prev = group[i - 1]
        const curr = group[i]
        if (prev.waktu_selesai && curr.waktu_masuk) {
          curr.jeda_menit = diffMenit(prev.waktu_selesai, curr.waktu_masuk)
        }
      }
    })

    return result
  }, [dataProcessed])

  // ============================================================
  // REKAP 1: HARIAN
  // ============================================================
  const rekapHarian = useMemo<RekapHarian[]>(() => {
    const map: Record<string, RekapHarian> = {}
    dataDenganJeda.forEach(p => {
      if (!map[p.tanggal_str]) {
        map[p.tanggal_str] = { tanggal: p.tanggal_str, hari: p.hari_str, total: 0, selesai: 0, menunggu: 0, batal: 0 }
      }
      map[p.tanggal_str].total++
      if (p.status === 'COMPLETED') map[p.tanggal_str].selesai++
      else if (p.status === 'WAITING') map[p.tanggal_str].menunggu++
      else if (p.status === 'CANCELLED') map[p.tanggal_str].batal++
    })
    return Object.values(map).sort((a, b) => a.tanggal.localeCompare(b.tanggal))
  }, [dataDenganJeda])

  // ============================================================
  // REKAP 2: PRODUKTIVITAS ROMO PER HARI
  // ============================================================
  const produktivitasRomo = useMemo(() => {
    const map: Record<string, Record<string, number>> = {}
    const romoSet = new Set<string>()
    const tanggalSet = new Set<string>()
    
    dataDenganJeda.forEach(p => {
      romoSet.add(p.romo_normalisasi)
      tanggalSet.add(p.tanggal_str)
      if (!map[p.romo_normalisasi]) map[p.romo_normalisasi] = {}
      map[p.romo_normalisasi][p.tanggal_str] = (map[p.romo_normalisasi][p.tanggal_str] || 0) + 1
    })

    const romos = Array.from(romoSet).sort()
    const tanggal = Array.from(tanggalSet).sort()
    const totalPerRomo = romos.map(r => ({
      romo: r,
      total: tanggal.reduce((sum, t) => sum + (map[r][t] || 0), 0),
      perTanggal: tanggal.map(t => map[r][t] || 0),
    }))

    const grandTotal = totalPerRomo.reduce((s, r) => s + r.total, 0)
    return { romos: totalPerRomo, tanggal, grandTotal }
  }, [dataDenganJeda])

  // ============================================================
  // REKAP 3: DURASI PELAYANAN
  // ============================================================
  const durasiPelayanan = useMemo<StatistikRomoTanggal[]>(() => {
    const map: Record<string, number[]> = {}
    dataDenganJeda.forEach(p => {
      if (p.durasi_menit !== null && p.status === 'COMPLETED') {
        const key = `${p.romo_normalisasi}__${p.tanggal_str}`
        if (!map[key]) map[key] = []
        map[key].push(p.durasi_menit)
      }
    })
    return Object.entries(map).map(([key, arr]) => {
      const [romo, tanggal] = key.split('__')
      return { romo, tanggal, jumlah: arr.length, rata: avg(arr), median: median(arr), min: minVal(arr), max: maxVal(arr) }
    }).sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.romo.localeCompare(b.romo))
  }, [dataDenganJeda])

  // ============================================================
  // REKAP 4: JEDA ANTARUMAT
  // ============================================================
  const jedaAntarumat = useMemo<StatistikJeda[]>(() => {
    const map: Record<string, number[]> = {}
    dataDenganJeda.forEach(p => {
      if (p.jeda_menit !== null) {
        const key = `${p.romo_normalisasi}__${p.tanggal_str}`
        if (!map[key]) map[key] = []
        map[key].push(p.jeda_menit)
      }
    })
    return Object.entries(map).map(([key, arr]) => {
      const [romo, tanggal] = key.split('__')
      return {
        romo, tanggal,
        jml_transisi: arr.length,
        rata: avg(arr), median: median(arr), min: minVal(arr), max: maxVal(arr),
        jeda_gt_30: arr.filter(x => x > 30).length,
      }
    }).sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.romo.localeCompare(b.romo))
  }, [dataDenganJeda])

  // ============================================================
  // REKAP 5: ANALISIS ANTREAN (TUNGGU)
  // ============================================================
  const analisisAntrean = useMemo<StatistikRomoTanggal[]>(() => {
    const map: Record<string, number[]> = {}
    dataDenganJeda.forEach(p => {
      if (p.tunggu_menit !== null && p.status === 'COMPLETED') {
        const key = `${p.romo_normalisasi}__${p.tanggal_str}`
        if (!map[key]) map[key] = []
        map[key].push(p.tunggu_menit)
      }
    })
    return Object.entries(map).map(([key, arr]) => {
      const [romo, tanggal] = key.split('__')
      return { romo, tanggal, jumlah: arr.length, rata: avg(arr), median: median(arr), min: minVal(arr), max: maxVal(arr) }
    }).sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.romo.localeCompare(b.romo))
  }, [dataDenganJeda])

  // ============================================================
  // REKAP 6: BEBAN PER SESI
  // ============================================================
  const bebanSesi = useMemo<BebanSesi[]>(() => {
    const map: Record<string, { peserta: PesertaProcessed[] }> = {}
    dataDenganJeda.forEach(p => {
      const key = `${p.tanggal_str}__${p.sesi_nama}`
      if (!map[key]) map[key] = { peserta: [] }
      map[key].peserta.push(p)
    })
    return Object.entries(map).map(([key, v]) => {
      const [tanggal, sesi] = key.split('__')
      const completed = v.peserta.filter(p => p.status === 'COMPLETED' && p.waktu_masuk && p.waktu_selesai)
      const jamMulai = completed.length > 0 ? Math.min(...completed.map(p => new Date(p.waktu_masuk!).getTime())) : 0
      const jamSelesai = completed.length > 0 ? Math.max(...completed.map(p => new Date(p.waktu_selesai!).getTime())) : 0
      const durasiJam = jamMulai && jamSelesai ? Math.round(((jamSelesai - jamMulai) / 3600000) * 100) / 100 : 0
      return {
        tanggal, sesi,
        total: v.peserta.length,
        selesai: completed.length,
        jam_mulai: jamMulai ? formatJam(new Date(jamMulai).toISOString()) : '-',
        jam_selesai: jamSelesai ? formatJam(new Date(jamSelesai).toISOString()) : '-',
        durasi_jam: durasiJam,
      }
    }).sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.sesi.localeCompare(b.sesi))
  }, [dataDenganJeda])

  // ============================================================
  // RINGKASAN TOTAL
  // ============================================================
  const ringkasan = useMemo(() => {
    const total = dataDenganJeda.length
    const selesai = dataDenganJeda.filter(p => p.status === 'COMPLETED').length
    const menunggu = dataDenganJeda.filter(p => p.status === 'WAITING').length
    const batal = dataDenganJeda.filter(p => p.status === 'CANCELLED').length
    const durasiArr = dataDenganJeda.filter(p => p.durasi_menit !== null).map(p => p.durasi_menit!)
    const tungguArr = dataDenganJeda.filter(p => p.tunggu_menit !== null).map(p => p.tunggu_menit!)
    return {
      total, selesai, menunggu, batal,
      rata_durasi: avg(durasiArr),
      rata_tunggu: avg(tungguArr),
    }
  }, [dataDenganJeda])

  // ============================================================
  // EXPORT CSV
  // ============================================================
  function exportCSV() {
    const headers = ['Tanggal', 'Hari', 'Sesi', 'No Antrian', 'Status', 'Ruang', 'Romo (Asli)', 'Romo (Normalisasi)', 'Waktu Daftar', 'Waktu Masuk', 'Waktu Selesai', 'Durasi (Mnt)', 'Tunggu (Mnt)', 'Jeda (Mnt)']
    const rows = dataDenganJeda.map(p => [
      p.tanggal_str, p.hari_str, p.sesi_nama,
      `${p.prefix}-${String(p.nomor_antrian).padStart(3, '0')}`,
      p.status, p.nama_ruang || '-', p.romo_nama || '-', p.romo_normalisasi,
      p.waktu_daftar, p.waktu_masuk || '', p.waktu_selesai || '',
      p.durasi_menit ?? '', p.tunggu_menit ?? '', p.jeda_menit ?? ''
    ])
    const csv = '\uFEFF' + headers.join(',') + '\n' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Laporan_Produktivitas_${tanggalMulai}_sd_${tanggalSelesai}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  // ============================================================
  // RENDER
  // ============================================================
  if (loading) return <div className="p-8 text-center">Memuat data...</div>
  if (error) return <div className="p-8 text-red-600">Error: {error}</div>

  return (
    <div className="space-y-6 p-6">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">📊 Laporan Produktivitas Pelayanan</h2>
          <p className="text-sm text-gray-500">Analisis mendalam: durasi, jeda, antrean, beban sesi</p>
        </div>
        <button onClick={() => navigate('/admin/laporan')} className="text-sm text-indigo-600 hover:text-indigo-800">← Kembali ke Laporan</button>
      </div>

      {/* FILTER */}
      <div className="bg-white p-4 rounded-xl shadow-sm border grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Tanggal Mulai</label>
          <input type="date" className="w-full border rounded-lg px-3 py-2" value={tanggalMulai} onChange={e => setTanggalMulai(e.target.value)} />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Tanggal Selesai</label>
          <input type="date" className="w-full border rounded-lg px-3 py-2" value={tanggalSelesai} onChange={e => setTanggalSelesai(e.target.value)} />
        </div>
        <div className="flex items-end">
          <button onClick={exportCSV} className="w-full bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-medium">📥 Export CSV (Data Bersih)</button>
        </div>
      </div>

      {/* RINGKASAN */}
      <div className="bg-gradient-to-r from-indigo-500 to-purple-600 text-white p-6 rounded-xl shadow-lg">
        <h3 className="text-lg font-bold mb-1">Periode: {formatTanggalID(tanggalMulai)} – {formatTanggalID(tanggalSelesai)}</h3>
        <p className="text-indigo-100 text-sm mb-4">Data Bersih: {ringkasan.total} Umat</p>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
          <div className="bg-white/10 rounded-lg p-3"><p className="text-xs text-indigo-100">Total Umat</p><p className="text-2xl font-bold">{ringkasan.total}</p></div>
          <div className="bg-white/10 rounded-lg p-3"><p className="text-xs text-indigo-100">Selesai</p><p className="text-2xl font-bold">{ringkasan.selesai}</p></div>
          <div className="bg-white/10 rounded-lg p-3"><p className="text-xs text-indigo-100">Menunggu</p><p className="text-2xl font-bold">{ringkasan.menunggu}</p></div>
          <div className="bg-white/10 rounded-lg p-3"><p className="text-xs text-indigo-100">Batal</p><p className="text-2xl font-bold">{ringkasan.batal}</p></div>
          <div className="bg-white/10 rounded-lg p-3"><p className="text-xs text-indigo-100">Rata Durasi (mnt)</p><p className="text-2xl font-bold">{ringkasan.rata_durasi}</p></div>
          <div className="bg-white/10 rounded-lg p-3"><p className="text-xs text-indigo-100">Rata Tunggu (mnt)</p><p className="text-2xl font-bold">{ringkasan.rata_tunggu}</p></div>
        </div>
      </div>

      {/* 1. REKAP HARIAN */}
      <Section title="1. Rekap Harian" subtitle="Ringkasan jumlah umat berdasarkan status per tanggal">
        <table className="min-w-full divide-y">
          <thead className="bg-gray-50"><tr>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Tanggal</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Hari</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Total</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Selesai</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Menunggu</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Batal</th>
          </tr></thead>
          <tbody className="bg-white divide-y">
            {rekapHarian.map((r, i) => (
              <tr key={i}>
                <td className="px-4 py-2 text-sm">{r.tanggal}</td>
                <td className="px-4 py-2 text-sm">{r.hari}</td>
                <td className="px-4 py-2 text-sm text-right font-bold">{r.total}</td>
                <td className="px-4 py-2 text-sm text-right text-green-600">{r.selesai}</td>
                <td className="px-4 py-2 text-sm text-right text-yellow-600">{r.menunggu}</td>
                <td className="px-4 py-2 text-sm text-right text-red-600">{r.batal}</td>
              </tr>
            ))}
            <tr className="bg-gray-100 font-bold">
              <td className="px-4 py-2 text-sm" colSpan={2}>TOTAL</td>
              <td className="px-4 py-2 text-sm text-right">{ringkasan.total}</td>
              <td className="px-4 py-2 text-sm text-right text-green-600">{ringkasan.selesai}</td>
              <td className="px-4 py-2 text-sm text-right text-yellow-600">{ringkasan.menunggu}</td>
              <td className="px-4 py-2 text-sm text-right text-red-600">{ringkasan.batal}</td>
            </tr>
          </tbody>
        </table>
      </Section>

      {/* 2. PRODUKTIVITAS ROMO */}
      <Section title="2. Produktivitas Romo (Umat per Hari)" subtitle="Jumlah seluruh umat tercatat per romo per hari">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y">
            <thead className="bg-gray-50"><tr>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase sticky left-0 bg-gray-50">Nama Romo</th>
              {produktivitasRomo.tanggal.map(t => <th key={t} className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">{t}</th>)}
              <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Total</th>
              <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">% Kontribusi</th>
            </tr></thead>
            <tbody className="bg-white divide-y">
              {produktivitasRomo.romos.map((r, i) => (
                <tr key={i}>
                  <td className="px-4 py-2 text-sm font-medium sticky left-0 bg-white">{r.romo}</td>
                  {r.perTanggal.map((v, j) => <td key={j} className="px-4 py-2 text-sm text-right">{v || '-'}</td>)}
                  <td className="px-4 py-2 text-sm text-right font-bold">{r.total}</td>
                  <td className="px-4 py-2 text-sm text-right">{produktivitasRomo.grandTotal > 0 ? ((r.total / produktivitasRomo.grandTotal) * 100).toFixed(1) : 0}%</td>
                </tr>
              ))}
              <tr className="bg-gray-100 font-bold">
                <td className="px-4 py-2 text-sm sticky left-0 bg-gray-100">TOTAL</td>
                {produktivitasRomo.tanggal.map((_, j) => {
                  const colTotal = produktivitasRomo.romos.reduce((s, r) => s + r.perTanggal[j], 0)
                  return <td key={j} className="px-4 py-2 text-sm text-right">{colTotal}</td>
                })}
                <td className="px-4 py-2 text-sm text-right">{produktivitasRomo.grandTotal}</td>
                <td className="px-4 py-2 text-sm text-right">100%</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Section>

      {/* 3. DURASI PELAYANAN */}
      <Section title="3. Rata-rata Durasi Pelayanan (Menit)" subtitle={`Dihitung dari ${ringkasan.selesai} umat COMPLETED (waktu_selesai - waktu_masuk)`}>
        <table className="min-w-full divide-y">
          <thead className="bg-gray-50"><tr>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Tanggal</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Nama Romo</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Jumlah</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Rata-rata</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Median</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Min</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Max</th>
          </tr></thead>
          <tbody className="bg-white divide-y">
            {durasiPelayanan.map((s, i) => (
              <tr key={i}>
                <td className="px-4 py-2 text-sm">{s.tanggal}</td>
                <td className="px-4 py-2 text-sm font-medium">{s.romo}</td>
                <td className="px-4 py-2 text-sm text-right">{s.jumlah}</td>
                <td className="px-4 py-2 text-sm text-right font-bold text-blue-600">{s.rata}</td>
                <td className="px-4 py-2 text-sm text-right">{s.median}</td>
                <td className="px-4 py-2 text-sm text-right text-green-600">{s.min}</td>
                <td className="px-4 py-2 text-sm text-right text-red-600">{s.max}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      {/* 4. JEDA ANTARUMAT */}
      <Section title="4. Jeda Antarumat / Turnover Time (Menit)" subtitle="Selisih waktu masuk umat berikutnya dikurangi waktu selesai umat sebelumnya pada romo & tanggal yang sama">
        <table className="min-w-full divide-y">
          <thead className="bg-gray-50"><tr>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Tanggal</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Nama Romo</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Jml Transisi</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Rata-rata</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Median</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Min</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Max</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Jeda &gt; 30 Mnt</th>
          </tr></thead>
          <tbody className="bg-white divide-y">
            {jedaAntarumat.map((s, i) => (
              <tr key={i}>
                <td className="px-4 py-2 text-sm">{s.tanggal}</td>
                <td className="px-4 py-2 text-sm font-medium">{s.romo}</td>
                <td className="px-4 py-2 text-sm text-right">{s.jml_transisi}</td>
                <td className="px-4 py-2 text-sm text-right font-bold text-blue-600">{s.rata}</td>
                <td className="px-4 py-2 text-sm text-right">{s.median}</td>
                <td className="px-4 py-2 text-sm text-right text-green-600">{s.min}</td>
                <td className="px-4 py-2 text-sm text-right text-red-600">{s.max}</td>
                <td className="px-4 py-2 text-sm text-right text-orange-600 font-bold">{s.jeda_gt_30}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      {/* 5. ANALISIS ANTREAN */}
      <Section title="5. Analisis Antrean / Waktu Tunggu (Menit)" subtitle={`Dihitung dari ${ringkasan.selesai} umat COMPLETED (waktu_masuk - waktu_daftar)`}>
        <table className="min-w-full divide-y">
          <thead className="bg-gray-50"><tr>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Tanggal</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Nama Romo</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Jumlah</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Rata-rata</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Median</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Min</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Max</th>
          </tr></thead>
          <tbody className="bg-white divide-y">
            {analisisAntrean.map((s, i) => (
              <tr key={i}>
                <td className="px-4 py-2 text-sm">{s.tanggal}</td>
                <td className="px-4 py-2 text-sm font-medium">{s.romo}</td>
                <td className="px-4 py-2 text-sm text-right">{s.jumlah}</td>
                <td className="px-4 py-2 text-sm text-right font-bold text-blue-600">{s.rata}</td>
                <td className="px-4 py-2 text-sm text-right">{s.median}</td>
                <td className="px-4 py-2 text-sm text-right text-green-600">{s.min}</td>
                <td className="px-4 py-2 text-sm text-right text-red-600">{s.max}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      {/* 6. BEBAN PER SESI */}
      <Section title="6. Analisis Beban Pelayanan per Sesi" subtitle="Jam mulai dan selesai pelayanan, jumlah umat per sesi">
        <table className="min-w-full divide-y">
          <thead className="bg-gray-50"><tr>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Tanggal</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Sesi</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Total</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Selesai</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Jam Mulai</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Jam Selesai</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase">Durasi (Jam)</th>
          </tr></thead>
          <tbody className="bg-white divide-y">
            {bebanSesi.map((s, i) => (
              <tr key={i}>
                <td className="px-4 py-2 text-sm">{s.tanggal}</td>
                <td className="px-4 py-2 text-sm font-medium">{s.sesi}</td>
                <td className="px-4 py-2 text-sm text-right">{s.total}</td>
                <td className="px-4 py-2 text-sm text-right text-green-600">{s.selesai}</td>
                <td className="px-4 py-2 text-sm text-right font-mono">{s.jam_mulai}</td>
                <td className="px-4 py-2 text-sm text-right font-mono">{s.jam_selesai}</td>
                <td className="px-4 py-2 text-sm text-right font-bold">{s.durasi_jam}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      {/* DATA BERSIH */}
      <Section title="📋 Data Bersih" subtitle={`${dataDenganJeda.length} baris detail peserta`}>
        <div className="overflow-x-auto max-h-96">
          <table className="min-w-[1400px] divide-y text-xs">
            <thead className="bg-gray-50 sticky top-0"><tr>
              <th className="px-2 py-2 text-left">Tanggal</th>
              <th className="px-2 py-2 text-left">Hari</th>
              <th className="px-2 py-2 text-left">Sesi</th>
              <th className="px-2 py-2 text-left">No</th>
              <th className="px-2 py-2 text-left">Status</th>
              <th className="px-2 py-2 text-left">Ruang</th>
              <th className="px-2 py-2 text-left">Romo Asli</th>
              <th className="px-2 py-2 text-left">Romo Norm.</th>
              <th className="px-2 py-2 text-left">Waktu Daftar</th>
              <th className="px-2 py-2 text-left">Waktu Masuk</th>
              <th className="px-2 py-2 text-left">Waktu Selesai</th>
              <th className="px-2 py-2 text-right">Durasi</th>
              <th className="px-2 py-2 text-right">Tunggu</th>
              <th className="px-2 py-2 text-right">Jeda</th>
            </tr></thead>
            <tbody className="bg-white divide-y">
              {dataDenganJeda.map((p, i) => (
                <tr key={i} className="hover:bg-gray-50">
                  <td className="px-2 py-1">{p.tanggal_str}</td>
                  <td className="px-2 py-1">{p.hari_str}</td>
                  <td className="px-2 py-1">{p.sesi_nama}</td>
                  <td className="px-2 py-1 font-bold">{p.prefix}-{String(p.nomor_antrian).padStart(3, '0')}</td>
                  <td className="px-2 py-1"><StatusBadge status={p.status} /></td>
                  <td className="px-2 py-1">{p.nama_ruang || '-'}</td>
                  <td className="px-2 py-1">{p.romo_nama || '-'}</td>
                  <td className="px-2 py-1 font-medium">{p.romo_normalisasi}</td>
                  <td className="px-2 py-1 font-mono text-[10px]">{formatJam(p.waktu_daftar)}</td>
                  <td className="px-2 py-1 font-mono text-[10px]">{p.waktu_masuk ? formatJam(p.waktu_masuk) : '-'}</td>
                  <td className="px-2 py-1 font-mono text-[10px]">{p.waktu_selesai ? formatJam(p.waktu_selesai) : '-'}</td>
                  <td className="px-2 py-1 text-right">{p.durasi_menit ?? '-'}</td>
                  <td className="px-2 py-1 text-right">{p.tunggu_menit ?? '-'}</td>
                  <td className="px-2 py-1 text-right">{p.jeda_menit ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  )
}

// ============================================================
// KOMPONEN BANTUAN
// ============================================================
function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl shadow-sm border overflow-hidden">
      <div className="px-6 py-4 border-b bg-gray-50">
        <h3 className="text-lg font-semibold text-gray-900">{title}</h3>
        {subtitle && <p className="text-xs text-gray-500 mt-1">{subtitle}</p>}
      </div>
      <div className="p-6">{children}</div>
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    COMPLETED: 'bg-green-100 text-green-800',
    WAITING: 'bg-yellow-100 text-yellow-800',
    CANCELLED: 'bg-red-100 text-red-800',
    ALLOCATED: 'bg-blue-100 text-blue-800',
    SERVING: 'bg-purple-100 text-purple-800',
  }
  return <span className={`px-2 py-0.5 text-xs font-semibold rounded-full ${colors[status] || 'bg-gray-100 text-gray-800'}`}>{status}</span>
}