import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { num } from './format'
import { VAT, sar2 } from './Products'
import { pct2 } from './Orders'
import { BarChart, ChartCard, Metric, RankBars } from './Charts'

// خطة تسويق ريزاتش 90 يوما (ملف PDF من 1 نوفمبر 2026 إلى 29 يناير 2027)
// الأرقام الثابتة هنا من الخطة، والفعلي يُقرأ من النظام: الطلبات، صرف الإعلانات، الزيارات
// ألوان ملف الخطة نفسه
const C = { navy: '#12239E', blue: '#118DFF', green: '#1AAB40', orange: '#E66C37', grey: '#B3B0AD', red: '#D64550' }
const PH_COLOR = [C.navy, C.blue, C.green]
// كل التواريخ تنحسب من تاريخ البداية المحفوظ (اليوم 1)، فلو تغير التاريخ تتحرك الخطة كلها
const DEFAULT_START = '2026-12-13'
const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const MONTHS = [
  { n: 'الشهر 1', d: [0, 29], sales: 25000, boxes: 250 },
  { n: 'الشهر 2', d: [30, 59], sales: 50000, boxes: 500 },
  { n: 'الشهر 3', d: [60, 89], sales: 70000, boxes: 730 },
]
const PHASES = [
  {
    k: 'p1', n: 'التجهيز والتشويق', d: [0, 13], goal: 'جاهزية كاملة وقائمة انتظار',
    tasks: [
      ['brand', 'اعتماد الهوية البصرية'],
      ['clips', 'تصوير 10 فيديوهات تيك توك (السكربتات في صفحة المحتوى) و3 بدايات مختلفة لكل فيديو للإعلان'],
      ['pages', 'فتح صفحات المنتج على حلازون وجسور الحلا'],
      ['creators', 'إرسال 20 بوكس لصناع محتوى صغار في الرياض (5 إلى 50 ألف متابع)'],
      ['wait', 'قائمة انتظار بخصم 10% للمسجلين'],
      ['lists', 'تجهيز عرض المتاجر والشركات وتحديد 100 متجر و40 شركة'],
    ],
  },
  {
    k: 'p2', n: 'الإطلاق', d: [14, 44], goal: '50 ألف ريال في الشهر الثاني',
    tasks: [
      ['launch', 'الإطلاق في اليوم 15 بحملة «هدية تُفتح قبل أن تُؤكل»'],
      ['weekly', 'نشر فيديوهات تيك توك حسب جدول المحتوى، وإعادة نشرها على سناب وإنستقرام'],
      ['bf', 'عرض إطلاق واحد فقط: خصم 15% على الكبير، أو بوكس صغير هدية عند شراء 3، وليس الاثنين'],
      ['stores25', 'زيارة 25 متجرا وإغلاق 8 على الأقل'],
      ['corp15', 'زيارة 15 شركة وتقديم عينات'],
    ],
  },
  {
    k: 'p3', n: 'الانتشار', d: [45, 89], goal: '70 ألف ريال في الشهر الثالث',
    tasks: [
      ['ny', 'عروض الموسم: رمضان ويوم التأسيس، وبوكسات بأسماء الشركات'],
      ['expand', 'توسيع الإعلان إلى جدة والشرقية والقصيم بعد ثبات تكلفة الشحن'],
      ['ref', 'برنامج إحالة: خصم 10% للمُحيل والمُحال'],
      ['ramadan', 'حجز مسبق لهدايا رمضان والعيد وضيافة المجالس'],
      ['stores60', 'زيارة 60 متجرا إضافيا و25 شركة'],
      ['rep', 'قرار مندوب إضافي بدوام جزئي أو بعمولة (اليوم 30)'],
    ],
  },
] as const
const SEASON: [string, string][] = [['رأس السنة', '2027-01-01'], ['بداية رمضان (تقريبي)', '2027-02-08'], ['يوم التأسيس', '2027-02-22'], ['عيد الفطر (تقريبي)', '2027-03-10']]
type Bucket = { k: string; n: string; amount: number; pl: string[] }
const BUDGETS: Record<'plan' | 'proposed', { total: number; buckets: Bucket[]; timing: [string, number][] }> = {
  plan: {
    total: 10000,
    buckets: [
      { k: 'snaptok', n: 'سناب وتيك توك', amount: 4000, pl: ['snapchat', 'tiktok'] },
      { k: 'creators', n: 'صناع المحتوى', amount: 3000, pl: ['influencers'] },
      { k: 'insta', n: 'إنستقرام', amount: 1500, pl: ['meta'] },
      { k: 'boost', n: 'تعزيز الأفضل أداء', amount: 1500, pl: ['google', 'x', 'other'] },
    ],
    timing: [['الأيام 1 إلى 45', 7000], ['الأيام 46 إلى 90', 3000]],
  },
  proposed: {
    total: 15000,
    buckets: [
      { k: 'snaptok', n: 'سناب وتيك توك', amount: 5500, pl: ['snapchat', 'tiktok'] },
      { k: 'insta', n: 'إنستقرام', amount: 2000, pl: ['meta'] },
      { k: 'retarget', n: 'إعادة الاستهداف وقوقل', amount: 1000, pl: ['google', 'x'] },
      { k: 'boost', n: 'تعزيز الأفضل أداء', amount: 1000, pl: ['other'] },
      { k: 'creators', n: 'صناع المحتوى', amount: 3500, pl: ['influencers'] },
      { k: 'production', n: 'إنتاج المحتوى', amount: 2000, pl: [] },
    ],
    timing: [['التجهيز: إنتاج وهدايا صناع المحتوى', 3500], ['الإطلاق', 5000], ['الانتشار وموسم رمضان', 6500]],
  },
}
const CPA_CAP = 25
const MIX = [{ n: 'المستهلكون', sales: 45000, boxes: 440 }, { n: 'المتاجر', sales: 15000, boxes: 190 }, { n: 'الشركات', sales: 10000, boxes: 100 }]
const DECISIONS: [string, string, string][] = [
  ['vat', 'حرج', 'تأكيد هل التكلفة شاملة الضريبة قبل أي توقيع مع المتاجر'],
  ['small42', 'مهم', 'رفع سعر الصغير للمتاجر إلى 42 ريال على الأقل'],
  ['apps', 'مهم', 'على تطبيقات التوصيل: الصغير فقط، أو رفع السعر 15%'],
  ['corp110', 'مهم', 'تسعير بوكسات الشركات المخصصة بالاسم بـ 110 ريال فأكثر'],
  ['bf1', 'مهم', 'الجمعة البيضاء: عرض واحد وليس عرضين معا'],
  ['visits85', 'تنبيه', 'حسم عدد المتاجر: 85 زيارة مخططة وليس 100. إما رفع المرحلة 3 إلى 75 أو اعتماد 85'],
  ['log', 'تشغيل', 'سجل زيارات موحد: المتجر، التاريخ، النتيجة، موعد المتابعة'],
  ['sunday', 'تشغيل', 'مراجعة أسبوعية للوحة المؤشرات كل أحد'],
]
const MISSING = ['نسبة المبيعات بين الأفراد والمتاجر والشركات', 'أسعار المنافسين: هانوفرين وفهدة', 'عمولة حلازون وجسور الحلا وتطبيقات التوصيل', 'تكلفة الشحن من القصيم إلى الرياض والمدن الأخرى', 'عدد القطع ووزن البوكس ومدة الصلاحية والنكهات', 'المخزون الحالي وتاريخ جاهزية الإنتاج']
const CONSUMER = ['tiktok', 'snapchat', 'instagram', 'facebook', 'google', 'youtube', 'x', 'influencer', 'whatsapp', 'direct', 'delivery_app']
const CORP = /شرك|فندق|فنادق|عياد|عقار|حفلات|مؤسس/
const TABS = [['track', 'المتابعة'], ['phases', 'المراحل والمهام'], ['budget', 'الميزانية'], ['field', 'المبيعات الميدانية'], ['review', 'المراجعة والقرارات']] as const
type Tab = typeof TABS[number][0]

type Order = { id: string; order_date: string; total: number; channel: string | null; account: { customer_type: string; activity: string | null } | null }
type Item = { boxes: number; order: { id: string } }
type Done = Record<string, boolean>
type Prod = { sku: string; unit_cost: number }

const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10)
const fmtD = (s: string) => new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(s + 'T00:00:00Z'))
const segOf = (o: Order) => {
  if (o.account?.customer_type === 'b2c' || (o.channel && CONSUMER.includes(o.channel)) || !o.account) return 'المستهلكون'
  if (CORP.test(o.account.activity || '')) return 'الشركات'
  return 'المتاجر'
}

export default function Campaign90() {
  const [tab, setTab] = useState<Tab>('track')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [brandId, setBrandId] = useState('')
  const [role, setRole] = useState('')
  const [done, setDone] = useState<Done>({})
  const [orders, setOrders] = useState<Order[]>([])
  const [boxesBy, setBoxesBy] = useState<Record<string, number>>({})
  const [spend, setSpend] = useState<Record<string, { spend: number; orders: number }>>({})
  const [visits, setVisits] = useState<{ at: string; ordered: boolean }[]>([])
  const [prods, setProds] = useState<Prod[]>([])
  const [start, setStart] = useState('')
  const [draft, setDraft] = useState('')
  const [mode, setMode] = useState<'plan' | 'proposed'>('plan')
  const START = start || DEFAULT_START, END = addDays(START, 89)
  const dayNo = (d: string) => Math.floor((Date.parse(d) - Date.parse(START)) / 864e5) + 1

  // الإعدادات أول، لأن تاريخ البداية يحدد فترة الطلبات
  useEffect(() => {
    supabase.from('marketing_settings').select('value').eq('key', 'plan90').then(({ data }) => {
      const v = (data?.[0]?.value || {}) as { done?: Done; startDate?: string; budget?: 'plan' | 'proposed' }
      setDone(v.done || {}); setStart(v.startDate || DEFAULT_START); setDraft(v.startDate || DEFAULT_START); setMode(v.budget || 'plan')
    })
  }, [])

  const load = useCallback(async () => {
    if (!start) return
    setLoading(true); setError('')
    const [b, me, o, it, cs, inf, ac, p] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.auth.getUser().then(u => supabase.from('profiles').select('role').eq('id', u.data.user?.id || '').single()),
      supabase.from('sales_orders').select('id, order_date, total, channel, account:accounts(customer_type, activity)').neq('status', 'cancelled').gte('order_date', START).lte('order_date', END),
      supabase.from('order_items').select('boxes, order:sales_orders!inner(id, order_date, status)').gte('order.order_date', START).lte('order.order_date', END).neq('order.status', 'cancelled'),
      supabase.from('campaign_stats').select('spend, conversions, campaigns(platform)').gte('stat_date', START).lte('stat_date', END),
      supabase.from('influencer_deals').select('cost, orders, status, publish_date').gte('publish_date', START).lte('publish_date', END),
      supabase.from('activities').select('due_at, status, visit_details(result)').eq('kind', 'visit').eq('status', 'done').is('deleted_at', null).gte('due_at', START).lte('due_at', END + 'T23:59:59'),
      supabase.from('products').select('sku, unit_cost').is('deleted_at', null),
    ])
    const err = [o, it].find(x => x.error)?.error
    if (err) { setError(err.message); setLoading(false); return }
    setBrandId(b.data?.[0]?.id || '')
    setRole((me.data as { role?: string } | null)?.role || '')
    setOrders((o.data || []) as unknown as Order[])
    const bx: Record<string, number> = {}
    for (const x of (it.data || []) as unknown as Item[]) bx[x.order.id] = (bx[x.order.id] || 0) + Number(x.boxes)
    setBoxesBy(bx)
    const m: Record<string, { spend: number; orders: number }> = {}
    const add = (k: string, sp: number, od: number) => { const r = m[k] || (m[k] = { spend: 0, orders: 0 }); r.spend += sp; r.orders += od }
    for (const x of (cs.data || []) as unknown as { spend: number; conversions: number; campaigns: { platform: string } | null }[]) add(x.campaigns?.platform || 'other', Number(x.spend), Number(x.conversions))
    for (const x of (inf.data || []) as { cost: number; orders: number; status: string }[]) if (x.status !== 'cancelled') add('influencers', Number(x.cost), Number(x.orders || 0))
    setSpend(m)
    setVisits(((ac.data || []) as unknown as { due_at: string; visit_details: { result: string | null } | { result: string | null }[] | null }[]).map(v => {
      const d = Array.isArray(v.visit_details) ? v.visit_details[0] : v.visit_details
      return { at: (v.due_at || '').slice(0, 10), ordered: d?.result === 'ordered' }
    }))
    setProds(((p.data || []) as Prod[]).map(x => ({ ...x, unit_cost: Number(x.unit_cost) })))
    setLoading(false)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start])
  useEffect(() => { load() }, [load])

  const canEdit = ['admin', 'manager', 'marketing'].includes(role)
  async function save(patch: { done?: Done; startDate?: string; budget?: 'plan' | 'proposed' }) {
    const value = { done, startDate: START, budget: mode, ...patch }
    const r = await supabase.from('marketing_settings').upsert({ brand_id: brandId, key: 'plan90', value }, { onConflict: 'brand_id,key' })
    setMsg(r.error ? 'تعذر الحفظ: ' + r.error.message : 'تم الحفظ')
    setTimeout(() => setMsg(''), 2000)
    return !r.error
  }
  async function toggle(k: string, v: boolean) {
    const nd = { ...done, [k]: v }
    setDone(nd)
    await save({ done: nd })
  }
  async function saveStart() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft)) return
    if (await save({ startDate: draft })) setStart(draft)
  }
  async function saveBudget(m: 'plan' | 'proposed') {
    if (await save({ budget: m })) setMode(m)
  }
  const B = BUDGETS[mode], TOTAL_BUDGET = B.total

  // ---------- الحسابات ----------
  const t = today(), day = Math.min(90, Math.max(0, dayNo(t)))
  const PH = PHASES.map(p => ({ ...p, from: addDays(START, p.d[0]), to: addDays(START, p.d[1]) }))
  const phase = PH.find(p => t >= p.from && t <= p.to)
  const MS = MONTHS.map(m => ({ ...m, from: addDays(START, m.d[0]), to: addDays(START, m.d[1]) }))
  const inM = (m: typeof MS[number]) => orders.filter(o => o.order_date >= m.from && o.order_date <= m.to)
  const monthly = MS.map(m => {
    const os = inM(m), sales = os.reduce((s, o) => s + Number(o.total), 0), boxes = os.reduce((s, o) => s + (boxesBy[o.id] || 0), 0)
    const len = dayNo(m.to) - dayNo(m.from) + 1, gone = Math.min(len, Math.max(0, dayNo(t) - dayNo(m.from) + 1))
    return { ...m, aSales: sales, aBoxes: boxes, gone, len, expected: m.sales * gone / len }
  })
  const totSales = monthly.reduce((s, m) => s + m.aSales, 0), totBoxes = monthly.reduce((s, m) => s + m.aBoxes, 0)
  const dueSoFar = monthly.reduce((s, m) => s + m.expected, 0)
  const cur = monthly.find(m => t >= m.from && t <= m.to)

  const seg: Record<string, number> = { 'المستهلكون': 0, 'المتاجر': 0, 'الشركات': 0 }
  orders.forEach(o => { seg[segOf(o)] += Number(o.total) })
  const direct = totSales ? seg['المستهلكون'] / totSales : 0

  const tot = Object.values(spend).reduce((s, x) => ({ spend: s.spend + x.spend, orders: s.orders + x.orders }), { spend: 0, orders: 0 })
  const cpa = tot.orders ? tot.spend / tot.orders : null
  const bucket = B.buckets.map(b => ({ ...b, actual: b.pl.reduce((s, k) => s + (spend[k]?.spend || 0), 0), orders: b.pl.reduce((s, k) => s + (spend[k]?.orders || 0), 0) }))

  const wkFrom = new Date(Date.parse(t) - 6 * 864e5).toISOString().slice(0, 10)
  const weekVisits = visits.filter(v => v.at >= wkFrom && v.at <= t).length
  const closeRate = visits.length ? visits.filter(v => v.ordered).length / visits.length : null

  const allTasks = PH.flatMap(p => p.tasks.map(x => p.k + ':' + x[0]))
  const doneTasks = allTasks.filter(k => done[k]).length

  // هامش البوكس: كما في الخطة مقابل تكلفة النظام الفعلية (قبل الضريبة)
  const cost = (sku: string) => prods.find(p => p.sku === sku)?.unit_cost
  const cL = cost('RZ-L'), cS = cost('RZ-S')
  // تقدير الحملة: كم طلب تجيبه الإعلانات عند سقف 25 وعند 15
  const adsOf = (m: 'plan' | 'proposed') => BUDGETS[m].buckets.filter(b => !['creators', 'production'].includes(b.k)).reduce((s, b) => s + b.amount, 0)
  const marginRows: [string, number, number, number | undefined][] = [
    ['الكبير للمستهلك', 125, 38, cL], ['الصغير للمستهلك', 49, 11, cS], ['الكبير للمتاجر والشركات', 96, 9, cL], ['الصغير للمتاجر', 38, 0, cS],
  ]

  return (
    <div className="c90">
      <header className="page-head c90-banner">
        <div>
          <h1>حملة 90 يوم</h1>
          <p>من {fmtD(START)} {START.slice(0, 4)} إلى {fmtD(END)} {END.slice(0, 4)} · الإطلاق {fmtD(addDays(START, 14))} · هدف 145,000 ر.س و1,480 بوكس · ميزانية {num(TOTAL_BUDGET)} ر.س{mode === 'proposed' ? ' (المقترحة)' : ''}</p>
        </div>
        <div className="filters"><span className={'pill ' + (phase ? 'st-active' : 'st-planned')}>{phase ? `اليوم ${num(day)} من 90 · مرحلة ${phase.n}` : dayNo(t) > 90 ? 'انتهت الخطة' : `تبدأ بعد ${num(1 - dayNo(t))} يوم`}</span></div>
      </header>
      {canEdit && <section className="card c90-start">
        <label className="field"><span>تاريخ بداية الخطة (اليوم 1)</span><input type="date" value={draft} onChange={e => setDraft(e.target.value)} /></label>
        <button className="btn btn-sm" disabled={draft === START} onClick={saveStart}>حفظ التاريخ</button>
        <span className="muted">الإطلاق بعد 14 يوم من البداية. المراحل والأهداف الشهرية كلها تتحرك مع التاريخ.</span>
      </section>}
      <nav className="tabs" aria-label="أقسام الحملة">
        {TABS.map(([k, l]) => <button key={k} className={'tab' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>{l}</button>)}
      </nav>
      {msg && <div className={'msg ' + (msg.startsWith('تعذر') ? 'err' : 'ok')}>{msg}</div>}
      {error && <div className="msg err">تعذر تحميل البيانات: {error}</div>}
      {loading ? <div className="loading">جاري التحميل...</div> : (<>

      {tab === 'track' && (<>
        <section className="c90-phases" aria-label="المراحل">
          {PH.map((p, i) => (
            <div key={p.k} className={'c90-ph' + (phase?.k === p.k ? ' on' : '')} style={{ background: PH_COLOR[i] }}>
              <small>الأيام {num(dayNo(p.from))} إلى {num(dayNo(p.to))}</small>
              <b>{p.n}</b>
              <small>{fmtD(p.from)} إلى {fmtD(p.to)}{phase?.k === p.k ? ' · أنت هنا' : ''}</small>
            </div>
          ))}
        </section>
        <section className="kpis">
          <div className="kpi primary">
            <div className="label">المبيعات من بداية الخطة</div>
            <div className="value">{sar2(totSales)}</div>
            <div className="bar"><div style={{ width: `${Math.min(100, totSales / 145000 * 100)}%` }} /></div>
            <div className="sub">المفروض لين اليوم {sar2(dueSoFar)} · الفرق {sar2(totSales - dueSoFar)}</div>
          </div>
          <Metric label="البوكسات المباعة" value={totBoxes} sub={`من هدف ${num(1480)}`} />
          <Metric label="نسبة البيع المباشر للمستهلك" value={totSales ? direct : null} fmt={v => pct2(v)} sub="الحد الأدنى 60%" />
          <Metric label="صرف التسويق" value={tot.spend} fmt={sar2} sub={`من ${num(TOTAL_BUDGET)} ر.س`} />
          <Metric label="تكلفة الطلب" value={cpa} fmt={sar2} sub={`السقف ${CPA_CAP} ر.س`} />
          <Metric label="زيارات آخر 7 أيام" value={weekVisits} sub="الهدف 23 أسبوعيا" />
        </section>

        {cur && totSales < dueSoFar * 0.5 && <div className="msg warn">المبيعات أقل من نص المطلوب لين اليوم. {cur.n}: المطلوب {sar2(cur.sales)}، المسجل {sar2(cur.aSales)} بعد {num(cur.gone)} يوم من {num(cur.len)}. {tot.spend === 0 ? 'وما فيه أي صرف إعلاني مسجل في النظام.' : ''} {visits.length === 0 ? 'وما فيه زيارات منجزة مسجلة.' : ''}</div>}

        <div className="grid2">
          <ChartCard title="المبيعات الشهرية: الهدف مقابل الفعلي" sub="شامل الضريبة"
            table={{ head: ['الشهر', 'الهدف', 'الفعلي', 'الإنجاز'], rows: monthly.map(m => [`${m.n} (${fmtD(m.from)} إلى ${fmtD(m.to)})`, sar2(m.sales), sar2(m.aSales), pct2(m.aSales / m.sales)]) }}>
            <BarChart cats={monthly.map(m => m.n)} series={[
              { key: 't', name: 'الهدف', color: C.grey, values: monthly.map(m => m.sales) },
              { key: 'a', name: 'الفعلي', color: C.blue, values: monthly.map(m => m.aSales) },
            ]} />
          </ChartCard>
          <ChartCard title="البوكسات الشهرية: الهدف مقابل الفعلي" sub="طاقة الإنتاج 1,000 بوكس شهريا"
            table={{ head: ['الشهر', 'الهدف', 'الفعلي'], rows: monthly.map(m => [m.n, m.boxes, m.aBoxes]) }}>
            <BarChart cats={monthly.map(m => m.n)} series={[
              { key: 't', name: 'الهدف', color: C.grey, values: monthly.map(m => m.boxes) },
              { key: 'a', name: 'الفعلي', color: C.navy, values: monthly.map(m => m.aBoxes) },
            ]} />
          </ChartCard>
        </div>

        <div className="grid2">
          <ChartCard title="مزيج المبيعات حسب العميل" sub="هدف الشهر 3: المستهلكون 64%، المتاجر 21%، الشركات 14%"
            table={{ head: ['الشريحة', 'الفعلي', 'النسبة', 'هدف الشهر 3'], rows: MIX.map(x => [x.n, sar2(seg[x.n]), totSales ? pct2(seg[x.n] / totSales) : '-', sar2(x.sales)]) }}>
            <RankBars rows={MIX.map((x, i) => ({ label: x.n, value: seg[x.n], color: [C.blue, C.navy, C.orange][i], note: `${totSales ? pct2(seg[x.n] / totSales) : '0%'} · هدف الشهر 3 ${sar2(x.sales)}` }))} fmt={v => sar2(v)} />
          </ChartCard>
          <section className="card">
            <h2>لوحة المتابعة الأسبوعية</h2>
            <div className="scroll"><table className="mini-table">
              <thead><tr><th>المؤشر</th><th>الهدف</th><th>الفعلي</th><th>المصدر</th></tr></thead>
              <tbody>
                <tr><td>تكلفة الطلب</td><td>25 ر.س أو أقل</td><td>{cpa == null ? 'لا صرف مسجل' : sar2(cpa)}</td><td>الحملات في قسم التسويق</td></tr>
                <tr><td>الزيارات</td><td>23 أسبوعيا</td><td>{num(weekVisits)}</td><td>سجل الزيارات</td></tr>
                <tr><td>نسبة الإغلاق</td><td>32% أو أكثر</td><td>{closeRate == null ? 'لا زيارات مسجلة' : pct2(closeRate)}</td><td>نتيجة الزيارة</td></tr>
                <tr><td>نسبة البيع المباشر</td><td>60% أو أكثر</td><td>{totSales ? pct2(direct) : '-'}</td><td>الطلبات</td></tr>
                <tr><td>معدل التحويل</td><td>يحدد بعد أسبوعين</td><td>من صفحة المتاجر</td><td>حلازون وجسور الحلا</td></tr>
                <tr><td>المخزون</td><td>يغطي أسبوعين</td><td>من صفحة المنتجات</td><td>المستودع</td></tr>
              </tbody>
            </table></div>
            <small className="muted">الشركات تنحسب من حقل نشاط العميل (شركة، فندق، عيادة، عقار، حفلات). كل عملائك الحاليين مسجلين متاجر.</small>
          </section>
        </div>
      </>)}

      {tab === 'phases' && (<>
        <section className="kpis">
          <Metric label="المهام المنجزة" value={doneTasks} sub={`من ${num(allTasks.length)} مهمة`} />
          {PH.map(p => <Metric key={p.k} label={p.n} value={p.tasks.filter(x => done[p.k + ':' + x[0]]).length} sub={`من ${p.tasks.length} · ${fmtD(p.from)} إلى ${fmtD(p.to)}`} />)}
        </section>
        <section className="grid3">
          {PH.map((p, i) => (
            <div className="card" key={p.k}>
              <div className="card-head"><h2>المرحلة {num(i + 1)}: {p.n}</h2><span className={'pill ' + (phase?.k === p.k ? 'st-active' : t > p.to ? 'st-ended' : 'st-planned')}>{phase?.k === p.k ? 'الحالية' : t > p.to ? 'انتهت' : 'قادمة'}</span></div>
              <small className="muted">الأيام {num(dayNo(p.from))} إلى {num(dayNo(p.to))} · {fmtD(p.from)} إلى {fmtD(p.to)} · الهدف: {p.goal}</small>
              {p.tasks.map(([k, txt]) => (
                <label key={k} className="check-row">
                  <input type="checkbox" checked={!!done[p.k + ':' + k]} disabled={!canEdit} onChange={e => toggle(p.k + ':' + k, e.target.checked)} />
                  <span className={done[p.k + ':' + k] ? 'done' : ''}>{txt}</span>
                </label>
              ))}
            </div>
          ))}
        </section>
        <section className="card">
          <h2>المواعيد المهمة</h2>
          <table className="mini-table"><tbody>
            <tr><td>بداية التجهيز</td><td>{fmtD(START)}</td><td>اليوم 1</td></tr>
            <tr><td>الإطلاق</td><td>{fmtD(addDays(START, 14))}</td><td>اليوم 15</td></tr>
            <tr><td>قرار المندوب الإضافي</td><td>{fmtD(addDays(START, 29))}</td><td>اليوم 30</td></tr>
            {SEASON.map(([n, d]) => <tr key={n}><td>{n}</td><td>{fmtD(d)}</td><td>{dayNo(d) >= 1 && dayNo(d) <= 90 ? `اليوم ${num(dayNo(d))}` : 'خارج فترة الخطة'}</td></tr>)}
            <tr><td>نهاية الخطة</td><td>{fmtD(END)}</td><td>اليوم 90</td></tr>
          </tbody></table>
          <small className="muted">مواعيد رمضان والعيد تقريبية وتعتمد على رؤية الهلال.</small>
        </section>
      </>)}

      {tab === 'budget' && (<>
        <section className="kpis">
          <div className="kpi primary"><div className="label">المصروف من {num(TOTAL_BUDGET)}</div><div className="value">{sar2(tot.spend)}</div><div className="bar"><div style={{ width: `${Math.min(100, tot.spend / TOTAL_BUDGET * 100)}%` }} /></div><div className="sub">المتبقي {sar2(TOTAL_BUDGET - tot.spend)} · {mode === 'proposed' ? 'الميزانية المقترحة معتمدة' : 'ميزانية الخطة الأصلية'}</div></div>
          <Metric label="سقف تكلفة الطلب" value={CPA_CAP} fmt={sar2} sub="ربح الكبير 38، يبقى 13 بعد الإعلان" />
          <Metric label="طلبات الإعلانات عند السقف" value={Math.floor(adsOf(mode) / CPA_CAP)} sub={`${num(adsOf(mode))} إعلانات ÷ 25`} />
          <Metric label="نسبتها من هدف المبيعات" value={TOTAL_BUDGET / 145000} fmt={v => pct2(v)} sub="من 145,000" />
        </section>

        <section className="card">
          <div className="card-head"><h2>مقارنة الميزانيتين</h2><span className={'pill ' + (mode === 'proposed' ? 'st-active' : 'st-planned')}>المعتمدة الحين: {mode === 'proposed' ? 'المقترحة 15,000' : 'الأصلية 10,000'}</span></div>
          <div className="scroll"><table className="mini-table">
            <thead><tr><th>البند</th><th>الأصلية</th><th>المقترحة</th></tr></thead>
            <tbody>
              {['snaptok', 'insta', 'retarget', 'boost', 'creators', 'production'].map(k => {
                const a1 = BUDGETS.plan.buckets.find(b => b.k === k), a2 = BUDGETS.proposed.buckets.find(b => b.k === k)
                return <tr key={k}><td>{(a2 || a1)!.n}</td><td>{a1 ? sar2(a1.amount) : '-'}</td><td>{a2 ? sar2(a2.amount) : '-'}</td></tr>
              })}
              <tr><td><strong>الإجمالي</strong></td><td><strong>{sar2(10000)}</strong></td><td><strong>{sar2(15000)}</strong></td></tr>
              <tr><td>منها إعلانات مدفوعة</td><td>{sar2(adsOf('plan'))}</td><td>{sar2(adsOf('proposed'))}</td></tr>
              <tr><td>طلبات الإعلانات عند 25 ريال</td><td>{num(adsOf('plan') / 25)}</td><td>{num(adsOf('proposed') / 25)}</td></tr>
              <tr><td>طلبات الإعلانات عند 15 ريال</td><td>{num(adsOf('plan') / 15)}</td><td>{num(adsOf('proposed') / 15)}</td></tr>
              <tr><td>نسبة من هدف المبيعات</td><td>{pct2(10000 / 145000)}</td><td>{pct2(15000 / 145000)}</td></tr>
            </tbody>
          </table></div>
          <ol className="rules">
            <li>الأصلية فيها 7,000 للإعلانات، ومعظمها يتصرف في أول 45 يوم قبل الموسم، وما فيها ريال لإنتاج الـ 30 مقطع.</li>
            <li>المقترحة تزيد الإعلانات إلى 9,500، وتضيف 2,000 لإنتاج المحتوى، وتحط أكبر صرف في موسم رمضان.</li>
            <li>شرط الصرف في مرحلة الانتشار: تكلفة الطلب في الإطلاق 25 ريال أو أقل. لو أعلى، أوقف وارجع للأصلية.</li>
          </ol>
          {canEdit && <div className="toolbar">
            {mode === 'plan'
              ? <button className="btn btn-sm" onClick={() => saveBudget('proposed')}>اعتماد الميزانية المقترحة 15,000</button>
              : <button className="btn-secondary btn-sm" onClick={() => saveBudget('plan')}>الرجوع للميزانية الأصلية 10,000</button>}
          </div>}
        </section>

        <div className="grid2">
          <ChartCard title="الميزانية المعتمدة حسب البند: المخطط مقابل المصروف"
            table={{ head: ['البند', 'المخطط', 'المصروف', 'الطلبات', 'تكلفة الطلب'], rows: bucket.map(b => [b.n, sar2(b.amount), sar2(b.actual), b.orders, b.orders ? sar2(b.actual / b.orders) : '-']) }}>
            <BarChart cats={bucket.map(b => b.n)} series={[
              { key: 'p', name: 'المخطط', color: C.grey, values: bucket.map(b => b.amount) },
              { key: 'a', name: 'المصروف', color: C.blue, values: bucket.map(b => b.actual) },
            ]} />
          </ChartCard>
          <ChartCard title="توقيت الصرف" table={{ head: ['الفترة', 'المبلغ'], rows: B.timing.map(([n, v]) => [n, sar2(v)]) }}>
            <BarChart cats={B.timing.map(([n]) => n.split(':')[0])} series={[{ key: 'v', name: 'المبلغ', color: C.navy, values: B.timing.map(([, v]) => v) }]} />
          </ChartCard>
        </div>

        <section className="card">
          <h2>قاعدة القرار الأسبوعية</h2>
          <div className="scroll"><table className="mini-table">
            <thead><tr><th>البند</th><th>تكلفة الطلب</th><th>القرار</th></tr></thead>
            <tbody>{bucket.filter(b => b.pl.length).map(b => {
              const c = b.orders ? b.actual / b.orders : null
              return <tr key={b.k}><td>{b.n}</td><td>{c == null ? '-' : sar2(c)}</td><td>{c == null ? 'ما فيه بيانات' : c < 15 ? 'زد الإنفاق' : c <= 25 ? 'استمر وجرّب محتوى جديد' : 'أوقف وانقل المبلغ'}</td></tr>
            })}</tbody>
          </table></div>
          <ol className="rules">
            <li>أقل من 15 ريال للطلب: زد الإنفاق على القناة أو المقطع.</li>
            <li>من 15 إلى 25 ريال: استمر وجرّب محتوى جديد.</li>
            <li>أكثر من 25 ريال: أوقف الإعلان وانقل المبلغ.</li>
            <li>هدايا صناع المحتوى: 20 بوكس بالتكلفة من بند صناع المحتوى.</li>
          </ol>
          <small className="muted">الصرف يتسجل من قسم التسويق (الحملات) ومن صفحة المؤثرين. إنتاج المحتوى ما له مصدر تلقائي.</small>
        </section>
      </>)}

      {tab === 'field' && (<>
        <section className="kpis">
          <Metric label="الزيارات المنجزة" value={visits.length} sub="الهدف 300 زيارة أولى ومتابعة" />
          <Metric label="زيارات آخر 7 أيام" value={weekVisits} sub="الهدف 23 (4.6 يوميا)" />
          <Metric label="نسبة الإغلاق" value={closeRate} fmt={v => pct2(v)} sub="الهدف 32%" />
          <Metric label="قرار مندوب إضافي" value={null} sub={`اليوم 30 (${fmtD(addDays(START, 29))})`} />
        </section>
        <div className="grid2">
          <ChartCard title="الزيارات الأولى المخططة" sub="المجموع 85 متجرا و40 شركة"
            table={{ head: ['المرحلة', 'متاجر', 'شركات'], rows: [['المرحلة 2', 25, 15], ['المرحلة 3', 60, 25]] }}>
            <BarChart cats={['المرحلة 2', 'المرحلة 3']} series={[
              { key: 's', name: 'متاجر', color: C.navy, values: [25, 60] },
              { key: 'c', name: 'شركات', color: C.blue, values: [15, 25] },
            ]} />
          </ChartCard>
          <section className="card">
            <h2>من نستهدف</h2>
            <table className="mini-table"><thead><tr><th>الجهة</th><th>الاستخدام</th></tr></thead><tbody>
              <tr><td>محلات الهدايا والورد</td><td>متاجر</td></tr>
              <tr><td>القهوة المختصة</td><td>متاجر</td></tr>
              <tr><td>العطور</td><td>متاجر</td></tr>
              <tr><td>الفنادق</td><td>ضيافة الغرف والنزلاء</td></tr>
              <tr><td>العيادات</td><td>هدايا المراجعين وكبار العملاء</td></tr>
              <tr><td>المكاتب العقارية</td><td>هدية تسليم المفتاح</td></tr>
              <tr><td>منظمو الحفلات</td><td>توزيعات المناسبات</td></tr>
            </tbody></table>
            <ol className="rules">
              <li>اترك عينة صغيرة وعرض أسعار مطبوع في كل زيارة.</li>
              <li>اطلب اجتماعا ثانيا خلال 7 أيام. البوكس المخصص بالاسم أقوى عرض للشركات.</li>
              <li>هامش المتجر على الكبير 29 ريال (23%). عوّضه بدفع فوري أو عينات مجانية.</li>
            </ol>
          </section>
        </div>
      </>)}

      {tab === 'review' && (<>
        {cL != null && cS != null && <div className="msg warn">التكلفة في الخطة 87 للكبير و38 للصغير. التكلفة المسجلة في النظام {sar2(cL)} و{sar2(cS)} قبل الضريبة، يعني {sar2(cL * VAT)} و{sar2(cS * VAT)} شامل الضريبة. لازم تحسم مع المحاسب أي رقم صحيح، لأن الهوامش كلها تتغير.</div>}
        <div className="grid2">
          <section className="card">
            <h2>ربح البوكس: الخطة مقابل تكلفة النظام</h2>
            <div className="scroll"><table className="mini-table">
              <thead><tr><th>البند</th><th>السعر شامل الضريبة</th><th>ربح الخطة</th><th>ربح بتكلفة النظام</th><th>الهامش</th></tr></thead>
              <tbody>{marginRows.map(([n, price, planP, c]) => {
                const real = c == null ? null : price / VAT - c
                return <tr key={n}><td>{n}</td><td>{sar2(price)}</td><td>{sar2(planP)}</td><td className={real != null && real < 0 ? 'neg-text' : ''}>{real == null ? '-' : sar2(real)}</td><td>{real == null ? '-' : pct2(real / price)}</td></tr>
              })}</tbody>
            </table></div>
            <small className="muted">ربح النظام = السعر ÷ 1.15 ناقص التكلفة. الهامش = الربح ÷ السعر شامل الضريبة.</small>
          </section>
          <section className="card">
            <h2>نقاط تعارض في الخطة</h2>
            <ol className="rules">
              <li>عرض الإطلاق: الخصم والهدية مع بعض يتركون ربح 19.75 ريال فقط (6%) على 3 بوكسات. الخصم وحده يعطي 57.75 ريال (18%).</li>
              <li>هدف الشركات 10,000 من 100 بوكس = 100 ريال للبوكس، وسعر الشركات 96. لازم تسعير البوكس المخصص فوق 100 أو بيع 105 بوكس.</li>
              <li>المتاجر المزارة 85 وليس 100 (25 + 60).</li>
              <li>عمولة 30% على تطبيقات التوصيل تخلي ربح الكبير نص ريال والصغير خسارة.</li>
              <li>خطة الإطلاق القديمة في صفحة «خطة الإطلاق والسوشيال» تبدأ 20 ديسمبر بميزانية 15,500 وبدون خصومات. هذي الخطة تبدأ {fmtD(START)} بميزانية {num(TOTAL_BUDGET)} وفيها خصومات. اعتمد وحدة.</li>
            </ol>
          </section>
        </div>
        <div className="grid2">
          <section className="card">
            <h2>قرارات قبل التنفيذ</h2>
            {DECISIONS.map(([k, lvl, txt]) => (
              <label key={k} className="check-row">
                <input type="checkbox" checked={!!done['d:' + k]} disabled={!canEdit} onChange={e => toggle('d:' + k, e.target.checked)} />
                <span className={done['d:' + k] ? 'done' : ''}>{txt}</span>
                <span className={'pill ' + (lvl === 'حرج' ? 'st-paused' : 'st-planned')}>{lvl}</span>
              </label>
            ))}
          </section>
          <section className="card">
            <h2>بيانات ناقصة</h2>
            {MISSING.map((x, i) => (
              <label key={x} className="check-row">
                <input type="checkbox" checked={!!done['m:' + i]} disabled={!canEdit} onChange={e => toggle('m:' + i, e.target.checked)} />
                <span className={done['m:' + i] ? 'done' : ''}>{x}</span>
              </label>
            ))}
          </section>
        </div>
      </>)}
      </>)}
    </div>
  )
}
