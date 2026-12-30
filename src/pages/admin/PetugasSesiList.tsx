import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'

interface Sesi {
  id_sesi: string
  sesi: string
  hari: string
  tanggal: string
  status: string
}

interface Ruang {
  id_ruang: string
  nomor_ruang: number
  nama_ruang: string
  is_priority_room: boolean
}

interface PetugasSesi {
  id: string
  id_sesi: string
  id_ruang: string
  nama_romo: string
  nama_petugas: string
}

export function PetugasSesiList() {
  const { profile } = useAuth()
  const [searchParams] = useSearchParams()
  
  const [sesiList, setSesiList] = useState<Sesi[]>([])
  const [selectedSesiId, setSelectedSesiId] = useState('')
  const [ruangList, setRuangList] = useState<Ruang[]>([])
  const [, setAssignments] = useState<PetugasSesi[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  // State untuk form edit per baris
  const [editForms, setEditForms] = useState<Record<string, { nama_romo: string; nama_petugas: string }>>({})

  useEffect(() => {
    fetchSesiList()
    fetchRuangList()
  }, [])

  useEffect(() => {
    if (selectedSesiId) {
      fetchAssignments(selectedSesiId)
    }
  }, [selectedSesiId])

  async function fetchSesiList() {
    const { data } = await supabase
      .from('rekonsiliasi_sesi')
      .select('id_sesi, sesi, hari, tanggal, status')
      .eq('tenant_id', profile?.tenant_id)
      .in('status', ['DRAFT', 'OPEN'])
      .order('tanggal', { ascending: true })
    
    if (data) {
      setSesiList(data)
      const sesiFromUrl = searchParams.get('sesi')
      if (sesiFromUrl) {
        setSelectedSesiId(sesiFromUrl)
      } else if (data.length > 0) {
        setSelectedSesiId(data[0].id_sesi)
      }
    }
  }

  async function fetchRuangList() {
    const { data } = await supabase
      .from('rekonsiliasi_ruang')
      .select('id_ruang, nomor_ruang, nama_ruang, is_priority_room')
      .eq('tenant_id', profile?.tenant_id)
      .order('nomor_ruang', { ascending: true })
    
    if (data) setRuangList(data)
  }

  async function fetchAssignments(id_sesi: string) {
    setLoading(true)
    const { data } = await supabase
      .from('rekonsiliasi_petugas_sesi')
      .select('id, id_sesi, id_ruang, nama_romo, nama_petugas')
      .eq('id_sesi', id_sesi)
    
    if (data) {
      setAssignments(data)
      // Inisialisasi form edit dari data yang sudah ada
      const forms: Record<string, { nama_romo: string; nama_petugas: string }> = {}
      data.forEach((a: PetugasSesi) => {
        forms[a.id_ruang] = {
          nama_romo: a.nama_romo || '',
          nama_petugas: a.nama_petugas || ''
        }
      })
      setEditForms(forms)
    }
    setLoading(false)
  }

  function handleFormChange(id_ruang: string, field: 'nama_romo' | 'nama_petugas', value: string) {
    setEditForms(prev => ({
      ...prev,
      [id_ruang]: {
        ...(prev[id_ruang] || { nama_romo: '', nama_petugas: '' }),
        [field]: value
      }
    }))
  }

  async function handleSaveAll() {
    if (!selectedSesiId) {
      alert('Pilih sesi terlebih dahulu!')
      return
    }

    setSaving(true)
    try {
      // Kumpulkan semua data yang akan di-save
      const rowsToUpsert = ruangList.map(ruang => ({
        id_sesi: selectedSesiId,
        id_ruang: ruang.id_ruang,
        nama_romo: editForms[ruang.id_ruang]?.nama_romo || '-',
        nama_petugas: editForms[ruang.id_ruang]?.nama_petugas || '-',
        tenant_id: profile?.tenant_id
      }))

      // Gunakan UPSERT (INSERT ... ON CONFLICT DO UPDATE)
      const { error } = await supabase
        .from('rekonsiliasi_petugas_sesi')
        .upsert(rowsToUpsert, {
          onConflict: 'id_sesi,id_ruang'
        })

      if (error) throw error

      alert('✅ Data Romo & Petugas berhasil disimpan untuk sesi ini!')
      fetchAssignments(selectedSesiId)
    } catch (err: any) {
      alert('Gagal menyimpan: ' + err.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleSaveSingle(id_ruang: string) {
    if (!selectedSesiId) return

    const formData = editForms[id_ruang]
    if (!formData) return

    try {
      const { error } = await supabase
        .from('rekonsiliasi_petugas_sesi')
        .upsert([{
          id_sesi: selectedSesiId,
          id_ruang: id_ruang,
          nama_romo: formData.nama_romo || '-',
          nama_petugas: formData.nama_petugas || '-',
          tenant_id: profile?.tenant_id
        }], {
          onConflict: 'id_sesi,id_ruang'
        })

      if (error) throw error

      alert('✅ Data berhasil disimpan!')
      fetchAssignments(selectedSesiId)
    } catch (err: any) {
      alert('Gagal menyimpan: ' + err.message)
    }
  }

  function getSesiInfo() {
    return sesiList.find(s => s.id_sesi === selectedSesiId)
  }

  const sesiInfo = getSesiInfo()

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-bold text-gray-900">Atur Romo & Petugas per Sesi</h2>
      </div>

      <div className="bg-blue-50 border-l-4 border-blue-500 p-4 text-sm text-blue-700">
        <strong>💡 Cara Kerja:</strong> Pilih sesi, lalu isi nama Romo dan Petugas untuk setiap ruang. 
        Data akan disimpan ke tabel <code>rekonsiliasi_petugas_sesi</code>. 
        Anda bisa simpan per baris atau simpan semua sekaligus.
      </div>

      {/* Pilih Sesi */}
      <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-200">
        <label className="block text-sm font-medium text-gray-700 mb-2">Pilih Sesi:</label>
        <select
          className="w-full md:w-1/2 border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
          value={selectedSesiId}
          onChange={(e) => setSelectedSesiId(e.target.value)}
        >
          <option value="">-- Pilih Sesi --</option>
          {sesiList.map((s) => (
            <option key={s.id_sesi} value={s.id_sesi}>
              {s.hari}, {new Date(s.tanggal).toLocaleDateString('id-ID')} - {s.sesi} 
              ({s.status === 'OPEN' ? '🟢 OPEN' : '🟡 DRAFT'})
            </option>
          ))}
        </select>
      </div>

      {selectedSesiId && sesiInfo && (
        <>
          {/* Info Sesi Terpilih */}
          <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4">
            <h3 className="text-lg font-bold text-indigo-900">
              📅 {sesiInfo.hari}, {new Date(sesiInfo.tanggal).toLocaleDateString('id-ID')} — {sesiInfo.sesi}
            </h3>
            <p className="text-sm text-indigo-700 mt-1">
              Status: <span className={`font-semibold ${sesiInfo.status === 'OPEN' ? 'text-green-700' : 'text-yellow-700'}`}>
                {sesiInfo.status}
              </span>
            </p>
          </div>

          {/* Form Penugasan */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex justify-between items-center">
              <h3 className="text-lg font-semibold text-gray-900">Penugasan Romo & Petugas per Ruang</h3>
              <button
                onClick={handleSaveAll}
                disabled={saving}
                className="bg-green-600 hover:bg-green-700 disabled:bg-gray-400 text-white px-4 py-2 rounded-lg font-medium transition flex items-center gap-2"
              >
                {saving ? (
                  <>
                    <span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"></span>
                    Menyimpan...
                  </>
                ) : '💾 Simpan Semua'}
              </button>
            </div>

            {loading ? (
              <div className="p-8 text-center text-gray-500">Memuat data...</div>
            ) : ruangList.length === 0 ? (
              <div className="p-8 text-center text-gray-500">
                Belum ada ruang untuk paroki ini. Silakan tambahkan ruang terlebih dahulu di menu "Kelola Ruang".
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-[800px] divide-y divide-gray-200">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">No</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Nama Ruang</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Tipe</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Nama Romo</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Nama Petugas</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-200">
                    {ruangList.map((ruang) => {
                      const form = editForms[ruang.id_ruang] || { nama_romo: '', nama_petugas: '' }
                      const isPriority = ruang.is_priority_room
                      
                      return (
                        <tr key={ruang.id_ruang} className="hover:bg-gray-50">
                          <td className="px-6 py-4 font-bold text-gray-900">{ruang.nomor_ruang}</td>
                          <td className="px-6 py-4">
                            <div className="font-medium text-gray-900">{ruang.nama_ruang}</div>
                          </td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-1 text-xs font-semibold rounded-full ${
                              isPriority ? 'bg-purple-100 text-purple-800' : 'bg-gray-100 text-gray-700'
                            }`}>
                              {isPriority ? '⭐ Prioritas' : 'Umum'}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <input
                              type="text"
                              className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                              placeholder="Contoh: Pastor Daniel"
                              value={form.nama_romo}
                              onChange={(e) => handleFormChange(ruang.id_ruang, 'nama_romo', e.target.value)}
                            />
                          </td>
                          <td className="px-6 py-4">
                            <input
                              type="text"
                              className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                              placeholder="Contoh: Budi"
                              value={form.nama_petugas}
                              onChange={(e) => handleFormChange(ruang.id_ruang, 'nama_petugas', e.target.value)}
                            />
                          </td>
                          <td className="px-6 py-4">
                            <button
                              onClick={() => handleSaveSingle(ruang.id_ruang)}
                              className="text-indigo-600 hover:text-indigo-900 font-medium text-sm bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded transition"
                            >
                              💾 Simpan
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Info Tambahan */}
          <div className="bg-yellow-50 border-l-4 border-yellow-400 p-4 text-sm text-yellow-800">
            <strong>⚠️ Penting:</strong> Data yang diisi di sini akan digunakan untuk:
            <ul className="list-disc ml-5 mt-1">
              <li>Laporan kinerja per Romo</li>
              <li>Display TV (menampilkan nama Romo yang melayani)</li>
              <li>Struk tanda terima (jika ada)</li>
            </ul>
          </div>
        </>
      )}
    </div>
  )
}