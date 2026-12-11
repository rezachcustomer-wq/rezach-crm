import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'

// المساعد الذكي: زر عائم يفتح محادثة. يحلل أرقام النظام ويقترح فقط، ولا ينفذ أي تعديل
type Msg = { role: 'user' | 'assistant'; content: string }
const QS = {
  sales: ['من أفضل العملاء وأقلهم ربحية؟', 'كم ديوننا الآن ومن نتابع أول؟', 'كم يكفي المخزون وهل نطلب الآن؟', 'أي عميل نرفع سعره وأي عميل نكافئه؟', 'كيف نرفع الأرباح هذا الشهر؟', 'من العملاء المتوقفين وكيف نرجعهم؟'],
  marketing: ['اكتب 5 نصوص إعلان سناب للبوكس الكبير', 'اقترح 10 أفكار فيديو تيك توك من 7 ثواني', 'اكتب تكليف لصانع محتوى متوسط', 'حلل أرقام الحملات وقل لي وش أوقف ووش أضاعف', 'خطة محتوى أسبوع العد التنازلي لرمضان'],
}
// أقصى طول رابط نرسله لـ Claude.ai، وأي سؤال أطول يُنسخ للحافظة
const URL_MAX = 60000
const ERR: Record<string, string> = {
  NO_KEY: 'المساعد يحتاج مفتاح Claude. أضفه مرة وحدة في إعدادات Supabase باسم ANTHROPIC_API_KEY.',
  RATE_LIMIT: 'كثرت الأسئلة في وقت قصير. انتظر دقيقة وجرب.',
  BAD_KEY: 'مفتاح Claude غير صحيح أو ما فيه رصيد. راجعه في console.anthropic.com.',
  UNAUTHORIZED: 'انتهت الجلسة. سجل دخول من جديد.',
}

export default function Assistant() {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'sales' | 'marketing'>('sales')
  const [chats, setChats] = useState<Record<string, Msg[]>>({ sales: [], marketing: [] })
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState('')
  const [copyMsg, setCopyMsg] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const chat = chats[mode]

  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }) }, [chat, busy])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const o = () => setOpen(true)
    window.addEventListener('keydown', k); window.addEventListener('open-assistant', o)
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('open-assistant', o) }
  }, [])

  async function ask(text: string) {
    const t = text.trim()
    if (!t || busy) return
    // نفتح التبويب لحظة الضغط حتى لا يمنعه المتصفح، ثم نوجهه لـ Claude بعد تجهيز البيانات
    const w = window.open('', '_blank')
    const next: Msg[] = [...chat, { role: 'user', content: t }]
    setChats({ ...chats, [mode]: next }); setQ(''); setBusy(true)
    const { data, error } = await supabase.functions.invoke('assistant', { body: { mode, export: true } })
    const prompt = (data as { prompt?: string } | null)?.prompt
    let reply: string
    if (prompt) {
      const full = prompt + '\n\nسؤالي:\n' + t
      let copied = false
      try { await navigator.clipboard.writeText(full); copied = true } catch { /* المتصفح رفض النسخ */ }
      const url = 'https://claude.ai/new?q=' + encodeURIComponent(full)
      const fits = url.length <= URL_MAX
      const target = fits ? url : 'https://claude.ai/new'
      if (w) w.location.href = target; else window.open(target, '_blank')
      setLast(full)
      reply = fits
        ? 'فتحت لك Claude في تبويب جديد، والسؤال مع أرقام النظام مكتوب جاهز. اضغط إرسال هناك. إذا ظهر الصندوق فاضي، اضغط زر نسخ السؤال تحت والصقه.'
        : copied
          ? 'فتحت لك Claude في تبويب جديد ونسخت السؤال مع أرقام النظام. الصقه بـ Ctrl+V واضغط إرسال.'
          : 'فتحت لك Claude في تبويب جديد. اضغط زر نسخ السؤال تحت، والصقه هناك واضغط إرسال.'
    } else {
      w?.close()
      let code = (data as { error?: string } | null)?.error || ''
      try { const ctx = (error as { context?: Response } | null)?.context; if (ctx) code = ((await ctx.json()) as { error?: string }).error || code } catch { /* تجاهل */ }
      reply = ERR[code] || 'تعذر تجهيز البيانات الحين. جرب بعد شوي.'
    }
    setChats(c => ({ ...c, [mode]: [...next, { role: 'assistant', content: reply }] }))
    setBusy(false)
  }

  async function copyLast() {
    try { await navigator.clipboard.writeText(last); setCopyMsg('تم النسخ') } catch { setCopyMsg('ما قدرت أنسخ') }
    setTimeout(() => setCopyMsg(''), 2000)
  }

  return (
    <>
      {!open && <button className="fab" onClick={() => setOpen(true)} aria-label="المساعد الذكي">✧ المساعد الذكي</button>}
      {open && (
        <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setOpen(false) }}>
          <div className="modal assistant" role="dialog" aria-modal="true" aria-label="المساعد الذكي">
            <div className="modal-head">
              <h2>المساعد الذكي</h2>
              <button className="icon-btn" onClick={() => setOpen(false)} aria-label="إغلاق">×</button>
            </div>
            <div className="seg" role="group" aria-label="نوع المساعد">
              <button className={mode === 'sales' ? 'on' : ''} onClick={() => setMode('sales')}>المبيعات والأرباح</button>
              <button className={mode === 'marketing' ? 'on' : ''} onClick={() => setMode('marketing')}>التسويق والمحتوى</button>
            </div>
            <p className="muted" style={{ margin: 0 }}>يجهز سؤالك مع أرقام النظام الحقيقية ويفتحه في Claude باشتراكك الحالي، بدون أي تكلفة إضافية. يقترح فقط ولا يعدل شي.</p>
            <div className="chips">{QS[mode].map(x => <button key={x} className="chip" disabled={busy} onClick={() => ask(x)}>{x}</button>)}</div>
            <div className="chat" ref={box} aria-live="polite">
              {chat.length === 0 && <div className="empty">اختر سؤال جاهز أو اكتب سؤالك.</div>}
              {chat.map((m, i) => <div key={i} className={'bubble ' + (m.role === 'user' ? 'u' : 'a')}>{m.content}</div>)}
              {busy && <div className="bubble a muted">جاري تجهيز البيانات...</div>}
            </div>
            <form className="ask" onSubmit={e => { e.preventDefault(); ask(q) }}>
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="اكتب سؤالك..." aria-label="سؤالك" />
              <button className="btn btn-sm" disabled={busy || !q.trim()}>إرسال</button>
              {last && <button type="button" className="btn-secondary btn-sm" onClick={copyLast}>{copyMsg || 'نسخ السؤال'}</button>}
              <button type="button" className="btn-secondary btn-sm" onClick={() => setChats({ ...chats, [mode]: [] })}>محادثة جديدة</button>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
