import { useState, useEffect, type FormEvent } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { WaitingPoolPanel } from './WaitingPoolPanel'  // ← import panel pool

interface Pekan {
  id_pekan: string
  kode_pekan: string
  nama_pekan: string
}

interface Sesi {
  id_sesi: string
  id_pekan: string
  hari: string
  tanggal: string
  sesi: string
  jam_mulai: string
  jam_selesai: string
  kapasitas_tunggu: number
  status: 'DRAFT' | 'OPEN' | 'CLOSED'
}

const emptyForm = {
  id_pekan: '',
  hari: '',
  tanggal: '',
  sesi: '',
  jam_mulai: '',
  jam_selesai: '',
  kapasitas_tunggu: 5
}

export function SesiList() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [pekanList, setPekanList] = useState<Pekan[]>([])
  const [sesiList, setSesiList] = useState<Sesi[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [selectedPekanId, setSelectedPekanId] = useState('')

  // State untuk Modal Transfer
  const [showTransferModal, setShowTransferModal] = useState(false)
  const [transferSourceId, setTransferSourceId] = useState<string | null>(null)
  const [transferTargetId, setTransferTargetId] = useState('')
  const [transferLoading, setTransferLoading] = useState(false)

  // State untuk Expandable Row Sisa Antrian
  const [expandedSesiId, setExpandedSesiId] = useState<string | null>(null)
  const [sisaAntrianCount, setSisaAntrianCount] = useState<Record<string, number>>({})

  // ✅ BARU: penanda mode edit
  const [editingSesiId, setEditingSesiId] = useState<string | null>(null)
  const [editingSesiStatus, setEditingSesiStatus] = useState<string | null>(null)  // ✅ BARU
  const [formData, setFormData] = useState(emptyForm)
  const isLocked = editingSesiStatus === 'OPEN'

  useEffect(() => {
    fetchPekan()
    const pekanIdFromUrl = searchParams.get('pekan')
    if (pekanIdFromUrl) setSelectedPekanId(pekanIdFromUrl)
  }, [])

  useEffect(() => {
    if (selectedPekanId) fetchSesi(selectedPekanId)
    else setSesiList([])
  }, [selectedPekanId])

  async function fetchPekan() {
    const { data } = await supabase
      .from('rekonsiliasi_pekan')
      .select('id_pekan, kode_pekan, nama_pekan')
      .order('created_at', { ascending: false })
    if (data) setPekanList(data)
  }

  // ✅ Hitung sisa antrian per sesi
  async function fetchSisaAntrianCount(sesiIds: string[]) {
    if (sesiIds.length === 0) return
    const counts: Record<string, number> = {}
    for (const id of sesiIds) {
      const { count } = await supabase
        .from('rekonsiliasi_peserta')
        .select('*', { count: 'exact', head: true })
        .eq('id_sesi', id)
        .eq('status', 'WAITING')
      counts[id] = count || 0
    }
    setSisaAntrianCount(counts)
  }

  async function fetchSesi(id_pekan: string) {
    setLoading(true)
    const { data, error } = await supabase
      .from('rekonsiliasi_sesi')
      .select('*')
      .eq('id_pekan', id_pekan)
      .order('tanggal', { ascending: true })

    if (error) console.error('Error fetching sesi:', error)
    else {
      setSesiList(data || [])
      if (data && data.length > 0) {
        fetchSisaAntrianCount(data.map(s => s.id_sesi))
      }
    }
    setLoading(false)
  }

  // ✅ BARU: mulai mode CREATE (form kosong)
  function startCreate() {
    if (!selectedPekanId) { alert('Pilih Pekan terlebih dahulu!'); return }
    setEditingSesiId(null)
    setEditingSesiStatus(null)   // ✅ BARU
    setFormData({ ...emptyForm, id_pekan: selectedPekanId })
    setShowForm(true)
  }

  // ✅ BARU: mulai mode EDIT (isi form dari data sesi)
  function startEdit(sesi: Sesi) {
    setEditingSesiId(sesi.id_sesi)
    setEditingSesiStatus(sesi.status)   // ✅ BARU: simpan status untuk cek "OPEN"
    setFormData({
      id_pekan: sesi.id_pekan,
      hari: sesi.hari,
      tanggal: sesi.tanggal?.slice(0, 10) || '',
      sesi: sesi.sesi,
      jam_mulai: sesi.jam_mulai,
      jam_selesai: sesi.jam_selesai,
      kapasitas_tunggu: sesi.kapasitas_tunggu
    })
    setShowForm(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // ✅ BARU: keluar mode edit
  function cancelEdit() {
    setEditingSesiId(null)
    setEditingSesiStatus(null)   // ✅ BARU
    setShowForm(false)
    setFormData(emptyForm)
  }

  // ✅ DUAL-MODE: INSERT kalau create, UPDATE kalau edit
  async function handleSubmit(e: FormEvent) {
    e.preventDefault()

    if (editingSesiId) {
      const payload: any = {
        sesi: formData.sesi,
        jam_mulai: formData.jam_mulai,
        jam_selesai: formData.jam_selesai,
        kapasitas_tunggu: formData.kapasitas_tunggu
      }
      // ✅ Hanya kirim hari/tanggal kalau BUKAN sesi OPEN
      if (editingSesiStatus !== 'OPEN') {
        payload.hari = formData.hari
        payload.tanggal = formData.tanggal
      }

      const { error } = await supabase
        .from('rekonsiliasi_sesi')
        .update(payload)
        .eq('id_sesi', editingSesiId)

      if (error) alert('Gagal update sesi: ' + error.message)
      else {
        alert('Sesi berhasil diperbarui!')
        cancelEdit()
        fetchSesi(selectedPekanId)
      }
    } else {
      // --- INSERT (kode lama) ---
      const { error } = await supabase.from('rekonsiliasi_sesi').insert([{
        ...formData,
        id_pekan: selectedPekanId,
        created_by: user?.id,
        status: 'DRAFT'
      }])

      if (error) alert('Gagal membuat sesi: ' + error.message)
      else {
        alert('Sesi berhasil dibuat!')
        setShowForm(false)
        setFormData({ ...emptyForm, id_pekan: selectedPekanId })
        fetchSesi(selectedPekanId)
      }
    }
  }

// --- LOGIKA KONTROL STATUS SESI ---
async function handleStatusChange(sesiId: string, newStatus: 'DRAFT' | 'OPEN' | 'CLOSED') {
  const actionText = newStatus === 'OPEN' ? 'membuka' : newStatus === 'CLOSED' ? 'menutup' : 'mengembalikan ke draft'
  
  // ==========================================
  // 1. LOGIKA TUTUP SESI (OPEN -> CLOSED)
  // ==========================================
  if (newStatus === 'CLOSED') {
    // Cek peserta SERVING (harus selesai dulu)
    const { count: rawServingCount } = await supabase
      .from('rekonsiliasi_peserta').select('*', { count: 'exact', head: true })
      .eq('id_sesi', sesiId).eq('status', 'SERVING')
    const servingCount = rawServingCount ?? 0

    // ❌ TOLAK jika ada yang masih SERVING
    if (servingCount > 0) {
      alert(`⚠️ Tidak bisa menutup sesi!\n\nMasih ada ${servingCount} peserta yang sedang dilayani (SERVING).\n\nSilakan selesaikan terlebih dahulu di Ruang Dashboard.`)
      return
    }

    // Cek peserta ALLOCATED/CALLED & DEFERRED
    const { count: rawAllocatedCount } = await supabase
      .from('rekonsiliasi_peserta').select('*', { count: 'exact', head: true })
      .eq('id_sesi', sesiId).in('status', ['ALLOCATED', 'CALLED'])
    const { count: rawDeferredCount } = await supabase
      .from('rekonsiliasi_peserta').select('*', { count: 'exact', head: true })
      .eq('id_sesi', sesiId).eq('status', 'DEFERRED')

    const allocatedCount = rawAllocatedCount ?? 0
    const deferredCount = rawDeferredCount ?? 0
    const totalReset = allocatedCount + deferredCount

    let confirmMsg = `Yakin ingin menutup sesi ini?\n\n`
    if (totalReset > 0) {
      confirmMsg += `⚠️ Peserta berikut akan dikembalikan ke WAITING:\n`
      if (allocatedCount > 0) confirmMsg += `- ${allocatedCount} peserta menunggu di depan (ALLOCATED/CALLED)\n`
      if (deferredCount > 0) confirmMsg += `- ${deferredCount} peserta ditunda (DEFERRED)\n\n`
    }
    confirmMsg += `Sesi akan ditandai sebagai CLOSED.`
    
    if (!confirm(confirmMsg)) return

    // Auto Reset Peserta
    if (allocatedCount > 0) {
      await supabase.from('rekonsiliasi_peserta').update({ status: 'WAITING', id_ruang: null }).eq('id_sesi', sesiId).in('status', ['ALLOCATED', 'CALLED'])
    }
    if (deferredCount > 0) {
      await supabase.from('rekonsiliasi_peserta').update({ status: 'WAITING', id_ruang: null }).eq('id_sesi', sesiId).eq('status', 'DEFERRED')
    }

    // Offline-kan Ruang
    await supabase.from('rekonsiliasi_ruang').update({ status: 'OFFLINE' }).eq('id_sesi', sesiId).in('status', ['READY', 'SERVING', 'PAUSE'])

    // Update Sesi
    const { error } = await supabase.from('rekonsiliasi_sesi').update({ 
      status: 'CLOSED', closed_at: new Date().toISOString(), closed_by: user?.id 
    }).eq('id_sesi', sesiId)

    if (error) { alert('Gagal menutup sesi: ' + error.message); return }

    let successMsg = `✅ Sesi berhasil ditutup!`
    if (totalReset > 0) successMsg += `\n\n${totalReset} peserta telah dikembalikan ke WAITING.`
    alert(successMsg)
    fetchSesi(selectedPekanId)
    return
  }

  // ==========================================
  // 2. LOGIKA KEMBALI KE DRAFT (OPEN -> DRAFT)
  // ==========================================
  if (newStatus === 'DRAFT') {
    // Cek Ruang Aktif & Peserta Aktif
    const { count: rawActiveRooms } = await supabase
      .from('rekonsiliasi_ruang').select('*', { count: 'exact', head: true })
      .eq('id_sesi', sesiId).in('status', ['READY', 'SERVING', 'PAUSE'])
    
    const { count: rawActiveParticipants } = await supabase
      .from('rekonsiliasi_peserta').select('*', { count: 'exact', head: true })
      .eq('id_sesi', sesiId).in('status', ['ALLOCATED', 'CALLED', 'SERVING', 'DEFERRED'])

    const activeRooms = rawActiveRooms ?? 0
    const activeParticipants = rawActiveParticipants ?? 0
    const totalActive = activeRooms + activeParticipants

    // Jika ada data aktif, wajib konfirmasi keras
    if (totalActive > 0) {
      const confirmRevert = confirm(
        `⚠️ PERINGATAN: Sesi ini masih memiliki data aktif!\n\n` +
        `- ${activeRooms} Ruang sedang aktif (READY/SERVING/PAUSE)\n` +
        `- ${activeParticipants} Peserta sedang diproses (ALLOCATED/CALLED/SERVING/DEFERRED)\n\n` +
        `Mengembalikan ke DRAFT akan:\n` +
        `1. Mengubah semua ruang menjadi OFFLINE\n` +
        `2. Mengembalikan semua peserta ke WAITING\n\n` +
        `Lanjutkan?`
      )
      if (!confirmRevert) return

      // Auto Cleanup: Offline-kan Ruang
      if (activeRooms > 0) {
        await supabase.from('rekonsiliasi_ruang').update({ status: 'OFFLINE' }).eq('id_sesi', sesiId).in('status', ['READY', 'SERVING', 'PAUSE'])
      }
      // Auto Cleanup: Reset Peserta
      if (activeParticipants > 0) {
        await supabase.from('rekonsiliasi_peserta').update({ status: 'WAITING', id_ruang: null }).eq('id_sesi', sesiId).in('status', ['ALLOCATED', 'CALLED', 'SERVING', 'DEFERRED'])
      }
    } else {
      // Jika tidak ada data aktif, konfirmasi biasa
      if (!confirm(`Yakin ingin mengembalikan sesi ini ke DRAFT?`)) return
    }

    // Update Sesi ke DRAFT
    const { error } = await supabase.from('rekonsiliasi_sesi').update({ status: 'DRAFT' }).eq('id_sesi', sesiId)
    if (error) { alert('Gagal mengubah ke DRAFT: ' + error.message); return }

    alert(`✅ Sesi berhasil dikembalikan ke DRAFT!`)
    fetchSesi(selectedPekanId)
    return
  }

  // ==========================================
  // 3. LOGIKA BUKA SESI (DRAFT/CLOSED -> OPEN)
  // ==========================================
  if (!confirm(`Yakin ingin ${actionText} sesi ini?`)) return

  try {
    const updateData: any = { status: newStatus }
    if (newStatus === 'OPEN') {
      updateData.opened_at = new Date().toISOString()
      updateData.opened_by = user?.id
    }

    const { error } = await supabase.from('rekonsiliasi_sesi').update(updateData).eq('id_sesi', sesiId)
    if (error) throw error

    alert(`Sesi berhasil ${actionText}!`)
    fetchSesi(selectedPekanId)
  } catch (err: any) {
    alert('Error: ' + (err.message || err))
  }
}

  // --- LOGIKA TRANSFER ---
  function openTransferModal(sesiId: string) {
    setTransferSourceId(sesiId)
    setTransferTargetId('')
    setShowTransferModal(true)
  }

  async function executeTransfer() {
    if (!transferSourceId || !transferTargetId) {
      alert('Pilih sesi tujuan terlebih dahulu!')
      return
    }
    if (transferSourceId === transferTargetId) {
      alert('Sesi sumber dan tujuan tidak boleh sama!')
      return
    }

    setTransferLoading(true)
    try {
      const { data, error } = await supabase.rpc('rpc_transfer_peserta', {
        p_id_sesi_sumber: transferSourceId,
        p_id_sesi_tujuan: transferTargetId
      })
      if (error) throw error
      if (data.success) {
        alert(`Berhasil memindahkan ${data.count} peserta ke sesi tujuan!`)
        setShowTransferModal(false)
        fetchSesi(selectedPekanId)
      } else {
        alert(data.message)
      }
    } catch (err: any) {
      alert('Gagal transfer: ' + (err.message || err))
    } finally {
      setTransferLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <p className="text-gray-600">Kelola sesi rekonsiliasi untuk setiap pekan.</p>
        <button
          onClick={startCreate}
          className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg font-medium transition"
        >
          {editingSesiId ? 'Batal Edit'  : (showForm ? 'Batal' : '+ Buat Sesi Baru')}
        </button>
      </div>

      {/* Filter Pekan */}
      <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-200">
        <label className="block text-sm font-medium text-gray-700 mb-2">Filter berdasarkan Pekan:</label>
        <select
          className="w-full md:w-1/2 border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
          value={selectedPekanId}
          onChange={(e) => setSelectedPekanId(e.target.value)}
        >
          <option value="">-- Pilih Pekan --</option>
          {pekanList.map((p) => (
            <option key={p.id_pekan} value={p.id_pekan}>{p.kode_pekan} - {p.nama_pekan}</option>
          ))}
        </select>
      </div>
      
      {/* Form Buat / Edit Sesi */}
      {showForm && selectedPekanId && (
        <form
          onSubmit={handleSubmit}
          className={`bg-white p-6 rounded-xl shadow-sm border space-y-4 ${
            editingSesiId ? 'border-indigo-400 ring-2 ring-indigo-100' : 'border-gray-200'
          }`}
        >
          <div className="flex justify-between items-center">
            <h3 className="text-lg font-semibold text-gray-900">
              {editingSesiId ? '✏️ Edit Sesi' : 'Form Sesi Baru'}
            </h3>
            {editingSesiId && (
              <span className="text-xs text-indigo-600 font-medium bg-indigo-50 px-2 py-1 rounded">
                Mode Edit — status diubah via tombol Buka/Tutup
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Hari {isLocked && <span className="text-xs text-red-500 font-normal">🔒 terkunci (sesi OPEN)</span>}
              </label>
              <input
                required
                type="text"
                disabled={isLocked}   // ✅ KUNCI saat OPEN
                className={`w-full border rounded-lg px-3 py-2 ${
                  isLocked
                    ? 'bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed'
                    : 'border-gray-300 focus:ring-2 focus:ring-indigo-500 outline-none'
                }`}
                placeholder="Contoh: Sabtu"
                value={formData.hari}
                onChange={e => setFormData({ ...formData, hari: e.target.value })}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Tanggal {isLocked && <span className="text-xs text-red-500 font-normal">🔒 terkunci (sesi OPEN)</span>}
              </label>
              <input
                required
                type="date"
                disabled={isLocked}   // ✅ KUNCI saat OPEN
                className={`w-full border rounded-lg px-3 py-2 ${
                  isLocked
                    ? 'bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed'
                    : 'border-gray-300 focus:ring-2 focus:ring-indigo-500 outline-none'
                }`}
                value={formData.tanggal}
                onChange={e => setFormData({ ...formData, tanggal: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Nama Sesi</label>
              <input required type="text" className="w-full border border-gray-300 rounded-lg px-3 py-2" placeholder="Contoh: Sesi I" value={formData.sesi} onChange={e => setFormData({ ...formData, sesi: e.target.value })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Kapasitas Tunggu</label>
              <input required type="number" min="1" className="w-full border border-gray-300 rounded-lg px-3 py-2" value={formData.kapasitas_tunggu} onChange={e => setFormData({ ...formData, kapasitas_tunggu: parseInt(e.target.value) })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Jam Mulai</label>
              <input required type="time" className="w-full border border-gray-300 rounded-lg px-3 py-2" value={formData.jam_mulai} onChange={e => setFormData({ ...formData, jam_mulai: e.target.value })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Jam Selesai</label>
              <input required type="time" className="w-full border border-gray-300 rounded-lg px-3 py-2" value={formData.jam_selesai} onChange={e => setFormData({ ...formData, jam_selesai: e.target.value })} />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4">
            {editingSesiId && (
              <button
                type="button"
                onClick={cancelEdit}
                className="px-6 py-2 text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg font-medium transition"
              >
                Batal
              </button>
            )}
            <button type="submit" className="bg-green-600 hover:bg-green-700 text-white px-6 py-2 rounded-lg font-medium transition">
              {editingSesiId ? '💾 Simpan Perubahan' : 'Simpan Sesi'}
            </button>
          </div>
        </form>
      )}

      <div className="w-full overflow-x-auto pb-4">
        {/* Tabel Daftar Sesi */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200">
          <table className="min-w-[600px] divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Hari / Tanggal</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Sesi</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Waktu</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Kapasitas</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status & Sisa</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Aksi</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {loading ? (
                <tr><td colSpan={6} className="px-6 py-8 text-center text-gray-500">Memuat data...</td></tr>
              ) : sesiList.length === 0 ? (
                <tr><td colSpan={6} className="px-6 py-8 text-center text-gray-500">Belum ada sesi untuk pekan ini.</td></tr>
              ) : (
                sesiList.map((sesi) => {
                  const isExpanded = expandedSesiId === sesi.id_sesi
                  const isEditing = editingSesiId === sesi.id_sesi
                  const sisaCount = sisaAntrianCount[sesi.id_sesi] || 0

                  return (
                    <>
                      <tr key={sesi.id_sesi} className={`hover:bg-gray-50 ${isEditing ? 'bg-indigo-50' : ''}`}>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="text-sm font-medium text-gray-900">{sesi.hari}</div>
                          <div className="text-sm text-gray-500">{new Date(sesi.tanggal).toLocaleDateString('id-ID')}</div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">{sesi.sesi}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{sesi.jam_mulai} - {sesi.jam_selesai}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 font-semibold">{sesi.kapasitas_tunggu} orang</td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className={`px-2 py-1 inline-flex text-xs leading-5 font-semibold rounded-full ${
                              sesi.status === 'OPEN' ? 'bg-green-100 text-green-800' :
                              sesi.status === 'CLOSED' ? 'bg-gray-100 text-gray-800' : 'bg-yellow-100 text-yellow-800'
                            }`}>{sesi.status}</span>

                            {sesi.status === 'OPEN' && sisaCount > 0 && (
                              <button
                                onClick={() => setExpandedSesiId(isExpanded ? null : sesi.id_sesi)}
                                className={`px-2 py-1 text-xs font-bold rounded-full transition-all ${
                                  isExpanded ? 'bg-indigo-600 text-white' : 'bg-blue-100 text-blue-800 hover:bg-blue-200'
                                }`}
                                title="Klik untuk lihat detail nomor antrian"
                              >
                                {sisaCount} sisa
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm font-medium space-x-2">
                          {/* ✅ BARU: Tombol Edit */}
                          <button
                            onClick={() => startEdit(sesi)}
                            className="text-gray-700 hover:text-gray-900 font-semibold bg-gray-100 hover:bg-gray-200 px-2 py-1 rounded transition"
                            title="Edit data sesi"
                          >
                            ✏️ Edit
                          </button>

                          <button
                            onClick={() => navigate(`/admin/ruang?sesi=${sesi.id_sesi}`)}
                            className="text-indigo-600 hover:text-indigo-900 font-semibold"
                          >
                            Kelola Ruang →
                          </button>
                          <button
                            onClick={() => navigate(`/admin/petugas-sesi?sesi=${sesi.id_sesi}`)}
                            className="text-purple-600 hover:text-purple-900 font-semibold bg-purple-50 hover:bg-purple-100 px-2 py-1 rounded transition"
                            title="Atur Romo & Petugas untuk sesi ini"
                          >
                            👥 Atur Romo
                          </button>
                          {(sesi.status === 'DRAFT' || sesi.status === 'CLOSED') && (
                            <button
                              onClick={() => handleStatusChange(sesi.id_sesi, 'OPEN')}
                              className="text-green-600 hover:text-green-900 font-semibold bg-green-50 px-2 py-1 rounded"
                              title={sesi.status === 'CLOSED' ? 'Buka kembali sesi ini' : 'Aktifkan sesi ini'}
                            >
                              {sesi.status === 'CLOSED' ? '🔄 Buka Kembali' : 'Buka Sesi'}
                            </button>
                          )}

                          {sesi.status === 'OPEN' && (
                            <button
                              onClick={() => handleStatusChange(sesi.id_sesi, 'CLOSED')}
                              className="text-red-600 hover:text-red-900 font-semibold bg-red-50 px-2 py-1 rounded"
                              title="Tutup sesi ini"
                            >
                              Tutup Sesi
                            </button>
                          )}

                          {sesi.status === 'OPEN' && (
                            <button
                              onClick={() => handleStatusChange(sesi.id_sesi, 'DRAFT')}
                              className="text-gray-600 hover:text-gray-900 font-semibold bg-gray-50 px-2 py-1 rounded"
                              title="Kembalikan ke draft"
                            >
                              ↩️ Ke Draft
                            </button>
                          )}

                          {/* TOMBOL TRANSFER: Hanya muncul jika sesi BUKAN OPEN */}
                          {sesi.status !== 'OPEN' ? (
                            <button
                              onClick={() => openTransferModal(sesi.id_sesi)}
                              className="text-orange-600 hover:text-orange-900 font-semibold bg-orange-50 px-2 py-1 rounded"
                              title="Pindahkan sisa antrian ke sesi lain"
                            >
                              Transfer Sisa
                            </button>
                          ) : (
                            <button
                              disabled
                              className="text-gray-400 font-semibold bg-gray-100 px-2 py-1 rounded cursor-not-allowed opacity-50"
                              title="Tutup sesi (CLOSE) terlebih dahulu sebelum transfer"
                            >
                              Transfer Sisa 🔒
                            </button>
                          )}
                        </td>
                      </tr>

                      {/* EXPANDED ROW — POOL ANTRIAN */}
                      {isExpanded && sesi.status === 'OPEN' && (
                        <tr key={`${sesi.id_sesi}-expanded`}>
                          <td colSpan={6} className="px-6 py-4 bg-indigo-50 border-t-2 border-indigo-200">
                            <div className="mb-2 flex items-center gap-2">
                              <h4 className="text-sm font-bold text-indigo-900">
                                📦 Sisa Antrian Sesi: {sesi.sesi} ({sesi.hari}, {new Date(sesi.tanggal).toLocaleDateString('id-ID')})
                              </h4>
                              <button
                                onClick={() => setExpandedSesiId(null)}
                                className="text-xs text-indigo-600 hover:text-indigo-900 font-medium"
                              >
                                ✕ Tutup
                              </button>
                            </div>
                            <WaitingPoolPanel idSesi={sesi.id_sesi} />
                          </td>
                        </tr>
                      )}
                    </>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL TRANSFER SESI */}
      {showTransferModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-xl font-bold text-gray-900">Transfer Sisa Antrian</h3>
            <p className="text-sm text-gray-600">
              Pindahkan semua peserta yang belum dilayani (Waiting, Allocated, Called, Deferred) dari sesi ini ke sesi tujuan.
              Status mereka akan direset menjadi <strong>WAITING</strong>.
            </p>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Pilih Sesi Tujuan:</label>
              <select
                className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                value={transferTargetId}
                onChange={(e) => setTransferTargetId(e.target.value)}
              >
                <option value="">-- Pilih Sesi Tujuan --</option>
                {sesiList
                  .filter(s => s.id_sesi !== transferSourceId)
                  .map((s) => (
                    <option key={s.id_sesi} value={s.id_sesi}>
                      {s.hari}, {new Date(s.tanggal).toLocaleDateString('id-ID')} - {s.sesi} ({s.jam_mulai})
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t">
              <button
                onClick={() => setShowTransferModal(false)}
                className="px-4 py-2 text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg font-medium transition"
              >
                Batal
              </button>
              <button
                onClick={executeTransfer}
                disabled={transferLoading || !transferTargetId}
                className="px-4 py-2 bg-orange-600 hover:bg-orange-700 disabled:bg-gray-300 text-white font-bold rounded-lg transition flex items-center gap-2"
              >
                {transferLoading ? (
                  <><span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"></span> Memproses...</>
                ) : 'Ya, Pindahkan Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}