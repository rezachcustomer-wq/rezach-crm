import { useState, type FormEvent } from 'react'
import { supabase } from './supabase'

export default function SetPassword({ onDone }: { onDone: () => void }) {
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setErr('')
    if (p1.length < 8) return setErr('كلمة المرور لازم تكون 8 خانات أو أكثر')
    if (p1 !== p2) return setErr('كلمتا المرور غير متطابقتين')
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: p1 })
    setBusy(false)
    if (error) return setErr(error.message)
    onDone()
  }

  return (
    <div className="auth">
      <form onSubmit={submit}>
        <img src="/logo.png" alt="ريزاتش REZACH" />
        <h1>اختر كلمة المرور</h1>
        <p>بتستخدمها كل مرة تدخل النظام</p>
        <label className="field">كلمة المرور الجديدة
          <input className="ltr" type="password" required autoComplete="new-password" value={p1} onChange={e => setP1(e.target.value)} />
        </label>
        <label className="field">أعد كتابتها
          <input className="ltr" type="password" required autoComplete="new-password" value={p2} onChange={e => setP2(e.target.value)} />
        </label>
        {err && <div className="msg err">{err}</div>}
        <button className="btn" disabled={busy}>{busy ? 'لحظة...' : 'حفظ والدخول'}</button>
      </form>
    </div>
  )
}
