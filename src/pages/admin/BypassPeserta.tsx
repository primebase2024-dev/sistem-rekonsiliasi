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
  nama_paroki?: string
}

const STATUS_OPTIONS = ['WAITING', 'ALLOCATED', 'CALLED', 'SERVING', 'COMPLETED', 'DEFERRED', 'CANCELLED']

export function BypassPeserta() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()

  const [pesertaList, setPesertaList] = useState<Peserta[]>([])
  const [ruangList, setRuangList] = useState<Ruang[]>([])
  const [sesiList, setSesiList] = useState<Sesi[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  // Filter
  const [filterStatus, setFilterStatus] = useState<string>('')
  const [filterNomor, setFilterNomor] = useState<string>('')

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

    // Load semua peserta (tanpa filter status)
    let pQ = supabase
      .from('rekonsiliasi_peserta')
      .select('id_peserta, nomor_antrian, prefix, nama, is_priority, status, id_ruang, id_sesi')
      .order('id_sesi', { ascending: false })
      .order('nomor_antrian', { ascending: true })

    if (tenantId) pQ = pQ.eq('tenant_id', tenantId)
    const { data: pData } = await pQ

    // Load ruang untuk dropdown
    let rQ = supabase.from('rekonsiliasi_ruang').select('id_ruang, nomor_ruang, nama_ruang').order('nomor_ruang')
    if (tenantId) rQ = rQ.eq('tenant_id', tenantId)
    const { data: rData } = await rQ

    // Load sesi untuk dropdown
    let sQ = supabase.from('rekonsiliasi_sesi').select('id_sesi, sesi').order('created_at', { ascending: false })
    if (tenantId) sQ = sQ.eq('tenant_id', tenantId)
    const { data: sData } = await sQ

    // Gabungkan nama ruang & sesi ke peserta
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

  async function handleSave(peserta: Peserta) {
    if (!confirm(`⚠️ BYPASS MANUAL ⚠️\n\nUbah peserta ${peserta.prefix || 'A'}-${String(peserta.nomor_antrian).padStart(3, '0')}?\n\nStatus: ${peserta.status} → ${editForm.status}\nRuang: ${peserta.ruang_nama} → ${editForm.id_ruang ? ruangList.find(r => r.id_ruang === editForm.id_ruang)?.nama_ruang : '(kosong)'}\nSesi: ${peserta.sesi_nama} → ${editForm.id_sesi ? sesiList.find(s => s.id_sesi === editForm.id_sesi)?.sesi : '(tidak berubah)'}`)) return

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

  async function handleLogout() {
    await signOut()
    navigate('/')
  }

  // Filter peserta
  const filteredList = pesertaList.filter(p => {
    if (filterStatus && p.status !== filterStatus) return false
    if (filterNomor) {
      const nomorStr = `${p.prefix || 'A'}-${String(p.nomor_antrian).padStart(3, '0')}`
      if (!nomorStr.toLowerCase().includes(filterNomor.toLowerCase())) return false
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
                Pastikan Anda sudah memverifikasi data sebelum menyimpan.
              </p>
            </div>
          </div>
        </div>

        {/* Filter */}
        <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-200 flex flex-wrap gap-3 items-end">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-xs font-medium text-gray-700 mb-1">Cari Nomor Antrian</label>
            <input
              type="text"
              placeholder="Contoh: P-001 atau A-015"
              value={filterNomor}
              onChange={(e) => setFilterNomor(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-red-500 outline-none"
            />
          </div>
          <div className="flex-1 min-w-[200px]">
            <label className="block text-xs font-medium text-gray-700 mb-1">Filter Status</label>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-red-500 outline-none"
            >
              <option value="">Semua Status</option>
              {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <button
            onClick={() => { setFilterStatus(''); setFilterNomor('') }}
            className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-700 rounded-lg text-sm font-medium"
          >
            Reset Filter
          </button>
          <div className="text-xs text-gray-500 self-center">
            Total: <span className="font-bold text-gray-900">{filteredList.length}</span> peserta
          </div>
        </div>

        {/* Tabel Peserta */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase">No. Antrian</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase">Nama</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase">Ruang</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase">Sesi</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase">Aksi</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {filteredList.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-500">Tidak ada peserta.</td></tr>
                ) : (
                  filteredList.map((p) => {
                    const isEditing = editingId === p.id_peserta
                    const nomorDisplay = `${p.prefix || 'A'}-${String(p.nomor_antrian).padStart(3, '0')}`
                    
                    return (
                      <tr key={p.id_peserta} className={isEditing ? 'bg-yellow-50' : 'hover:bg-gray-50'}>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="text-lg font-extrabold text-gray-900">{nomorDisplay}</span>
                            {p.is_priority && <span className="text-xs bg-yellow-100 text-yellow-800 px-2 py-0.5 rounded-full font-bold">⭐ P</span>}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-sm text-gray-700">{p.nama || '-'}</td>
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
                              className="border border-gray-300 rounded px-2 py-1 text-sm w-full"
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
                              className="border border-gray-300 rounded px-2 py-1 text-sm w-full"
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
      </main>
    </div>
  )
}