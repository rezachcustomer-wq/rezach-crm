import { DeleteDialog } from './Danger'
import { ProductName, ProductThumb } from './Thumb'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './supabase'
import { num } from './format'
import { Modal, arabicError } from './ui'
import { VAT, sar2 } from './Products'

// الطلبات والفواتير. الإجمالي شامل الضريبة دائما. الربح بالريال في خانة، والهامش في خانة منفصلة
type Item = { id: string; product_id: string; qty: number; unit_price: number; unit_cost: number; products: { name: string; sku: string } | null }
type Order = {
  id: string; order_no: string | null; account_id: string; order_date: string; status: string; vat_mode: 'in' | 'ex'
  total: number; onyx_invoice_no: string | null; notes: string | null; source: string
  accounts: { legal_name: string; customer_type: string } | null; order_items: Item[]
}
type Profit = { order_id: string; profit: number; net_total: number; vat_amount: number; margin: number | null }
type Acc = { id: string; legal_name: string; vat_mode: 'in' | 'ex'; customer_type: string }
type Prod = { id: string; name: string; sku: string; unit_cost: number; min_price: number; pieces_per_carton: number | null }

const STATUS: Record<string, [string, string]> = {
  new: ['مؤكد', 'st-planned'], preparing: ['قيد التجهيز', 'st-planned'], shipping: ['في الطريق', 'st-paused'],
  delivered: ['تم التوصيل', 'st-active'], cancelled: ['ملغي', 'st-cancelled'],
}
const PAY: Record<string, [string, string]> = { paid: ['مسددة', 'st-active'], partial: ['جزئي', 'st-paused'], unpaid: ['غير مسددة', 'st-planned'] }
const MIN_WHOLESALE = 500
export const pct2 = (r: number | null) => r == null ? '-' : `⁦${(r * 100).toFixed(2)}%⁩`

export default function Orders() {
  const [orders, setOrders] = useState<Order[]>([])
  const [profit, setProfit] = useState<Record<string, Profit>>({})
  const [accounts, setAccounts] = useState<Acc[]>([])
  const [products, setProducts] = useState<Prod[]>([])
  const [special, setSpecial] = useState<Record<string, number>>({})
  const [stock, setStock] = useState<Record<string, number>>({})
  const [brandId, setBrandId] = useState('')
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  const [inv, setInv] = useState<Order | null>(null)
  const [creating, setCreating] = useState(false)
  const [del, setDel] = useState<Order | null>(null)
  const [note, setNote] = useState('')
  const [paid, setPaid] = useState<Record<string, { paid: number; due: number; st: string }>>({})

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [b, me, o, p, a, pr, cp, st, ob] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.auth.getUser().then(u => supabase.from('profiles').select('role').eq('id', u.data.user?.id || '').single()),
      supabase.from('sales_orders').select('id, order_no, account_id, order_date, status, vat_mode, total, onyx_invoice_no, notes, source, accounts(legal_name, customer_type), order_items(id, product_id, qty, unit_price, unit_cost, products(name, sku))').is('deleted_at', null).order('order_date', { ascending: false }),
      supabase.from('order_profit').select('order_id, profit, net_total, vat_amount, margin'),
      supabase.from('accounts').select('id, legal_name, vat_mode, customer_type').order('legal_name'),
      supabase.from('products').select('id, name, sku, unit_cost, min_price, pieces_per_carton').is('deleted_at', null).order('sku'),
      supabase.from('customer_prices').select('account_id, product_id, price'),
      supabase.from('product_stock').select('product_id, available'),
      supabase.from('order_balance').select('order_id, paid, due, pay_status'),
    ])
    setBrandId(b.data?.[0]?.id || '')
    setRole((me.data as { role?: string } | null)?.role || '')
    const err = [o, p].find(x => x.error)?.error
    if (err) setError(err.message)
    setOrders(((o.data || []) as unknown as Order[]).map(x => ({ ...x, total: Number(x.total), order_items: x.order_items.map(i => ({ ...i, qty: Number(i.qty), unit_price: Number(i.unit_price), unit_cost: Number(i.unit_cost) })) })))
    const pm: Record<string, Profit> = {}
    for (const x of (p.data || []) as Profit[]) pm[x.order_id] = { ...x, profit: Number(x.profit), net_total: Number(x.net_total), vat_amount: Number(x.vat_amount), margin: x.margin == null ? null : Number(x.margin) }
    setProfit(pm)
    setAccounts((a.data || []) as Acc[])
    setProducts(((pr.data || []) as Prod[]).map(x => ({ ...x, unit_cost: Number(x.unit_cost), min_price: Number(x.min_price) })))
    const sp: Record<string, number> = {}
    for (const x of (cp.data || []) as { account_id: string; product_id: string; price: number }[]) sp[x.account_id + ':' + x.product_id] = Number(x.price)
    setSpecial(sp)
    const sm: Record<string, number> = {}
    for (const x of (st.data || []) as { product_id: string; available: number }[]) sm[x.product_id] = Number(x.available)
    setStock(sm)
    const bm: Record<string, { paid: number; due: number; st: string }> = {}
    for (const x of (ob.data || []) as { order_id: string; paid: number; due: number; pay_status: string }[]) bm[x.order_id] = { paid: Number(x.paid), due: Number(x.due), st: x.pay_status }
    setPaid(bm)
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    const id = sessionStorage.getItem('rz-open-order')
    const o = id && orders.find(x => x.id === id)
    if (o) { sessionStorage.removeItem('rz-open-order'); setInv(o) }
  }, [orders])

  const canEdit = ['admin', 'manager'].includes(role)
  // المندوب المطلع يسجل فواتير جديدة فقط
  const canCreate = canEdit || role === 'viewer'
  const live = orders.filter(o => o.status !== 'cancelled')
  const list = useMemo(() => orders.filter(o => filter === 'all' || o.status === filter)
    .sort((a, b) => b.order_date.localeCompare(a.order_date) || Number(b.order_no || 0) - Number(a.order_no || 0)), [orders, filter])

  const sales = live.reduce((s, o) => s + o.total, 0)
  const prof = live.reduce((s, o) => s + (profit[o.id]?.profit || 0), 0)
  const vat = live.reduce((s, o) => s + (profit[o.id]?.vat_amount || 0), 0)
  const unpaid = live.reduce((s, o) => s + (paid[o.id]?.due ?? o.total), 0)

  async function setStatus(o: Order, status: string) {
    const r = await supabase.from('sales_orders').update({ status }).eq('id', o.id)
    if (r.error) { setError(arabicError(r.error.message)); return }
    await load()
  }

  const [q, setQ] = useState('')
  const [pay, setPay] = useState('all')
  const shown = list.filter(o => {
    const t = q.trim()
    if (t && !(`${o.order_no || ''} ${o.onyx_invoice_no || ''} ${o.accounts?.legal_name || ''}`.includes(t))) return false
    if (pay !== 'all' && (o.status === 'cancelled' || (paid[o.id]?.st || 'unpaid') !== pay)) return false
    return true
  })
  const shownLive = shown.filter(o => o.status !== 'cancelled')
  const shownSales = shownLive.reduce((s, o) => s + o.total, 0)
  const shownProf = shownLive.reduce((s, o) => s + (profit[o.id]?.profit || 0), 0)
  const shownDue = shownLive.reduce((s, o) => s + (paid[o.id]?.due ?? o.total), 0)
  const counts: Record<string, number> = { all: orders.length }
  orders.forEach(o => { counts[o.status] = (counts[o.status] || 0) + 1 })
  const paidAmt = sales - unpaid

  return (
    <>
      <header className="page-head">
        <div>
          <h1>الطلبات والفواتير</h1>
          <p>كل المبالغ شاملة ضريبة القيمة المضافة 15%</p>
        </div>
        {canCreate && <button className="btn btn-sm" onClick={() => setCreating(true)}>+ طلب جديد</button>}
      </header>

      {error && <div className="msg err">{error}</div>}
      {note && <div className="msg ok">{note}</div>}

      <section className="kpis kpis-tiered" aria-label="ملخص الطلبات">
        <div className="kpi primary"><div className="label">المبيعات</div><div className="value">{sar2(sales)}</div><div className="sub">{num(live.length)} طلب غير ملغي</div></div>
        <div className="kpi"><div className="label">صافي الربح</div><div className="value">{sar2(prof)}</div><div className="sub">هامش {pct2(sales ? prof / sales : 0)} من المبيعات</div></div>
        <div className="kpi"><div className="label">المتبقي على العملاء</div>{unpaid > 0.005 ? <div className="value neg">{sar2(unpaid)}</div> : <div className="value nil">كل الفواتير مسددة</div>}
          <div className="bar"><div style={{ width: `${sales ? Math.min(100, paidAmt / sales * 100) : 0}%` }} /></div>
          <div className="sub">محصل {sar2(paidAmt)} · {sales ? pct2(paidAmt / sales) : '0%'}</div></div>
        <div className="kpi"><div className="label">عدد الطلبات</div><div className="value">{num(live.length)}</div><div className="sub">{num(counts.cancelled || 0)} ملغي</div></div>
        <div className="kpi"><div className="label">متوسط الفاتورة</div><div className="value">{sar2(live.length ? sales / live.length : 0)}</div><div className="sub">للطلب الواحد</div></div>
        <div className="kpi"><div className="label">هامش الربح</div><div className="value">{pct2(sales ? prof / sales : 0)}</div><div className="sub">الربح ÷ الفاتورة شامل الضريبة</div></div>
        <div className="kpi"><div className="label">ضريبة القيمة المضافة</div><div className="value">{sar2(vat)}</div><div className="sub">ضمن المبيعات، ليست ربحا</div></div>
      </section>

      <section className="card orders-card">
        <div className="ord-tools">
          <div className="ord-search">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M20 20l-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="رقم الطلب أو اسم العميل" aria-label="بحث في الطلبات" />
          </div>
          <div className="seg" role="group" aria-label="الحالة">
            {[['all', 'الكل'], ['new', 'مؤكد'], ['delivered', 'تم التوصيل'], ['cancelled', 'ملغي']].map(([v, l]) => (
              <button key={v} className={filter === v ? 'on' : ''} onClick={() => setFilter(v)}>{l} <span className="seg-n">{num(counts[v] || 0)}</span></button>
            ))}
          </div>
          <label className="ord-pay"><span>السداد</span>
            <select value={pay} onChange={e => setPay(e.target.value)}>
              <option value="all">الكل</option><option value="unpaid">غير مسددة</option><option value="partial">جزئي</option><option value="paid">مسددة</option>
            </select>
          </label>
        </div>
        {loading ? <div className="loading">جاري تحميل الطلبات...</div> : shown.length === 0 ? <div className="empty">ما فيه طلبات تطابق البحث</div> : (
          <div className="scroll"><table className="stack ord-table">
            <thead><tr><th>الطلب</th><th>العميل</th><th>الأصناف</th><th className="n">الإجمالي</th><th className="n">الربح</th><th>الحالة</th><th>السداد</th><th></th></tr></thead>
            <tbody>{shown.map(o => {
              const p = profit[o.id]
              const st = STATUS[o.status] || [o.status, '']
              const b = paid[o.id]
              const ps = PAY[b?.st || 'unpaid']
              return (
                <tr key={o.id} className={o.status === 'cancelled' ? 'is-cancelled' : ''}>
                  <td data-l="الطلب"><button className="ord-no" onClick={() => setInv(o)}>{o.order_no || '-'}</button><small className="ord-date">{o.order_date}</small>{o.onyx_invoice_no && <span className="code-tag">{o.onyx_invoice_no}</span>}</td>
                  <td data-l="العميل"><span className="ord-cust">{o.accounts?.legal_name}</span></td>
                  <td data-l="الأصناف"><div className="ord-items">{o.order_items.map(i => (
                    <span key={i.id} className="ord-item" title={i.products?.name || ''}><ProductThumb name={i.products?.name} sku={i.products?.sku} size={26} /><em>{(i.products?.name || '').replace('ريزاتش ', '')}</em><b>{num(i.qty)}</b></span>
                  ))}</div></td>
                  <td data-l="الإجمالي" className="n nowrap"><strong>{sar2(o.total)}</strong></td>
                  <td data-l="الربح" className="n nowrap">{p ? <>{sar2(p.profit)}<small className="ord-sub">هامش {pct2(p.margin ?? null)}</small></> : '-'}</td>
                  <td data-l="الحالة"><span className={'pill ' + st[1]}>{st[0]}</span></td>
                  <td data-l="السداد">{o.status === 'cancelled' ? '-' : <><span className={'pill ' + ps[1]}>{ps[0]}</span>{b && b.due > 0.005 && b.st === 'partial' && <small className="ord-sub">باقي {sar2(b.due)}</small>}</>}</td>
                  <td><div className="row-actions">
                    <button className="btn-secondary btn-xs" onClick={() => setInv(o)}>الفاتورة</button>
                    {canEdit && <RowMenu>
                      {o.status === 'new' && <button onClick={() => setStatus(o, 'delivered')}>تم التوصيل</button>}
                      {o.status !== 'cancelled' && <CancelBtn onConfirm={() => setStatus(o, 'cancelled')} />}
                      <button className="danger" onClick={() => setDel(o)}>حذف الطلب</button>
                    </RowMenu>}
                  </div></td>
                </tr>
              )
            })}</tbody>
            <tfoot><tr>
              <td colSpan={3}>إجمالي {num(shownLive.length)} طلب{shown.length !== shownLive.length ? ` (بدون ${num(shown.length - shownLive.length)} ملغي)` : ''}</td>
              <td className="n nowrap"><strong>{sar2(shownSales)}</strong></td>
              <td className="n nowrap">{sar2(shownProf)}<small className="ord-sub">هامش {pct2(shownSales ? shownProf / shownSales : null)}</small></td>
              <td colSpan={3}>{shownDue > 0.005 ? <>متبقي {sar2(shownDue)}</> : 'كلها مسددة'}</td>
            </tr></tfoot>
          </table></div>
        )}
        <p className="hint" style={{ margin: 0 }}>الربح = صافي السعر بدون ضريبة ناقص التكلفة. الهامش = الربح ÷ إجمالي الفاتورة شامل الضريبة. الإلغاء يرجع الكميات للمخزون ويبقى الطلب في السجل. الحذف يمسح الطلب ودفعاته نهائيا، وللمدير فقط.</p>
      </section>

      {del && <DeleteDialog
        title={'حذف الطلب ' + (del.order_no || '')}
        summary={<>طلب {del.accounts?.legal_name} بتاريخ {del.order_date} بإجمالي {sar2(del.total)}{(paid[del.id]?.paid || 0) > 0 ? <> وعليه دفعات {sar2(paid[del.id].paid)}</> : null}. ينحذف مع أصنافه ودفعاته.</>}
        onClose={() => setDel(null)}
        onConfirm={async reason => {
          const r = await supabase.rpc('delete_orders', { p_ids: [del.id], p_reason: reason })
          if (r.error) return arabicError(r.error.message)
          setDel(null); setNote('تم حذف الطلب ' + (del.order_no || '')); setTimeout(() => setNote(''), 3000)
          await load()
          return null
        }} />}
      {inv && <Invoice o={inv} p={profit[inv.id]} b={paid[inv.id]} onClose={() => setInv(null)} />}
      {creating && <NewOrder accounts={accounts} products={products} special={special} stock={stock} brandId={brandId}
        nextNo={String(Math.max(1000, ...orders.map(o => Number(o.order_no) || 0)) + 1)}
        onClose={() => setCreating(false)} onSaved={load} />}
    </>
  )
}

function RowMenu({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  return (
    <div className="rmenu" ref={ref}>
      <button className="btn-secondary btn-xs rmenu-btn" aria-label="خيارات أخرى" aria-expanded={open} onClick={() => setOpen(!open)}>⋯</button>
      {open && <div className="rmenu-list" onClick={() => setOpen(false)}>{children}</div>}
    </div>
  )
}

function CancelBtn({ onConfirm }: { onConfirm: () => void }) {
  const [ask, setAsk] = useState(false)
  return ask
    ? <button className="btn-secondary btn-xs danger" onClick={onConfirm}>تأكيد الإلغاء؟</button>
    : <button className="btn-secondary btn-xs" onClick={e => { e.stopPropagation(); setAsk(true) }}>إلغاء الطلب</button>
}

// الفاتورة الداخلية: السعر قبل الضريبة، الضريبة منفصلة، الربح والهامش
function Invoice({ o, p, b, onClose }: { o: Order; p?: Profit; b?: { paid: number; due: number }; onClose: () => void }) {
  const ex = o.vat_mode === 'ex'
  const net = (price: number) => ex ? price : price / VAT
  const [copied, setCopied] = useState('')
  const text = [`فاتورة ريزاتش رقم ${o.order_no}`, `التاريخ: ${o.order_date}`, `العميل: ${o.accounts?.legal_name}`,
    ...o.order_items.map(i => `${i.products?.name} × ${i.qty} = ${(i.qty * i.unit_price * (ex ? VAT : 1)).toFixed(2)} ر.س`),
    `الإجمالي: ${o.total.toFixed(2)} ر.س شامل الضريبة`, ...(b && b.paid > 0 ? [`المدفوع: ${b.paid.toFixed(2)} ر.س`, `المتبقي: ${b.due.toFixed(2)} ر.س`] : [])].join('\n')
  return (
    <Modal title={`فاتورة داخلية رقم ${o.order_no}`} onClose={onClose}>
      <div className="inv">
        <div className="inv-head">
          <div className="inv-brand"><img src="/logo.png" alt="ريزاتش REZACH" /><small className="muted">فاتورة داخلية، المرجع الرسمي فاتورة أونكس برو</small></div>
          <div><span className="inv-pills"><span className={'pill ' + (STATUS[o.status] || ['', ''])[1]}>{(STATUS[o.status] || [o.status])[0]}</span>{o.status !== 'cancelled' && <span className={'pill ' + PAY[b?.due != null && b.due <= 0.005 ? 'paid' : (b?.paid || 0) > 0 ? 'partial' : 'unpaid'][1]}>{PAY[b?.due != null && b.due <= 0.005 ? 'paid' : (b?.paid || 0) > 0 ? 'partial' : 'unpaid'][0]}</span>}</span><span>التاريخ: {o.order_date}</span><span>العميل: <strong>{o.accounts?.legal_name}</strong></span>{o.onyx_invoice_no && <span>أونكس: <span className="ltr-inline">{o.onyx_invoice_no}</span></span>}</div>
        </div>
        <div className="scroll"><table>
          <thead><tr><th>الصنف</th><th>الكمية</th><th>السعر قبل الضريبة</th><th>السعر شامل</th><th>الإجمالي شامل</th></tr></thead>
          <tbody>{o.order_items.map(i => (
            <tr key={i.id}><td><ProductName name={i.products?.name} sku={i.products?.sku} size={32} /></td><td>{num(i.qty)}</td><td>{sar2(net(i.unit_price))}</td><td>{sar2(net(i.unit_price) * VAT)}</td><td>{sar2(i.qty * net(i.unit_price) * VAT)}</td></tr>
          ))}</tbody>
        </table></div>
        <table className="mini-table totals"><tbody>
          <tr><td>الإجمالي قبل الضريبة</td><td>{sar2(p?.net_total || o.total / VAT)}</td></tr>
          <tr><td>ضريبة القيمة المضافة 15%</td><td>{sar2(p?.vat_amount || o.total - o.total / VAT)}</td></tr>
          <tr className="grand"><td>الإجمالي شامل الضريبة</td><td>{sar2(o.total)}</td></tr>
          <tr><td>المدفوع</td><td>{sar2(b?.paid || 0)}</td></tr>
          <tr><td>المتبقي</td><td className={(b?.due ?? o.total) > 0.005 ? 'neg-text' : ''}>{sar2(b?.due ?? (o.status === 'cancelled' ? 0 : o.total))}</td></tr>
        </tbody></table>
        <table className="mini-table totals profit"><tbody>
          <tr><td>ربحنا من الفاتورة</td><td>{sar2(p?.profit || 0)}</td></tr>
          <tr><td>هامش ربحنا (الربح ÷ الإجمالي شامل الضريبة)</td><td>{pct2(p?.margin ?? null)}</td></tr>
        </tbody></table>
        {o.notes && <p className="muted">ملاحظة: {o.notes}</p>}
        <div className="form-actions">
          <button className="btn-secondary" onClick={onClose}>إغلاق</button>
          <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied('تم النسخ، الصقه في واتساب') } catch { setCopied('تعذر النسخ') } }}>نسخ نص الفاتورة لواتساب</button>
        </div>
        {copied && <div className="msg ok">{copied}</div>}
      </div>
    </Modal>
  )
}

// طلب جديد: السعر من قائمة أسعار العميل، ولا خصم على الطلب
function NewOrder({ accounts, products, special, stock, brandId, nextNo, onClose, onSaved }: {
  accounts: Acc[]; products: Prod[]; special: Record<string, number>; stock: Record<string, number>; brandId: string; nextNo: string
  onClose: () => void; onSaved: () => Promise<void>
}) {
  const [acc, setAcc] = useState(accounts[0]?.id || '')
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [qty, setQty] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const a = accounts.find(x => x.id === acc)
  const ex = a?.vat_mode === 'ex'
  const price = (pid: string) => special[acc + ':' + pid] ?? products.find(p => p.id === pid)?.min_price ?? 0
  const lines = products.map(p => ({ p, q: Number(qty[p.id] || 0), pr: price(p.id) })).filter(l => l.q > 0)
  const sub = lines.reduce((s, l) => s + l.q * l.pr, 0)
  const total = ex ? sub * VAT : sub
  const profit = lines.reduce((s, l) => s + l.q * ((ex ? l.pr : l.pr / VAT) - l.p.unit_cost), 0)
  const wholesale = a?.customer_type !== 'b2c'

  async function save() {
    if (!lines.length) { setErr('اكتب كمية لمنتج واحد على الأقل'); return }
    if (wholesale && total < MIN_WHOLESALE) { setErr(`الحد الأدنى لطلب الجملة ${MIN_WHOLESALE} ر.س. الطلب الحالي ${total.toFixed(2)} ر.س`); return }
    setBusy(true); setErr('')
    const o = await supabase.from('sales_orders').insert({ brand_id: brandId, order_no: nextNo, source: 'rep', account_id: acc, order_date: date, status: 'new', vat_mode: ex ? 'ex' : 'in', notes: notes || null }).select('id').single()
    if (o.error) { setBusy(false); setErr(arabicError(o.error.message)); return }
    const it = await supabase.from('order_items').insert(lines.map(l => ({ brand_id: brandId, order_id: o.data.id, product_id: l.p.id, qty: l.q, unit_price: l.pr })))
    if (it.error) { setBusy(false); setErr(arabicError(it.error.message)); return }
    await supabase.rpc('recalc_order', { p_order: o.data.id })
    await onSaved()
    setBusy(false); onClose()
  }

  return (
    <Modal title={`طلب جديد رقم ${nextNo}`} onClose={onClose}>
      <div className="form-grid">
        <label className="field full"><span>العميل<em className="req"> *</em></span>
          <select value={acc} onChange={e => setAcc(e.target.value)}>{accounts.map(x => <option key={x.id} value={x.id}>{x.legal_name}</option>)}</select>
          <small className="hint">{ex ? 'هذا العميل أسعاره بدون ضريبة، وتضاف 15% على الفاتورة' : 'أسعار هذا العميل شاملة الضريبة'}</small>
        </label>
        <label className="field"><span>التاريخ</span><input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
        <label className="field"><span>ملاحظة</span><input value={notes} onChange={e => setNotes(e.target.value)} /></label>
        <div className="full scroll"><table>
          <thead><tr><th>المنتج</th><th>كراتين</th><th>بوكسات</th><th>سعر البوكس</th><th>الإجمالي</th></tr></thead>
          <tbody>{products.map(p => {
            const q = Number(qty[p.id] || 0), pr = price(p.id), low = q > (stock[p.id] ?? Infinity)
            return (
              <tr key={p.id}>
                <td><ProductName name={p.name} sku={p.sku} size={40} sub={<>{low && <small className="neg-text">المخزون {num(stock[p.id])} فقط</small>}
                  {(ex ? pr : pr / VAT) < p.unit_cost && <small className="neg-text">السعر أقل من التكلفة</small>}</>} /></td>
                <td>{p.pieces_per_carton ? <input type="number" min={0} inputMode="numeric" className="qty" aria-label={`كراتين ${p.name}`}
                  onChange={e => setQty({ ...qty, [p.id]: String(Number(e.target.value || 0) * (p.pieces_per_carton || 1)) })} /> : '-'}</td>
                <td><input type="number" min={0} inputMode="numeric" className="qty" aria-label={`بوكسات ${p.name}`} value={qty[p.id] || ''} onChange={e => setQty({ ...qty, [p.id]: e.target.value })} /></td>
                <td className="nowrap">{sar2(pr)}</td>
                <td className="nowrap">{sar2(q * pr * (ex ? VAT : 1))}</td>
              </tr>
            )
          })}</tbody>
        </table></div>
        <div className="full order-sum">
          <div><span>الإجمالي شامل الضريبة</span><strong>{sar2(total)}</strong></div>
          <div><span>ربحنا</span><strong>{sar2(profit)}</strong></div>
          <div><span>الهامش</span><strong>{pct2(total ? profit / total : 0)}</strong></div>
        </div>
        <small className="hint full">الأسعار من قائمة أسعار العميل، ولا يوجد خصم على الطلبات.{wholesale && <> عميل جملة: الحد الأدنى للطلب {MIN_WHOLESALE} ر.س.</>}</small>
        {err && <div className="msg err full">{err}</div>}
        <div className="form-actions full">
          <button type="button" className="btn-secondary" onClick={onClose}>إلغاء</button>
          <button className="btn" disabled={busy} onClick={save}>{busy ? 'جاري الحفظ...' : 'حفظ الطلب'}</button>
        </div>
      </div>
    </Modal>
  )
}
