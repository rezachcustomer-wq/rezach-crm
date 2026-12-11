import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { num } from './format'
import { Modal, arabicError } from './ui'
import { sar2 } from './Products'

// التحصيل: رصيد كل فاتورة، أعمار الديون، من نتابع اليوم، تسجيل الدفعات وكشف الحساب
type Bal = {
  order_id: string; account_id: string; order_no: string | null; order_date: string; total: number; paid: number; due: number
  last_paid_at: string | null; due_date: string; days_old: number; days_overdue: number; pay_status: 'paid' | 'partial' | 'unpaid'
}
type Pay = {
  id: string; order_id: string; account_id: string; amount: number; paid_at: string; method: string; reference: string | null
  notes: string | null; voided_at: string | null; void_reason: string | null; created_at: string
}
type Acc = { id: string; legal_name: string; phone: string | null }
type Row = { acc: Acc; due: number; overdue: number; maxLate: number; open: Bal[]; nextDue: string | null }

const METHOD: Record<string, string> = { transfer: 'تحويل بنكي', cash: 'نقدا', cheque: 'شيك', pos: 'شبكة' }
const PAY_ST: Record<string, [string, string]> = { paid: ['مسددة', 'st-active'], partial: ['سداد جزئي', 'st-paused'], unpaid: ['غير مسددة', 'st-planned'] }
const BUCKETS: [string, number, number, string][] = [['0 إلى 30 يوم', 0, 30, 'ag1'], ['31 إلى 60', 31, 60, 'ag2'], ['61 إلى 90', 61, 90, 'ag3'], ['أكثر من 90', 91, 1e9, 'ag4']]
const TABS: [string, string][] = [['follow', 'من نتابع اليوم'], ['open', 'الفواتير المفتوحة'], ['log', 'سجل الدفعات']]
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10) // توقيت الرياض

export default function Collection() {
  const [bal, setBal] = useState<Bal[]>([])
  const [pays, setPays] = useState<Pay[]>([])
  const [accs, setAccs] = useState<Record<string, Acc>>({})
  const [creditDays, setCreditDays] = useState(30)
  const [brandId, setBrandId] = useState('')
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('follow')
  const [payFor, setPayFor] = useState<{ account: string; order?: string } | null>(null)
  const [stmt, setStmt] = useState<string | null>(null)
  const [remind, setRemind] = useState<Row | null>(null)
  const [voiding, setVoiding] = useState<Pay | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [b, me, ob, op, ac, st] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.auth.getUser().then(u => supabase.from('profiles').select('role').eq('id', u.data.user?.id || '').single()),
      supabase.from('order_balance').select('*').order('order_date'),
      supabase.from('order_payments').select('*').order('paid_at', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('accounts').select('id, legal_name, phone'),
      supabase.from('settings').select('credit_days').limit(1),
    ])
    const err = [ob, op, ac].find(x => x.error)?.error
    if (err) setError(err.message)
    setBrandId(b.data?.[0]?.id || '')
    setRole((me.data as { role?: string } | null)?.role || '')
    setBal(((ob.data || []) as Bal[]).map(x => ({ ...x, total: Number(x.total), paid: Number(x.paid), due: Number(x.due), days_old: Number(x.days_old), days_overdue: Number(x.days_overdue) })))
    setPays(((op.data || []) as Pay[]).map(x => ({ ...x, amount: Number(x.amount) })))
    const am: Record<string, Acc> = {}
    for (const a of (ac.data || []) as Acc[]) am[a.id] = a
    setAccs(am)
    setCreditDays(Number((st.data?.[0] as { credit_days?: number } | undefined)?.credit_days ?? 30))
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const canPay = ['admin', 'manager', 'accountant'].includes(role)
  const canSet = ['admin', 'manager'].includes(role)
  const open = bal.filter(b => b.due > 0.005)
  const totalDue = open.reduce((s, b) => s + b.due, 0)
  const overdue = open.filter(b => b.days_overdue > 0)
  const overdueSum = overdue.reduce((s, b) => s + b.due, 0)
  const month = today().slice(0, 7)
  const live = pays.filter(p => !p.voided_at)
  const monthPaid = live.filter(p => p.paid_at.startsWith(month)).reduce((s, p) => s + p.amount, 0)
  const sales = bal.reduce((s, b) => s + b.total, 0)
  const paidAll = bal.reduce((s, b) => s + b.paid, 0)
  const name = (id: string) => accs[id]?.legal_name || '-'

  const rows: Row[] = useMemo(() => {
    const by: Record<string, Row> = {}
    for (const b of open) {
      const r = by[b.account_id] || (by[b.account_id] = { acc: accs[b.account_id] || { id: b.account_id, legal_name: '-', phone: null }, due: 0, overdue: 0, maxLate: 0, open: [], nextDue: null })
      r.due += b.due; r.open.push(b)
      if (b.days_overdue > 0) { r.overdue += b.due; r.maxLate = Math.max(r.maxLate, b.days_overdue) }
      if (!r.nextDue || b.due_date < r.nextDue) r.nextDue = b.due_date
    }
    return Object.values(by).sort((a, b) => b.overdue - a.overdue || b.maxLate - a.maxLate || b.due - a.due)
  }, [open, accs])

  async function saveDays(v: number) {
    if (!brandId || !(v >= 0 && v <= 365)) return
    const r = await supabase.from('settings').update({ credit_days: v }).eq('brand_id', brandId)
    if (r.error) { setError(arabicError(r.error.message)); return }
    await supabase.rpc('refresh_balances')
    await load()
  }

  const dueText = (r: Row) => {
    if (r.maxLate > 0) return [`متأخر ${num(r.maxLate)} يوم`, 'at_risk']
    const d = r.nextDue ? Math.round((Date.parse(r.nextDue) - Date.parse(today())) / 864e5) : 0
    return d <= 7 ? [d <= 0 ? 'يستحق اليوم' : `يستحق بعد ${num(d)} يوم`, 'declining'] : [`ضمن المهلة، يستحق بعد ${num(d)} يوم`, 'st-planned']
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>التحصيل</h1>
          <p>المتبقي على كل فاتورة بعد الدفعات. مدة السداد {num(creditDays)} يوم من تاريخ الفاتورة. المرجع الرسمي للمديونية أونكس برو</p>
        </div>
        {canPay && <button className="btn btn-sm" onClick={() => setPayFor({ account: rows[0]?.acc.id || open[0]?.account_id || '' })} disabled={!open.length}>+ تسجيل دفعة</button>}
      </header>

      {error && <div className="msg err">{error}</div>}

      <section className="kpis">
        <div className="kpi primary"><div className="label">المستحق على العملاء</div><div className="value">{sar2(totalDue)}</div><div className="sub">{num(open.length)} فاتورة مفتوحة عند {num(rows.length)} عميل</div></div>
        <div className="kpi"><div className="label">متأخر عن موعد السداد</div><div className={'value' + (overdueSum > 0 ? ' neg' : '')}>{sar2(overdueSum)}</div><div className="sub">{num(overdue.length)} فاتورة تجاوزت {num(creditDays)} يوم</div></div>
        <div className="kpi"><div className="label">المحصل هذا الشهر</div><div className="value">{sar2(monthPaid)}</div><div className="sub">{num(live.filter(p => p.paid_at.startsWith(month)).length)} دفعة</div></div>
        <div className="kpi"><div className="label">نسبة التحصيل</div><div className="value">{sales ? `⁦${(paidAll / sales * 100).toFixed(1)}%⁩` : '-'}</div><div className="sub">المحصل ÷ كل المبيعات غير الملغاة</div></div>
      </section>

      <section className="card">
        <div className="card-head"><h2>أعمار الديون</h2><span className="count">حسب عمر الفاتورة من تاريخها</span></div>
        <div className="aging">
          {BUCKETS.map(([l, a, z, c]) => {
            const v = open.filter(b => b.days_old >= a && b.days_old <= z).reduce((s, b) => s + b.due, 0)
            return (
              <div key={l} className="aging-cell">
                <span><i className={c} />{l}</span>
                <strong>{sar2(v)}</strong>
                <div className="bar"><div className={c} style={{ width: `${totalDue ? v / totalDue * 100 : 0}%` }} /></div>
              </div>
            )
          })}
        </div>
        {canSet && <div className="credit-days">
          <label htmlFor="cdays">مدة السداد المتفق عليها</label>
          <select id="cdays" value={creditDays} onChange={e => saveDays(Number(e.target.value))}>
            {[0, 7, 15, 30, 45, 60, 90].map(d => <option key={d} value={d}>{d === 0 ? 'نقدا عند الاستلام' : `${d} يوم`}</option>)}
          </select>
          <small className="hint">تطبق على كل الفواتير، وتحدد متى تصير الفاتورة متأخرة</small>
        </div>}
      </section>

      <nav className="tabs" aria-label="أقسام التحصيل">
        {TABS.map(([k, l]) => <button key={k} className={'tab' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>{l}</button>)}
      </nav>

      {loading ? <div className="loading">جاري التحميل...</div> : (<>
        {tab === 'follow' && (
          <section className="card">
            <p className="muted" style={{ margin: 0 }}>مرتبة حسب الأولوية: المتأخر أولا، ثم الأقدم، ثم الأكبر مبلغا.</p>
            {rows.length === 0 ? <div className="empty">ما فيه مبالغ مستحقة. كل الفواتير مسددة.</div> : (
              <div className="scroll"><table className="stack">
                <thead><tr><th>#</th><th>العميل</th><th>المستحق</th><th>منه متأخر</th><th>الفواتير</th><th>الحالة</th><th></th></tr></thead>
                <tbody>{rows.map((r, i) => {
                  const [t, c] = dueText(r)
                  return (
                    <tr key={r.acc.id}>
                      <td data-l="#">{num(i + 1)}</td>
                      <td data-l="العميل"><strong>{r.acc.legal_name}</strong></td>
                      <td data-l="المستحق" className="nowrap">{sar2(r.due)}</td>
                      <td data-l="منه متأخر" className={'nowrap' + (r.overdue > 0 ? ' neg-text' : '')}>{r.overdue > 0 ? sar2(r.overdue) : '-'}</td>
                      <td data-l="الفواتير">{r.open.map(b => b.order_no).join('، ')}</td>
                      <td data-l="الحالة"><span className={'pill ' + c}>{t}</span></td>
                      <td><div className="row-actions">
                        {canPay && <button className="btn-secondary btn-xs" onClick={() => setPayFor({ account: r.acc.id })}>تسجيل دفعة</button>}
                        <button className="btn-secondary btn-xs" onClick={() => setRemind(r)}>رسالة تذكير</button>
                        <button className="btn-secondary btn-xs" onClick={() => setStmt(r.acc.id)}>كشف حساب</button>
                      </div></td>
                    </tr>
                  )
                })}</tbody>
              </table></div>
            )}
          </section>
        )}

        {tab === 'open' && (
          <section className="card">
            {open.length === 0 ? <div className="empty">لا توجد فواتير مفتوحة</div> : (
              <div className="scroll"><table className="stack">
                <thead><tr><th>رقم</th><th>العميل</th><th>التاريخ</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th>يستحق في</th><th>الحالة</th><th></th></tr></thead>
                <tbody>{[...open].sort((a, b) => b.days_overdue - a.days_overdue || a.order_date.localeCompare(b.order_date)).map(b => (
                  <tr key={b.order_id}>
                    <td data-l="رقم"><strong>{b.order_no || '-'}</strong></td>
                    <td data-l="العميل">{name(b.account_id)}</td>
                    <td data-l="التاريخ" className="nowrap">{b.order_date}</td>
                    <td data-l="الإجمالي" className="nowrap">{sar2(b.total)}</td>
                    <td data-l="المدفوع" className="nowrap">{b.paid > 0 ? sar2(b.paid) : '-'}</td>
                    <td data-l="المتبقي" className="nowrap"><strong>{sar2(b.due)}</strong></td>
                    <td data-l="يستحق في" className={'nowrap' + (b.days_overdue > 0 ? ' neg-text' : '')}>{b.due_date}{b.days_overdue > 0 && <small style={{ display: 'block' }}>متأخر {num(b.days_overdue)} يوم</small>}</td>
                    <td data-l="الحالة"><span className={'pill ' + PAY_ST[b.pay_status][1]}>{PAY_ST[b.pay_status][0]}</span></td>
                    <td><div className="row-actions">{canPay && <button className="btn-secondary btn-xs" onClick={() => setPayFor({ account: b.account_id, order: b.order_id })}>تسجيل دفعة</button>}</div></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
        )}

        {tab === 'log' && (
          <section className="card">
            {pays.length === 0 ? <div className="empty">ما فيه دفعات مسجلة إلى الآن</div> : (
              <div className="scroll"><table className="stack">
                <thead><tr><th>التاريخ</th><th>العميل</th><th>الفاتورة</th><th>المبلغ</th><th>الطريقة</th><th>المرجع</th><th>الحالة</th><th></th></tr></thead>
                <tbody>{pays.map(p => (
                  <tr key={p.id} className={p.voided_at ? 'voided' : ''}>
                    <td data-l="التاريخ" className="nowrap">{p.paid_at}</td>
                    <td data-l="العميل">{name(p.account_id)}</td>
                    <td data-l="الفاتورة">{bal.find(b => b.order_id === p.order_id)?.order_no || '-'}</td>
                    <td data-l="المبلغ" className="nowrap"><strong>{sar2(p.amount)}</strong></td>
                    <td data-l="الطريقة">{METHOD[p.method] || p.method}</td>
                    <td data-l="المرجع">{p.reference || '-'}{p.notes && <small className="muted" style={{ display: 'block' }}>{p.notes}</small>}</td>
                    <td data-l="الحالة">{p.voided_at ? <span className="pill st-cancelled" title={p.void_reason || ''}>ملغاة: {p.void_reason}</span> : <span className="pill st-active">معتمدة</span>}</td>
                    <td><div className="row-actions">{canPay && !p.voided_at && <button className="btn-secondary btn-xs" onClick={() => setVoiding(p)}>إلغاء</button>}</div></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
            <p className="muted" style={{ margin: 0 }}>لا تحذف أي دفعة. الدفعة الخطأ تلغى بسبب وتبقى في السجل، وبعدها سجل الصحيحة.</p>
          </section>
        )}
      </>)}

      {payFor && <PayModal init={payFor} open={open} accs={accs} brandId={brandId} onClose={() => setPayFor(null)} onSaved={load} />}
      {stmt && <Statement acc={accs[stmt]} bal={bal.filter(b => b.account_id === stmt)} pays={live.filter(p => p.account_id === stmt)} onClose={() => setStmt(null)} />}
      {remind && <Reminder r={remind} onClose={() => setRemind(null)} />}
      {voiding && <VoidModal p={voiding} label={`${sar2(voiding.amount)} من ${name(voiding.account_id)} بتاريخ ${voiding.paid_at}`} onClose={() => setVoiding(null)} onSaved={load} />}
    </>
  )
}

// تسجيل دفعة: على فاتورة محددة، أو توزيع تلقائي على أقدم فواتير العميل
function PayModal({ init, open, accs, brandId, onClose, onSaved }: {
  init: { account: string; order?: string }; open: Bal[]; accs: Record<string, Acc>; brandId: string
  onClose: () => void; onSaved: () => Promise<void>
}) {
  const custs = [...new Set(open.map(b => b.account_id))].sort((a, b) => (accs[a]?.legal_name || '').localeCompare(accs[b]?.legal_name || '', 'ar'))
  const [acc, setAcc] = useState(init.account || custs[0] || '')
  const [order, setOrder] = useState(init.order || 'auto')
  const mine = open.filter(b => b.account_id === acc).sort((a, b) => a.order_date.localeCompare(b.order_date) || Number(a.order_no || 0) - Number(b.order_no || 0))
  const max = order === 'auto' ? mine.reduce((s, b) => s + b.due, 0) : (mine.find(b => b.order_id === order)?.due || 0)
  const [amount, setAmount] = useState(String(init.order ? (open.find(b => b.order_id === init.order)?.due || '') : ''))
  const [date, setDate] = useState(today())
  const [method, setMethod] = useState('transfer')
  const [ref, setRef] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const amt = Math.round(Number(amount || 0) * 100) / 100

  // التوزيع: الأقدم أولا
  const plan = useMemo(() => {
    if (order !== 'auto') return amt > 0 ? [{ b: mine.find(x => x.order_id === order)!, a: amt }].filter(x => x.b) : []
    let left = amt; const out: { b: Bal; a: number }[] = []
    for (const b of mine) { if (left <= 0.005) break; const a = Math.min(left, b.due); out.push({ b, a: Math.round(a * 100) / 100 }); left = Math.round((left - a) * 100) / 100 }
    return out
  }, [order, amt, mine])

  async function save() {
    if (!(amt > 0)) { setErr('اكتب مبلغ الدفعة'); return }
    if (amt > max + 0.005) { setErr(`المبلغ أكبر من المستحق (${max.toFixed(2)} ر.س)`); return }
    if (date > today()) { setErr('تاريخ الدفعة ما يكون في المستقبل'); return }
    setBusy(true); setErr('')
    const r = await supabase.from('order_payments').insert(plan.map(x => ({
      brand_id: brandId, order_id: x.b.order_id, account_id: acc, amount: x.a, paid_at: date, method,
      reference: ref.trim() || null, notes: notes.trim() || (plan.length > 1 ? `دفعة موزعة ${amt.toFixed(2)} ر.س` : null),
    })))
    if (r.error) { setBusy(false); setErr(arabicError(r.error.message)); return }
    await onSaved(); setBusy(false); onClose()
  }

  return (
    <Modal title="تسجيل دفعة" onClose={onClose}>
      <div className="form-grid">
        <label className="field full"><span>العميل<em className="req"> *</em></span>
          <select value={acc} onChange={e => { setAcc(e.target.value); setOrder('auto'); setAmount('') }}>
            {custs.map(id => <option key={id} value={id}>{accs[id]?.legal_name}</option>)}
          </select>
        </label>
        <label className="field full"><span>الفاتورة</span>
          <select value={order} onChange={e => { setOrder(e.target.value); setAmount(e.target.value === 'auto' ? '' : String(mine.find(b => b.order_id === e.target.value)?.due || '')) }}>
            <option value="auto">توزيع تلقائي على أقدم الفواتير</option>
            {mine.map(b => <option key={b.order_id} value={b.order_id}>فاتورة {b.order_no}، {b.order_date}، المتبقي {b.due.toFixed(2)}</option>)}
          </select>
          <small className="hint">المستحق: {max.toFixed(2)} ر.س</small>
        </label>
        <label className="field"><span>المبلغ<em className="req"> *</em></span>
          <input type="number" min={0} step="0.01" inputMode="decimal" value={amount} onChange={e => { setAmount(e.target.value); setErr('') }} />
          <button type="button" className="link-btn" onClick={() => setAmount(max.toFixed(2))}>سداد كامل المستحق</button>
        </label>
        <label className="field"><span>تاريخ الدفعة</span><input type="date" value={date} max={today()} onChange={e => setDate(e.target.value)} /></label>
        <label className="field"><span>طريقة الدفع</span>
          <select value={method} onChange={e => setMethod(e.target.value)}>{Object.entries(METHOD).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
        <label className="field"><span>رقم المرجع</span><input value={ref} onChange={e => setRef(e.target.value)} placeholder="رقم الحوالة أو الشيك" /></label>
        <label className="field full"><span>ملاحظة</span><input value={notes} onChange={e => setNotes(e.target.value)} /></label>
        {plan.length > 0 && <div className="full">
          <table className="mini-table totals"><tbody>
            {plan.map(x => <tr key={x.b.order_id}><td>فاتورة {x.b.order_no}{x.a >= x.b.due - 0.005 ? ' (تسدد كاملة)' : ` (يبقى ${(x.b.due - x.a).toFixed(2)})`}</td><td>{sar2(x.a)}</td></tr>)}
            <tr className="grand"><td>المتبقي على العميل بعد الدفعة</td><td>{sar2(Math.max(0, mine.reduce((s, b) => s + b.due, 0) - amt))}</td></tr>
          </tbody></table>
        </div>}
        {err && <div className="msg err full">{err}</div>}
        <div className="form-actions full">
          <button type="button" className="btn-secondary" onClick={onClose}>إلغاء</button>
          <button className="btn" disabled={busy || !plan.length} onClick={save}>{busy ? 'جاري الحفظ...' : 'حفظ الدفعة'}</button>
        </div>
      </div>
    </Modal>
  )
}

function VoidModal({ p, label, onClose, onSaved }: { p: Pay; label: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function save() {
    if (!reason.trim()) { setErr('اكتب سبب الإلغاء'); return }
    setBusy(true)
    const r = await supabase.from('order_payments').update({ voided_at: new Date().toISOString(), void_reason: reason.trim() }).eq('id', p.id)
    if (r.error) { setBusy(false); setErr(arabicError(r.error.message)); return }
    await onSaved(); setBusy(false); onClose()
  }
  return (
    <Modal title="إلغاء دفعة" onClose={onClose}>
      <div className="form-grid">
        <p className="full" style={{ margin: 0 }}>الدفعة: {label}. بعد الإلغاء يرجع المبلغ مستحق على الفاتورة، والدفعة تبقى في السجل.</p>
        <label className="field full"><span>سبب الإلغاء<em className="req"> *</em></span><input value={reason} onChange={e => setReason(e.target.value)} placeholder="مثال: المبلغ مسجل غلط" /></label>
        {err && <div className="msg err full">{err}</div>}
        <div className="form-actions full">
          <button type="button" className="btn-secondary" onClick={onClose}>رجوع</button>
          <button className="btn" disabled={busy} onClick={save}>{busy ? 'جاري الإلغاء...' : 'تأكيد إلغاء الدفعة'}</button>
        </div>
      </div>
    </Modal>
  )
}

// كشف حساب: الفواتير والدفعات بالترتيب مع الرصيد المتراكم
function Statement({ acc, bal, pays, onClose }: { acc?: Acc; bal: Bal[]; pays: Pay[]; onClose: () => void }) {
  const [msg, setMsg] = useState('')
  const lines = [
    ...bal.map(b => ({ d: b.order_date, k: 0, t: `فاتورة ${b.order_no}`, dr: b.total, cr: 0 })),
    ...pays.map(p => ({ d: p.paid_at, k: 1, t: `دفعة ${METHOD[p.method] || ''}${p.reference ? ' ' + p.reference : ''}`, dr: 0, cr: p.amount })),
  ].sort((a, b) => a.d.localeCompare(b.d) || a.k - b.k)
  let run = 0
  const rows = lines.map(l => { run = Math.round((run + l.dr - l.cr) * 100) / 100; return { ...l, run } })
  const text = [`كشف حساب ${acc?.legal_name} لدى ريزاتش`, `حتى تاريخ ${today()}`, '',
    ...rows.map(r => `${r.d} | ${r.t} | ${r.dr ? r.dr.toFixed(2) : '-'} | ${r.cr ? r.cr.toFixed(2) : '-'} | الرصيد ${r.run.toFixed(2)}`),
    '', `الرصيد المستحق: ${run.toFixed(2)} ر.س`].join('\n')
  return (
    <Modal title={`كشف حساب ${acc?.legal_name || ''}`} onClose={onClose}>
      <div className="inv">
        <div className="scroll"><table>
          <thead><tr><th>التاريخ</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={i}><td className="nowrap">{r.d}</td><td>{r.t}</td><td className="nowrap">{r.dr ? sar2(r.dr) : '-'}</td><td className="nowrap">{r.cr ? sar2(r.cr) : '-'}</td><td className="nowrap"><strong>{sar2(r.run)}</strong></td></tr>
          ))}</tbody>
        </table></div>
        <table className="mini-table totals"><tbody>
          <tr><td>إجمالي الفواتير</td><td>{sar2(bal.reduce((s, b) => s + b.total, 0))}</td></tr>
          <tr><td>إجمالي المدفوع</td><td>{sar2(pays.reduce((s, p) => s + p.amount, 0))}</td></tr>
          <tr className="grand"><td>الرصيد المستحق</td><td>{sar2(run)}</td></tr>
        </tbody></table>
        <div className="form-actions">
          <button className="btn-secondary" onClick={onClose}>إغلاق</button>
          <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(text); setMsg('تم النسخ، الصقه في واتساب') } catch { setMsg('تعذر النسخ') } }}>نسخ الكشف لواتساب</button>
        </div>
        {msg && <div className="msg ok">{msg}</div>}
      </div>
    </Modal>
  )
}

// رسالة تذكير مهذبة للعميل، تنسخ أو تفتح في واتساب إذا رقم العميل مسجل
function Reminder({ r, onClose }: { r: Row; onClose: () => void }) {
  const [msg, setMsg] = useState('')
  const late = r.maxLate > 0
  const [text, setText] = useState([
    'السلام عليكم ورحمة الله وبركاته',
    `حياكم الله ${r.acc.legal_name}، معكم ريزاتش.`,
    late ? 'نذكركم بلطف بالمبلغ المستحق على حسابكم، وقد تجاوز موعد السداد:' : 'للتذكير بالمبلغ المستحق على حسابكم:',
    ...r.open.map(b => `فاتورة ${b.order_no} بتاريخ ${b.order_date}: ${b.due.toFixed(2)} ر.س`),
    `الإجمالي: ${r.due.toFixed(2)} ر.س`,
    'نقدر تعاونكم بالسداد، ونرسل لكم بيانات الحساب البنكي عند الطلب.',
    'شاكرين لكم ثقتكم بريزاتش.',
  ].join('\n'))
  const phone = r.acc.phone
  return (
    <Modal title={`رسالة تذكير: ${r.acc.legal_name}`} onClose={onClose}>
      <div className="form-grid">
        <label className="field full"><span>نص الرسالة، عدله قبل الإرسال إذا تحتاج</span>
          <textarea rows={9} value={text} onChange={e => setText(e.target.value)} />
        </label>
        {!phone && <small className="hint full">رقم جوال العميل غير مسجل في شاشة العملاء، انسخ الرسالة وأرسلها من واتساب.</small>}
        {msg && <div className="msg ok full">{msg}</div>}
        <div className="form-actions full">
          <button className="btn-secondary" onClick={onClose}>إغلاق</button>
          <button className="btn-secondary" onClick={async () => { try { await navigator.clipboard.writeText(text); setMsg('تم النسخ') } catch { setMsg('تعذر النسخ') } }}>نسخ الرسالة</button>
          {phone && <a className="btn" href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">فتح في واتساب</a>}
        </div>
      </div>
    </Modal>
  )
}
