import { useState, useEffect, useRef } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useNavigate } from 'react-router-dom'

interface Ruang {
  id_ruang: string
  nomor_ruang: number
  nama_ruang: string
  romo_nama: string
  status: string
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

export function RuangDashboard() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  
  const [ruangList, setRuangList] = useState<Ruang[]>([])
  const [selectedRuangId, setSelectedRuangId] = useState<string>('')
  const [selectedRuang, setSelectedRuang] = useState<Ruang | null>(null)
  const [currentSesiId, setCurrentSesiId] = useState<string>('') // ✅ BARU: Melacak sesi aktif
  const [loading, setLoading] = useState(true)
  
  const [allocating, setAllocating] = useState(false)
  const [processing, setProcessing] = useState(false)

  const [counters, setCounters] = useState({ waiting: 0, allocated: 0, serving: 0, completed: 0, deferred: 0 })
  const [allocatedList, setAllocatedList] = useState<Peserta[]>([])
  const [servingPeserta, setServingPeserta] = useState<Peserta | null>(null)
  const [deferredList, setDeferredList] = useState<Peserta[]>([])

  const selectedRuangRef = useRef<Ruang | null>(null)

  useEffect(() => { selectedRuangRef.current = selectedRuang }, [selectedRuang])

  useEffect(() => { 
    fetchOpenSesi() // ✅ BARU: Cari sesi yang sedang OPEN
    fetchRuang()
    const channel = setupRealtime()
    return () => { supabase.removeChannel(channel) }
  }, [])

  async function fetchOpenSesi() {
    const { data } = await supabase
      .from('rekonsiliasi_sesi')
      .select('id_sesi, kapasitas_tunggu')
      .eq('tenant_id', profile?.tenant_id)
      .eq('status', 'OPEN')
      .single()
    
    if (data) {
      setCurrentSesiId(data.id_sesi)
      // Default kapasitas batch jika tidak ada di ruang
    }
  }

  function setupRealtime() {
    const channel = supabase
      .channel('ruang-dashboard-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rekonsiliasi_peserta' }, () => {
        const currentRuang = selectedRuangRef.current
        if (currentRuang && currentSesiId) {
          fetchCounters(currentSesiId, currentRuang.id_ruang)
          fetchPesertaLists(currentRuang.id_ruang)
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rekonsiliasi_ruang' }, () => { fetchRuang() })
      .subscribe()
    return channel
  }

  useEffect(() => {
    if (selectedRuangId) {
      const r = ruangList.find(r => r.id_ruang === selectedRuangId)
      setSelectedRuang(r || null)
      if (r && currentSesiId) {
        fetchCounters(currentSesiId, r.id_ruang)
        fetchPesertaLists(r.id_ruang)
      }
    }
  }, [selectedRuangId, ruangList, currentSesiId])

  async function fetchRuang() {
    setLoading(true)
    const { data, error } = await supabase
      .from('rekonsiliasi_ruang')
      .select('*')
      .eq('tenant_id', profile?.tenant_id) // ✅ UBAH: Filter by Tenant
      .in('status', ['READY', 'SERVING', 'PAUSE']) // ✅ UBAH: Sembunyikan yang OFFLINE
      .order('nomor_ruang', { ascending: true })

    if (!error && data) setRuangList(data)
    setLoading(false)
  }

  async function fetchCounters(id_sesi: string, id_ruang: string) {
    const tenantId = profile?.tenant_id
    const { count: waiting } = await supabase.from('rekonsiliasi_peserta').select('*', { count: 'exact', head: true }).eq('id_sesi', id_sesi).eq('status', 'WAITING')
    const { count: allocated } = await supabase.from('rekonsiliasi_peserta').select('*', { count: 'exact', head: true }).eq('id_ruang', id_ruang).in('status', ['ALLOCATED', 'CALLED'])
    const { count: serving } = await supabase.from('rekonsiliasi_peserta').select('*', { count: 'exact', head: true }).eq('id_ruang', id_ruang).eq('status', 'SERVING')
    const { count: completed } = await supabase.from('rekonsiliasi_peserta').select('*', { count: 'exact', head: true }).eq('id_ruang', id_ruang).eq('status', 'COMPLETED')
    const { count: deferred } = await supabase.from('rekonsiliasi_peserta').select('*', { count: 'exact', head: true }).eq('id_ruang', id_ruang).eq('status', 'DEFERRED')
    
    setCounters({ waiting: waiting || 0, allocated: allocated || 0, serving: serving || 0, completed: completed || 0, deferred: deferred || 0 })
  }

  async function fetchPesertaLists(id_ruang: string) {
    const { data: allocData } = await supabase.from('rekonsiliasi_peserta').select('id_peserta, nomor_antrian, prefix, is_priority, status').eq('id_ruang', id_ruang).in('status', ['ALLOCATED', 'CALLED']).order('is_priority', { ascending: false }).order('nomor_antrian', { ascending: true })
    const { data: serveData } = await supabase.from('rekonsiliasi_peserta').select('id_peserta, nomor_antrian, prefix, is_priority, status').eq('id_ruang', id_ruang).eq('status', 'SERVING').limit(1).maybeSingle() 
    const { data: deferData } = await supabase.from('rekonsiliasi_peserta').select('id_peserta, nomor_antrian, prefix, is_priority, status, waktu_deferred, deferred_ready').eq('id_ruang', id_ruang).eq('status', 'DEFERRED').order('waktu_deferred', { ascending: true })

    setAllocatedList(allocData || [])
    setServingPeserta(serveData || null)
    setDeferredList(deferData || [])
  }

  async function handleNextAllocated() {
    if (!selectedRuang) return
    setAllocating(true)
    try {
      // RPC sekarang otomatis mencari sesi OPEN untuk tenant ini
      const { data, error } = await supabase.rpc('rpc_allocate_batch', { p_id_ruang: selectedRuang.id_ruang, p_batch_size: 5 }) // Default 5, bisa disesuaikan
      if (error) throw error
      if (data.success) refreshData()
      else alert(data.message)
    } catch (err: any) { alert('Gagal alokasi: ' + (err.message || err)) } finally { setAllocating(false) }
  }

  // ... (Fungsi handlePesertaMasuk, handleCall, handleDefer, handleSelesai, handleRoomStatus SAMA SEPERTI SEBELUMNYA) ...
  // Saya persingkat agar kode tidak terlalu panjang, logika fungsi ini tidak berubah.
  async function handlePesertaMasuk(peserta: Peserta) { /* ... kode lama ... */ }
  async function handleCall(peserta: Peserta) { /* ... kode lama ... */ }
  async function handleDefer(peserta: Peserta) { /* ... kode lama ... */ }
  async function handleReturnDeferred(peserta: Peserta) { /* ... kode lama ... */ }
  async function handleSelesai() { /* ... kode lama ... */ }
  async function handleRoomStatus(newStatus: string) { /* ... kode lama ... */ }

  function refreshData() {
    if (selectedRuang && currentSesiId) {
      fetchCounters(currentSesiId, selectedRuang.id_ruang)
      fetchPesertaLists(selectedRuang.id_ruang)
    }
  }

  const formatNomor = (nomor: number, prefix?: string) => {
    const p = prefix || 'A'
    return `${p}-${nomor.toString().padStart(3, '0')}`
  }

  if (loading) return <div className="min-h-screen flex items-center justify-center">Memuat...</div>

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Header & Pilih Ruang (Sama seperti sebelumnya, hapus referensi sesi_nama) */}
      <header className="bg-white shadow-sm px-4 py-3 flex justify-between items-center border-b border-gray-200">
        <h1 className="text-lg font-bold text-indigo-700">SAR - Petugas Ruang</h1>
        <button onClick={() => { signOut(); navigate('/') }} className="text-sm text-red-600">Logout</button>
      </header>

      <main className="flex-1 p-4 max-w-4xl mx-auto w-full space-y-6">
        {!currentSesiId && (
          <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded">
            ⚠️ Tidak ada Sesi yang berstatus OPEN. Hubungi Admin untuk membuka sesi terlebih dahulu.
          </div>
        )}

        <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-200">
          <label className="block text-sm font-medium text-gray-700 mb-2">Pilih Ruang Anda:</label>
          <select className="w-full border border-gray-300 rounded-lg px-3 py-2" value={selectedRuangId} onChange={(e) => setSelectedRuangId(e.target.value)}>
            <option value="">-- Pilih Ruang --</option>
            {ruangList.map((r) => (
              <option key={r.id_ruang} value={r.id_ruang}>Ruang {r.nomor_ruang} ({r.nama_ruang}) - {r.status}</option>
            ))}
          </select>
        </div>

        {selectedRuang && currentSesiId && (
          <>
            {/* Counter Cards & UI Layout (Sama persis seperti kode RuangDashboard.tsx Anda sebelumnya) */}
            {/* Pastikan semua pemanggilan formatNomor menggunakan 2 argumen: formatNomor(p.nomor_antrian, p.prefix) */}
            <div className="bg-white p-6 rounded-xl shadow-md border border-gray-200">
               <h3 className="text-xl font-bold">{selectedRuang.nama_ruang} ({selectedRuang.romo_nama})</h3>
               {/* ... Sisa UI Serving, Allocated, Deferred ... */}
               <button onClick={handleNextAllocated} className="w-full mt-4 bg-indigo-600 text-white font-bold py-4 rounded-xl">
                 {allocating ? 'MENGALOKASIKAN...' : '➕ NEXT ALLOCATED (BATCH)'}
               </button>
            </div>
          </>
        )}
      </main>
    </div>
  )
}