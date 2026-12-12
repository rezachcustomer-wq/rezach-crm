import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'

// الشريط العلوي: بحث سريع عن العملاء والطلبات، تاريخ اليوم، واسم المستخدم
type Hit = { kind: 'acc' | 'order'; id: string; title: string; sub: string }

export default function Topbar({ name, role, title, onGo }: {
  name: string; role: string; title: string; onGo: (page: string) => void
}) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const t = q.trim()
    if (t.length < 2) { setHits([]); return }
    setBusy(true)
    const id = setTimeout(async () => {
      const like = `%${t.replace(/[%_,()]/g, ' ')}%`
      const [a, o] = await Promise.all([
        supabase.from('accounts').select('id, legal_name, short_name, phone').is('deleted_at', null)
          .or(`legal_name.ilike.${like},short_name.ilike.${like},phone.ilike.${like}`).limit(6),
        supabase.from('sales_orders').select('id, order_no, order_date, total, accounts(legal_name)').is('deleted_at', null)
          .ilike('order_no', like).limit(5),
      ])
      const out: Hit[] = []
      ;(a.data || []).forEach((r: { id: string; legal_name: string; short_name: string | null; phone: string | null }) =>
        out.push({ kind: 'acc', id: r.id, title: r.legal_name, sub: r.phone || r.short_name || 'عميل' }))
      ;(o.data || []).forEach((r: unknown) => {
        const x = r as { id: string; order_no: string; order_date: string; total: number; accounts: { legal_name: string } | null }
        out.push({ kind: 'order', id: x.id, title: `طلب ${x.order_no}`, sub: `${x.accounts?.legal_name || ''} · ${x.order_date}` })
      })
      setHits(out); setBusy(false); setOpen(true)
    }, 250)
    return () => clearTimeout(id)
  }, [q])

  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const pick = (h: Hit) => {
    if (h.kind === 'acc') { sessionStorage.setItem('rz-cust-q', h.title); onGo('accounts') }
    else { sessionStorage.setItem('rz-open-order', h.id); onGo('orders') }
    setQ(''); setHits([]); setOpen(false)
  }

  const today = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())
  const initials = (name || '؟').trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0)).join(' ')

  return (
    <div className="topbar">
      <div className="tb-crumb"><span>ريزاتش</span><i aria-hidden="true">/</i><strong>{title}</strong></div>
      <div className="tb-search" ref={box}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M20 20l-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        <input type="search" value={q} onChange={e => setQ(e.target.value)} onFocus={() => hits.length && setOpen(true)}
          onKeyDown={e => { if (e.key === 'Enter' && hits[0]) pick(hits[0]); if (e.key === 'Escape') setOpen(false) }}
          placeholder="ابحث عن عميل أو رقم طلب" aria-label="بحث في النظام" />
        {open && q.trim().length >= 2 && (
          <div className="tb-results" role="listbox">
            {busy && !hits.length && <div className="tb-empty">جاري البحث...</div>}
            {!busy && !hits.length && <div className="tb-empty">ما لقينا نتائج لـ "{q.trim()}"</div>}
            {hits.map(h => (
              <button key={h.kind + h.id} type="button" role="option" aria-selected="false" onClick={() => pick(h)}>
                <span className={'tb-tag ' + h.kind}>{h.kind === 'acc' ? 'عميل' : 'طلب'}</span>
                <span className="tb-txt"><b>{h.title}</b><small>{h.sub}</small></span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="tb-end">
        <span className="tb-date">{today}</span>
        <span className="tb-user"><span className="tb-av" aria-hidden="true">{initials}</span><span><b>{name}</b><small>{role}</small></span></span>
      </div>
    </div>
  )
}
