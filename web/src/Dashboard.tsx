import { useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { money, num, pct, iso, daysBetween, periodRange, periodLabel, prevLabel, type Period } from './format'

type Channel = 'all' | 'rep' | 'salla'

type Order = {
  id: string; order_date: string; total: number; delivery_cost: number; source: string
  account: { id: string; is_related_party: boolean; city: { region: { name: string } | null } | null } | null
}
type Item = { qty: number; unit_cost: number; boxes: number; line_total: number; product: { name: string } | null; order: { order_date: string; source: string } }
type Account = {
  id: string; legal_name: string; short_name: string | null; status: string; abc_class: string | null; abc_manual: string | null
  last_order_at: string | null; first_order_at: string | null; balance: number; credit_limit: number
  overdue_amount: number; max_overdue_days: number; city: { name: string } | null
}
type Target = { period_start: string; period_end: string; amount: number; boxes: number }

const STATUS_AR: Record<string, string> = { declining: 'متراجع', at_risk: 'معرض للفقدان', stopped: 'متوقف' }

export default function Dashboard() {
  const [period, setPeriod] = useState<Period>('month')
  const [channel, setChannel] = useState<Channel>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [orders, setOrders] = useState<Order[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [targets, setTargets] = useState<Target[]>([])
  const [paid, setPaid] = useState(0)
  const [overdueInvoices, setOverdueInvoices] = useState(0)
  const [lateActivities, setLateActivities] = useState(0)
  const [abcSales, setAbcSales] = useState<Record<string, number>>({})
  const [ads, setAds] = useState({ spend: 0, revenue: 0, visible: false })

  const r = useMemo(() => periodRange(period), [period])

  useEffect(() => {
    let cancel = false
    async function load() {
      setLoading(true); setError('')
      const today = iso(new Date())
      const d90 = new Date(); d90.setDate(d90.getDate() - 90)

      let oq = supabase.from('sales_orders')
        .select('id, order_date, total, delivery_cost, source, account:accounts(id, is_related_party, city:cities(region:regions(name)))')
        .neq('status', 'cancelled').gte('order_date', r.prevFrom).lte('order_date', r.to)
      let iq = supabase.from('order_items')
        .select('qty, unit_cost, boxes, line_total, product:products(name), order:sales_orders!inner(order_date, source, status)')
        .gte('order.order_date', r.from).lte('order.order_date', r.to).neq('order.status', 'cancelled')
      if (channel !== 'all') { oq = oq.eq('source', channel); iq = iq.eq('order.source', channel) }

      const [o, it, ac, tg, pay, inv, act, s90, cs, idl] = await Promise.all([
        oq,
        iq,
        supabase.from('accounts').select('id, legal_name, short_name, status, abc_class, abc_manual, last_order_at, first_order_at, balance, credit_limit, overdue_amount, max_overdue_days, city:cities(name)'),
        supabase.from('targets').select('period_start, period_end, amount, boxes').eq('level', 'company').lte('period_start', r.to).gte('period_end', r.from),
        supabase.from('payments').select('amount').gte('paid_at', r.from).lte('paid_at', r.to),
        supabase.from('invoices').select('amount, due_date, payments(amount)').lt('due_date', today),
        supabase.from('activities').select('id', { count: 'exact', head: true }).eq('status', 'planned').lt('due_at', new Date().toISOString()),
        supabase.from('sales_orders').select('account_id, total').neq('status', 'cancelled').gt('order_date', iso(d90)),
        supabase.from('campaign_stats').select('spend, revenue').gte('stat_date', r.from).lte('stat_date', r.to),
        supabase.from('influencer_deals').select('cost, revenue, status').gte('publish_date', r.from).lte('publish_date', r.to),
      ])
      if (cancel) return
      const firstErr = [o, it, ac, tg, pay, inv, act, s90].find(x => x.error)?.error
      if (firstErr) { setError(firstErr.message); setLoading(false); return }

      setOrders((o.data || []) as unknown as Order[])
      setItems((it.data || []) as unknown as Item[])
      const accs = (ac.data || []) as unknown as Account[]
      setAccounts(accs)
      setTargets((tg.data || []) as Target[])
      setPaid((pay.data || []).reduce((s, p) => s + Number(p.amount), 0))
      setOverdueInvoices((inv.data || []).filter((i: { amount: number; payments: { amount: number }[] }) =>
        Number(i.amount) - (i.payments || []).reduce((s, p) => s + Number(p.amount), 0) > 0.01).length)
      setLateActivities(act.count || 0)
      const cls: Record<string, string> = {}
      accs.forEach(a => { cls[a.id] = a.abc_manual || a.abc_class || 'C' })
      const by: Record<string, number> = { A: 0, B: 0, C: 0 }
      ;(s90.data || []).forEach((x: { account_id: string; total: number }) => { by[cls[x.account_id] || 'C'] += Number(x.total) })
      setAbcSales(by)
      // بطاقة الإعلانات تظهر لمن يملك صلاحية التسويق فقط (غيرهم ترجع له صفوف صفر بسبب الحماية)
      const dl = (idl.data || []).filter((d: { status: string }) => d.status !== 'cancelled')
      setAds({
        spend: (cs.data || []).reduce((a: number, x: { spend: number }) => a + Number(x.spend), 0) + dl.reduce((a: number, x: { cost: number }) => a + Number(x.cost), 0),
        revenue: (cs.data || []).reduce((a: number, x: { revenue: number }) => a + Number(x.revenue), 0) + dl.reduce((a: number, x: { revenue: number }) => a + Number(x.revenue), 0),
        visible: !cs.error && !idl.error,
      })
      setLoading(false)
    }
    load()
    return () => { cancel = true }
  }, [r, channel])

  // الحسابات
  const cur = orders.filter(o => o.order_date >= r.from)
  const prev = orders.filter(o => o.order_date < r.from)
  const sales = cur.reduce((s, o) => s + Number(o.total), 0)
  const prevSales = prev.reduce((s, o) => s + Number(o.total), 0)
  const delivery = cur.reduce((s, o) => s + Number(o.delivery_cost), 0)
  const cost = items.reduce((s, i) => s + Number(i.unit_cost) * Number(i.qty), 0)
  const profit = sales - cost - delivery
  const boxes = items.reduce((s, i) => s + Number(i.boxes), 0)

  // المستهدف يتوزع حسب عدد الأيام المشتركة مع الفترة
  const overlap = (t: Target) => {
    const a = t.period_start > r.from ? t.period_start : r.from
    const b = t.period_end < r.to ? t.period_end : r.to
    const total = daysBetween(t.period_start, new Date(t.period_end + 'T00:00:00')) + 1
    const part = daysBetween(a, new Date(b + 'T00:00:00')) + 1
    return total > 0 ? Math.max(0, part) / total : 0
  }
  const target = targets.reduce((s, t) => s + Number(t.amount) * overlap(t), 0)
  const targetBoxes = targets.reduce((s, t) => s + Number(t.boxes) * overlap(t), 0)
  const achieved = target > 0 ? sales / target : 0
  const change = prevSales > 0 ? (sales - prevSales) / prevSales : null

  const active = accounts.filter(a => a.status === 'active').length
  const newOnes = accounts.filter(a => a.status === 'new' && a.first_order_at).length
  const stopped = accounts.filter(a => a.status === 'stopped').length
  const overdue60 = accounts.filter(a => a.max_overdue_days > 60).reduce((s, a) => s + Number(a.overdue_amount), 0)
  const noOrder20 = accounts.filter(a => ['declining', 'at_risk', 'stopped'].includes(a.status)).length
  const overLimit = accounts.filter(a => a.credit_limit > 0 && a.balance > a.credit_limit).length

  // الرسم اليومي أو الشهري
  const byMonth = r.days > 31
  const buckets: { key: string; label: string; value: number }[] = []
  if (byMonth) {
    for (let m = 0; m <= new Date().getMonth(); m++) buckets.push({ key: String(m + 1).padStart(2, '0'), label: String(m + 1), value: 0 })
    cur.forEach(o => { const b = buckets.find(x => x.key === o.order_date.slice(5, 7)); if (b) b.value += Number(o.total) })
  } else {
    const d = new Date(r.from + 'T00:00:00')
    for (let i = 0; i < r.days; i++) { const k = iso(d); buckets.push({ key: k, label: String(d.getDate()), value: 0 }); d.setDate(d.getDate() + 1) }
    cur.forEach(o => { const b = buckets.find(x => x.key === o.order_date); if (b) b.value += Number(o.total) })
  }
  const perBucketTarget = target > 0 ? target / buckets.length : 0
  const maxV = Math.max(perBucketTarget, ...buckets.map(b => b.value), 1)

  // القنوات والمناطق والمنتجات
  const chRep = cur.filter(o => o.source === 'rep' && !o.account?.is_related_party).reduce((s, o) => s + Number(o.total), 0)
  const chSalla = cur.filter(o => o.source === 'salla').reduce((s, o) => s + Number(o.total), 0)
  const chRel = cur.filter(o => o.account?.is_related_party && o.source !== 'salla').reduce((s, o) => s + Number(o.total), 0)
  const chMax = Math.max(chRep, chSalla, chRel, 1)

  const regions: Record<string, number> = {}
  cur.forEach(o => { const n = o.account?.city?.region?.name || 'غير محددة'; regions[n] = (regions[n] || 0) + Number(o.total) })
  const regionList = Object.entries(regions).sort((a, b) => b[1] - a[1]).slice(0, 6)

  const prods: Record<string, { profit: number; boxes: number }> = {}
  items.forEach(i => {
    const n = i.product?.name || 'منتج'
    prods[n] = prods[n] || { profit: 0, boxes: 0 }
    prods[n].profit += Number(i.line_total) - Number(i.unit_cost) * Number(i.qty)
    prods[n].boxes += Number(i.boxes)
  })
  const prodList = Object.entries(prods).sort((a, b) => b[1].profit - a[1].profit).slice(0, 5)

  const abcCount = (c: string) => accounts.filter(a => (a.abc_manual || a.abc_class || 'C') === c).length
  const abcTotal = (abcSales.A || 0) + (abcSales.B || 0) + (abcSales.C || 0)

  const follow = accounts.filter(a => ['declining', 'at_risk', 'stopped'].includes(a.status))
    .sort((a, b) => (a.abc_manual || a.abc_class || 'C').localeCompare(b.abc_manual || b.abc_class || 'C') || (a.last_order_at || '').localeCompare(b.last_order_at || ''))
    .slice(0, 10)

  return (
    <>
      <header className="page-head">
        <div>
          <h1>لوحة التحكم</h1>
          <p>وضع المبيعات والتحصيل {periodLabel[period]} مقارنة {prevLabel[period]}</p>
        </div>
        <div className="filters">
          <label>الفترة
            <select value={period} onChange={e => setPeriod(e.target.value as Period)}>
              {(['today', 'week', 'month', 'year'] as Period[]).map(p => <option key={p} value={p}>{periodLabel[p]}</option>)}
            </select>
          </label>
          <label>القناة
            <select value={channel} onChange={e => setChannel(e.target.value as Channel)}>
              <option value="all">كل القنوات</option><option value="rep">المندوب</option><option value="salla">متجر سلة</option>
            </select>
          </label>
        </div>
      </header>

      {error && <div className="msg err">تعذر تحميل البيانات: {error}</div>}
      {loading ? <div className="loading">جاري تحميل الأرقام...</div> : (<>

      <section className="kpis" aria-label="المؤشرات الرئيسية">
        <div className="kpi primary">
          <div className="label">المبيعات مقابل المستهدف</div>
          <div className="value">{money(sales)}</div>
          <div className="bar"><div style={{ width: `${Math.min(100, achieved * 100)}%` }} /></div>
          <div className="sub">
            {target > 0 ? <>الإنجاز {pct(achieved)} · المتبقي {money(Math.max(0, target - sales))}</> : 'لم يُحدد مستهدف لهذه الفترة'}
            {change !== null && <> · <span className={change >= 0 ? 'up' : 'down'}>{change >= 0 ? '+' : ''}{pct(change)}</span></>}
          </div>
        </div>
        <div className="kpi">
          <div className="label">الربح الفعلي</div>
          <div className="value">{money(profit)}</div>
          <div className="sub">هامش الربح {sales > 0 ? pct(profit / sales) : '0%'}</div>
        </div>
        <div className="kpi">
          <div className="label">الطلبات</div>
          <div className="value">{num(cur.length)}</div>
          <div className="sub">متوسط الطلب {money(cur.length ? sales / cur.length : 0)}</div>
        </div>
        <div className="kpi">
          <div className="label">البوكسات المباعة</div>
          <div className="value">{num(boxes)}</div>
          <div className="sub">{targetBoxes > 0 ? <>من مستهدف {num(targetBoxes)} بوكس</> : 'لا يوجد مستهدف بوكسات'}</div>
        </div>
        <div className="kpi">
          <div className="label">العملاء</div>
          <div className="value">{num(active)} / {num(accounts.length)}</div>
          <div className="sub">جدد {num(newOnes)} · متوقفون {num(stopped)}</div>
        </div>
        <div className="kpi">
          <div className="label">التحصيل</div>
          <div className="value">{money(paid)}</div>
          <div className="sub">متأخر فوق 60 يوما {money(overdue60)}</div>
        </div>
        {ads.visible && (
          <div className="kpi">
            <div className="label">الإعلانات (ROAS)</div>
            <div className="value">{ads.spend > 0 ? `${(ads.revenue / ads.spend).toFixed(2)}x` : '-'}</div>
            <div className="sub">مصروف {money(ads.spend)} · إيراد {money(ads.revenue)}</div>
          </div>
        )}
      </section>

      <section className="decide" aria-label="يحتاج قرارا اليوم">
        <h2>يحتاج قرارا اليوم</h2>
        <div className="items">
          <div><span>عملاء بلا طلب منذ 20 يوما</span><strong>{num(noOrder20)}</strong></div>
          <div><span>فواتير تجاوزت الاستحقاق</span><strong>{num(overdueInvoices)}</strong></div>
          <div><span>عملاء تجاوزوا الحد الائتماني</span><strong>{num(overLimit)}</strong></div>
          <div><span>متابعات وزيارات متأخرة</span><strong>{num(lateActivities)}</strong></div>
        </div>
      </section>

      <section className="row">
        <div className="card" style={{ flex: '2 1 480px' }}>
          <div className="card-head">
            <h2>{byMonth ? 'المبيعات الشهرية' : 'المبيعات اليومية'} مقابل المستهدف</h2>
            <span className="hint">الخط المتقطع = المطلوب {byMonth ? 'كل شهر' : 'كل يوم'}</span>
          </div>
          <svg viewBox="0 0 600 220" role="img" aria-label="رسم المبيعات" style={{ width: '100%', height: 'auto' }}>
            <defs>
              {/* تدرج معدني للأعمدة: نحاسي في الأسفل وذهبي شمبانيا في الأعلى */}
              <linearGradient id="barMetal" x1="0" y1="1" x2="0" y2="0">
                <stop offset="0%" className="stop-bronze" />
                <stop offset="45%" className="stop-orange" />
                <stop offset="85%" className="stop-gold" />
                <stop offset="100%" className="stop-champagne" />
              </linearGradient>
            </defs>
            {[40, 90, 140].map(y => <line key={y} x1="0" y1={y} x2="600" y2={y} className="chart-grid" />)}
            <line x1="0" y1="190" x2="600" y2="190" className="chart-base" />
            {buckets.map((b, i) => {
              const w = 600 / buckets.length
              const h = (b.value / maxV) * 170
              return (
                <g key={b.key}>
                  <rect x={600 - (i + 1) * w + w * 0.2} y={190 - h} width={w * 0.6} height={h} fill="url(#barMetal)" rx="3">
                    <title>{b.label}: {money(b.value)}</title>
                  </rect>
                  {(buckets.length <= 12 || i % 5 === 0) && <text x={600 - (i + 0.5) * w} y="208" textAnchor="middle" className="chart-axis">{b.label}</text>}
                </g>
              )
            })}
            {perBucketTarget > 0 && <line x1="0" y1={190 - (perBucketTarget / maxV) * 170} x2="600" y2={190 - (perBucketTarget / maxV) * 170} className="chart-target" strokeDasharray="6 6" strokeWidth="1.5" />}
            {sales === 0 && <text x="300" y="120" textAnchor="middle" className="chart-note">لا توجد مبيعات في هذه الفترة</text>}
          </svg>
        </div>
        <div className="card" style={{ flex: '1 1 280px' }}>
          <h2>المبيعات حسب القناة</h2>
          {[['المندوب', chRep, ''], ['متجر سلة', chSalla, ' c2'], ['ساكورا (طرف ذو علاقة)', chRel, ' c3']].map(([n, v, c]) => (
            <div key={n as string} className="channel">
              <div className="list"><div className="item"><span>{n}</span><span>{money(v as number)}</span></div></div>
              <div className={'bar thick' + c}><div style={{ width: `${((v as number) / chMax) * 100}%` }} /></div>
            </div>
          ))}
        </div>
      </section>

      <section className="grid3">
        <div className="card">
          <h2>المبيعات حسب المنطقة</h2>
          <div className="list">
            {regionList.length ? regionList.map(([n, v]) => <div className="item" key={n}><span>{n}</span><span>{money(v)}</span></div>)
              : <div className="empty">لا توجد مبيعات بعد</div>}
          </div>
        </div>
        <div className="card">
          <h2>أفضل المنتجات ربحية</h2>
          <div className="list">
            {prodList.length ? prodList.map(([n, v]) => <div className="item" key={n}><span>{n}</span><span>{money(v.profit)} · {num(v.boxes)} بوكس</span></div>)
              : <div className="empty">لا توجد مبيعات بعد</div>}
          </div>
        </div>
        <div className="card">
          <h2>تصنيف العملاء</h2>
          <div className="list">
            {['A', 'B', 'C'].map(c => (
              <div className="item" key={c}><span>فئة {c}</span>
                <span>{num(abcCount(c))} عميل · {abcTotal > 0 ? pct((abcSales[c] || 0) / abcTotal) : '0%'} من المبيعات</span></div>
            ))}
          </div>
          <span className="hint">حسب مبيعات آخر 90 يوما</span>
        </div>
      </section>

      <section className="card">
        <div className="card-head"><h2>عملاء يحتاجون متابعة</h2><span className="hint">الأولوية لفئة A ثم الأقدم طلبا</span></div>
        {follow.length === 0 ? <div className="empty">لا يوجد عملاء متراجعون أو متوقفون حاليا</div> : (
          <div className="scroll">
            <table>
              <thead><tr><th>العميل</th><th>المدينة</th><th>الفئة</th><th>آخر طلب</th><th>الحالة</th><th>المديونية</th></tr></thead>
              <tbody>
                {follow.map(a => (
                  <tr key={a.id}>
                    <td>{a.short_name || a.legal_name}</td>
                    <td>{a.city?.name || ''}</td>
                    <td>{a.abc_manual || a.abc_class || 'C'}</td>
                    <td>{a.last_order_at ? `منذ ${daysBetween(a.last_order_at)} يوما` : 'لا يوجد'}</td>
                    <td><span className={'pill ' + a.status}>{STATUS_AR[a.status]}</span></td>
                    <td>{money(a.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      </>)}
    </>
  )
}
