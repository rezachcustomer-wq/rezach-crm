import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { num } from './format'
import { VAT, sar2 } from './Products'
import { pct2 } from './Orders'
import { BarChart, ChartCard, Metric, RankBars } from './Charts'

// خطة ريزاتش 90 يوم: تيك توك أولا
// مبنية على خطة الـ PDF (الأهداف والميدان والتسعير) مع محرك محتوى من 10 فيديوهات تيك توك أساسية
// الأرقام الثابتة هنا من الخطة، والفعلي يُقرأ من النظام: الطلبات، الصرف، الزيارات، المحتوى
const C = { navy: '#12239E', blue: '#118DFF', green: '#1AAB40', orange: '#E66C37', grey: '#B3B0AD', red: '#D64550' }
const PH_COLOR = [C.navy, C.blue, C.green]
const DEFAULT_START = '2026-12-13'
const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }

// هدفان: الأساسي عند تكلفة طلب 25 ريال، والطموح عند 15 ريال
const MONTHS = [
  { n: 'الشهر 1', d: [0, 29], base: 20000, sales: 25000, bBoxes: 200, boxes: 250 },
  { n: 'الشهر 2', d: [30, 59], base: 40000, sales: 50000, bBoxes: 400, boxes: 500 },
  { n: 'الشهر 3', d: [60, 89], base: 50000, sales: 70000, bBoxes: 520, boxes: 730 },
]
const BASE_TOTAL = 110000, STRETCH_TOTAL = 145000, BASE_BOXES = 1120, STRETCH_BOXES = 1480
const PHASES = [
  {
    k: 'q1', n: 'التجهيز', d: [0, 13], goal: 'الحساب والتتبع والفيديوهات جاهزة قبل أول ريال إعلان',
    tasks: [
      ['acct', 'تجهيز حساب تيك توك: الاسم، البايو، رابط الطلب، صورة الحساب'],
      ['pixel', 'تركيب بكسل تيك توك والتأكد من وصول حدث الشراء'],
      ['shoot', 'تصوير الـ 10 فيديوهات الأساسية، ولكل فيديو 3 بدايات مختلفة'],
      ['seed', 'نشر 6 منشورات على الأقل قبل الإطلاق، منها فيديوهات التشويق'],
      ['pages', 'فتح صفحات المنتج في حلازون وجسور الحلا ومعرفة العمولة'],
      ['creators', 'إرسال 20 بوكس لصناع محتوى صغار في الرياض وأخذ إذن الإعلان على فيديوهاتهم'],
      ['wait', 'قائمة انتظار بخصم 10% من فيديوهات التشويق'],
      ['lists', 'تحديد 100 متجر و40 شركة للزيارات'],
    ],
  },
  {
    k: 'q2', n: 'الإطلاق والاختبار', d: [14, 44], goal: 'نعرف أي فيديو وأي بداية تبيع بأقل من 25 ريال للطلب',
    tasks: [
      ['launch', 'الإطلاق بفيديو فتح البوكس الكامل'],
      ['test', 'تشغيل الـ 30 نسخة إعلان 3 أيام، ثم إيقاف أضعف 20% ونقل ميزانيتها'],
      ['phone', 'فيديوهين بالجوال كل أسبوع: تجهيز الطلبات، التغليف، ردة فعل العملاء'],
      ['spark', 'تحويل أفضل فيديوهات صناع المحتوى إلى إعلانات'],
      ['repost', 'إعادة نشر كل فيديو في سناب وريلز إنستقرام'],
      ['offer', 'عرض إطلاق واحد فقط: خصم 15% على الكبير، أو بوكس صغير هدية عند شراء 3'],
      ['field', 'زيارة 25 متجرا و15 شركة، وإغلاق 8 متاجر على الأقل'],
      ['rep', 'قرار مندوب إضافي بدوام جزئي أو بعمولة (اليوم 30)'],
    ],
  },
  {
    k: 'q3', n: 'موسم رمضان', d: [45, 89], goal: 'أعلى مبيعات في الخطة: ضيافة رمضان وعيديات العيد',
    tasks: [
      ['scale', 'نقل أغلب الميزانية للفيديوهات الرابحة فقط'],
      ['retarget', 'إعادة استهداف من شاهد نص الفيديو أو زار صفحة المنتج'],
      ['ramadan', 'فيديو ضيافة رمضان وحجز مسبق قبل رمضان بأسبوع'],
      ['corp', 'بوكسات الشركات لرمضان والعيد بسعر 110 ريال فأكثر'],
      ['eid', 'فيديو عيديات العيد قبل العيد بأسبوعين'],
      ['field3', 'زيارة 60 متجرا و25 شركة'],
      ['expand', 'التوسع لجدة والشرقية والقصيم بعد معرفة تكلفة الشحن'],
    ],
  },
] as const
const SEASON: [string, string][] = [['رأس السنة', '2027-01-01'], ['بداية رمضان (تقريبي)', '2027-02-08'], ['يوم التأسيس', '2027-02-22'], ['عيد الفطر (تقريبي)', '2027-03-10']]
type Bucket = { k: string; n: string; amount: number; pl: string[] }
const BUDGETS: Record<'plan' | 'proposed', { label: string; total: number; buckets: Bucket[]; timing: [string, number][] }> = {
  plan: {
    label: 'خطة الـ PDF',
    total: 10000,
    buckets: [
      { k: 'tiktok', n: 'سناب وتيك توك', amount: 4000, pl: ['snapchat', 'tiktok'] },
      { k: 'insta', n: 'إنستقرام', amount: 1500, pl: ['meta'] },
      { k: 'retarget', n: 'تعزيز الأفضل أداء', amount: 1500, pl: ['google', 'x', 'other'] },
      { k: 'creators', n: 'صناع المحتوى', amount: 3000, pl: ['influencers'] },
    ],
    timing: [['الأيام 1 إلى 45', 7000], ['الأيام 46 إلى 90', 3000]],
  },
  proposed: {
    label: 'خطة تيك توك أولا',
    total: 15000,
    buckets: [
      { k: 'tiktok', n: 'إعلانات تيك توك', amount: 6500, pl: ['tiktok'] },
      { k: 'snap', n: 'إعلانات سناب', amount: 1500, pl: ['snapchat'] },
      { k: 'insta', n: 'ريلز إنستقرام', amount: 1000, pl: ['meta'] },
      { k: 'retarget', n: 'إعادة الاستهداف', amount: 1000, pl: ['google', 'x', 'other'] },
      { k: 'creators', n: 'صناع المحتوى', amount: 3000, pl: ['influencers'] },
      { k: 'production', n: 'تصوير الـ 10 فيديوهات', amount: 2000, pl: [] },
    ],
    timing: [['التجهيز: تصوير وهدايا صناع المحتوى', 3500], ['الإطلاق والاختبار', 5000], ['موسم رمضان', 6500]],
  },
}
const CPA_CAP = 25, CPA_GOOD = 15, AOV = 140
const MIX = [{ n: 'المستهلكون', base: 70000 }, { n: 'المتاجر', base: 25000 }, { n: 'الشركات', base: 15000 }]
const DECISIONS: [string, string, string][] = [
  ['vat', 'حرج', 'تأكيد التكلفة مع المحاسب: الخطة 87 و38، والنظام 67.05 و25.45 قبل الضريبة'],
  ['fees', 'حرج', 'معرفة عمولة حلازون وجسور الحلا قبل الإطلاق'],
  ['small42', 'مهم', 'رفع سعر الصغير للمتاجر إلى 42 ريال على الأقل'],
  ['apps', 'مهم', 'على تطبيقات التوصيل: الصغير فقط، أو رفع السعر 15%'],
  ['corp110', 'مهم', 'تسعير بوكسات الشركات المخصصة بالاسم بـ 110 ريال فأكثر'],
  ['offer1', 'مهم', 'عرض إطلاق واحد فقط، وليس خصم وهدية مع بعض'],
  ['aov', 'تشغيل', 'قياس متوسط طلب المستهلك في أول أسبوعين وتعديل الأهداف عليه'],
  ['sunday', 'تشغيل', 'مراجعة أسبوعية لهذي الصفحة كل أحد'],
]
const MISSING = ['متوسط قيمة طلب المستهلك الفعلي', 'عمولة حلازون وجسور الحلا وتطبيقات التوصيل', 'أسعار المنافسين: هانوفرين وفهدة', 'تكلفة الشحن من القصيم إلى الرياض والمدن الأخرى', 'عدد القطع ووزن البوكس ومدة الصلاحية والنكهات', 'المخزون الحالي وتاريخ جاهزية الإنتاج']
const CONSUMER = ['tiktok', 'snapchat', 'instagram', 'facebook', 'google', 'youtube', 'x', 'influencer', 'whatsapp', 'direct', 'delivery_app']
const CORP = /شرك|فندق|فنادق|عياد|عقار|حفلات|مؤسس/
const ST_AR: Record<string, string> = { idea: 'فكرة', preparing: 'قيد التجهيز', pending_approval: 'بانتظار الموافقة', ready: 'جاهز', published: 'منشور', analyzed: 'تم التحليل' }
const TABS = [['track', 'المتابعة'], ['content', 'محتوى تيك توك'], ['phases', 'المراحل والمهام'], ['budget', 'الميزانية'], ['field', 'المبيعات الميدانية'], ['review', 'القرارات']] as const
type Tab = typeof TABS[number][0]

type Order = { id: string; order_date: string; total: number; channel: string | null; account: { customer_type: string; activity: string | null } | null }
type Item = { boxes: number; order: { id: string } }
type Done = Record<string, boolean>
type Prod = { sku: string; unit_cost: number }
type Post = { id: string; title: string; format: string; publish_date: string; status: string; res_views: number | null; res_orders: number | null }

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
  const [posts, setPosts] = useState<Post[]>([])
  const [start, setStart] = useState('')
  const [draft, setDraft] = useState('')
  const [mode, setMode] = useState<'plan' | 'proposed'>('proposed')
  const START = start || DEFAULT_START, END = addDays(START, 89)
  const dayNo = (d: string) => Math.floor((Date.parse(d) - Date.parse(START)) / 864e5) + 1

  // الإعدادات أول، لأن تاريخ البداية يحدد فترة البيانات
  useEffect(() => {
    supabase.from('marketing_settings').select('value').eq('key', 'plan90').then(({ data }) => {
      const v = (data?.[0]?.value || {}) as { done?: Done; startDate?: string; budget?: 'plan' | 'proposed' }
      setDone(v.done || {}); setStart(v.startDate || DEFAULT_START); setDraft(v.startDate || DEFAULT_START); setMode(v.budget || 'proposed')
    })
  }, [])

  const load = useCallback(async () => {
    if (!start) return
    setLoading(true); setError('')
    const [b, me, o, it, cs, inf, ac, p, ci] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.auth.getUser().then(u => supabase.from('profiles').select('role').eq('id', u.data.user?.id || '').single()),
      supabase.from('sales_orders').select('id, order_date, total, channel, account:accounts(customer_type, activity)').neq('status', 'cancelled').gte('order_date', START).lte('order_date', END),
      supabase.from('order_items').select('boxes, order:sales_orders!inner(id, order_date, status)').gte('order.order_date', START).lte('order.order_date', END).neq('order.status', 'cancelled'),
      supabase.from('campaign_stats').select('spend, conversions, campaigns(platform)').gte('stat_date', START).lte('stat_date', END),
      supabase.from('influencer_deals').select('cost, orders, status, publish_date').gte('publish_date', START).lte('publish_date', END),
      supabase.from('activities').select('due_at, status, visit_details(result)').eq('kind', 'visit').eq('status', 'done').is('deleted_at', null).gte('due_at', START).lte('due_at', END + 'T23:59:59'),
      supabase.from('products').select('sku, unit_cost').is('deleted_at', null),
      supabase.from('content_items').select('id, title, format, publish_date, status, res_views, res_orders').eq('platform', 'tiktok').is('deleted_at', null).gte('publish_date', addDays(START, -7)).lte('publish_date', END).order('publish_date'),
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
    setPosts((ci.data || []) as Post[])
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
  // الخطة المعتمدة: تيك توك أولا بميزانية 15,000 (خطة الـ PDF للمقارنة فقط)
  const B = BUDGETS.proposed, TOTAL_BUDGET = B.total

  // ---------- الحسابات ----------
  const t = today(), day = Math.min(90, Math.max(0, dayNo(t)))
  const PH = PHASES.map(p => ({ ...p, from: addDays(START, p.d[0]), to: addDays(START, p.d[1]) }))
  const phase = PH.find(p => t >= p.from && t <= p.to)
  const MS = MONTHS.map(m => ({ ...m, from: addDays(START, m.d[0]), to: addDays(START, m.d[1]) }))
  const monthly = MS.map(m => {
    const os = orders.filter(o => o.order_date >= m.from && o.order_date <= m.to)
    const sales = os.reduce((s, o) => s + Number(o.total), 0), boxes = os.reduce((s, o) => s + (boxesBy[o.id] || 0), 0)
    const len = dayNo(m.to) - dayNo(m.from) + 1, gone = Math.min(len, Math.max(0, dayNo(t) - dayNo(m.from) + 1))
    return { ...m, aSales: sales, aBoxes: boxes, gone, len, expected: m.base * gone / len }
  })
  const totSales = monthly.reduce((s, m) => s + m.aSales, 0), totBoxes = monthly.reduce((s, m) => s + m.aBoxes, 0)
  const dueSoFar = monthly.reduce((s, m) => s + m.expected, 0)

  const seg: Record<string, number> = { 'المستهلكون': 0, 'المتاجر': 0, 'الشركات': 0 }
  orders.forEach(o => { seg[segOf(o)] += Number(o.total) })
  const direct = totSales ? seg['المستهلكون'] / totSales : 0

  const tot = Object.values(spend).reduce((s, x) => ({ spend: s.spend + x.spend, orders: s.orders + x.orders }), { spend: 0, orders: 0 })
  const cpa = tot.orders ? tot.spend / tot.orders : null
  const bucket = B.buckets.map(b => ({ ...b, actual: b.pl.reduce((s, k) => s + (spend[k]?.spend || 0), 0), orders: b.pl.reduce((s, k) => s + (spend[k]?.orders || 0), 0) }))
  const adsOf = (m: 'plan' | 'proposed') => BUDGETS[m].buckets.filter(b => !['creators', 'production'].includes(b.k)).reduce((s, b) => s + b.amount, 0)

  const wkFrom = addDays(t, -6)
  const weekVisits = visits.filter(v => v.at >= wkFrom && v.at <= t).length
  const closeRate = visits.length ? visits.filter(v => v.ordered).length / visits.length : null

  // المحتوى: الفيديوهات الأساسية (صيغة فيديو) وفيديوهات الجوال (باقي الصيغ)
  const isPub = (p: Post) => p.status === 'published' || p.status === 'analyzed'
  const heroes = posts.filter(p => p.format === 'video')
  const heroPub = heroes.filter(isPub).length
  const weekPosts = posts.filter(p => isPub(p) && p.publish_date >= wkFrom && p.publish_date <= t).length
  const views = posts.reduce((s, p) => s + Number(p.res_views || 0), 0), cOrders = posts.reduce((s, p) => s + Number(p.res_orders || 0), 0)
  const weeks = Array.from({ length: 13 }, (_, i) => {
    const a = addDays(START, i * 7), z = addDays(START, i * 7 + 6)
    return { n: `أ${i + 1}`, a, z, pub: posts.filter(p => isPub(p) && p.publish_date >= a && p.publish_date <= z).length, plan: posts.filter(p => p.publish_date >= a && p.publish_date <= z).length }
  })

  const allTasks = PH.flatMap(p => p.tasks.map(x => p.k + ':' + x[0]))
  const doneTasks = allTasks.filter(k => done[k]).length

  const cost = (sku: string) => prods.find(p => p.sku === sku)?.unit_cost
  const cL = cost('RZ-L'), cS = cost('RZ-S')
  const marginRows: [string, number, number, number | undefined][] = [
    ['الكبير للمستهلك', 125, 38, cL], ['الصغير للمستهلك', 49, 11, cS], ['الكبير للمتاجر والشركات', 96, 9, cL], ['الصغير للمتاجر', 38, 0, cS],
  ]

  return (
    <div className="c90">
      <header className="page-head c90-banner">
        <div>
          <h1>حملة 90 يوم: تيك توك أولا</h1>
          <p>من {fmtD(START)} {START.slice(0, 4)} إلى {fmtD(END)} {END.slice(0, 4)} · الإطلاق {fmtD(addDays(START, 14))} · الهدف {num(BASE_TOTAL)} ر.س والطموح {num(STRETCH_TOTAL)} · ميزانية {num(TOTAL_BUDGET)} ر.س · «هدية تُفتح قبل أن تُؤكل»</p>
        </div>
        <div className="filters"><span className={'pill ' + (phase ? 'st-active' : 'st-planned')}>{phase ? `اليوم ${num(day)} من 90 · ${phase.n}` : dayNo(t) > 90 ? 'انتهت الخطة' : `تبدأ بعد ${num(1 - dayNo(t))} يوم`}</span></div>
      </header>
      {canEdit && <section className="card c90-start">
        <label className="field"><span>تاريخ بداية الخطة (اليوم 1)</span><input type="date" value={draft} onChange={e => setDraft(e.target.value)} /></label>
        <button className="btn btn-sm" disabled={draft === START} onClick={saveStart}>حفظ التاريخ</button>
        <span className="muted">الإطلاق بعد 14 يوم من البداية. المراحل والأهداف تتحرك مع التاريخ.</span>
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
            <div className="bar"><div style={{ width: `${Math.min(100, totSales / BASE_TOTAL * 100)}%` }} /></div>
            <div className="sub">المفروض لين اليوم {sar2(dueSoFar)} · الفرق {sar2(totSales - dueSoFar)}</div>
          </div>
          <Metric label="البوكسات المباعة" value={totBoxes} sub={`الهدف ${num(BASE_BOXES)} والطموح ${num(STRETCH_BOXES)}`} />
          <Metric label="البيع المباشر للمستهلك" value={totSales ? direct : null} fmt={v => pct2(v)} sub="لازم 60% أو أكثر" />
          <Metric label="تكلفة الطلب" value={cpa} fmt={sar2} sub={`أوقف فوق ${CPA_CAP} · زد تحت ${CPA_GOOD}`} />
          <Metric label="منشورات تيك توك آخر 7 أيام" value={weekPosts} sub="الهدف 3 أسبوعيا" />
          <Metric label="زيارات آخر 7 أيام" value={weekVisits} sub="الهدف 23 أسبوعيا" />
        </section>

        <div className="grid2">
          <ChartCard title="المبيعات الشهرية: الهدف والطموح والفعلي" sub="شامل الضريبة"
            table={{ head: ['الشهر', 'الهدف', 'الطموح', 'الفعلي', 'من الهدف'], rows: monthly.map(m => [`${m.n} (${fmtD(m.from)} إلى ${fmtD(m.to)})`, sar2(m.base), sar2(m.sales), sar2(m.aSales), pct2(m.aSales / m.base)]) }}>
            <BarChart cats={monthly.map(m => m.n)} series={[
              { key: 'b', name: 'الهدف', color: C.grey, values: monthly.map(m => m.base) },
              { key: 's', name: 'الطموح', color: C.navy, values: monthly.map(m => m.sales) },
              { key: 'a', name: 'الفعلي', color: C.blue, values: monthly.map(m => m.aSales) },
            ]} />
          </ChartCard>
          <ChartCard title="مزيج المبيعات حسب العميل" sub="الهدف: المستهلكون 70 ألف، المتاجر 25 ألف، الشركات 15 ألف"
            table={{ head: ['الشريحة', 'الفعلي', 'النسبة', 'الهدف'], rows: MIX.map(x => [x.n, sar2(seg[x.n]), totSales ? pct2(seg[x.n] / totSales) : '-', sar2(x.base)]) }}>
            <RankBars rows={MIX.map((x, i) => ({ label: x.n, value: seg[x.n], color: [C.blue, C.navy, C.orange][i], note: `${totSales ? pct2(seg[x.n] / totSales) : '0%'} · الهدف ${sar2(x.base)}` }))} fmt={v => sar2(v)} />
          </ChartCard>
        </div>

        <section className="card">
          <h2>من وين يجي الهدف</h2>
          <div className="scroll"><table className="mini-table">
            <thead><tr><th>المصدر</th><th>الهدف (تكلفة طلب 25)</th><th>الطموح (تكلفة طلب 15)</th><th>الحسبة</th></tr></thead>
            <tbody>
              <tr><td>إعلانات للمستهلك</td><td>{sar2(56000)}</td><td>{sar2(93000)}</td><td>10,000 إعلانات ÷ تكلفة الطلب × {num(AOV)} ريال للطلب</td></tr>
              <tr><td>صناع المحتوى والبحث والتطبيقات</td><td>{sar2(14000)}</td><td>{sar2(12000)}</td><td>طلبات بدون إعلان مباشر</td></tr>
              <tr><td>المتاجر والشركات بالزيارات</td><td>{sar2(40000)}</td><td>{sar2(40000)}</td><td>125 زيارة أولى ونسبة إغلاق 32%</td></tr>
              <tr><td><strong>الإجمالي</strong></td><td><strong>{sar2(BASE_TOTAL)}</strong></td><td><strong>{sar2(STRETCH_TOTAL)}</strong></td><td>البيع المباشر 64% في الهدف و72% في الطموح</td></tr>
            </tbody>
          </table></div>
          <small className="muted">متوسط الطلب {num(AOV)} ريال افتراض، يعني بوكس كبير ونص تقريبا. قيسه في أول أسبوعين وعدّل الأهداف عليه.</small>
        </section>
      </>)}

      {tab === 'content' && (<>
        <section className="kpis">
          <Metric label="الفيديوهات الأساسية المنشورة" value={heroPub} sub={`من ${num(heroes.length || 10)}`} />
          <Metric label="منشورات آخر 7 أيام" value={weekPosts} sub="الهدف 3: فيديو أساسي وفيديوهين بالجوال" />
          <Metric label="المشاهدات المسجلة" value={views} sub="من نتائج كل منشور" />
          <Metric label="طلبات من المحتوى" value={cOrders} sub="من نتائج كل منشور" />
        </section>
        <div className="grid2">
          <ChartCard title="المنشورات كل أسبوع" sub="الهدف 3 منشورات في الأسبوع من الأسبوع 2"
            table={{ head: ['الأسبوع', 'من', 'المخطط في الجدول', 'المنشور'], rows: weeks.map(w => [w.n, fmtD(w.a), w.plan, w.pub]) }}>
            <BarChart cats={weeks.map(w => w.n)} series={[
              { key: 'p', name: 'في الجدول', color: C.grey, values: weeks.map(w => w.plan) },
              { key: 'u', name: 'منشور', color: C.blue, values: weeks.map(w => w.pub) },
            ]} />
          </ChartCard>
          <section className="card">
            <h2>نظام المحتوى</h2>
            <ol className="rules">
              <li>10 فيديوهات أساسية بتصوير احترافي، وهي اللي تعلن عليها.</li>
              <li>لكل فيديو 3 بدايات مختلفة في أول ثانيتين. يطلع لك 30 نسخة إعلان.</li>
              <li>فيديوهين بالجوال كل أسبوع يصورها الفريق: تجهيز الطلبات، التغليف، ردة فعل العملاء.</li>
              <li>كل فيديو ينعاد نشره في سناب وريلز إنستقرام.</li>
              <li>أي فيديو جوال يطلع تفاعله أعلى من الأساسي، حوّله لإعلان.</li>
              <li>النشر الساعة 9 بالليل.</li>
            </ol>
            <small className="muted">سجّل فيديوهات الجوال في صفحة المحتوى بصيغة «ريل» أو «UGC» حتى تنحسب هنا.</small>
          </section>
        </div>
        <section className="card">
          <h2>جدول فيديوهات تيك توك</h2>
          {posts.length === 0 ? <div className="empty">ما فيه فيديوهات في فترة الخطة</div> : (
            <div className="scroll"><table className="mini-table">
              <thead><tr><th>التاريخ</th><th>اليوم</th><th>الفيديو</th><th>النوع</th><th>الحالة</th><th>المشاهدات</th><th>الطلبات</th></tr></thead>
              <tbody>{posts.map(p => (
                <tr key={p.id}><td>{fmtD(p.publish_date)}</td><td>{num(dayNo(p.publish_date))}</td><td>{p.title}</td><td>{p.format === 'video' ? 'أساسي' : 'جوال'}</td>
                  <td><span className={'pill ' + (isPub(p) ? 'st-active' : 'st-planned')}>{ST_AR[p.status] || p.status}</span></td>
                  <td>{p.res_views == null ? '-' : num(p.res_views)}</td><td>{p.res_orders == null ? '-' : num(p.res_orders)}</td></tr>
              ))}</tbody>
            </table></div>
          )}
          <small className="muted">السكربت والكابشن لكل فيديو في صفحة المحتوى.</small>
        </section>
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
            <tr><td>أول قرار على الإعلانات</td><td>{fmtD(addDays(START, 17))}</td><td>اليوم 18</td></tr>
            <tr><td>قرار المندوب الإضافي</td><td>{fmtD(addDays(START, 29))}</td><td>اليوم 30</td></tr>
            {SEASON.map(([n, d]) => <tr key={n}><td>{n}</td><td>{fmtD(d)}</td><td>{dayNo(d) >= 1 && dayNo(d) <= 90 ? `اليوم ${num(dayNo(d))}` : 'خارج فترة الخطة'}</td></tr>)}
            <tr><td>نهاية الخطة</td><td>{fmtD(END)}</td><td>اليوم 90</td></tr>
          </tbody></table>
          <small className="muted">مواعيد رمضان والعيد تقريبية وتعتمد على رؤية الهلال.</small>
        </section>
      </>)}

      {tab === 'budget' && (<>
        <section className="kpis">
          <div className="kpi primary"><div className="label">المصروف من {num(TOTAL_BUDGET)}</div><div className="value">{sar2(tot.spend)}</div><div className="bar"><div style={{ width: `${Math.min(100, tot.spend / TOTAL_BUDGET * 100)}%` }} /></div><div className="sub">المتبقي {sar2(TOTAL_BUDGET - tot.spend)} · {B.label}</div></div>
          <Metric label="طلبات الإعلانات عند 25 ريال" value={Math.floor(adsOf(mode) / CPA_CAP)} sub={`${num(adsOf(mode))} إعلانات ÷ 25`} />
          <Metric label="طلبات الإعلانات عند 15 ريال" value={Math.floor(adsOf(mode) / CPA_GOOD)} sub={`${num(adsOf(mode))} إعلانات ÷ 15`} />
          <Metric label="الميزانية من الهدف" value={TOTAL_BUDGET / BASE_TOTAL} fmt={v => pct2(v)} sub={`من ${num(BASE_TOTAL)}`} />
        </section>
        <div className="grid2">
          <ChartCard title="الميزانية حسب البند: المخطط مقابل المصروف"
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
        <div className="grid2">
          <section className="card">
            <h2>قاعدة القرار</h2>
            <div className="scroll"><table className="mini-table">
              <thead><tr><th>البند</th><th>تكلفة الطلب</th><th>القرار</th></tr></thead>
              <tbody>{bucket.filter(b => b.pl.length).map(b => {
                const c = b.orders ? b.actual / b.orders : null
                return <tr key={b.k}><td>{b.n}</td><td>{c == null ? '-' : sar2(c)}</td><td>{c == null ? 'ما فيه بيانات' : c < CPA_GOOD ? 'زد الإنفاق 20%' : c <= CPA_CAP ? 'استمر وجرّب بداية جديدة' : 'أوقف وانقل المبلغ'}</td></tr>
              })}</tbody>
            </table></div>
            <ol className="rules">
              <li>كل نسخة إعلان تاخذ 3 أيام قبل الحكم عليها.</li>
              <li>إذا طلعت التكلفة عالية، غيّر أول ثانيتين من الفيديو قبل ما تغير المنصة.</li>
              <li>صرف موسم رمضان مشروط: تكلفة الطلب في الإطلاق 25 ريال أو أقل.</li>
              <li>إعادة الاستهداف ما تبدأ قبل ما يتجمع جمهور شاهد الفيديوهات، يعني بعد أسبوع من الإطلاق.</li>
            </ol>
          </section>
          <section className="card">
            <h2>مقارنة بخطة الـ PDF</h2>
            <div className="scroll"><table className="mini-table">
              <thead><tr><th>البند</th><th>خطة الـ PDF</th><th>تيك توك أولا</th></tr></thead>
              <tbody>
                <tr><td>الإجمالي</td><td>{sar2(BUDGETS.plan.total)}</td><td>{sar2(BUDGETS.proposed.total)}</td></tr>
                <tr><td>إعلانات مدفوعة</td><td>{sar2(adsOf('plan'))}</td><td>{sar2(adsOf('proposed'))}</td></tr>
                <tr><td>منها تيك توك</td><td>مشتركة مع سناب 4,000</td><td>{sar2(6500)}</td></tr>
                <tr><td>صناع المحتوى</td><td>{sar2(3000)}</td><td>{sar2(3000)}</td></tr>
                <tr><td>تصوير المحتوى</td><td>-</td><td>{sar2(2000)}</td></tr>
                <tr><td>أكبر صرف</td><td>أول 45 يوم</td><td>موسم رمضان</td></tr>
              </tbody>
            </table></div>
          </section>
        </div>
      </>)}

      {tab === 'field' && (<>
        <section className="kpis">
          <Metric label="الزيارات المنجزة" value={visits.length} sub="الهدف 125 زيارة أولى ومتابعاتها" />
          <Metric label="زيارات آخر 7 أيام" value={weekVisits} sub="الهدف 23 (4.6 يوميا)" />
          <Metric label="نسبة الإغلاق" value={closeRate} fmt={v => pct2(v)} sub="الهدف 32%" />
          <Metric label="قرار مندوب إضافي" value={null} sub={`اليوم 30 (${fmtD(addDays(START, 29))})`} />
        </section>
        <div className="grid2">
          <ChartCard title="الزيارات الأولى المخططة" sub="85 متجرا و40 شركة"
            table={{ head: ['المرحلة', 'متاجر', 'شركات'], rows: [['الإطلاق والاختبار', 25, 15], ['موسم رمضان', 60, 25]] }}>
            <BarChart cats={['الإطلاق والاختبار', 'موسم رمضان']} series={[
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
              <tr><td>الفنادق</td><td>ضيافة الغرف والنزلاء ورمضان</td></tr>
              <tr><td>العيادات</td><td>هدايا المراجعين وكبار العملاء</td></tr>
              <tr><td>المكاتب العقارية</td><td>هدية تسليم المفتاح</td></tr>
              <tr><td>الشركات</td><td>عيديات الموظفين والعملاء</td></tr>
            </tbody></table>
            <ol className="rules">
              <li>وريهم فيديو فتح البوكس من جوالك في الزيارة. أقوى من الكتالوج.</li>
              <li>اترك عينة صغيرة وعرض أسعار مطبوع.</li>
              <li>اطلب اجتماعا ثانيا خلال 7 أيام. للشركات اعرض البوكس باسم شركتهم.</li>
            </ol>
          </section>
        </div>
      </>)}

      {tab === 'review' && (<>
        {cL != null && cS != null && <div className="msg warn">التكلفة في ملف الـ PDF 87 للكبير و38 للصغير. التكلفة المسجلة في النظام {sar2(cL)} و{sar2(cS)} قبل الضريبة، يعني {sar2(cL * VAT)} و{sar2(cS * VAT)} شامل الضريبة. احسمها مع المحاسب لأن الهوامش كلها تتغير.</div>}
        <div className="grid2">
          <section className="card">
            <h2>قرارات قبل الإطلاق</h2>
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
        <div className="grid2">
          <section className="card">
            <h2>ربح البوكس: الـ PDF مقابل تكلفة النظام</h2>
            <div className="scroll"><table className="mini-table">
              <thead><tr><th>البند</th><th>السعر شامل الضريبة</th><th>ربح الـ PDF</th><th>ربح بتكلفة النظام</th><th>الهامش</th></tr></thead>
              <tbody>{marginRows.map(([n, price, planP, c]) => {
                const real = c == null ? null : price / VAT - c
                return <tr key={n}><td>{n}</td><td>{sar2(price)}</td><td>{sar2(planP)}</td><td className={real != null && real < 0 ? 'neg-text' : ''}>{real == null ? '-' : sar2(real)}</td><td>{real == null ? '-' : pct2(real / price)}</td></tr>
              })}</tbody>
            </table></div>
            <small className="muted">ربح النظام = السعر ÷ 1.15 ناقص التكلفة. الهامش = الربح ÷ السعر شامل الضريبة.</small>
          </section>
          <section className="card">
            <h2>وش تغير عن خطة الـ PDF</h2>
            <ol className="rules">
              <li>المحتوى: 10 فيديوهات تيك توك أساسية بـ 30 نسخة إعلان، بدل 30 مقطع و5 فيديوهات أسبوعيا.</li>
              <li>الميزانية: 15,000 بدل 10,000، وتيك توك له 6,500 لحاله.</li>
              <li>التوقيت: يبدأ 13 ديسمبر وأكبر صرف في رمضان، بدل نوفمبر.</li>
              <li>الأهداف: هدف أساسي 110 ألف عند تكلفة طلب 25، وطموح 145 ألف عند 15.</li>
              <li>العروض: عرض إطلاق واحد، وشلنا الجمعة البيضاء لأنها فاتت.</li>
              <li>اللي ما تغير: البيع الميداني، وشرط 60% بيع مباشر، وقرارات التسعير.</li>
            </ol>
          </section>
        </div>
      </>)}
      </>)}
    </div>
  )
}
