import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { num } from './format'
import { sar2 } from './Products'
import { pct2 } from './Orders'
import { FormModal, clean, arabicError, type Field } from './ui'
import { BarChart, ChartCard, Metric, SERIES } from './Charts'

// المستهدفات: لكل فترة مبلغ وبوكسات، على مستوى الشركة أو المنتج أو المندوب، مقابل الفعلي من الطلبات
// لوحة التحكم تقرأ مستهدفات الشركة من هنا
const LEVELS: [string, string][] = [['company', 'الشركة'], ['product', 'منتج'], ['rep', 'مندوب']]
// أهداف حملة 90 يوم الأساسية (عند تكلفة طلب 25 ريال)
const PLAN90 = [[0, 29, 20000, 200], [30, 59, 40000, 400], [60, 89, 50000, 520]] as const

type Target = { id: string; level: string; rep_id: string | null; product_id: string | null; period_start: string; period_end: string; amount: number; boxes: number }
type Order = { id: string; order_date: string; total: number; rep_id: string | null }
type Item = { order_id: string; product_id: string; qty: number; boxes: number; line_total: number }

const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10)
const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const monthEnd = (d: string) => { const x = new Date(d.slice(0, 7) + '-01T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + 1); x.setUTCDate(0); return x.toISOString().slice(0, 10) }

export default function Targets() {
  const [rows, setRows] = useState<Target[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [prods, setProds] = useState<[string, string][]>([])
  const [reps, setReps] = useState<[string, string][]>([])
  const [brandId, setBrandId] = useState('')
  const [start90, setStart90] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [edit, setEdit] = useState<Target | 'new' | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [b, tg, o, it, p, pr, ms] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.from('targets').select('*').order('period_start', { ascending: false }),
      supabase.from('sales_orders').select('id, order_date, total, rep_id').neq('status', 'cancelled'),
      supabase.from('order_items').select('order_id, product_id, qty, boxes, line_total, order:sales_orders!inner(status)').neq('order.status', 'cancelled'),
      supabase.from('products').select('id, name').is('deleted_at', null).order('sku'),
      supabase.from('profiles').select('id, full_name').eq('is_active', true),
      supabase.from('marketing_settings').select('value').eq('key', 'plan90'),
    ])
    const e = [tg, o].find(x => x.error)?.error
    if (e) setError(e.message)
    setBrandId(b.data?.[0]?.id || '')
    setRows(((tg.data || []) as Target[]).map(x => ({ ...x, amount: Number(x.amount), boxes: Number(x.boxes) })))
    setOrders(((o.data || []) as Order[]).map(x => ({ ...x, total: Number(x.total) })))
    setItems(((it.data || []) as unknown as Item[]).map(x => ({ ...x, qty: Number(x.qty), boxes: Number(x.boxes), line_total: Number(x.line_total) })))
    setProds(((p.data || []) as { id: string; name: string }[]).map(x => [x.id, x.name]))
    setReps(((pr.data || []) as { id: string; full_name: string }[]).map(x => [x.id, x.full_name || 'بدون اسم']))
    setStart90(((ms.data?.[0]?.value || {}) as { startDate?: string }).startDate || '')
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const actual = (g: Target) => {
    const os = orders.filter(o => o.order_date >= g.period_start && o.order_date <= g.period_end && (g.level !== 'rep' || o.rep_id === g.rep_id))
    const ids = new Set(os.map(o => o.id))
    const its = items.filter(i => ids.has(i.order_id) && (g.level !== 'product' || i.product_id === g.product_id))
    const amount = g.level === 'product' ? its.reduce((s, i) => s + i.line_total, 0) : os.reduce((s, o) => s + o.total, 0)
    return { amount, boxes: its.reduce((s, i) => s + i.boxes, 0) }
  }
  const t = today()
  const who = (g: Target) => g.level === 'company' ? 'الشركة' : g.level === 'product' ? (prods.find(p => p[0] === g.product_id)?.[1] || 'منتج') : (reps.find(r => r[0] === g.rep_id)?.[1] || 'مندوب')
  const company = rows.filter(g => g.level === 'company').sort((a, b) => a.period_start.localeCompare(b.period_start))
  const cur = company.find(g => g.period_start <= t && g.period_end >= t)
  const curA = cur ? actual(cur) : null
  const elapsed = cur ? (Date.parse(t) - Date.parse(cur.period_start)) / (Date.parse(cur.period_end) - Date.parse(cur.period_start) + 864e5) : 0
  const has90 = start90 && company.some(g => g.period_start === start90)

  async function add90() {
    if (!start90) return
    const rowsIns = PLAN90.map(([a, z, amount, boxes]) => ({ brand_id: brandId, level: 'company', period_start: addDays(start90, a), period_end: addDays(start90, z), amount, boxes }))
    const r = await supabase.from('targets').insert(rowsIns)
    if (r.error) { setError(arabicError(r.error.message)); return }
    setNote('تمت إضافة مستهدفات حملة 90 يوم'); setTimeout(() => setNote(''), 3000)
    await load()
  }
  async function remove(g: Target) {
    const r = await supabase.from('targets').delete().eq('id', g.id)
    if (r.error) { setError(arabicError(r.error.message)); return }
    await load()
  }

  const fields: Field[] = [
    { name: 'level', label: 'المستوى', type: 'select', options: LEVELS, required: true },
    { name: 'product_id', label: 'المنتج (لمستوى المنتج)', type: 'select', options: prods },
    { name: 'rep_id', label: 'المندوب (لمستوى المندوب)', type: 'select', options: reps },
    { name: 'period_start', label: 'من', type: 'date', required: true },
    { name: 'period_end', label: 'إلى', type: 'date', required: true },
    { name: 'amount', label: 'المبيعات المستهدفة شامل الضريبة (ر.س)', type: 'number', min: 0, required: true },
    { name: 'boxes', label: 'البوكسات المستهدفة', type: 'number', min: 0 },
  ]
  async function save(v: Record<string, string>) {
    const c = clean(v, ['amount', 'boxes'])
    if (c.level === 'product' && !c.product_id) return 'اختر المنتج'
    if (c.level === 'rep' && !c.rep_id) return 'اختر المندوب'
    if (String(c.period_end) < String(c.period_start)) return 'تاريخ النهاية لازم يكون بعد البداية'
    if (c.level !== 'product') c.product_id = null
    if (c.level !== 'rep') c.rep_id = null
    const r = edit === 'new' ? await supabase.from('targets').insert({ ...c, brand_id: brandId }) : await supabase.from('targets').update(c).eq('id', (edit as Target).id)
    if (r.error) return arabicError(r.error.message)
    await load()
    return null
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>المستهدفات</h1>
          <p>حدد المطلوب لكل فترة، والنظام يحسب الفعلي من الطلبات. مستهدفات الشركة تظهر في لوحة التحكم</p>
        </div>
        <button className="btn btn-sm" onClick={() => setEdit('new')}>+ مستهدف جديد</button>
      </header>
      {error && <div className="msg err">{error}</div>}
      {note && <div className="msg ok">{note}</div>}
      {loading ? <div className="loading">جاري التحميل...</div> : (<>
        {start90 && !has90 && <div className="msg warn toolbar">
          <span>حملة 90 يوم تبدأ {start90} وأهدافها الأساسية 20 و40 و50 ألف. ما أضفتها للمستهدفات للحين.</span>
          <button className="btn btn-sm" onClick={add90}>إضافة مستهدفات الحملة</button>
        </div>}
        <section className="kpis">
          <div className="kpi primary">
            <div className="label">مستهدف الفترة الحالية</div>
            <div className="value">{cur ? sar2(curA!.amount) : '-'}</div>
            {cur && <div className="bar"><div style={{ width: `${Math.min(100, curA!.amount / (cur.amount || 1) * 100)}%` }} /></div>}
            <div className="sub">{cur ? <>من {sar2(cur.amount)} · {cur.period_start} إلى {cur.period_end}</> : 'ما فيه مستهدف للشركة يغطي اليوم'}</div>
          </div>
          <Metric label="الإنجاز" value={cur && cur.amount ? curA!.amount / cur.amount : null} fmt={v => pct2(v)} sub={cur ? `مضى ${pct2(elapsed)} من الفترة` : ''} />
          <Metric label="البوكسات" value={cur ? curA!.boxes : null} sub={cur ? `من ${num(cur.boxes)}` : ''} />
          <Metric label="المطلوب يوميا للباقي" value={cur ? Math.max(0, cur.amount - curA!.amount) / Math.max(1, Math.round((Date.parse(cur.period_end) - Date.parse(t)) / 864e5) + 1) : null} fmt={sar2} sub="حتى نهاية الفترة" />
        </section>

        {company.length > 0 && <ChartCard title="مستهدفات الشركة مقابل الفعلي" sub="شامل الضريبة"
          table={{ head: ['الفترة', 'المستهدف', 'الفعلي', 'الإنجاز'], rows: company.map(g => { const a = actual(g); return [`${g.period_start} إلى ${g.period_end}`, sar2(g.amount), sar2(a.amount), pct2(g.amount ? a.amount / g.amount : null)] }) }}>
          <BarChart cats={company.map(g => g.period_start.slice(5) + ' > ' + g.period_end.slice(5))} series={[
            { key: 't', name: 'المستهدف', color: '#BDB2A4', values: company.map(g => g.amount) },
            { key: 'a', name: 'الفعلي', color: SERIES[0], values: company.map(g => actual(g).amount) },
          ]} />
        </ChartCard>}

        <section className="card">
          <h2>كل المستهدفات</h2>
          {rows.length === 0 ? <div className="empty">ما فيه مستهدفات. اضغط «مستهدف جديد» أو أضف مستهدفات حملة 90 يوم.</div> : (
            <div className="scroll"><table className="stack">
              <thead><tr><th>المستوى</th><th>الفترة</th><th>المستهدف</th><th>الفعلي</th><th>الإنجاز</th><th>البوكسات</th><th></th></tr></thead>
              <tbody>{rows.map(g => {
                const a = actual(g), p = g.amount ? a.amount / g.amount : null, live = g.period_start <= t && g.period_end >= t
                return (
                  <tr key={g.id}>
                    <td data-l="المستوى"><strong>{who(g)}</strong>{live && <span className="pill st-active" style={{ marginInlineStart: 6 }}>الحالية</span>}</td>
                    <td data-l="الفترة" className="nowrap">{g.period_start} إلى {g.period_end}</td>
                    <td data-l="المستهدف" className="nowrap">{sar2(g.amount)}</td>
                    <td data-l="الفعلي" className="nowrap">{sar2(a.amount)}</td>
                    <td data-l="الإنجاز"><span className={p != null && p >= 1 ? 'up' : ''}>{pct2(p)}</span></td>
                    <td data-l="البوكسات">{num(a.boxes)} / {num(g.boxes)}</td>
                    <td><div className="row-actions">
                      <button className="btn-secondary btn-xs" onClick={() => setEdit(g)}>تعديل</button>
                      <DelBtn onConfirm={() => remove(g)} />
                    </div></td>
                  </tr>
                )
              })}</tbody>
            </table></div>
          )}
          <p className="muted" style={{ margin: 0 }}>مستهدف المنتج يحسب مبيعات أصناف المنتج فقط. مستهدف المندوب يحسب الطلبات المسجلة باسمه.</p>
        </section>
      </>)}
      {edit && <FormModal title={edit === 'new' ? 'مستهدف جديد' : 'تعديل المستهدف'} fields={fields}
        initial={edit === 'new' ? { level: 'company', period_start: t.slice(0, 8) + '01', period_end: monthEnd(t), amount: '', boxes: '' } : edit}
        onSubmit={save} onClose={() => setEdit(null)} />}
    </>
  )
}

function DelBtn({ onConfirm }: { onConfirm: () => void }) {
  const [ask, setAsk] = useState(false)
  return ask
    ? <button className="btn-secondary btn-xs danger" onClick={onConfirm}>تأكيد الحذف؟</button>
    : <button className="btn-secondary btn-xs" onClick={() => setAsk(true)}>حذف</button>
}
