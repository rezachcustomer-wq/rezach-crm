import { useEffect, useMemo, useState } from 'react'
import { ProductName } from './Thumb'
import { supabase } from './supabase'
import { money, num, pct, iso, daysBetween, periodRange, periodLabel, prevLabel, type Period } from './format'
import { BarChart, ChartCard, LineChart, RankBars, SERIES } from './Charts'

type Channel = 'all' | 'rep' | 'salla'

type Order = {
  id: string; order_date: string; total: number; delivery_cost: number; source: string; channel: string | null
  account: { id: string; legal_name: string; short_name: string | null; is_related_party: boolean; city: { region: { name: string } | null } | null } | null
}
type Item = { qty: number; unit_cost: number; boxes: number; line_total: number; product: { name: string } | null; order: { order_date: string; source: string; account_id: string } }
type Bal = { due: number; paid: number; days_overdue: number | null }
const CH_AR: Record<string, string> = { wholesale: 'جملة وشركات', salla: 'متجر سلة', zid: 'زد', rep: 'المندوب', retail: 'تجزئة', whatsapp: 'واتساب', influencer: 'مؤثرون', hungerstation: 'هنقرستيشن', jahez: 'جاهز', keeta: 'كيتا', ninja: 'نينجا', other: 'أخرى' }
const GREY = '#B8C0CC'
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
  const [bal, setBal] = useState<Bal[]>([])

  const r = useMemo(() => periodRange(period), [period])

  useEffect(() => {
    let cancel = false
    async function load() {
      setLoading(true); setError('')
      const today = iso(new Date())
      const d90 = new Date(); d90.setDate(d90.getDate() - 90)

      let oq = supabase.from('sales_orders')
        .select('id, order_date, total, delivery_cost, source, channel, account:accounts(id, legal_name, short_name, is_related_party, city:cities(region:regions(name)))')
        .neq('status', 'cancelled').gte('order_date', r.prevFrom).lte('order_date', r.to)
      let iq = supabase.from('order_items')
        .select('qty, unit_cost, boxes, line_total, product:products(name), order:sales_orders!inner(order_date, source, status, account_id)')
        .gte('order.order_date', r.from).lte('order.order_date', r.to).neq('order.status', 'cancelled')
      if (channel !== 'all') { oq = oq.eq('source', channel); iq = iq.eq('order.source', channel) }

      const [o, it, ac, tg, pay, inv, act, s90, cs, idl, bl] = await Promise.all([
        oq,
        iq,
        supabase.from('accounts').select('id, legal_name, short_name, status, abc_class, abc_manual, last_order_at, first_order_at, balance, credit_limit, overdue_amount, max_overdue_days, city:cities(name)'),
        supabase.from('targets').select('period_start, period_end, amount, boxes').eq('level', 'company').lte('period_start', r.to).gte('period_end', r.from),
        supabase.from('order_payments').select('amount').is('voided_at', null).gte('paid_at', r.from).lte('paid_at', r.to),
        supabase.from('order_balance').select('due').gt('days_overdue', 0).gt('due', 0.005),
        supabase.from('activities').select('id', { count: 'exact', head: true }).eq('status', 'planned').lt('due_at', new Date().toISOString()),
        supabase.from('sales_orders').select('account_id, total').neq('status', 'cancelled').gt('order_date', iso(d90)),
        supabase.from('campaign_stats').select('spend, revenue').gte('stat_date', r.from).lte('stat_date', r.to),
        supabase.from('influencer_deals').select('cost, revenue, status').gte('publish_date', r.from).lte('publish_date', r.to),
        supabase.from('order_balance').select('due, paid, days_overdue'),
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
      setOverdueInvoices((inv.data || []).length)
      setLateActivities(act.count || 0)
      const cls: Record<string, string> = {}
      accs.forEach(a => { cls[a.id] = a.abc_manual || a.abc_class || 'C' })
      const by: Record<string, number> = { A: 0, B: 0, C: 0 }
      ;(s90.data || []).forEach((x: { account_id: string; total: number }) => { by[cls[x.account_id] || 'C'] += Number(x.total) })
      setAbcSales(by)
      setBal((bl.data || []) as Bal[])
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

  // اتجاه المبيعات: يومي للفترات القصيرة وشهري للسنة، مع الفترة السابقة بنفس الطول
  const byMonth = r.days > 31
  const keyOf = (d: string) => byMonth ? d.slice(0, 7) : d
  const xs: string[] = [], pxs: string[] = []
  if (byMonth) {
    const y = Number(r.from.slice(0, 4))
    for (let m = 1; m <= Number(r.to.slice(5, 7)); m++) { xs.push(`${y}-${String(m).padStart(2, '0')}`); pxs.push(`${y - 1}-${String(m).padStart(2, '0')}`) }
  } else {
    const d = new Date(r.from + 'T00:00:00'), q = new Date(r.prevFrom + 'T00:00:00')
    for (let i = 0; i < r.days; i++) { xs.push(iso(d)); pxs.push(iso(q)); d.setDate(d.getDate() + 1); q.setDate(q.getDate() + 1) }
  }
  const sumBy = (list: Order[], keys: string[]) => keys.map(k => list.filter(o => keyOf(o.order_date) === k).reduce((s, o) => s + Number(o.total), 0))
  const curVals = sumBy(cur, xs), prevVals = sumBy(prev, pxs)
  const profitVals = xs.map(k => items.filter(i => keyOf(i.order.order_date) === k).reduce((s, i) => s + Number(i.line_total) - Number(i.unit_cost) * Number(i.qty), 0))
  const trend = [
    { key: 'cur', name: 'المبيعات', color: SERIES[0], values: curVals },
    { key: 'pr', name: 'الربح', color: SERIES[2], values: profitVals },
    { key: 'prev', name: 'الفترة السابقة', color: GREY, values: prevVals },
  ]

  // العملاء: المبيعات والربح والهامش (الهامش = الربح ÷ الفاتورة شامل الضريبة)
  const cust: Record<string, { name: string; sales: number; profit: number; n: number }> = {}
  cur.forEach(o => {
    const id = o.account?.id || '-'
    cust[id] = cust[id] || { name: o.account?.short_name || o.account?.legal_name || 'بدون عميل', sales: 0, profit: 0, n: 0 }
    cust[id].sales += Number(o.total); cust[id].n++
  })
  items.forEach(i => { const c = cust[i.order.account_id]; if (c) c.profit += Number(i.line_total) - Number(i.unit_cost) * Number(i.qty) })
  const custList = Object.values(cust).sort((a, b) => b.sales - a.sales).slice(0, 10)

  // المنتجات
  const prods: Record<string, { sales: number; profit: number; boxes: number }> = {}
  items.forEach(i => {
    const n = i.product?.name || 'منتج'
    prods[n] = prods[n] || { sales: 0, profit: 0, boxes: 0 }
    prods[n].sales += Number(i.line_total)
    prods[n].profit += Number(i.line_total) - Number(i.unit_cost) * Number(i.qty)
    prods[n].boxes += Number(i.boxes)
  })
  const prodList = Object.entries(prods).sort((a, b) => b[1].sales - a[1].sales).slice(0, 6)

  // القنوات حسب حقل القناة في الطلب
  const chans: Record<string, number> = {}
  cur.forEach(o => { const k = o.account?.is_related_party ? 'ساكورا (طرف ذو علاقة)' : CH_AR[o.channel || o.source] || o.channel || o.source || 'بدون قناة'; chans[k] = (chans[k] || 0) + Number(o.total) })
  const chanList = Object.entries(chans).sort((a, b) => b[1] - a[1])

  const regions: Record<string, number> = {}
  cur.forEach(o => { const n = o.account?.city?.region?.name || 'غير محددة'; regions[n] = (regions[n] || 0) + Number(o.total) })
  const regionList = Object.entries(regions).sort((a, b) => b[1] - a[1]).slice(0, 6)

  // أعمار الديون من رصيد الفواتير الفعلي
  const AGES: [string, (d: number) => boolean][] = [['لم يستحق', d => d <= 0], ['1 إلى 30 يوم', d => d > 0 && d <= 30], ['31 إلى 60', d => d > 30 && d <= 60], ['61 إلى 90', d => d > 60 && d <= 90], ['فوق 90 يوم', d => d > 90]]
  const open = bal.filter(b => Number(b.due) > 0.005)
  const aging = AGES.map(([l, f]) => ({ l, v: open.filter(b => f(Number(b.days_overdue || 0))).reduce((s, b) => s + Number(b.due), 0) }))
  const paidAll = bal.reduce((s, b) => s + Number(b.paid), 0), dueAll = open.reduce((s, b) => s + Number(b.due), 0)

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

      <section className="kpis kpis-tiered" aria-label="المؤشرات الرئيسية">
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
          {sales > 0 ? <div className="value">{money(profit)}</div> : <div className="value nil">ما فيه مبيعات بعد</div>}
          <div className="sub">{sales > 0 ? <>هامش الربح {pct(profit / sales)}</> : 'يظهر الربح مع أول فاتورة'}</div>
        </div>
        <div className="kpi">
          <div className="label">التحصيل</div>
          {paid ? <div className="value">{money(paid)}</div> : <div className="value nil">ما فيه تحصيل بعد</div>}
          <div className="sub">{overdue60 ? <>متأخر فوق 60 يوما {money(overdue60)}</> : 'ما فيه ديون متأخرة فوق 60 يوما'}</div>
        </div>
        <div className="kpi">
          <div className="label">الطلبات</div>
          {cur.length ? <div className="value">{num(cur.length)}</div> : <div className="value nil">ما فيه طلبات</div>}
          <div className="sub">{cur.length ? <>متوسط الطلب {money(sales / cur.length)}</> : 'في هذي الفترة'}</div>
        </div>
        <div className="kpi">
          <div className="label">البوكسات المباعة</div>
          {boxes ? <div className="value">{num(boxes)}</div> : <div className="value nil">ما انباع شي</div>}
          <div className="sub">{targetBoxes > 0 ? <>من مستهدف {num(targetBoxes)} بوكس</> : 'لا يوجد مستهدف بوكسات'}</div>
        </div>
        <div className="kpi">
          <div className="label">العملاء</div>
          <div className="value">{num(active)} <span className="of">نشط من {num(accounts.length)}</span></div>
          <div className="sub">جدد {num(newOnes)} · متوقفون {num(stopped)}</div>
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

      <ChartCard title={byMonth ? 'المبيعات والربح شهريا' : 'المبيعات والربح يوميا'} sub={`شامل الضريبة، مقارنة ${prevLabel[period]}${target > 0 ? ` · المستهدف ${money(target)}` : ''}`}
        table={{ head: [byMonth ? 'الشهر' : 'اليوم', 'المبيعات', 'الربح', 'الفترة السابقة'], rows: xs.map((k, i) => [k, money(curVals[i]), money(profitVals[i]), money(prevVals[i])]) }}>
        <LineChart x={xs} series={trend} height={260} />
      </ChartCard>

      <div className="grid2">
        <ChartCard title="أعلى العملاء مبيعا" sub="الربح والهامش تحت اسم كل عميل"
          table={{ head: ['العميل', 'الطلبات', 'المبيعات', 'الربح', 'الهامش'], rows: custList.map(c => [c.name, c.n, money(c.sales), money(c.profit), c.sales ? pct(c.profit / c.sales) : '-']) }}>
          <RankBars rows={custList.map(c => ({ label: c.name, value: c.sales, note: `ربح ${money(c.profit)} · هامش ${c.sales ? pct(c.profit / c.sales) : '-'}` }))} />
        </ChartCard>
        <ChartCard title="المنتجات: المبيعات مقابل الربح" sub="قبل الضريبة"
          table={{ head: ['المنتج', 'البوكسات', 'المبيعات', 'الربح', 'الهامش'], rows: prodList.map(([n, v]) => [n, num(v.boxes), money(v.sales), money(v.profit), v.sales ? pct(v.profit / v.sales) : '-']) }}>
          <div className="prank">{prodList.map(([n, v]) => <ProductName key={n} name={n} size={44} sub={<small className="muted">{num(v.boxes)} بوكس · {money(v.sales)}</small>} />)}</div>
          <BarChart cats={prodList.map(([n]) => n)} series={[
            { key: 's', name: 'المبيعات', color: SERIES[0], values: prodList.map(([, v]) => v.sales) },
            { key: 'p', name: 'الربح', color: SERIES[2], values: prodList.map(([, v]) => v.profit) },
          ]} />
        </ChartCard>
      </div>

      <div className="grid2">
        <ChartCard title="الديون حسب العمر" sub={`محصل ${money(paidAll)} · متبقي ${money(dueAll)} · كل الفواتير`}
          table={{ head: ['العمر', 'المبلغ المتبقي'], rows: aging.map(a => [a.l, money(a.v)]) }}>
          <BarChart cats={aging.map(a => a.l)} series={[{ key: 'd', name: 'المتبقي', color: SERIES[1], values: aging.map(a => a.v) }]} />
        </ChartCard>
        <ChartCard title="المبيعات حسب القناة" table={{ head: ['القناة', 'المبيعات', 'النسبة'], rows: chanList.map(([n, v]) => [n, money(v), sales ? pct(v / sales) : '-']) }}>
          <RankBars rows={chanList.map(([n, v]) => ({ label: n, value: v, note: sales ? pct(v / sales) : '' }))} color={SERIES[4]} />
        </ChartCard>
      </div>

      <div className="grid2">
        <ChartCard title="المبيعات حسب المنطقة" table={{ head: ['المنطقة', 'المبيعات'], rows: regionList.map(([n, v]) => [n, money(v)]) }}>
          <RankBars rows={regionList.map(([n, v]) => ({ label: n, value: v }))} color={SERIES[2]} />
        </ChartCard>
        <ChartCard title="تصنيف العملاء ABC" sub="نصيب كل فئة من مبيعات آخر 90 يوما"
          table={{ head: ['الفئة', 'العملاء', 'المبيعات', 'النسبة'], rows: ['A', 'B', 'C'].map(c => [c, abcCount(c), money(abcSales[c] || 0), abcTotal ? pct((abcSales[c] || 0) / abcTotal) : '-']) }}>
          <RankBars rows={['A', 'B', 'C'].map((c, i) => ({ label: `فئة ${c}`, value: abcSales[c] || 0, note: `${num(abcCount(c))} عميل · ${abcTotal ? pct((abcSales[c] || 0) / abcTotal) : '0%'}`, color: [SERIES[0], SERIES[3], GREY][i] }))} />
        </ChartCard>
      </div>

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
