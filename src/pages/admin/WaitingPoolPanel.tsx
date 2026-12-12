import { useState, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'

interface Peserta {
  id_peserta: string
  nomor_antrian: number
  prefix?: string
  is_priority?: boolean
  status: string
}

export function WaitingPoolPanel({ idSesi: idSesiProp }: { idSesi?: string }) {
  const { profile } = useAuth()
  const [sesiAktif, setSesiAktif] = useState<string>(idSesiProp || '')
  const [pool, setPool] = useState<Peserta[]>([])
  const [loading, setLoading] = useState(true)

  // Auto-detect sesi OPEN kalau idSesi nggak dikirim dari luar
  useEffect(() => {
    if (idSesiProp) { setSesiAktif(idSesiProp); return }
    ;(async () => {
      const { data } = await supabase
        .from('rekonsiliasi_sesi')
        .select('id_sesi')
        .eq('tenant_id', profile?.tenant_id)
        .eq('status', 'OPEN')
        .order('tanggal', { ascending: true })
        .limit(1)
        .maybeSingle()
      if (data) setSesiAktif(data.id_sesi)
    })()
  }, [profile?.tenant_id, idSesiProp])

  // Fetch pool WAITING
  async function fetchPool(id_sesi: string) {
    if (!id_sesi) { setLoading(false); return }
    const { data } = await supabase
      .from('rekonsiliasi_peserta')
      .select('id_peserta, nomor_antrian, prefix, is_priority, status')
      .eq('id_sesi', id_sesi)
      .eq('status', 'WAITING')
      .order('is_priority', { ascending: false })
      .order('nomor_antrian', { ascending: true })
    setPool(data || [])
    setLoading(false)
  }

  useEffect(() => {
    if (sesiAktif) fetchPool(sesiAktif)
  }, [sesiAktif])

  // Realtime + polling fallback (biar aman buat demo)
  useEffect(() => {
    if (!sesiAktif) return
    const channel = supabase
      .channel('admin-waiting-pool')
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'rekonsiliasi_peserta' },
        () => fetchPool(sesiAktif))
      .subscribe()
    const poll = setInterval(() => fetchPool(sesiAktif), 3000)
    return () => { supabase.removeChannel(channel); clearInterval(poll) }
  }, [sesiAktif])

  const formatNomor = (p: Peserta) =>
    `${p.prefix || 'A'}-${String(p.nomor_antrian).padStart(3, '0')}`

  const priorityCount = pool.filter(p => p.is_priority).length
  const umumCount = pool.length - priorityCount

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
      <div className="flex justify-between items-center mb-3 border-b border-gray-100 pb-2">
        <h3 className="text-sm font-bold text-gray-700 uppercase tracking-wide">
          📦 Pool Antrian Global (WAITING)
        </h3>
        <div className="flex gap-2">
          <span className="text-xs font-bold bg-slate-200 text-slate-700 px-2 py-1 rounded-full">
            {pool.length} orang
          </span>
          {priorityCount > 0 && (
            <span className="text-xs font-bold bg-purple-100 text-purple-700 px-2 py-1 rounded-full">
              ⭐ {priorityCount} P
            </span>
          )}
          {umumCount > 0 && (
            <span className="text-xs font-bold bg-blue-100 text-blue-700 px-2 py-1 rounded-full">
              {umumCount} A
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <p className="text-gray-400 text-sm">Memuat pool antrian...</p>
      ) : pool.length === 0 ? (
        <p className="text-gray-400 text-sm text-center py-4">
          Pool kosong — semua peserta sudah masuk ruang / selesai.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto">
          {pool.map((p) => (
            <span
              key={p.id_peserta}
              className={`text-base font-bold px-3 py-1 rounded-lg ${
                p.is_priority
                  ? 'bg-purple-100 text-purple-800 border border-purple-300'
                  : 'bg-slate-100 text-slate-700 border border-slate-300'
              }`}
            >
              {formatNomor(p)}
            </span>
          ))}
        </div>
      )}

      <p className="text-[11px] text-gray-400 mt-3">
        Peserta di sini belum di-allocate ke ruang manapun. Tombol
        <span className="font-semibold"> NEXT ALLOCATED (BATCH)</span> di panel petugas akan mengambil dari pool ini.
      </p>
    </div>
  )
}