import { useState, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useNavigate } from 'react-router-dom'

interface Peserta {
  id_peserta: string
  nomor_antrian: number
  prefix?: string
  nama?: string
  is_priority?: boolean
  status: string
  id_ruang?: string
  id_sesi?: string
  waktu_daftar?: string
  waktu_waiting?: string
  waktu_allocated?: string
  waktu_called?: string
  waktu_masuk?: string
  waktu_deferred?: string
  waktu_selesai?: string
  created_at?: string
  updated_at?: string
  ruang_nama?: string
  sesi_nama?: string
}

interface Ruang {
  id_ruang: string
  nomor_ruang: number
  nama_ruang: string
}

interface Sesi {
  id_sesi: string
  sesi: string
}

const STATUS_OPTIONS = ['WAITING', 'ALLOCATED', 'CALLED', 'SERVING', 'COMPLETED', 'DEFERRED', 'CANCELLED']
const PREFIX_OPTIONS = ['A', 'P']

// ✅ FIELD WAKTU yang bisa difilter
const WAKTU_OPTIONS = [
  { value: 'waktu_daftar', label: 'Waktu Daftar' },
  { value: 'waktu_masuk', label: 'Waktu Masuk Ruang' },
  { value: 'waktu_selesai', label: 'Waktu Selesai' },
  { value: 'waktu_called', label: 'Waktu Dipanggil' },
  { value: 'waktu_allocated', label: 'Waktu Dialokasikan' },
  { value: 'waktu_waiting', label: 'Waktu Mulai Waiting' },
  { value: 'waktu_deferred', label: 'Waktu Ditunda' },
  { value: 'created_at', label: 'Dibuat (System)' },
  { value: 'updated_at', label: 'Terakhir Diubah' },
]

// ✅ HELPER: Format waktu friendly (tanggal + jam:menit)
function formatWaktu(waktuStr?: string): string {
  if (!waktuStr) return '-'
  try {
    const d = new Date(waktuStr)
    if (isNaN(d.getTime())) return waktuStr
    const bulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
    const tanggal = d.getDate()
    const namaBulan = bulan[d.getMonth()]
    const tahun = d.getFullYear()
    const jam = String(d.getHours()).padStart(2, '0')
    const menit = String(d.getMinutes()).padStart(2, '0')
    return `${tanggal} ${namaBulan} ${tahun} • ${jam}:${menit}`
  } catch {
    return waktuStr
  }
}

export function BypassPeserta() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()

  const [pesertaList, setPesertaList] = useState<Peserta[]>([])
  const [ruangList, setRuangList] = useState<Ruang[]>([])
  const [sesiList, setSesiList] = useState<Sesi[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  // ✅ FILTER STATES
  const [filterNomor, setFilterNomor] = useState<string>('')
  const [filterStatus, setFilterStatus] = useState<string>('')
  const [filterSesi, setFilterSesi] = useState<string>('')
  const [filterPrefix, setFilterPrefix] = useState<string>('')
  const [filterWaktuField, setFilterWaktuField] = useState<string>('waktu_daftar')
  const [filterDari, setFilterDari] = useState<string>('')
  const [filterSampai, setFilterSampai] = useState<string>('')

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState({
    status: '',
    id_ruang: '',
    id_sesi: ''
  })

  useEffect(() => {
    loadData()
  }, [])

  async function loadData() {
    setLoading(true)
    const tenantId = profile?.tenant_id

    let pQ = supabase
      .from('rekonsiliasi_peserta')
      .select('*')
      .order('waktu_daftar', { ascending: false })
      .order('nomor_antrian', { ascending: true })

    if (tenantId) pQ = pQ.eq('tenant_id', tenantId)
    const { data: pData } = await pQ

    let rQ = supabase.from('rekonsiliasi_ruang').select('id_ruang, nomor_ruang, nama_ruang').order('nomor_ruang')
    if (tenantId) rQ = rQ.eq('tenant_id', tenantId)
    const { data: rData } = await rQ

    let sQ = supabase.from('rekonsiliasi_sesi').select('id_sesi, sesi').order('created_at', { ascending: false })
    if (tenantId) sQ = sQ.eq('tenant_id', tenantId)
    const { data: sData } = await sQ

    const enriched = (pData || []).map((p: any) => {
      const ruang = (rData || []).find((r: any) => r.id_ruang === p.id_ruang)
      const sesi = (sData || []).find((s: any) => s.id_sesi === p.id_sesi)
      return {
        ...p,
        ruang_nama: ruang ? `R${ruang.nomor_ruang} - ${ruang.nama_ruang}` : '-',
        sesi_nama: sesi?.sesi || '-'
      }
    })

    setPesertaList(enriched)
    setRuangList(rData || [])
    setSesiList(sData || [])
    setLoading(false)
  }

  // ✅ TOMBOL CARI: Reload data dari DB + scroll ke hasil
  async function handleCari() {
    setRefreshing(true)
    await loadData()
    setRefreshing(false)
    // Scroll ke tabel hasil
    document.getElementById('hasil-bypass')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function handleSave(peserta: Peserta) {
    const ruangBaru = editForm.id_ruang ? ruangList.find(r => r.id_ruang === editForm.id_ruang) : null
    const sesiBaru = editForm.id_sesi ? sesiList.find(s => s.id_sesi === editForm.id_sesi) : null
    const nomorDisplay = `${peserta.prefix || 'A'}-${String(peserta.nomor_antrian).padStart(3, '0')}`

    if (!confirm(
      `⚠️ BYPASS MANUAL ⚠️\n\n` +
      `Peserta: ${nomorDisplay} (${peserta.nama || 'Tanpa Nama'})\n\n` +
      `Status:  ${peserta.status} → ${editForm.status}\n` +
      `Ruang:   ${peserta.ruang_nama} → ${ruangBaru ? `R${ruangBaru.nomor_ruang} - ${ruangBaru.nama_ruang}` : '(kosongkan)'}\n` +
      `Sesi:    ${peserta.sesi_nama} → ${sesiBaru ? sesiBaru.sesi : '(tidak berubah)'}\n\n` +
      `Lanjut simpan?`
    )) return

    setSaving(true)
    try {
      const updateData: any = { status: editForm.status }
      if (editForm.id_ruang) updateData.id_ruang = editForm.id_ruang
      else updateData.id_ruang = null
      if (editForm.id_sesi) updateData.id_sesi = editForm.id_sesi

      const { error } = await supabase
        .from('rekonsiliasi_peserta')
        .update(updateData)
        .eq('id_peserta', peserta.id_peserta)

      if (error) throw error
      alert('✅ Peserta berhasil di-update!')
      setEditingId(null)
      loadData()
    } catch (err: any) {
      alert('❌ Gagal: ' + (err.message || err))
    } finally {
      setSaving(false)
    }
  }

  function resetFilter() {
    setFilterNomor('')
    setFilterStatus('')
    setFilterSesi('')
    setFilterPrefix('')
    setFilterWaktuField('waktu_daftar')
    setFilterDari('')
    setFilterSampai('')
  }

  async function handleLogout() {
    await signOut()
    navigate('/')
  }

  // ✅ FILTER LOGIC dengan rentang waktu
  const filteredList = pesertaList.filter(p => {
    if (filterNomor) {
      const nomorStr = `${p.prefix || 'A'}-${String(p.nomor_antrian).padStart(3, '0')}`
      if (!nomorStr.toLowerCase().includes(filterNomor.toLowerCase())) return false
    }
    if (filterStatus && p.status !== filterStatus) return false
    if (filterSesi && p.id_sesi !== filterSesi) return false
    if (filterPrefix && p.prefix !== filterPrefix) return false

    // ✅ Filter rentang waktu
    if (filterDari || filterSampai) {
      const waktuStr = (p as any)[filterWaktuField]
      if (!waktuStr) return false // kalau field kosong, exclude
      const waktuPeserta = new Date(waktuStr)
      if (isNaN(waktuPeserta.getTime())) return false
      if (filterDari && waktuPeserta < new Date(filterDari)) return false
      if (filterSampai && waktuPeserta > new Date(filterSampai)) return false
    }
    return true
  })

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      WAITING: 'bg-gray-100 text-gray-800',
      ALLOCATED: 'bg-blue-100 text-blue-800',
      CALLED: 'bg-yellow-100 text-yellow-800',
      SERVING: 'bg-purple-100 text-purple-800',
      COMPLETED: 'bg-green-100 text-green-800',
      DEFERRED: 'bg-orange-100 text-orange-800',
      CANCELLED: 'bg-red-100 text-red-800'
    }
    return colors[status] || 'bg-gray-100 text-gray-800'
  }

  const activeFilterCount = [filterNomor, filterStatus, filterSesi, filterPrefix, filterDari, filterSampai].filter(Boolean).length
  const waktuKolomLabel = WAKTU_OPTIONS.find(o => o.value === filterWaktuField)?.label || 'Waktu'

  if (loading) return <div className="min-h-screen flex items-center justify-center text-indigo-600">Memuat data...</div>

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-white shadow-sm px-4 py-3 flex justify-between items-center border-b border-gray-200 sticky top-0 z-10">
        <div>
          <h1 className="text-lg font-bold text-red-700">🛠️ Bypass Peserta (Admin Override)</h1>
          <p className="text-xs text-gray-500">{profile?.full_name} • Hati-hati, fitur ini mengubah data langsung!</p>
        </div>
        <button onClick={handleLogout} className="text-sm text-red-600 hover:text-red-800 font-medium">Logout</button>
      </header>

      <main className="flex-1 p-4 max-w-7xl mx-auto w-full space-y-4">
        {/* Warning Banner */}
        <div className="bg-red-50 border-l-4 border-red-500 p-4 rounded">
          <div className="flex">
            <div className="text-2xl mr-3">⚠️</div>
            <div>
              <h3 className="text-sm font-bold text-red-800">FITUR BYPASS MANUAL</h3>
              <p className="text-xs text-red-700 mt-1">
                Gunakan fitur ini HANYA untuk memperbaiki data yang salah. Setiap perubahan langsung tersimpan ke database.
              </p>
            </div>
          </div>
        </div>

        {/* ✅ FILTER BAR - Multi Filter + Rentang Waktu */}
        <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-200">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-gray-700">🔍 Filter Peserta</h3>
            {activeFilterCount > 0 && (
              <span className="text-xs bg-red-100 text-red-700 px-2 py-1 rounded-full font-bold">
                {activeFilterCount} filter aktif
              </span>
            )}
          </div>

          {/* Baris 1: Nomor, Sesi, Status, Prefix */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Nomor Antrian</label>
              <input
                type="text"
                placeholder="P-001 / A-015"
                value={filterNomor}
                onChange={(e) => setFilterNomor(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-red-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Sesi</label>
              <select
                value={filterSesi}
                onChange={(e) => setFilterSesi(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-red-500 outline-none"
              >
                <option value="">Semua Sesi</option>
                {sesiList.map(s => <option key={s.id_sesi} value={s.id_sesi}>{s.sesi}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-red-500 outline-none"
              >
                <option value="">Semua Status</option>
                {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Prefix</label>
              <select
                value={filterPrefix}
                onChange={(e) => setFilterPrefix(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-red-500 outline-none"
              >
                <option value="">Semua (A & P)</option>
                {PREFIX_OPTIONS.map(p => (
                  <option key={p} value={p}>
                    {p === 'P' ? '⭐ P (Prioritas)' : 'A (Umum)'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Baris 2: Field Waktu + Rentang Dari-Sampai */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Field Waktu</label>
              <select
                value={filterWaktuField}
                onChange={(e) => setFilterWaktuField(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-red-500 outline-none"
              >
                {WAKTU_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Dari (mulai)</label>
              <input
                type="datetime-local"
                value={filterDari}
                onChange={(e) => setFilterDari(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-red-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Sampai (akhir)</label>
              <input
                type="datetime-local"
                value={filterSampai}
                onChange={(e) => setFilterSampai(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-red-500 outline-none"
              />
            </div>
            {/* Tombol Cari & Reset di kolom ke-4 */}
            <div className="flex items-end gap-2">
              <button
                onClick={handleCari}
                disabled={refreshing}
                className="flex-1 px-4 py-2 bg-red-600 hover:bg-red-700 disabled:bg-gray-300 text-white text-sm font-bold rounded-lg transition flex items-center justify-center gap-2"
              >
                {refreshing ? (
                  <><span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"></span> Memuat...</>
                ) : (
                  <>🔍 Cari Data</>
                )}
              </button>
              <button
                onClick={resetFilter}
                disabled={activeFilterCount === 0}
                className="px-3 py-2 bg-gray-200 hover:bg-gray-300 disabled:bg-gray-100 disabled:text-gray-400 text-gray-700 rounded-lg text-sm font-medium"
                title="Reset semua filter"
              >
                🔄
              </button>
            </div>
          </div>

          <div className="text-xs text-gray-500 pt-2 border-t border-gray-100">
            Menampilkan <span className="font-bold text-gray-900">{filteredList.length}</span> dari <span className="font-bold text-gray-900">{pesertaList.length}</span> peserta
            {filterDari || filterSampai ? (
              <span className="ml-2 text-red-600">
                (filter: {waktuKolomLabel} {filterDari ? `≥ ${filterDari.replace('T', ' ')}` : ''} {filterSampai ? `≤ ${filterSampai.replace('T', ' ')}` : ''})
              </span>
            ) : null}
          </div>
        </div>

        {/* Tabel Peserta */}
        <div id="hasil-bypass" className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase">No. Antrian</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase">Nama</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase">Ruang</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase">Sesi</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase">{waktuKolomLabel}</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase">Aksi</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {filteredList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                      {pesertaList.length === 0 ? 'Belum ada data peserta.' : 'Tidak ada peserta yang cocok dengan filter.'}
                    </td>
                  </tr>
                ) : (
                  filteredList.map((p) => {
                    const isEditing = editingId === p.id_peserta
                    const nomorDisplay = `${p.prefix || 'A'}-${String(p.nomor_antrian).padStart(3, '0')}`
                    const waktuKolomValue = (p as any)[filterWaktuField]

                    return (
                      <tr key={p.id_peserta} className={isEditing ? 'bg-yellow-50' : 'hover:bg-gray-50'}>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="text-lg font-extrabold text-gray-900">{nomorDisplay}</span>
                            {p.is_priority && <span className="text-xs bg-yellow-100 text-yellow-800 px-2 py-0.5 rounded-full font-bold">⭐ P</span>}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-sm text-gray-700 max-w-[150px] truncate" title={p.nama || ''}>
                          {p.nama || '-'}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {isEditing ? (
                            <select
                              value={editForm.status}
                              onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                              className="border border-gray-300 rounded px-2 py-1 text-sm font-bold"
                            >
                              {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                            </select>
                          ) : (
                            <span className={`px-2 py-1 text-xs font-bold rounded-full ${getStatusColor(p.status)}`}>
                              {p.status}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-sm text-gray-700">
                          {isEditing ? (
                            <select
                              value={editForm.id_ruang}
                              onChange={(e) => setEditForm({ ...editForm, id_ruang: e.target.value })}
                              className="border border-gray-300 rounded px-2 py-1 text-sm w-full min-w-[150px]"
                            >
                              <option value="">-- Kosongkan --</option>
                              {ruangList.map(r => (
                                <option key={r.id_ruang} value={r.id_ruang}>
                                  R{r.nomor_ruang} - {r.nama_ruang}
                                </option>
                              ))}
                            </select>
                          ) : (
                            p.ruang_nama
                          )}
                        </td>
                        <td className="px-4 py-3 text-sm text-gray-700">
                          {isEditing ? (
                            <select
                              value={editForm.id_sesi}
                              onChange={(e) => setEditForm({ ...editForm, id_sesi: e.target.value })}
                              className="border border-gray-300 rounded px-2 py-1 text-sm w-full min-w-[150px]"
                            >
                              <option value="">-- Biarkan --</option>
                              {sesiList.map(s => (
                                <option key={s.id_sesi} value={s.id_sesi}>{s.sesi}</option>
                              ))}
                            </select>
                          ) : (
                            p.sesi_nama
                          )}
                        </td>
                        <td className="px-4 py-3 text-sm text-gray-600 whitespace-nowrap">
                          {formatWaktu(waktuKolomValue)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {isEditing ? (
                            <div className="flex gap-1">
                              <button
                                onClick={() => handleSave(p)}
                                disabled={saving}
                                className="px-3 py-1 bg-green-600 hover:bg-green-700 disabled:bg-gray-300 text-white text-xs font-bold rounded"
                              >
                                💾 Simpan
                              </button>
                              <button
                                onClick={() => setEditingId(null)}
                                disabled={saving}
                                className="px-3 py-1 bg-gray-500 hover:bg-gray-600 text-white text-xs font-bold rounded"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => {
                                setEditingId(p.id_peserta)
                                setEditForm({
                                  status: p.status,
                                  id_ruang: p.id_ruang || '',
                                  id_sesi: p.id_sesi || ''
                                })
                              }}
                              className="px-3 py-1 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded"
                              title="Edit manual"
                            >
                              ✏️ Edit
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Info Footer */}
        <div className="text-center text-xs text-gray-400 py-4">
          💡 Tip: Filter bekerja real-time. Tombol "🔍 Cari Data" untuk reload dari database.
        </div>
      </main>
    </div>
  )
}