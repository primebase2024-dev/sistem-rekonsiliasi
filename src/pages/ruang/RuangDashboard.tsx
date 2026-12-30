import { useState, useEffect, useRef } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useNavigate } from 'react-router-dom'

interface Ruang {
  id_ruang: string
  nomor_ruang: number
  nama_ruang: string
  nama_romo: string
  nama_petugas: string
  status: string
  is_priority_room: boolean
  id_sesi: string
  kapasitas_tunggu: number
}

interface Peserta {
  id_peserta: string
  nomor_antrian: number
  prefix?: string
  is_priority?: boolean
  status: string
  waktu_deferred?: string
  deferred_ready?: boolean
}

function playSound(filename: string, volume: number = 0.3) {
  try {
    const audio = new Audio(`/${filename}`)
    audio.volume = volume
    audio.play().catch(err => console.log('Audio play failed:', err))
  } catch (err) { console.log('Audio error:', err) }
}

export function RuangDashboard() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()

  const [ruangList, setRuangList] = useState<Ruang[]>([])
  const [selectedRuangId, setSelectedRuangId] = useState<string>('')
  const [selectedRuang, setSelectedRuang] = useState<Ruang | null>(null)
  const [loading, setLoading] = useState(true)
  const [allocating, setAllocating] = useState(false)
  const [processing, setProcessing] = useState(false)

  const [counters, setCounters] = useState({ waiting: 0, allocated: 0, serving: 0, completed: 0, deferred: 0 })
  const [allocatedList, setAllocatedList] = useState<Peserta[]>([])
  const [servingPeserta, setServingPeserta] = useState<Peserta | null>(null)
  const [deferredList, setDeferredList] = useState<Peserta[]>([])
  const [currentSesiId, setCurrentSesiId] = useState<string>('')

  // ✨ BARU: State untuk Edit Nama Romo
  const [showRomoModal, setShowRomoModal] = useState(false)
  const [romoInput, setRomoInput] = useState('')
  const [savingRomo, setSavingRomo] = useState(false)

  // ✨ BARU: State untuk Pindah Ruang
  const [showMoveModal, setShowMoveModal] = useState(false)
  const [movePeserta, setMovePeserta] = useState<Peserta | null>(null)
  const [moveTargetId, setMoveTargetId] = useState('')
  const [movingLoading, setMovingLoading] = useState(false)

  const selectedRuangRef = useRef<Ruang | null>(null)
  useEffect(() => { selectedRuangRef.current = selectedRuang }, [selectedRuang])

  function setupRealtime() {
    const channel = supabase
      .channel('ruang-dashboard-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rekonsiliasi_peserta' }, () => {
        const currentRuang = selectedRuangRef.current
        if (currentRuang) {
          fetchCounters(currentRuang.id_sesi, currentRuang.id_ruang)
          fetchPesertaLists(currentRuang.id_ruang)
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rekonsiliasi_ruang' }, () => { fetchRuang() })
      .subscribe()
    return channel
  }

  useEffect(() => {
    fetchRuang()
    const channel = setupRealtime()
    return () => { supabase.removeChannel(channel) }
  }, [])

  useEffect(() => {
    if (selectedRuangId) {
      const r = ruangList.find(r => r.id_ruang === selectedRuangId)
      setSelectedRuang(r || null)
      if (r) {
        fetchCounters(r.id_sesi, r.id_ruang)
        fetchPesertaLists(r.id_ruang)
      }
    }
  }, [selectedRuangId, ruangList])

  async function fetchRuang() {
    setLoading(true)
    let sesiQuery = supabase.from('rekonsiliasi_sesi').select('id_sesi, kapasitas_tunggu').eq('status', 'OPEN')
    if (profile?.tenant_id) sesiQuery = sesiQuery.eq('tenant_id', profile.tenant_id)
    const { data: sesiData } = await sesiQuery.maybeSingle()
    const activeSesiId = sesiData?.id_sesi || ''
    const activeKapasitas = sesiData?.kapasitas_tunggu || 5
    setCurrentSesiId(activeSesiId)

    let query = supabase
      .from('rekonsiliasi_ruang')
      .select('id_ruang, nomor_ruang, nama_ruang, status, is_priority_room')
      .order('nomor_ruang', { ascending: true })
    if (profile?.tenant_id) query = query.eq('tenant_id', profile.tenant_id)
    const { data: ruangData, error } = await query
    if (error || !ruangData) { setRuangList([]); setLoading(false); return }

    let petugasQuery = supabase
      .from('rekonsiliasi_petugas_sesi')
      .select('id_ruang, nama_romo, nama_petugas')
      .eq('id_sesi', activeSesiId)
    if (profile?.tenant_id) petugasQuery = petugasQuery.eq('tenant_id', profile.tenant_id)
    const { data: petugasData } = await petugasQuery

    const petugasMap = new Map<string, { nama_romo: string; nama_petugas: string }>()
    if (petugasData) petugasData.forEach((p: any) => petugasMap.set(p.id_ruang, { nama_romo: p.nama_romo || '-', nama_petugas: p.nama_petugas || '-' }))

    const flattened = ruangData.map((item: any) => {
      const petugas = petugasMap.get(item.id_ruang) || { nama_romo: '-', nama_petugas: '-' }
      return {
        id_ruang: item.id_ruang, nomor_ruang: item.nomor_ruang, nama_ruang: item.nama_ruang,
        nama_romo: petugas.nama_romo, nama_petugas: petugas.nama_petugas,
        status: item.status, is_priority_room: item.is_priority_room === true,
        id_sesi: activeSesiId, kapasitas_tunggu: activeKapasitas
      }
    })
    setRuangList(flattened)
    setLoading(false)
  }

  async function fetchCounters(id_sesi: string, id_ruang: string) {
    const tenantId = profile?.tenant_id
    const mk = (extra?: (q: any) => any) => {
      let q = supabase.from('rekonsiliasi_peserta').select('*', { count: 'exact', head: true }).eq('id_sesi', id_sesi).eq('id_ruang', id_ruang)
      if (tenantId) q = q.eq('tenant_id', tenantId)
      if (extra) q = extra(q)
      return q
    }
    const { count: waiting } = await supabase.from('rekonsiliasi_peserta').select('*', { count: 'exact', head: true }).eq('id_sesi', id_sesi).eq('status', 'WAITING')
    const { count: allocated } = await mk((q) => q.in('status', ['ALLOCATED', 'CALLED']))
    const { count: serving } = await mk((q) => q.eq('status', 'SERVING'))
    const { count: completed } = await mk((q) => q.eq('status', 'COMPLETED'))
    const { count: deferred } = await mk((q) => q.eq('status', 'DEFERRED'))
    setCounters({ waiting: waiting || 0, allocated: allocated || 0, serving: serving || 0, completed: completed || 0, deferred: deferred || 0 })
  }

  async function fetchPesertaLists(id_ruang: string) {
    const tenantId = profile?.tenant_id
    let baseQ = supabase.from('rekonsiliasi_peserta').select('id_peserta, nomor_antrian, prefix, is_priority, status').eq('id_ruang', id_ruang)
    if (tenantId) baseQ = baseQ.eq('tenant_id', tenantId)
    const { data: allocData } = await baseQ.in('status', ['ALLOCATED', 'CALLED']).order('is_priority', { ascending: false }).order('nomor_antrian', { ascending: true })

    let serveQ = supabase.from('rekonsiliasi_peserta').select('id_peserta, nomor_antrian, prefix, is_priority, status').eq('id_ruang', id_ruang).eq('status', 'SERVING').limit(1)
    if (tenantId) serveQ = serveQ.eq('tenant_id', tenantId)
    const { data: serveData } = await serveQ.maybeSingle()

    let deferQ = supabase.from('rekonsiliasi_peserta').select('id_peserta, nomor_antrian, prefix, is_priority, status, waktu_deferred, deferred_ready').eq('id_ruang', id_ruang).eq('status', 'DEFERRED').order('waktu_deferred', { ascending: true })
    if (tenantId) deferQ = deferQ.eq('tenant_id', tenantId)
    const { data: deferData } = await deferQ

    setAllocatedList(allocData || [])
    setServingPeserta(serveData || null)
    setDeferredList(deferData || [])
  }

  // ✨ BARU: Buka modal edit nama Romo
  function openRomoEdit() {
    if (!selectedRuang) return
    setRomoInput(selectedRuang.nama_romo === '-' ? '' : selectedRuang.nama_romo)
    setShowRomoModal(true)
  }

  // ✨ BARU: Simpan nama Romo (update petugas_sesi + peserta aktif di ruang ini)
  async function saveRomo() {
    if (!selectedRuang || !romoInput.trim()) { alert('Nama Romo tidak boleh kosong!'); return }
    setSavingRomo(true)
    try {
      const newRomo = romoInput.trim()

      // 1. Update sumber kebenaran untuk sesi ini
      const { error: e1 } = await supabase
        .from('rekonsiliasi_petugas_sesi')
        .update({ nama_romo: newRomo })
        .eq('id_sesi', selectedRuang.id_sesi)
        .eq('id_ruang', selectedRuang.id_ruang)
      if (e1) throw e1

      // 2. Update snapshot peserta yang MASIH AKTIF di ruang ini (bukan COMPLETED)
      const { error: e2 } = await supabase
        .from('rekonsiliasi_peserta')
        .update({ romo_nama: newRomo })
        .eq('id_sesi', selectedRuang.id_sesi)
        .eq('id_ruang', selectedRuang.id_ruang)
        .in('status', ['ALLOCATED', 'CALLED', 'SERVING', 'DEFERRED'])
      if (e2) throw e2

      // Update state lokal agar UI langsung berubah
      setSelectedRuang({ ...selectedRuang, nama_romo: newRomo })
      setRuangList(prev => prev.map(r => r.id_ruang === selectedRuang.id_ruang ? { ...r, nama_romo: newRomo } : r))

      alert('✅ Nama Romo berhasil diperbarui!\n\nPeserta yang sedang menunggu/dilayani ikut diperbarui.\nPeserta yang SUDAH selesai tetap tercatat dengan Romo sebelumnya (untuk akurasi laporan).')
      setShowRomoModal(false)
    } catch (err: any) {
      alert('Gagal: ' + (err.message || err))
    } finally {
      setSavingRomo(false)
    }
  }

  // ✨ BARU: Buka modal pindah ruang
  function openMoveModal(peserta: Peserta) {
    setMovePeserta(peserta)
    setMoveTargetId('')
    setShowMoveModal(true)
  }

  // ✨ BARU: Eksekusi pindah ruang
  async function executeMove() {
    if (!movePeserta || !selectedRuang || !moveTargetId) { alert('Pilih ruang tujuan!'); return }
    const targetRuang = ruangList.find(r => r.id_ruang === moveTargetId)
    if (!targetRuang) return

    setMovingLoading(true)
    try {
      // Cek kapasitas ruang tujuan
      const tenantId = profile?.tenant_id
      let cq = supabase.from('rekonsiliasi_peserta').select('*', { count: 'exact', head: true })
        .eq('id_sesi', selectedRuang.id_sesi).eq('id_ruang', moveTargetId).in('status', ['ALLOCATED', 'CALLED', 'SERVING'])
      if (tenantId) cq = cq.eq('tenant_id', tenantId)
      const { count: targetCount } = await cq
      const kapasitas = targetRuang.kapasitas_tunggu || 5
      if ((targetCount || 0) >= kapasitas) {
        alert(`⚠️ Ruang ${targetRuang.nama_ruang} sudah penuh (${targetCount}/${kapasitas}). Pilih ruang lain.`)
        setMovingLoading(false)
        return
      }

      // Pindahkan peserta + update snapshot romo ke romo ruang tujuan
      const { error } = await supabase
        .from('rekonsiliasi_peserta')
        .update({ id_ruang: moveTargetId, romo_nama: targetRuang.nama_romo })
        .eq('id_peserta', movePeserta.id_peserta)
      if (error) throw error

      alert(`✅ Peserta ${formatNomor(movePeserta.nomor_antrian, movePeserta.prefix)} berhasil dipindahkan ke ${targetRuang.nama_ruang}.`)
      setShowMoveModal(false)
      setMovePeserta(null)
      refreshData()
    } catch (err: any) {
      alert('Gagal pindah: ' + (err.message || err))
    } finally {
      setMovingLoading(false)
    }
  }

  async function handleNextAllocated() {
    if (!selectedRuang) return
    setAllocating(true)
    try {
      const tenantId = profile?.tenant_id
      let countQ = supabase.from('rekonsiliasi_peserta').select('*', { count: 'exact', head: true }).eq('id_ruang', selectedRuang.id_ruang).in('status', ['ALLOCATED', 'CALLED', 'SERVING'])
      if (tenantId) countQ = countQ.eq('tenant_id', tenantId)
      const { count: currentCount } = await countQ
      const slotsAvailable = (selectedRuang.kapasitas_tunggu || 5) - (currentCount || 0)
      if (slotsAvailable <= 0) { alert('Ruang sudah penuh! Selesaikan peserta yang ada terlebih dahulu.'); return }

      const isPriorityRoom = selectedRuang.is_priority_room === true
      let query = supabase.from('rekonsiliasi_peserta').select('id_peserta, is_priority, nomor_antrian, prefix').eq('id_sesi', selectedRuang.id_sesi).eq('status', 'WAITING')
      if (tenantId) query = query.eq('tenant_id', tenantId)
      if (!isPriorityRoom) query = query.eq('is_priority', false)
      query = query.order('is_priority', { ascending: false, nullsFirst: false }).order('nomor_antrian', { ascending: true }).limit(slotsAvailable)
      const { data: candidates, error: fetchError } = await query
      if (fetchError) throw fetchError
      if (!candidates || candidates.length === 0) { alert(isPriorityRoom ? 'Tidak ada antrian tersisa.' : 'Tidak ada antrian Umum (A) tersisa untuk ruang ini.'); return }

      const idsToAllocate = candidates.map(c => c.id_peserta)
      // ✨ BARU: sekalian isi snapshot romo_nama saat allocate
      const { error: updateError } = await supabase
        .from('rekonsiliasi_peserta')
        .update({ status: 'ALLOCATED', id_ruang: selectedRuang.id_ruang, romo_nama: selectedRuang.nama_romo })
        .in('id_peserta', idsToAllocate)
      if (updateError) throw updateError

      playSound('dragon.mp3', 0.3)
      refreshData()
    } catch (err: any) { alert('Gagal alokasi: ' + (err.message || err)) } finally { setAllocating(false) }
  }

  async function handleBatalAlokasi(peserta: Peserta) {
    if (!selectedRuang) return
    if (!confirm(`Kembalikan ${formatNomor(peserta.nomor_antrian, peserta.prefix)} ke antrian WAITING?`)) return
    setProcessing(true)
    try {
      const { error } = await supabase.from('rekonsiliasi_peserta').update({ status: 'WAITING', id_ruang: null, romo_nama: null }).eq('id_peserta', peserta.id_peserta)
      if (error) throw error
      refreshData()
    } catch (err: any) { alert('Gagal: ' + (err.message || err)) } finally { setProcessing(false) }
  }

  async function handlePesertaMasuk(peserta: Peserta) {
    if (!selectedRuang) return
    if (servingPeserta) { alert(`⚠️ Ruang sedang melayani ${formatNomor(servingPeserta.nomor_antrian, servingPeserta.prefix)}. Selesaikan terlebih dahulu.`); return }
    setProcessing(true)
    try {
      const { error } = await supabase.rpc('rpc_peserta_masuk', { p_id_peserta: peserta.id_peserta, p_id_ruang: selectedRuang.id_ruang })
      if (error) throw error
      refreshData()
    } catch (err: any) { alert('Gagal: ' + (err.message || err)) } finally { setProcessing(false) }
  }

  async function handleBatalMasuk() {
    if (!selectedRuang || !servingPeserta) return
    if (!confirm(`Batalkan masuk untuk ${formatNomor(servingPeserta.nomor_antrian, servingPeserta.prefix)}?`)) return
    setProcessing(true)
    try {
      const { error } = await supabase.rpc('rpc_batal_masuk', { p_id_peserta: servingPeserta.id_peserta, p_id_ruang: selectedRuang.id_ruang })
      if (error) throw error
      refreshData()
    } catch (err: any) { alert('Gagal: ' + (err.message || err)) } finally { setProcessing(false) }
  }

  async function handleCall(peserta: Peserta) {
    if (!selectedRuang) return
    setProcessing(true)
    try {
      const { error } = await supabase.rpc('rpc_call_peserta', { p_id_peserta: peserta.id_peserta, p_id_ruang: selectedRuang.id_ruang })
      if (error) throw error
      playSound('elevator.mp3', 0.5)
      refreshData()
    } catch (err: any) { alert('Gagal: ' + (err.message || err)) } finally { setProcessing(false) }
  }

  async function handleDefer(peserta: Peserta) {
    if (!selectedRuang) return
    if (!confirm(`Tunda peserta ${formatNomor(peserta.nomor_antrian, peserta.prefix)}?`)) return
    setProcessing(true)
    try {
      const { error } = await supabase.rpc('rpc_defer_peserta', { p_id_peserta: peserta.id_peserta, p_id_ruang: selectedRuang.id_ruang })
      if (error) throw error
      refreshData()
    } catch (err: any) { alert('Gagal: ' + (err.message || err)) } finally { setProcessing(false) }
  }

  async function handleReturnDeferred(peserta: Peserta) {
    if (!selectedRuang) return
    setProcessing(true)
    try {
      const { error } = await supabase.rpc('rpc_return_deferred', { p_id_peserta: peserta.id_peserta, p_id_ruang: selectedRuang.id_ruang })
      if (error) throw error
      refreshData()
    } catch (err: any) { alert('Gagal: ' + (err.message || err)) } finally { setProcessing(false) }
  }

  async function handleSelesai() {
    if (!selectedRuang || !servingPeserta) return
    setProcessing(true)
    try {
      const { error } = await supabase.rpc('rpc_peserta_selesai', { p_id_peserta: servingPeserta.id_peserta, p_id_ruang: selectedRuang.id_ruang })
      if (error) throw error
      await supabase.from('rekonsiliasi_ruang').update({ status: 'READY' }).eq('id_ruang', selectedRuang.id_ruang)
      refreshData()
    } catch (err: any) { alert('Gagal: ' + (err.message || err)) } finally { setProcessing(false) }
  }

  async function handleRoomStatus(newStatus: string) {
    if (!selectedRuang) return
    if (!confirm(`Ubah status ruang menjadi ${newStatus}?`)) return
    setProcessing(true)
    try {
      const { error } = await supabase.rpc('rpc_update_ruang_status', { p_id_ruang: selectedRuang.id_ruang, p_new_status: newStatus })
      if (error) throw error
      setSelectedRuang({ ...selectedRuang, status: newStatus })
      refreshData()
    } catch (err: any) { alert('Gagal: ' + (err.message || err)) } finally { setProcessing(false) }
  }

  function refreshData() {
    if (selectedRuang) {
      fetchCounters(selectedRuang.id_sesi, selectedRuang.id_ruang)
      fetchPesertaLists(selectedRuang.id_ruang)
    }
  }

  async function handleLogout() { await signOut(); navigate('/') }

  const formatNomor = (nomor: number, prefix?: string) => `${prefix || 'A'}-${nomor.toString().padStart(3, '0')}`

  // ✨ BARU: Daftar ruang tujuan pindah (selain ruang ini, bukan OFFLINE)
  const moveTargetOptions = ruangList.filter(r => r.id_ruang !== selectedRuang?.id_ruang && r.status !== 'OFFLINE')

  if (loading) return <div className="min-h-screen flex items-center justify-center text-indigo-600 font-medium">Memuat data ruang...</div>

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-white shadow-sm px-4 py-3 flex justify-between items-center border-b border-gray-200 sticky top-0 z-10">
        <div>
          <h1 className="text-lg font-bold text-indigo-700">SAR - Petugas Ruang</h1>
          <p className="text-xs text-gray-500">{profile?.full_name}</p>
        </div>
        <button onClick={handleLogout} className="text-sm text-red-600 hover:text-red-800 font-medium transition-colors">Logout</button>
      </header>

      <main className="flex-1 p-4 max-w-4xl mx-auto w-full space-y-6">
        {!currentSesiId && (
          <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded">
            ⚠️ Tidak ada Sesi yang berstatus OPEN. Hubungi Admin untuk membuka sesi terlebih dahulu.
          </div>
        )}

        <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-200">
          <label className="block text-sm font-medium text-gray-700 mb-2">Pilih Ruang Anda:</label>
          <select
            className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all"
            value={selectedRuangId}
            onChange={(e) => setSelectedRuangId(e.target.value)}
          >
            <option value="">-- Pilih Ruang --</option>
            {ruangList.map((r) => (
              <option key={r.id_ruang} value={r.id_ruang}>
                {r.nama_ruang} ({r.is_priority_room ? '⭐ PRIORITAS' : 'REGULER'}) - {r.status}
              </option>
            ))}
          </select>
        </div>

        {selectedRuang && currentSesiId && (
          <>
            {selectedRuang.status === 'OFFLINE' && (
              <div className="bg-yellow-50 border-2 border-yellow-300 rounded-xl p-6 text-center">
                <p className="text-sm text-yellow-800 mb-4">⚠️ Ruang ini masih <strong>OFFLINE</strong>. Klik tombol di bawah untuk mengaktifkannya.</p>
                <button onClick={() => handleRoomStatus('READY')} disabled={processing} className="bg-green-600 hover:bg-green-700 disabled:bg-gray-300 text-white font-bold text-lg py-3 px-8 rounded-lg">▶ AKTIFKAN RUANG (READY)</button>
              </div>
            )}

            {selectedRuang.status !== 'OFFLINE' && (
              <>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  <CounterCard label="WAITING" value={counters.waiting} color="gray" />
                  <CounterCard label="ALLOCATED" value={counters.allocated} color="blue" />
                  <CounterCard label="SERVING" value={counters.serving} color="green" />
                  <CounterCard label="DITUNDA" value={counters.deferred} color="yellow" />
                  <CounterCard label="SELESAI" value={counters.completed} color="indigo" />
                </div>

                <div className="bg-white p-6 rounded-xl shadow-md border border-gray-200 space-y-6">
                  <div className="flex justify-between items-center border-b border-gray-100 pb-4">
                    <div>
                      <h3 className="text-xl font-bold text-gray-900">
                        {selectedRuang.nama_ruang}
                        {selectedRuang.is_priority_room && <span className="ml-2 text-sm bg-yellow-100 text-yellow-800 px-2 py-1 rounded-full">⭐ PRIORITAS</span>}
                      </h3>
                      {/* ✨ BARU: Nama Romo bisa diklik untuk edit */}
                      <p className="text-sm text-gray-500 flex items-center gap-2">
                        🙏 <span className="font-medium text-gray-700">{selectedRuang.nama_romo}</span>
                        <button onClick={openRomoEdit} className="text-indigo-600 hover:text-indigo-800 text-xs bg-indigo-50 hover:bg-indigo-100 px-2 py-0.5 rounded transition" title="Ubah nama Romo">✏️ Ubah</button>
                        <span>• 👤 {selectedRuang.nama_petugas} • Kapasitas Batch: {selectedRuang.kapasitas_tunggu}</span>
                      </p>
                    </div>
                    <span className={`px-3 py-1 rounded-full text-sm font-bold transition-colors ${
                      selectedRuang.status === 'READY' ? 'bg-green-100 text-green-800' :
                      selectedRuang.status === 'SERVING' ? 'bg-blue-100 text-blue-800' :
                      selectedRuang.status === 'PAUSE' ? 'bg-yellow-100 text-yellow-800' : 'bg-gray-100 text-gray-800'
                    }`}>{selectedRuang.status}</span>
                  </div>

                  <div>
                    <h4 className="text-sm font-semibold text-gray-500 uppercase mb-2 tracking-wide">Sedang Dilayani</h4>
                    {servingPeserta ? (
                      <div className="bg-green-50 border-2 border-green-200 rounded-xl p-6 text-center relative">
                        <button onClick={handleBatalMasuk} disabled={processing} className="absolute top-3 right-3 text-xs bg-white border border-gray-300 text-gray-600 hover:bg-gray-100 hover:text-red-600 px-2 py-1 rounded shadow-sm">↩ Batal</button>
                        <p className="text-6xl font-extrabold text-green-700 mb-6">{formatNomor(servingPeserta.nomor_antrian, servingPeserta.prefix)}</p>
                        <button onClick={handleSelesai} disabled={processing} className="w-full bg-green-600 hover:bg-green-700 disabled:bg-gray-300 text-white font-bold text-lg py-3 rounded-lg">✓ SELESAI</button>
                      </div>
                    ) : (
                      <div className="bg-gray-50 border-2 border-dashed border-gray-200 rounded-xl p-8 text-center text-gray-400">Belum ada peserta yang dilayani.</div>
                    )}
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-3">
                      <h4 className="text-sm font-semibold text-gray-500 uppercase tracking-wide">Menunggu di Depan</h4>
                      <span className="text-xs font-medium bg-gray-100 text-gray-600 px-2 py-1 rounded-full">{allocatedList.length} orang</span>
                    </div>
                    {allocatedList.length > 0 ? (
                      <div className="w-full overflow-x-auto pb-4">
                        <div className="min-w-[600px] space-y-3">
                          {allocatedList.map((p) => (
                            <div key={p.id_peserta} className="flex items-center justify-between bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                              <div className="flex items-center gap-3 flex-1">
                                <span className={`px-3 py-1 text-xs font-bold rounded-full ${p.status === 'CALLED' ? 'bg-yellow-100 text-yellow-800' : 'bg-blue-100 text-blue-800'}`}>
                                  {p.status === 'CALLED' ? 'DIPANGGIL' : 'MENUNGGU'}
                                </span>
                                <span className="text-2xl font-extrabold text-gray-900">{formatNomor(p.nomor_antrian, p.prefix)}</span>
                                {p.is_priority && <span className="text-xs bg-yellow-100 text-yellow-800 px-2 py-1 rounded-full">⭐ P</span>}
                              </div>
                              <div className="flex gap-2 flex-wrap">
                                <button onClick={() => handlePesertaMasuk(p)} disabled={processing || !!servingPeserta} className="px-3 py-2 bg-green-600 hover:bg-green-700 disabled:bg-gray-200 text-white font-bold rounded-lg text-sm">MASUK</button>
                                {p.status === 'ALLOCATED' && (
                                  <button onClick={() => handleCall(p)} disabled={processing} className="px-3 py-2 bg-yellow-500 hover:bg-yellow-600 disabled:bg-gray-200 text-white font-bold rounded-lg text-sm">PANGGIL</button>
                                )}
                                <button onClick={() => handleDefer(p)} disabled={processing} className="px-3 py-2 bg-red-500 hover:bg-red-600 disabled:bg-gray-200 text-white font-bold rounded-lg text-sm">TUNDA</button>
                                {/* ✨ BARU: Tombol Pindah Ruang */}
                                <button onClick={() => openMoveModal(p)} disabled={processing} className="px-3 py-2 bg-purple-500 hover:bg-purple-600 disabled:bg-gray-200 text-white font-bold rounded-lg text-sm" title="Pindahkan peserta ke ruang lain">🔀 PINDAH</button>
                                <button onClick={() => handleBatalAlokasi(p)} disabled={processing} className="px-3 py-2 bg-gray-500 hover:bg-gray-600 disabled:bg-gray-200 text-white font-bold rounded-lg text-sm" title="Kembalikan ke antrian utama">↩ BATAL</button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="bg-gray-50 border-2 border-dashed border-gray-200 rounded-xl p-8 text-center text-gray-400 mb-4">Belum ada peserta dialokasikan.</div>
                    )}
                    <button
                      onClick={handleNextAllocated}
                      disabled={allocating || (selectedRuang.status !== 'READY' && selectedRuang.status !== 'SERVING') || (counters.waiting === 0 && counters.deferred === 0)}
                      className="w-full mt-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-200 text-white font-bold text-lg py-4 rounded-xl flex items-center justify-center gap-2"
                    >
                      {allocating ? <><span className="animate-spin h-5 w-5 border-2 border-white border-t-transparent rounded-full"></span> MENGALOKASIKAN...</> : '➕ NEXT ALLOCATED (BATCH)'}
                    </button>
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-3">
                      <h4 className="text-sm font-semibold text-gray-500 uppercase tracking-wide">Ditunda (Menunggu Kembali)</h4>
                      <span className="text-xs font-medium bg-gray-100 text-gray-600 px-2 py-1 rounded-full">{deferredList.length} orang</span>
                    </div>
                    {deferredList.length > 0 ? (
                      <div className="space-y-2">
                        {deferredList.map((p) => (
                          <div key={p.id_peserta} className="flex items-center justify-between bg-yellow-50 border border-yellow-200 rounded-lg p-3">
                            <div className="flex items-center gap-3">
                              <span className="text-xl font-bold text-yellow-800">{formatNomor(p.nomor_antrian, p.prefix)}</span>
                              {p.deferred_ready && <span className="text-xs bg-green-100 text-green-800 px-2 py-1 rounded-full font-bold">✓ SIAP</span>}
                            </div>
                            <div className="flex gap-2">
                              <button onClick={() => openMoveModal(p)} disabled={processing} className="px-3 py-2 bg-purple-500 hover:bg-purple-600 disabled:bg-gray-200 text-white font-bold rounded-lg text-sm">🔀 PINDAH</button>
                              <button onClick={() => handleReturnDeferred(p)} disabled={p.deferred_ready || processing} className="px-4 py-2 bg-green-600 hover:bg-green-700 disabled:bg-gray-200 text-white font-bold rounded-lg text-sm">
                                {p.deferred_ready ? 'SUDAH SIAP' : 'PANGGIL KEMBALI'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="bg-gray-50 border border-gray-200 rounded-lg p-6 text-center text-gray-400 text-sm">Tidak ada peserta yang ditunda.</div>
                    )}
                  </div>

                  <div className="border-t pt-4 mt-6">
                    <p className="text-xs text-gray-500 uppercase font-bold mb-3">Kontrol Manual Ruang</p>
                    <div className="grid grid-cols-2 gap-3">
                      <button onClick={() => handleRoomStatus('PAUSE')} disabled={processing || selectedRuang.status === 'PAUSE'} className="bg-yellow-500 hover:bg-yellow-600 disabled:bg-gray-200 text-white font-semibold py-2 rounded-lg text-sm">⏸ PAUSE</button>
                      <button onClick={() => handleRoomStatus('READY')} disabled={processing || selectedRuang.status === 'READY'} className="bg-green-600 hover:bg-green-700 disabled:bg-gray-200 text-white font-semibold py-2 rounded-lg text-sm">▶ AKTIF (READY)</button>
                      <button onClick={() => handleRoomStatus('OFFLINE')} disabled={processing || selectedRuang.status === 'OFFLINE'} className="col-span-2 bg-gray-500 hover:bg-gray-600 disabled:bg-gray-200 text-white font-semibold py-2 rounded-lg text-sm">⏹ NONAKTIFKAN RUANG</button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </main>

      {/* ✨ BARU: MODAL EDIT NAMA ROMO */}
      {showRomoModal && selectedRuang && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-xl font-bold text-gray-900">✏️ Ubah Nama Romo</h3>
            <p className="text-sm text-gray-600">
              Ruang: <strong>{selectedRuang.nama_ruang}</strong><br/>
              Perubahan akan berlaku untuk peserta yang <strong>sedang menunggu/dilayani</strong> di ruang ini. Peserta yang <strong>sudah selesai</strong> tetap tercatat dengan Romo sebelumnya (akurasi laporan).
            </p>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Nama Romo Baru</label>
              <input
                type="text"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                placeholder="Contoh: Pastor Yohanes"
                value={romoInput}
                onChange={(e) => setRomoInput(e.target.value)}
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-3 pt-2 border-t">
              <button onClick={() => setShowRomoModal(false)} className="px-4 py-2 text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg font-medium transition">Batal</button>
              <button onClick={saveRomo} disabled={savingRomo || !romoInput.trim()} className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-300 text-white font-bold rounded-lg transition">
                {savingRomo ? 'Menyimpan...' : '💾 Simpan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ✨ BARU: MODAL PINDAH RUANG */}
      {showMoveModal && movePeserta && selectedRuang && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-xl font-bold text-gray-900">🔀 Pindahkan Peserta</h3>
            <p className="text-sm text-gray-600">
              Peserta <strong>{formatNomor(movePeserta.nomor_antrian, movePeserta.prefix)}</strong> akan dipindahkan dari <strong>{selectedRuang.nama_ruang}</strong> ke ruang tujuan.
            </p>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Pilih Ruang Tujuan:</label>
              <select
                className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-purple-500 outline-none"
                value={moveTargetId}
                onChange={(e) => setMoveTargetId(e.target.value)}
              >
                <option value="">-- Pilih Ruang --</option>
                {moveTargetOptions.map((r) => (
                  <option key={r.id_ruang} value={r.id_ruang}>
                    {r.nama_ruang} ({r.is_priority_room ? '⭐ PRIORITAS' : 'REGULER'}) - {r.status} - 🙏 {r.nama_romo}
                  </option>
                ))}
              </select>
              {moveTargetOptions.length === 0 && (
                <p className="text-xs text-red-500 mt-1">Tidak ada ruang lain yang aktif untuk dipindahkan.</p>
              )}
            </div>
            <div className="flex justify-end gap-3 pt-2 border-t">
              <button onClick={() => setShowMoveModal(false)} className="px-4 py-2 text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg font-medium transition">Batal</button>
              <button onClick={executeMove} disabled={movingLoading || !moveTargetId} className="px-4 py-2 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-300 text-white font-bold rounded-lg transition">
                {movingLoading ? 'Memindahkan...' : '🔀 Pindahkan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function CounterCard({ label, value, color }: { label: string, value: number, color: string }) {
  const colors: any = { gray: 'bg-gray-100 text-gray-800', blue: 'bg-blue-100 text-blue-800', green: 'bg-green-100 text-green-800', yellow: 'bg-yellow-100 text-yellow-800', indigo: 'bg-indigo-100 text-indigo-800' }
  return (
    <div className={`p-4 rounded-xl ${colors[color]} text-center shadow-sm`}>
      <p className="text-xs font-bold uppercase tracking-wide opacity-75">{label}</p>
      <p className="text-3xl font-extrabold mt-1">{value}</p>
    </div>
  )
}