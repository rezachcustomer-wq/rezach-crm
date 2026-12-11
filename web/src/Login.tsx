import { useState, type FormEvent } from 'react'
import { supabase } from './supabase'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'login' | 'forgot'>('login')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setErr(''); setOk(''); setBusy(true)
    if (mode === 'login') {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (error) setErr(error.message.includes('Invalid') ? 'الإيميل أو كلمة المرور غير صحيحة' : error.message)
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
      if (error) setErr(error.message)
      else setOk('أرسلنا رابط تعيين كلمة المرور إلى إيميلك. افتحه من نفس الجهاز.')
    }
    setBusy(false)
  }

  return (
    <div className="auth">
      <form onSubmit={submit}>
        <img src="/logo.png" alt="ريزاتش REZACH" />
        <h1>{mode === 'login' ? 'تسجيل الدخول' : 'تعيين كلمة المرور'}</h1>
        <p>{mode === 'login' ? 'نظام إدارة المبيعات والعملاء' : 'اكتب إيميلك، وبيوصلك رابط تختار منه كلمة مرور جديدة'}</p>
        <label className="field">الإيميل
          <input className="ltr" type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
        </label>
        {mode === 'login' && (
          <label className="field">كلمة المرور
            <input className="ltr" type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
          </label>
        )}
        {err && <div className="msg err">{err}</div>}
        {ok && <div className="msg ok">{ok}</div>}
        <button className="btn" disabled={busy}>{busy ? 'لحظة...' : mode === 'login' ? 'دخول' : 'أرسل الرابط'}</button>
        <div className="center-link">
          <a href="#" onClick={e => { e.preventDefault(); setMode(mode === 'login' ? 'forgot' : 'login'); setErr(''); setOk('') }}>
            {mode === 'login' ? 'أول مرة تدخل أو نسيت كلمة المرور؟' : 'رجوع لتسجيل الدخول'}
          </a>
        </div>
      </form>
    </div>
  )
}
