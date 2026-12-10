import { useState, useEffect, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'

interface Tenant {
  id: string
  nama_paroki: string
  created_at: string
  is_active?: boolean
  deleted_at?: string
}

export function TenantList() {
  const { profile } = useAuth()
  const [tenants, setTenants] = useState<Tenant[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [processing, setProcessing] = useState(false)
  
  // State baru untuk hasil undangan
  const [inviteResult, setInviteResult] = useState<string | null>(null)
  const [copyStatus, setCopyStatus] = useState('')

  const [formData, setFormData] = useState({ 
    nama_paroki: '', 
    admin_email: '', 
    admin_name: '' 
  })

  useEffect(() => {
    fetchTenants()
  }, [])

  async function fetchTenants() {
    setLoading(true)
    const { data, error } = await supabase
      .from('tenants')
      .select('id, nama_paroki, created_at, is_active, deleted_at')
      .order('is_active', { ascending: true }) 
      .order('created_at', { ascending: false })
    
    if (!error && data) setTenants(data)
    setLoading(false)
  }

  async function handleCreateParoki(e: FormEvent) {
    e.preventDefault()
    if (profile?.role !== 'ADMINISTRATOR') {
      alert('⛔ AKSES DITOLAK!\n\nHanya user dengan role ADMINISTRATOR yang berhak mendaftarkan paroki baru.')
      return
    }
    
    if (!profile?.id) {
      alert('Sesi admin tidak valid.')
      return
    }

    setProcessing(true)
    setInviteResult(null)

    try {
      // 1. Buat Paroki (Tenant) Baru
      const { data: tenantData, error: tenantError } = await supabase
        .from('tenants')
        .insert([{ nama_paroki: formData.nama_paroki }])
        .select()
        .single()

      if (tenantError) throw tenantError

      // 2. Simpan Undangan ke Database (Menggantikan Edge Function)
      const { error: inviteError } = await supabase
        .from('user_invites')
        .insert({
          email: formData.admin_email,
          full_name: formData.admin_name,
          role: 'ADMIN',
          tenant_id: tenantData.id,
          invited_by: profile.id,
          status: 'PENDING'
        })

      if (inviteError) throw inviteError

      // 3. Buat Pesan untuk Clipboard
      const registerUrl = `${window.location.origin}/register`
      const message = `Salve *${formData.admin_name}*,\n\nAnda diundang untuk menjadi *ADMIN* paroki baru *"${formData.nama_paroki}"* di Sistem Antrian Rekonsiliasi.\n\nSilakan lakukan pendaftaran menggunakan email ini: \n *${formData.admin_email}*\n\nLink Pendaftaran:\n*${registerUrl}*\n\n Selamat melayani. Berkah Dalem.`

      setInviteResult(message)

      // Auto-copy ke clipboard
      try {
        await navigator.clipboard.writeText(message)
        setCopyStatus('Pesan Tersalin!')
        setTimeout(() => setCopyStatus(''), 3000)
      } catch (err) {
        console.log('Gagal auto-copy')
      }

      // Reset form (biarkan showForm true agar user bisa lihat hasil copy)
      setFormData({ nama_paroki: '', admin_email: '', admin_name: '' })
      fetchTenants()
      
    } catch (err: any) {
      alert('Gagal: ' + err.message)
    } finally {
      setProcessing(false)
    }
  }

  function handleCopyLink(text: string) {
    navigator.clipboard.writeText(text)
    setCopyStatus('Pesan Tersalin!')
    setTimeout(() => setCopyStatus(''), 2000)
  }

  async function handleDeactivateTenant(id: string, nama_paroki: string) {
    if (!confirm(`⚠️ PERINGATAN PENTING!\n\nAnda akan MENONAKTIFKAN Paroki "${nama_paroki}".\n\nDampak:\n• Semua user di paroki ini tidak bisa login\n• Paroki tidak akan muncul di dashboard\n• Data historis TETAP TERSIMPAN untuk audit\n\nLanjutkan?`)) return

    setProcessing(true)
    try {
      const { data, error } = await supabase.rpc('deactivate_tenant', { tenant_id: id })
      
      if (error) throw error
      if (!data.success) throw new Error(data.message)
      
      alert(`✅ ${data.message}`)
      fetchTenants()
    } catch (err: any) {
      alert('Gagal menonaktifkan paroki: ' + err.message)
    } finally {
      setProcessing(false)
    }
  }

  async function handleActivateTenant(id: string, nama_paroki: string) {
    if (!confirm(`Aktifkan kembali Paroki "${nama_paroki}"?\n\nCatatan: User di paroki ini tetap nonaktif sampai diaktifkan manual satu per satu.`)) return

    setProcessing(true)
    try {
      const { data, error } = await supabase.rpc('activate_tenant', { tenant_id: id })
      
      if (error) throw error
      if (!data.success) throw new Error(data.message)
      
      alert(`✅ ${data.message}`)
      fetchTenants()
    } catch (err: any) {
      alert('Gagal mengaktifkan paroki: ' + err.message)
    } finally {
      setProcessing(false)
    }
  }

  if (loading && tenants.length === 0) return <div className="text-center py-10">Memuat data...</div>

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-bold text-gray-900">Kelola Paroki (Multi-Tenant)</h2>
        {profile?.role === 'ADMINISTRATOR' && (
          <button
            onClick={() => { setShowForm(!showForm); setInviteResult(null) }}
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg font-medium transition"
          >
            {showForm ? 'Batal' : '+ Daftarkan Paroki & Admin Baru'}
          </button>
        )}
      </div>

      {/* HASIL UNDANGAN (Muncul setelah sukses) */}
      {inviteResult && (
        <div className="bg-green-50 border border-green-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="text-3xl">✅</div>
            <div>
              <h3 className="text-lg font-bold text-green-900">Paroki Berhasil Dibuat!</h3>
              <p className="text-sm text-green-700 mt-1">Pesan undangan di bawah ini telah otomatis disalin. Silakan tempel (paste) di WhatsApp ke Admin Paroki tersebut.</p>
            </div>
          </div>
          <div className="bg-white border border-green-300 rounded-lg p-4 shadow-sm">
            <p className="text-sm text-gray-800 whitespace-pre-wrap font-sans leading-relaxed">
              {inviteResult}
            </p>
          </div>
          <div className="flex justify-end">
            <button 
              onClick={() => handleCopyLink(inviteResult)}
              className="bg-green-600 hover:bg-green-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition flex items-center gap-2"
            >
              📋 {copyStatus || 'Salin Pesan'}
            </button>
          </div>
        </div>
      )}

      {/* FORM PENDAFTARAN */}
      {showForm && !inviteResult && profile?.role === 'ADMINISTRATOR' && (
        <form onSubmit={handleCreateParoki} className="bg-white p-6 rounded-xl shadow-sm border border-gray-200 space-y-4">
          <h3 className="text-lg font-semibold text-gray-900">Form Pendaftaran Paroki Baru</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 mb-1">Nama Paroki</label>
              <input
                required
                type="text"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                placeholder="Contoh: Paroki Santo Yosef Sunter"
                value={formData.nama_paroki}
                onChange={e => setFormData({...formData, nama_paroki: e.target.value})}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Email Admin Pertama</label>
              <input
                required
                type="email"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                placeholder="agus@gmail.com"
                value={formData.admin_email}
                onChange={e => setFormData({...formData, admin_email: e.target.value})}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Nama Lengkap Admin</label>
              <input
                required
                type="text"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                placeholder="Agus"
                value={formData.admin_name}
                onChange={e => setFormData({...formData, admin_name: e.target.value})}
              />
            </div>
          </div>
          <div className="bg-blue-50 p-3 rounded-lg text-sm text-blue-800">
            ℹ️ Sistem akan otomatis membuat Paroki ini, dan mengunci email {formData.admin_email || '...'} sebagai ADMIN yang hanya bisa mengelola paroki ini.
          </div>
          <div className="flex justify-end pt-2">
            <button type="submit" disabled={processing} className="bg-green-600 hover:bg-green-700 disabled:bg-gray-300 text-white px-6 py-2 rounded-lg font-medium transition">
              {processing ? 'Memproses...' : 'Daftarkan Paroki & Salin Pesan'}
            </button>
          </div>
        </form>
      )}

      {/* TABEL DAFTAR PAROKI */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200 flex justify-between items-center">
          <h3 className="text-lg font-semibold text-gray-900">Daftar Paroki</h3>
          <div className="text-sm text-gray-500">
            Total: {tenants.length} | Aktif: {tenants.filter(t => t.is_active !== false).length} | Nonaktif: {tenants.filter(t => t.is_active === false).length}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-[900px] divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Nama Paroki</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Tanggal Dibuat</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Aksi</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {tenants.length === 0 ? (
                <tr><td colSpan={4} className="px-6 py-8 text-center text-gray-500">Belum ada paroki yang terdaftar.</td></tr>
              ) : (
                tenants.map((t) => (
                  <tr key={t.id} className={t.is_active === false ? 'bg-gray-100 opacity-60' : 'hover:bg-gray-50'}>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-bold text-gray-900">
                      {t.nama_paroki}
                      {t.is_active === false && <span className="ml-2 text-xs text-red-600 font-normal">(Dinonaktifkan)</span>}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                      {new Date(t.created_at).toLocaleDateString('id-ID')}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {t.is_active === false ? (
                        <span className="px-2 py-1 text-xs font-semibold rounded-full bg-red-100 text-red-800">Nonaktif</span>
                      ) : (
                        <span className="px-2 py-1 text-xs font-semibold rounded-full bg-green-100 text-green-800">Aktif</span>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm space-x-2">
                      {t.is_active === false ? (
                        <>
                          <button 
                            onClick={() => handleActivateTenant(t.id, t.nama_paroki)} 
                            disabled={processing}
                            className="text-green-700 hover:text-green-900 font-medium bg-green-50 hover:bg-green-100 px-3 py-1.5 rounded transition disabled:opacity-50"
                          >
                            ✓ Aktifkan Kembali
                          </button>
                        </>
                      ) : (
                        <button 
                          onClick={() => handleDeactivateTenant(t.id, t.nama_paroki)} 
                          disabled={processing}
                          className="text-amber-700 hover:text-amber-900 font-medium bg-amber-50 hover:bg-amber-100 px-3 py-1.5 rounded transition disabled:opacity-50"
                        >
                          ⏸ Nonaktifkan
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}