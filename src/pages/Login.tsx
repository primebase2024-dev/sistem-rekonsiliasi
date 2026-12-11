import { useState, type FormEvent, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'

export function Login() {
  const { user } = useAuth()
  const navigate = useNavigate()
  
  // Jika sudah login, langsung lempar ke Home
  useEffect(() => {
    if (user) navigate('/')
  }, [user, navigate])

  const [mode, setMode] = useState<'password' | 'magic'>('password')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  
  // ✅ SATUKAN STATE: hanya satu formData untuk semua field
  const [formData, setFormData] = useState({ email: '', password: '' })
  const [showPassword, setShowPassword] = useState(false)

  // Mode 1: Login dengan Password (Normal)
  async function handlePasswordLogin(e: FormEvent) {
    e.preventDefault()
    setLoading(true)
    setMessage('')

    // ✅ VALIDASI: Password tidak boleh kosong
    if (!formData.password) {
      setMessage('❌ Password tidak boleh kosong.')
      setLoading(false)
      return
    }

    const { error } = await supabase.auth.signInWithPassword({
      email: formData.email,
      password: formData.password,  // ✅ Sekarang benar-benar terisi!
    })

    if (error) {
      setMessage('❌ ' + error.message)
    } else {
      setMessage('✅ Login berhasil! Mengalihkan...')
      setTimeout(() => navigate('/'), 1000)
    }
    setLoading(false)
  }

  // Mode 2: Kirim Magic Link (Dengan Validasi Keamanan)
  async function handleMagicLink(e: FormEvent) {
    e.preventDefault()
    setLoading(true)
    setMessage('')

    // LANGKAH 1: CEK APAKAH EMAIL TERDAFTAR DI SISTEM
    const { data: profile } = await supabase
      .from('profiles')
      .select('id')
      .eq('email', formData.email)
      .maybeSingle()

    const { data: invite } = await supabase
      .from('user_invites')
      .select('id')
      .eq('email', formData.email)
      .eq('status', 'PENDING')
      .maybeSingle()

    // JIKA EMAIL TIDAK DIKETAHUI DI SISTEM, TOLAK
    if (!profile && !invite) {
      setMessage('❌ Email ini tidak terdaftar di sistem.\n\nSilakan hubungi Admin Paroki untuk mendapatkan undangan terlebih dahulu.')
      setLoading(false)
      return
    }

    // LANGKAH 2: JIKA EMAIL VALID, KIRIM MAGIC LINK
    const { error } = await supabase.auth.signInWithOtp({
      email: formData.email,
      options: {
        emailRedirectTo: window.location.origin + '/' 
      }
    })

    if (error) {
      setMessage('❌ ' + error.message)
    } else {
      setMessage(`✅ Link berhasil dikirim ke ${formData.email}!\nSilakan cek email Anda dan klik link yang masuk.`)
    }
    setLoading(false)
  }

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-xl shadow-lg p-8 space-y-6">
        <div className="text-center">
          <h1 className="text-3xl font-bold text-indigo-700">SAR</h1>
          <h2 className="text-xl font-semibold text-gray-800 mt-2">Masuk ke Sistem</h2>
        </div>

        {/* Toggle Mode */}
        <div className="flex bg-gray-100 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => { setMode('password'); setMessage('') }}
            className={`flex-1 py-2 text-sm font-medium rounded-md transition ${
              mode === 'password' ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Pakai Password
          </button>
          <button
            type="button"
            onClick={() => { setMode('magic'); setMessage('') }}
            className={`flex-1 py-2 text-sm font-medium rounded-md transition ${
              mode === 'magic' ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Kirim Link Email
          </button>
        </div>

        {message && (
          <div className={`p-3 rounded-lg text-sm text-center whitespace-pre-line ${
            message.includes('❌') ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'
          }`}>
            {message}
          </div>
        )}

        {/* Form Password */}
        {mode === 'password' && (
          <form onSubmit={handlePasswordLogin} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
              <input
                required type="email"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                value={formData.email} 
                onChange={e => setFormData({...formData, email: e.target.value})}
              />
            </div>
            
            {/* ✅ PERBAIKAN: Gunakan formData.password */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Password</label>
              <div className="relative mt-1">
                <input
                  type={showPassword ? "text" : "password"}
                  value={formData.password}
                  onChange={(e) => setFormData({...formData, password: e.target.value})}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 pr-10 focus:ring-2 focus:ring-indigo-500 outline-none"
                  placeholder="Masukkan password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700 focus:outline-none"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                </button>
              </div>
            </div>

            <button
              type="submit" disabled={loading}
              className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-300 text-white font-bold py-3 rounded-lg transition"
            >
              {loading ? 'Memproses...' : 'Masuk'}
            </button>
          </form>
        )}

        {/* Form Magic Link */}
        {mode === 'magic' && (
          <form onSubmit={handleMagicLink} className="space-y-4">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-sm text-blue-800">
              💡 <strong>Gunakan ini jika:</strong><br/>
              1. Anda baru diundang Admin dan belum mengatur password.<br/>
              2. Anda lupa password Anda.
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Email Anda</label>
              <input
                required type="email"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                placeholder="contoh: nama@paroki.com"
                value={formData.email} 
                onChange={e => setFormData({...formData, email: e.target.value})}
              />
            </div>
            <button
              type="submit" disabled={loading}
              className="w-full bg-green-600 hover:bg-green-700 disabled:bg-gray-300 text-white font-bold py-3 rounded-lg transition"
            >
              {loading ? 'Mengirim Email...' : 'Kirim Link Login ke Email'}
            </button>
          </form>
        )}

        <div className="text-center text-sm text-gray-600 pt-2 border-t">
          Belum punya akun? Hubungi Administrator Paroki untuk diundang.
        </div>
      </div>
    </div>
  )
}

// Komponen Ikon Mata
function EyeIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  )
}

function EyeOffIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88" />
    </svg>
  )
}