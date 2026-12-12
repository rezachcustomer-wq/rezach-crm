import { useCallback, useEffect, useMemo, useState } from 'react'
import { ProductName } from './Thumb'
import { supabase } from './supabase'
import { num } from './format'
import { sar2 } from './Products'
import { pct2 } from './Orders'
import { BarChart, ChartCard, Metric, RankBars, SERIES } from './Charts'

// التقارير: المبيعات حسب العميل والمنتج والشهر، والتحصيل، مع تصدير Excel (CSV)
// الربح بالريال في خانة، والهامش في خانة منفصلة = الربح ÷ إجمالي الفاتورة شامل الضريبة
type Order = { id: string; order_no: string | null; order_date: string; total: number; account_id: string; accounts: { legal_name: string; region_label: string | null } | null }
type Item = { order_id: string; qty: number; boxes: number; unit_price: number; unit_cost: number; products: { name: string } | null; order: { vat_mode: string } }
type Bal = { order_id: string; paid: number; due: number; days_overdue: number | null }
type Row = (string | number)[]

const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10)
const RANGES: [string, string][] = [['month', 'هذا الشهر'], ['prev', 'الشهر الماضي'], ['q', 'آخر 90 يوم'], ['year', 'هذه السنة'], ['all', 'كل الفترة'], ['custom', 'فترة مخصصة']]
function rangeOf(k: string, f: string, z: string) {
  const t = today(), d = new Date(t + 'T00:00:00Z')
  if (k === 'month') return [t.slice(0, 8) + '01', t]
  if (k === 'prev') { d.setUTCDate(0); const e = d.toISOString().slice(0, 10); return [e.slice(0, 8) + '01', e] }
  if (k === 'q') { d.setUTCDate(d.getUTCDate() - 89); return [d.toISOString().slice(0, 10), t] }
  if (k === 'year') return [t.slice(0, 4) + '-01-01', t]
  if (k === 'custom') return [f || '2000-01-01', z || t]
  return ['2000-01-01', '2100-01-01']
}
// تصدير CSV مع علامة BOM حتى يفتح العربي صح في Excel
function exportCsv(name: string, head: string[], rows: Row[]) {
  const esc = (v: string | number) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }
  const csv = String.fromCharCode(0xfeff) + [head, ...rows].map(r => r.map(esc).join(',')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.download = name + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
const r2 = (n: number) => Math.round(n * 100) / 100

export default function Reports() {
  const [orders, setOrders] = useState<Order[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [profit, setProfit] = useState<Record<string, number>>({})
  const [bal, setBal] = useState<Record<string, Bal>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [range, setRange] = useState('all')
  const [from, setFrom] = useState(''), [to, setTo] = useState('')
  const [tab, setTab] = useState<'cust' | 'prod' | 'month' | 'coll'>('cust')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [o, it, p, b] = await Promise.all([
      supabase.from('sales_orders').select('id, order_no, order_date, total, account_id, accounts(legal_name, region_label)').neq('status', 'cancelled').is('deleted_at', null),
      supabase.from('order_items').select('order_id, qty, boxes, unit_price, unit_cost, products(name), order:sales_orders!inner(vat_mode, status)').neq('order.status', 'cancelled'),
      supabase.from('order_profit').select('order_id, profit'),
      supabase.from('order_balance').select('order_id, paid, due, days_overdue'),
    ])
    const e = [o, it, p].find(x => x.error)?.error
    if (e) setError(e.message)
    setOrders(((o.data || []) as unknown as Order[]).map(x => ({ ...x, total: Number(x.total) })))
    setItems(((it.data || []) as unknown as Item[]).map(x => ({ ...x, qty: Number(x.qty), boxes: Number(x.boxes), unit_price: Number(x.unit_price), unit_cost: Number(x.unit_cost) })))
    const pm: Record<string, number> = {}; for (const x of (p.data || []) as { order_id: string; profit: number }[]) pm[x.order_id] = Number(x.profit); setProfit(pm)
    const bm: Record<string, Bal> = {}; for (const x of (b.data || []) as Bal[]) bm[x.order_id] = { ...x, paid: Number(x.paid), due: Number(x.due) }; setBal(bm)
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const [a, z] = rangeOf(range, from, to)
  const os = useMemo(() => orders.filter(o => o.order_date >= a && o.order_date <= z), [orders, a, z])
  const ids = useMemo(() => new Set(os.map(o => o.id)), [os])
  const sales = os.reduce((s, o) => s + o.total, 0), prof = os.reduce((s, o) => s + (profit[o.id] || 0), 0)
  const paid = os.reduce((s, o) => s + (bal[o.id]?.paid || 0), 0), due = os.reduce((s, o) => s + (bal[o.id]?.due ?? o.total), 0)

  const cust = useMemo(() => {
    const m: Record<string, { n: string; reg: string; c: number; s: number; p: number; paid: number; due: number }> = {}
    os.forEach(o => { const k = o.account_id; const r = m[k] || (m[k] = { n: o.accounts?.legal_name || '-', reg: o.accounts?.region_label || '', c: 0, s: 0, p: 0, paid: 0, due: 0 }); r.c++; r.s += o.total; r.p += profit[o.id] || 0; r.paid += bal[o.id]?.paid || 0; r.due += bal[o.id]?.due ?? o.total })
    return Object.values(m).sort((x, y) => y.s - x.s)
  }, [os, profit, bal])
  const prod = useMemo(() => {
    const m: Record<string, { n: string; q: number; b: number; s: number; p: number }> = {}
    items.filter(i => ids.has(i.order_id)).forEach(i => {
      const net = i.order.vat_mode === 'ex' ? i.unit_price : i.unit_price / 1.15, gross = net * 1.15
      const k = i.products?.name || 'منتج'; const r = m[k] || (m[k] = { n: k, q: 0, b: 0, s: 0, p: 0 })
      r.q += i.qty; r.b += i.boxes; r.s += i.qty * gross; r.p += i.qty * (net - i.unit_cost)
    })
    return Object.values(m).sort((x, y) => y.s - x.s)
  }, [items, ids])
  const months = useMemo(() => {
    const m: Record<string, { c: number; s: number; p: number }> = {}
    os.forEach(o => { const k = o.order_date.slice(0, 7); const r = m[k] || (m[k] = { c: 0, s: 0, p: 0 }); r.c++; r.s += o.total; r.p += profit[o.id] || 0 })
    return Object.entries(m).sort((x, y) => x[0].localeCompare(y[0]))
  }, [os, profit])
  const aging = useMemo(() => {
    const B: [string, (d: number) => boolean][] = [['لم يستحق', d => d <= 0], ['1 إلى 30', d => d > 0 && d <= 30], ['31 إلى 60', d => d > 30 && d <= 60], ['61 إلى 90', d => d > 60 && d <= 90], ['فوق 90', d => d > 90]]
    const open = os.filter(o => (bal[o.id]?.due ?? 0) > 0.005)
    return B.map(([l, f]) => { const xs = open.filter(o => f(Number(bal[o.id]?.days_overdue || 0))); return { l, n: xs.length, v: xs.reduce((s, o) => s + bal[o.id].due, 0) } })
  }, [os, bal])

  const tables: Record<string, { title: string; head: string[]; rows: Row[]; csv: Row[] }> = {
    cust: { title: 'المبيعات حسب العميل', head: ['العميل', 'المنطقة', 'الطلبات', 'المبيعات شامل الضريبة', 'الربح (ر.س)', 'الهامش', 'المدفوع', 'المتبقي'],
      rows: cust.map(r => [r.n, r.reg, r.c, sar2(r.s), sar2(r.p), pct2(r.s ? r.p / r.s : null), sar2(r.paid), sar2(r.due)]),
      csv: cust.map(r => [r.n, r.reg, r.c, r2(r.s), r2(r.p), r.s ? r2(r.p / r.s * 100) + '%' : '', r2(r.paid), r2(r.due)]) },
    prod: { title: 'المبيعات حسب المنتج', head: ['المنتج', 'الكمية', 'البوكسات', 'المبيعات شامل الضريبة', 'الربح (ر.س)', 'الهامش'],
      rows: prod.map(r => [r.n, num(r.q), num(r.b), sar2(r.s), sar2(r.p), pct2(r.s ? r.p / r.s : null)]),
      csv: prod.map(r => [r.n, r.q, r.b, r2(r.s), r2(r.p), r.s ? r2(r.p / r.s * 100) + '%' : '']) },
    month: { title: 'المبيعات حسب الشهر', head: ['الشهر', 'الطلبات', 'المبيعات شامل الضريبة', 'الربح (ر.س)', 'الهامش'],
      rows: months.map(([k, r]) => [k, r.c, sar2(r.s), sar2(r.p), pct2(r.s ? r.p / r.s : null)]),
      csv: months.map(([k, r]) => [k, r.c, r2(r.s), r2(r.p), r.s ? r2(r.p / r.s * 100) + '%' : '']) },
    coll: { title: 'أعمار الديون', head: ['العمر بالأيام', 'عدد الفواتير', 'المبلغ المتبقي'],
      rows: aging.map(r => [r.l, r.n, sar2(r.v)]), csv: aging.map(r => [r.l, r.n, r2(r.v)]) },
  }
  const T = tables[tab]

  return (
    <>
      <header className="page-head">
        <div>
          <h1>التقارير</h1>
          <p>اختر الفترة ونوع التقرير، وصدّره لملف Excel بضغطة. الهامش = الربح ÷ المبيعات شامل الضريبة</p>
        </div>
      </header>
      {error && <div className="msg err">{error}</div>}
      <section className="card toolbar">
        <label className="field"><span>الفترة</span><select value={range} onChange={e => setRange(e.target.value)}>{RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {range === 'custom' && <>
          <label className="field"><span>من</span><input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
          <label className="field"><span>إلى</span><input type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
        </>}
      </section>
      {loading ? <div className="loading">جاري التحميل...</div> : (<>
        <section className="kpis">
          <div className="kpi primary"><div className="label">المبيعات شامل الضريبة</div><div className="value">{sar2(sales)}</div><div className="sub">{num(os.length)} طلب</div></div>
          <Metric label="الربح" value={prof} fmt={sar2} sub="بعد الضريبة والتكلفة" />
          <Metric label="الهامش" value={sales ? prof / sales : null} fmt={v => pct2(v)} sub="الربح ÷ المبيعات شامل الضريبة" />
          <Metric label="المحصل" value={paid} fmt={sar2} sub={`المتبقي ${sar2(due)}`} />
        </section>

        <div className="seg" role="group" aria-label="نوع التقرير">
          {([['cust', 'العملاء'], ['prod', 'المنتجات'], ['month', 'الأشهر'], ['coll', 'التحصيل']] as const).map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
        </div>

        {tab === 'cust' && cust.length > 0 && <ChartCard title="أعلى 10 عملاء مبيعا">
          <RankBars rows={cust.slice(0, 10).map(r => ({ label: r.n, value: r.s, note: `ربح ${sar2(r.p)} · هامش ${pct2(r.s ? r.p / r.s : null)}` }))} fmt={v => sar2(v)} />
        </ChartCard>}
        {tab === 'prod' && prod.length > 0 && <ChartCard title="المنتجات: المبيعات مقابل الربح">
          <BarChart cats={prod.map(r => r.n)} series={[{ key: 's', name: 'المبيعات', color: SERIES[0], values: prod.map(r => r.s) }, { key: 'p', name: 'الربح', color: SERIES[2], values: prod.map(r => r.p) }]} />
        </ChartCard>}
        {tab === 'month' && months.length > 0 && <ChartCard title="المبيعات والربح كل شهر">
          <BarChart cats={months.map(([k]) => k)} series={[{ key: 's', name: 'المبيعات', color: SERIES[0], values: months.map(([, r]) => r.s) }, { key: 'p', name: 'الربح', color: SERIES[2], values: months.map(([, r]) => r.p) }]} />
        </ChartCard>}
        {tab === 'coll' && <ChartCard title="المتبقي حسب عمر الدين" sub={`آجل ${num(30)} يوم من تاريخ الفاتورة`}>
          <BarChart cats={aging.map(r => r.l)} series={[{ key: 'v', name: 'المتبقي', color: SERIES[1], values: aging.map(r => r.v) }]} />
        </ChartCard>}

        <section className="card">
          <div className="card-head"><h2>{T.title}</h2><button className="btn btn-sm" disabled={!T.rows.length} onClick={() => exportCsv(`${T.title} ${a} ${z}`.replace(/\s+/g, '_'), T.head, T.csv)}>تصدير Excel</button></div>
          {T.rows.length === 0 ? <div className="empty">ما فيه بيانات في هذي الفترة</div> : (
            <div className="scroll"><table className="stack">
              <thead><tr>{T.head.map(h => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>{T.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} data-l={T.head[j]} className={j > 1 ? 'nowrap' : ''}>{tab === 'prod' && j === 0 ? <ProductName name={String(c)} size={32} /> : c}</td>)}</tr>)}</tbody>
            </table></div>
          )}
        </section>
      </>)}
    </>
  )
}
