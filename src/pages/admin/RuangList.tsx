import { useState, useEffect, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'

interface Ruang {
  id_ruang: string
  nomor_ruang: number
  nama_ruang: string
  romo_nama: string
  petugas_nama: string
  status: string
  is_priority_room?: boolean
}

export function RuangList() {
  const { profile } = useAuth()
  const [ruangList, setRuangList] = useState<Ruang[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  
  // State baru untuk melacak ID ruang yang sedang diedit
  const [editingId, setEditingId] = useState<string | null>(null)

  const [formData, setFormData] = useState({
    nomor_ruang: 1,
    nama_ruang: '',
    romo_nama: '',
    petugas_nama: '',
    is_priority_room: false
  })

  useEffect(() => {
    fetchRuang()
  }, [])

  async function fetchRuang() {
    setLoading(true)
    const { data, error } = await supabase
      .from('rekonsiliasi_ruang')
      .select('*')
      .eq('tenant_id', profile?.tenant_id)
      .order('nomor_ruang', { ascending: true })

    if (error) console.error('Error fetching ruang:', error)
    else setRuangList(data || [])
    setLoading(false)
  }

  // Fungsi untuk mengisi form saat tombol Edit diklik
  function handleEditClick(ruang: Ruang) {
    setEditingId(ruang.id_ruang)
    setFormData({
      nomor_ruang: ruang.nomor_ruang,
      nama_ruang: ruang.nama_ruang,
      romo_nama: ruang.romo_nama || '',
      petugas_nama: ruang.petugas_nama || '',
      is_priority_room: ruang.is_priority_room || false
    })
    setShowForm(true) // Pastikan form terbuka
    
    // Scroll ke atas agar user melihat form
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function handleCancelEdit() {
    setEditingId(null)
    setShowForm(false)
    setFormData({
      nomor_ruang: 1,
      nama_ruang: '',
      romo_nama: '',
      petugas_nama: '',
      is_priority_room: false
    })
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    
    let error;

    if (editingId) {
      // MODE UPDATE: Jika sedang mengedit ruang yang sudah ada
      const res = await supabase
        .from('rekonsiliasi_ruang')
        .update({
          nomor_ruang: formData.nomor_ruang,
          nama_ruang: formData.nama_ruang,
          romo_nama: formData.romo_nama,
          petugas_nama: formData.petugas_nama,
          is_priority_room: formData.is_priority_room
        })
        .eq('id_ruang', editingId)
      error = res.error
    } else {
      // MODE INSERT: Jika membuat ruang baru
      const res = await supabase.from('rekonsiliasi_ruang').insert([
        {
          nomor_ruang: formData.nomor_ruang,
          nama_ruang: formData.nama_ruang,
          romo_nama: formData.romo_nama,
          petugas_nama: formData.petugas_nama,
          tenant_id: profile?.tenant_id,
          status: 'OFFLINE',
          is_priority_room: formData.is_priority_room
        }
      ])
      error = res.error
    }

    if (error) {
      alert('Gagal: ' + error.message)
    } else {
      alert(editingId ? '✅ Ruang berhasil diupdate!' : '✅ Ruang berhasil ditambahkan!')
      handleCancelEdit() // Reset form dan state edit
      fetchRuang()
    }
  }

  async function handleStatusChange(id_ruang: string, newStatus: string) {
    try {
      const { error } = await supabase.rpc('rpc_update_ruang_status', {
        p_id_ruang: id_ruang,
        p_new_status: newStatus
      })
      if (error) throw error
      fetchRuang()
    } catch (err: any) {
      alert('Gagal mengubah status: ' + err.message)
    }
  }

  async function handleTypeChange(id_ruang: string, isPriority: boolean) {
    try {
      const { error } = await supabase
        .from('rekonsiliasi_ruang')
        .update({ is_priority_room: isPriority })
        .eq('id_ruang', id_ruang)
      if (error) throw error
      setRuangList(prev => prev.map(r => r.id_ruang === id_ruang ? { ...r, is_priority_room: isPriority } : r))
    } catch (err: any) {
      alert('Gagal mengubah tipe ruang: ' + err.message)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-bold text-gray-900">Kelola Ruang (Basis Paroki)</h2>
        <div className="flex gap-2">
          <button onClick={fetchRuang} className="bg-gray-500 hover:bg-gray-600 text-white px-4 py-2 rounded-lg font-medium transition">🔄 Refresh</button>
          <button onClick={() => { handleCancelEdit(); setShowForm(!showForm) }} className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg font-medium transition">
            {showForm ? 'Tutup Form' : '+ Tambah Ruang'}
          </button>
        </div>
      </div>

      <div className="bg-blue-50 border-l-4 border-blue-500 p-4 text-sm text-blue-700">
        <strong>Info:</strong> Ruang bersifat permanen untuk Paroki ini. Anda bisa mengedit Nama Romo/Petugas kapan saja melalui tombol "Edit" di tabel bawah.
      </div>

      {/* FORM TAMBAH / EDIT RUANG */}
      {showForm && (
        <form onSubmit={handleSubmit} className="bg-white p-6 rounded-xl shadow-sm border border-gray-200 space-y-4">
          <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
            {editingId ? '✏️ Edit Data Ruang' : '➕ Form Ruang Baru'}
            {editingId && <span className="text-sm font-normal text-gray-500">(ID: {editingId.slice(0, 8)}...)</span>}
          </h3>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Nomor Ruang</label>
              <input 
                required type="number" min="1" 
                className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-gray-50" 
                value={formData.nomor_ruang} 
                onChange={e => setFormData({...formData, nomor_ruang: parseInt(e.target.value)})} 
                disabled={!!editingId} // Nomor ruang biasanya tidak diubah saat edit
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Nama Ruang</label>
              <input 
                required type="text" 
                className="w-full border border-gray-300 rounded-lg px-3 py-2" 
                placeholder="Contoh: Ruang St. Yosef" 
                value={formData.nama_ruang} 
                onChange={e => setFormData({...formData, nama_ruang: e.target.value})} 
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Nama Romo (Penting untuk Laporan)</label>
              <input 
                required type="text" 
                className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500" 
                placeholder="Contoh: Romo Antonius" 
                value={formData.romo_nama} 
                onChange={e => setFormData({...formData, romo_nama: e.target.value})} 
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Nama Petugas</label>
              <input 
                required type="text" 
                className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500" 
                placeholder="Contoh: Budi" 
                value={formData.petugas_nama} 
                onChange={e => setFormData({...formData, petugas_nama: e.target.value})} 
              />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2 bg-emerald-50 p-3 rounded-lg border border-emerald-100">
            <input type="checkbox" id="is_priority_room" checked={formData.is_priority_room} onChange={(e) => setFormData({...formData, is_priority_room: e.target.checked})} className="w-5 h-5 text-emerald-600 rounded" />
            <label htmlFor="is_priority_room" className="text-sm font-medium text-gray-800 cursor-pointer">Jadikan Ruang Khusus Prioritas (Lansia/Disabilitas)</label>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
            {editingId && (
              <button type="button" onClick={handleCancelEdit} className="bg-gray-500 hover:bg-gray-600 text-white px-6 py-2 rounded-lg font-medium transition">
                Batal Edit
              </button>
            )}
            <button type="submit" className="bg-green-600 hover:bg-green-700 text-white px-6 py-2 rounded-lg font-medium transition">
              {editingId ? '💾 Simpan Perubahan' : 'Simpan Ruang'}
            </button>
          </div>
        </form>
      )}

      {/* TABEL DAFTAR RUANG */}
      <div className="w-full overflow-x-auto pb-4">
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">No</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Nama Ruang</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Romo</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Petugas</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Tipe</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Aksi</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {loading ? <tr><td colSpan={7} className="text-center py-8">Memuat...</td></tr> : 
              ruangList.length === 0 ? <tr><td colSpan={7} className="text-center py-8 text-gray-500">Belum ada ruang.</td></tr> :
              ruangList.map((ruang) => (
                <tr key={ruang.id_ruang} className={`hover:bg-gray-50 ${editingId === ruang.id_ruang ? 'bg-yellow-50' : ''}`}>
                  <td className="px-6 py-4 font-bold">{ruang.nomor_ruang}</td>
                  <td className="px-6 py-4">{ruang.nama_ruang}</td>
                  <td className="px-6 py-4 text-gray-700 font-medium">{ruang.romo_nama || '-'}</td>
                  <td className="px-6 py-4 text-gray-500">{ruang.petugas_nama || '-'}</td>
                  <td className="px-6 py-4">
                    <select value={ruang.is_priority_room ? 'priority' : 'normal'} onChange={(e) => handleTypeChange(ruang.id_ruang, e.target.value === 'priority')} className={`text-xs font-semibold rounded-full px-3 py-1 border-0 cursor-pointer ${ruang.is_priority_room ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}>
                      <option value="normal">Umum</option>
                      <option value="priority">⭐ Prioritas</option>
                    </select>
                  </td>
                  <td className="px-6 py-4">
                    <select value={ruang.status} onChange={(e) => handleStatusChange(ruang.id_ruang, e.target.value)} className={`text-xs font-semibold rounded-full px-3 py-1.5 border-0 cursor-pointer ${ruang.status === 'READY' ? 'bg-green-100 text-green-800' : ruang.status === 'SERVING' ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-800'}`}>
                      <option value="OFFLINE">OFFLINE</option>
                      <option value="READY">READY</option>
                      <option value="PAUSE">PAUSE</option>
                    </select>
                  </td>
                  <td className="px-6 py-4">
                    <button 
                      onClick={() => handleEditClick(ruang)}
                      className="text-indigo-600 hover:text-indigo-900 font-medium text-sm bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded transition"
                    >
                      ✏️ Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}