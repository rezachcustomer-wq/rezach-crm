import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { money, num, pct, iso, periodRange, periodLabel, type Period } from './format'
import { FormModal, clean, arabicError, type Field } from './ui'

// ---------------- القوائم المرجعية ----------------
const AD_PLATFORMS: [string, string][] = [['snapchat', 'سناب شات'], ['tiktok', 'تيك توك'], ['meta', 'ميتا (إنستقرام وفيسبوك)'], ['google', 'قوقل'], ['x', 'إكس'], ['other', 'أخرى']]
const BUDGET_PLATFORMS: [string, string][] = [...AD_PLATFORMS.slice(0, 5), ['influencers', 'المؤثرون'], ['other', 'أخرى']]
const INF_PLATFORMS: [string, string][] = [['snapchat', 'سناب شات'], ['tiktok', 'تيك توك'], ['instagram', 'إنستقرام'], ['x', 'إكس'], ['youtube', 'يوتيوب'], ['other', 'أخرى']]
const CONTENT_PLATFORMS: [string, string][] = [...INF_PLATFORMS.slice(0, 5), ['website', 'المتجر'], ['other', 'أخرى']]
const OBJECTIVES: [string, string][] = [['sales', 'مبيعات'], ['awareness', 'وعي بالعلامة'], ['traffic', 'زيارات'], ['leads', 'عملاء محتملون'], ['other', 'أخرى']]
const CAMP_STATUS: [string, string][] = [['planned', 'مخططة'], ['active', 'نشطة'], ['paused', 'متوقفة مؤقتا'], ['ended', 'منتهية']]
const DEAL_STATUS: [string, string][] = [['agreed', 'متفق عليه'], ['published', 'تم النشر'], ['cancelled', 'ملغي']]
const FORMATS: [string, string][] = [['post', 'منشور'], ['reel', 'ريلز / فيديو قصير'], ['story', 'ستوري'], ['video', 'فيديو طويل'], ['article', 'مقال'], ['other', 'أخرى']]
const CONTENT_STATUS: [string, string][] = [['idea', 'فكرة'], ['writing', 'كتابة'], ['design', 'تصميم'], ['scheduled', 'مجدول'], ['published', 'منشور']]
const label = (list: [string, string][], v: string) => list.find(x => x[0] === v)?.[1] || v

type Campaign = { id: string; name: string; platform: string; objective: string | null; start_date: string; end_date: string | null; budget: number; coupon_code: string | null; status: string; notes: string | null }
type Stat = { campaign_id: string; stat_date: string; spend: number; impressions: number; clicks: number; conversions: number; revenue: number }
type Budget = { id: string; platform: string; month: string; amount: number }
type Influencer = { id: string; name: string; platform: string; profile_url: string | null; followers: number | null; phone: string | null; notes: string | null }
type Deal = { id: string; influencer_id: string; publish_date: string; cost: number; coupon_code: string | null; orders: number; revenue: number; status: string; notes: string | null }
type Content = { id: string; title: string; platform: string; format: string; publish_date: string; status: string; caption: string | null; link: string | null; campaign_id: string | null }
type CouponOrder = { coupon_code: string; total: number; delivery_cost: number; order_items: { qty: number; unit_cost: number }[] }

const TABS = [['overview', 'نظرة عامة'], ['campaigns', 'الحملات'], ['influencers', 'المؤثرون'], ['budgets', 'الميزانيات'], ['content', 'تقويم المحتوى']] as const
type Tab = typeof TABS[number][0]

const ratio = (a: number, b: number) => (b > 0 ? a / b : 0)
const roasText = (rev: number, spend: number) => (spend > 0 ? `${(rev / spend).toFixed(2)}x` : '-')

export default function Marketing() {
  const [tab, setTab] = useState<Tab>('overview')
  const [period, setPeriod] = useState<Period>('month')
  const [platform, setPlatform] = useState('all')
  const [brandId, setBrandId] = useState('')
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [stats, setStats] = useState<Stat[]>([])
  const [budgets, setBudgets] = useState<Budget[]>([])
  const [influencers, setInfluencers] = useState<Influencer[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const [content, setContent] = useState<Content[]>([])
  const [couponOrders, setCouponOrders] = useState<CouponOrder[]>([])
  const [modal, setModal] = useState<null | { kind: string; row?: Record<string, unknown> }>(null)

  const r = useMemo(() => periodRange(period), [period])
  const canEdit = ['admin', 'manager', 'marketing'].includes(role)
  const canContent = canEdit || role === 'content'

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const monthFrom = r.from.slice(0, 8) + '01'
    const [b, me, c, s, bu, inf, d, ct, co] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.auth.getUser().then(u => supabase.from('profiles').select('role').eq('id', u.data.user?.id || '').single()),
      supabase.from('campaigns').select('*').order('start_date', { ascending: false }),
      supabase.from('campaign_stats').select('campaign_id, stat_date, spend, impressions, clicks, conversions, revenue').gte('stat_date', r.from).lte('stat_date', r.to),
      supabase.from('marketing_budgets').select('id, platform, month, amount').gte('month', monthFrom).lte('month', r.to),
      supabase.from('influencers').select('*').order('name'),
      supabase.from('influencer_deals').select('*').gte('publish_date', r.from).lte('publish_date', r.to).order('publish_date', { ascending: false }),
      supabase.from('content_items').select('*').gte('publish_date', r.from).order('publish_date'),
      supabase.from('sales_orders').select('coupon_code, total, delivery_cost, order_items(qty, unit_cost)').not('coupon_code', 'is', null).neq('status', 'cancelled').gte('order_date', r.from).lte('order_date', r.to),
    ])
    setBrandId(b.data?.[0]?.id || '')
    setRole((me.data as { role?: string } | null)?.role || '')
    const firstErr = [c, s, bu, inf, d, ct, co].find(x => x.error)?.error
    if (firstErr) setError(firstErr.message)
    setCampaigns((c.data || []) as Campaign[])
    setStats((s.data || []) as Stat[])
    setBudgets((bu.data || []) as Budget[])
    setInfluencers((inf.data || []) as Influencer[])
    setDeals((d.data || []) as Deal[])
    setContent((ct.data || []) as Content[])
    setCouponOrders((co.data || []) as unknown as CouponOrder[])
    setLoading(false)
  }, [r])

  useEffect(() => { load() }, [load])

  // ---------------- الحسابات ----------------
  const campOf = useMemo(() => Object.fromEntries(campaigns.map(c => [c.id, c])), [campaigns])
  const fStats = stats.filter(s => platform === 'all' || campOf[s.campaign_id]?.platform === platform)
  const showInf = platform === 'all' || platform === 'influencers'
  const fDeals = showInf ? deals.filter(d => d.status !== 'cancelled') : []

  const adSpend = fStats.reduce((a, s) => a + Number(s.spend), 0)
  const adRev = fStats.reduce((a, s) => a + Number(s.revenue), 0)
  const adOrders = fStats.reduce((a, s) => a + Number(s.conversions), 0)
  const infSpend = fDeals.reduce((a, d) => a + Number(d.cost), 0)
  const infRev = fDeals.reduce((a, d) => a + Number(d.revenue), 0)
  const infOrders = fDeals.reduce((a, d) => a + Number(d.orders), 0)
  const spend = adSpend + infSpend
  const revenue = adRev + infRev
  const orders = adOrders + infOrders
  const impressions = fStats.reduce((a, s) => a + Number(s.impressions), 0)
  const clicks = fStats.reduce((a, s) => a + Number(s.clicks), 0)
  const budgetTotal = budgets.filter(b => platform === 'all' || b.platform === platform).reduce((a, b) => a + Number(b.amount), 0)

  // ربح الطلبات الحقيقية المرتبطة بأكواد الحملات والمؤثرين (من الطلبات المسجلة في النظام)
  const codes = new Set([...campaigns.filter(c => platform === 'all' || c.platform === platform).map(c => c.coupon_code), ...(showInf ? deals.map(d => d.coupon_code) : [])]
    .filter(Boolean).map(x => String(x).toUpperCase()))
  const linked = couponOrders.filter(o => codes.has(String(o.coupon_code).toUpperCase()))
  const linkedSales = linked.reduce((a, o) => a + Number(o.total), 0)
  const linkedProfit = linked.reduce((a, o) => a + Number(o.total) - Number(o.delivery_cost) - (o.order_items || []).reduce((x, i) => x + Number(i.qty) * Number(i.unit_cost), 0), 0)
  // صافي تقديري: الإيراد المنسوب × هامش الربح الفعلي لطلبات الأكواد − المصروف
  const margin = linkedSales > 0 ? linkedProfit / linkedSales : null
  const netAfterAds = margin === null ? null : revenue * margin - spend

  const byPlatform = BUDGET_PLATFORMS.map(([p, name]) => {
    const st = p === 'influencers' ? [] : stats.filter(s => campOf[s.campaign_id]?.platform === p)
    const sp = p === 'influencers' ? deals.filter(d => d.status !== 'cancelled').reduce((a, d) => a + Number(d.cost), 0) : st.reduce((a, s) => a + Number(s.spend), 0)
    const rv = p === 'influencers' ? deals.filter(d => d.status !== 'cancelled').reduce((a, d) => a + Number(d.revenue), 0) : st.reduce((a, s) => a + Number(s.revenue), 0)
    const od = p === 'influencers' ? deals.filter(d => d.status !== 'cancelled').reduce((a, d) => a + Number(d.orders), 0) : st.reduce((a, s) => a + Number(s.conversions), 0)
    const bg = budgets.filter(b => b.platform === p).reduce((a, b) => a + Number(b.amount), 0)
    return { p, name, sp, rv, od, bg }
  }).filter(x => x.sp > 0 || x.bg > 0 || x.rv > 0)

  const campRows = campaigns.filter(c => platform === 'all' || c.platform === platform).map(c => {
    const st = stats.filter(s => s.campaign_id === c.id)
    return { c, sp: st.reduce((a, s) => a + Number(s.spend), 0), rv: st.reduce((a, s) => a + Number(s.revenue), 0), od: st.reduce((a, s) => a + Number(s.conversions), 0) }
  })

  // ---------------- الحفظ ----------------
  async function save(table: string, values: Record<string, unknown>, id?: string) {
    const q = id ? supabase.from(table).update(values).eq('id', id) : supabase.from(table).insert({ ...values, brand_id: brandId })
    const { error } = await q
    if (error) return arabicError(error.message)
    await load()
    return null
  }

  const campaignFields: Field[] = [
    { name: 'name', label: 'اسم الحملة', required: true, full: true },
    { name: 'platform', label: 'المنصة', type: 'select', options: AD_PLATFORMS, required: true },
    { name: 'objective', label: 'الهدف', type: 'select', options: OBJECTIVES },
    { name: 'start_date', label: 'تاريخ البداية', type: 'date', required: true },
    { name: 'end_date', label: 'تاريخ النهاية', type: 'date' },
    { name: 'budget', label: 'ميزانية الحملة (ر.س)', type: 'number', min: 0 },
    { name: 'coupon_code', label: 'كود الخصم', ltr: true, hint: 'يربط طلبات سلة بهذه الحملة' },
    { name: 'status', label: 'الحالة', type: 'select', options: CAMP_STATUS, required: true },
    { name: 'notes', label: 'ملاحظات', type: 'textarea' },
  ]
  const statFields: Field[] = [
    { name: 'stat_date', label: 'التاريخ', type: 'date', required: true, hint: 'يوم واحد، أو آخر يوم في الفترة المصدّرة' },
    { name: 'spend', label: 'المصروف (ر.س)', type: 'number', min: 0, required: true },
    { name: 'impressions', label: 'مرات الظهور', type: 'number', min: 0 },
    { name: 'clicks', label: 'النقرات', type: 'number', min: 0 },
    { name: 'conversions', label: 'الطلبات (التحويلات)', type: 'number', min: 0 },
    { name: 'revenue', label: 'الإيراد (ر.س)', type: 'number', min: 0 },
  ]
  const influencerFields: Field[] = [
    { name: 'name', label: 'اسم المؤثر', required: true },
    { name: 'platform', label: 'المنصة الأساسية', type: 'select', options: INF_PLATFORMS, required: true },
    { name: 'profile_url', label: 'رابط الحساب', type: 'url' },
    { name: 'followers', label: 'عدد المتابعين', type: 'number', min: 0 },
    { name: 'phone', label: 'الجوال', ltr: true },
    { name: 'notes', label: 'ملاحظات', type: 'textarea' },
  ]
  const dealFields: Field[] = [
    { name: 'influencer_id', label: 'المؤثر', type: 'select', options: influencers.map(i => [i.id, i.name]), required: true },
    { name: 'publish_date', label: 'تاريخ النشر', type: 'date', required: true },
    { name: 'cost', label: 'التكلفة (ر.س)', type: 'number', min: 0, required: true },
    { name: 'coupon_code', label: 'كود الخصم', ltr: true },
    { name: 'orders', label: 'الطلبات', type: 'number', min: 0 },
    { name: 'revenue', label: 'الإيراد (ر.س)', type: 'number', min: 0 },
    { name: 'status', label: 'الحالة', type: 'select', options: DEAL_STATUS, required: true },
    { name: 'notes', label: 'ملاحظات', type: 'textarea' },
  ]
  const contentFields: Field[] = [
    { name: 'title', label: 'العنوان أو الفكرة', required: true, full: true },
    { name: 'platform', label: 'المنصة', type: 'select', options: CONTENT_PLATFORMS, required: true },
    { name: 'format', label: 'النوع', type: 'select', options: FORMATS, required: true },
    { name: 'publish_date', label: 'تاريخ النشر', type: 'date', required: true },
    { name: 'status', label: 'المرحلة', type: 'select', options: CONTENT_STATUS, required: true },
    { name: 'campaign_id', label: 'مرتبط بحملة', type: 'select', options: campaigns.map(c => [c.id, c.name]) },
    { name: 'link', label: 'رابط المنشور', type: 'url' },
    { name: 'caption', label: 'النص', type: 'textarea' },
  ]
  const budgetFields: Field[] = [
    { name: 'platform', label: 'المنصة', type: 'select', options: BUDGET_PLATFORMS, required: true },
    { name: 'month', label: 'الشهر', type: 'date', required: true, hint: 'اختر أي يوم، ويُحفظ على أول الشهر' },
    { name: 'amount', label: 'المبلغ المعتمد (ر.س)', type: 'number', min: 0, required: true },
  ]

  const today = iso(new Date())
  const NUMS = ['budget', 'spend', 'impressions', 'clicks', 'conversions', 'revenue', 'followers', 'cost', 'orders', 'amount']

  function renderModal() {
    if (!modal) return null
    const close = () => setModal(null)
    const row = modal.row
    switch (modal.kind) {
      case 'campaign':
        return <FormModal title={row ? 'تعديل الحملة' : 'حملة جديدة'} fields={campaignFields}
          initial={row || { status: 'active', start_date: today }} onClose={close}
          onSubmit={v => save('campaigns', clean(v, NUMS), row?.id as string | undefined)} />
      case 'stat':
        return <FormModal title={`نتائج: ${row?.name}`} fields={statFields} initial={{ stat_date: today }} onClose={close}
          onSubmit={v => save('campaign_stats', { ...clean(v, NUMS), campaign_id: row?.id })} />
      case 'influencer':
        return <FormModal title={row ? 'تعديل المؤثر' : 'مؤثر جديد'} fields={influencerFields} initial={row || { platform: 'snapchat' }} onClose={close}
          onSubmit={v => save('influencers', clean(v, NUMS), row?.id as string | undefined)} />
      case 'deal':
        return <FormModal title={row?.id ? 'تعديل الاتفاق' : 'اتفاق إعلاني جديد'} fields={dealFields}
          initial={row || { status: 'agreed', publish_date: today }} onClose={close}
          onSubmit={v => save('influencer_deals', clean(v, NUMS), row?.id as string | undefined)} />
      case 'content':
        return <FormModal title={row ? 'تعديل المحتوى' : 'محتوى جديد'} fields={contentFields}
          initial={row || { status: 'idea', format: 'reel', platform: 'tiktok', publish_date: today }} onClose={close}
          onSubmit={v => save('content_items', clean(v), row?.id as string | undefined)} />
      case 'budget':
        return <FormModal title="ميزانية شهرية" fields={budgetFields} initial={row || { month: today }} onClose={close}
          onSubmit={async v => {
            const c = clean(v, NUMS)
            const month = String(c.month).slice(0, 8) + '01'
            const { error } = await supabase.from('marketing_budgets')
              .upsert({ brand_id: brandId, platform: c.platform, month, amount: c.amount }, { onConflict: 'brand_id,platform,month' })
            if (error) return arabicError(error.message)
            await load(); return null
          }} />
    }
    return null
  }

  if (!loading && role && !canContent) {
    return <div className="card"><h2>التسويق</h2><div className="empty">هذا القسم متاح للمدير ومسؤول التسويق ومسؤول المحتوى.</div></div>
  }

  const visibleTabs = TABS.filter(([k]) => canEdit || k === 'content')
  const current: Tab = visibleTabs.some(([k]) => k === tab) ? tab : 'content'

  return (
    <>
      <header className="page-head">
        <div>
          <h1>التسويق</h1>
          <p>{canEdit ? <>الإنفاق الإعلاني والعائد {periodLabel[period]}، لكل منصة وحملة ومؤثر</> : 'خطة المحتوى ومراحل تجهيزه'}</p>
        </div>
        <div className="filters">
          <label>الفترة
            <select value={period} onChange={e => setPeriod(e.target.value as Period)}>
              {(['today', 'week', 'month', 'year'] as Period[]).map(p => <option key={p} value={p}>{periodLabel[p]}</option>)}
            </select>
          </label>
          {canEdit && <label>المنصة
            <select value={platform} onChange={e => setPlatform(e.target.value)}>
              <option value="all">كل المنصات</option>
              {BUDGET_PLATFORMS.slice(0, 6).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>}
        </div>
      </header>

      <nav className="tabs" aria-label="أقسام التسويق">
        {visibleTabs.map(([k, l]) => (
          <button key={k} className={'tab' + (current === k ? ' active' : '')} onClick={() => setTab(k)}>{l}</button>
        ))}
      </nav>

      {error && <div className="msg err">تعذر تحميل البيانات: {error}</div>}
      {loading ? <div className="loading">جاري تحميل بيانات التسويق...</div> : (<>

      {current === 'overview' && (<>
        <section className="kpis">
          <div className="kpi primary">
            <div className="label">العائد على الإنفاق (ROAS)</div>
            <div className="value">{roasText(revenue, spend)}</div>
            <div className="sub">{spend > 0 ? <>كل ريال إعلان جاب <span className="ltr-inline">{(revenue / spend).toFixed(2)}</span> ر.س</> : 'لا يوجد مصروف في هذه الفترة'}</div>
          </div>
          <div className="kpi">
            <div className="label">المصروف</div>
            <div className="value">{money(spend)}</div>
            <div className="sub">إعلانات {money(adSpend)} · مؤثرون {money(infSpend)}</div>
          </div>
          <div className="kpi">
            <div className="label">الإيراد المنسوب</div>
            <div className="value">{money(revenue)}</div>
            <div className="sub">حسب تقارير المنصات والمؤثرين</div>
          </div>
          <div className="kpi">
            <div className="label">تكلفة الطلب (CPA)</div>
            <div className="value">{orders > 0 ? money(spend / orders) : '-'}</div>
            <div className="sub">{num(orders)} طلب</div>
          </div>
          <div className="kpi">
            <div className="label">الميزانية المستخدمة</div>
            <div className="value">{budgetTotal > 0 ? pct(ratio(spend, budgetTotal)) : '-'}</div>
            <div className="bar"><div style={{ width: `${Math.min(100, ratio(spend, budgetTotal) * 100)}%` }} /></div>
            <div className="sub">{budgetTotal > 0 ? <>من {money(budgetTotal)}</> : 'لم تحدد ميزانية لهذه الفترة'}</div>
          </div>
          <div className="kpi">
            <div className="label">صافي الربح بعد الإعلان (تقديري)</div>
            <div className={'value' + (netAfterAds !== null && netAfterAds < 0 ? ' neg' : '')}>{netAfterAds !== null ? money(netAfterAds) : '-'}</div>
            <div className="sub">{margin !== null ? <>الإيراد × هامش ربح {pct(margin)} من {num(linked.length)} طلب بكود خصم، ناقص المصروف</> : 'يظهر لما تدخل طلبات سلة بأكواد الحملات'}</div>
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>الأداء حسب المنصة</h2><span className="hint">ROAS فوق 3x يعني الحملة مربحة غالبا بعد تكلفة المنتج</span></div>
          {byPlatform.length === 0 ? <div className="empty">لا توجد مصاريف أو ميزانيات في هذه الفترة. ابدأ بإضافة حملة أو ميزانية.</div> : (
            <div className="scroll"><table>
              <thead><tr><th>المنصة</th><th>الميزانية</th><th>المصروف</th><th>المستخدم</th><th>الطلبات</th><th>الإيراد</th><th>ROAS</th><th>CPA</th></tr></thead>
              <tbody>{byPlatform.map(x => (
                <tr key={x.p}><td>{x.name}</td><td>{money(x.bg)}</td><td>{money(x.sp)}</td><td>{x.bg > 0 ? pct(ratio(x.sp, x.bg)) : '-'}</td>
                  <td>{num(x.od)}</td><td>{money(x.rv)}</td><td><RoasPill rev={x.rv} spend={x.sp} /></td><td>{x.od > 0 ? money(x.sp / x.od) : '-'}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </section>

        <section className="grid3">
          <div className="card">
            <h2>مسار العميل</h2>
            <div className="list">
              <div className="item"><span>مرات الظهور</span><span>{num(impressions)}</span></div>
              <div className="item"><span>النقرات</span><span>{num(clicks)} · {impressions > 0 ? pct(clicks / impressions) : '0%'} نسبة النقر</span></div>
              <div className="item"><span>الطلبات من الإعلانات</span><span>{num(adOrders)} · {clicks > 0 ? pct(adOrders / clicks) : '0%'} نسبة التحويل</span></div>
            </div>
          </div>
          <div className="card">
            <h2>أفضل الحملات عائدا</h2>
            <div className="list">
              {campRows.filter(x => x.sp > 0).sort((a, b) => ratio(b.rv, b.sp) - ratio(a.rv, a.sp)).slice(0, 4).map(x => (
                <div className="item" key={x.c.id}><span>{x.c.name}</span><span>{roasText(x.rv, x.sp)} · {money(x.sp)}</span></div>
              ))}
              {campRows.every(x => x.sp === 0) && <div className="empty">لا توجد نتائج حملات في هذه الفترة</div>}
            </div>
          </div>
          <div className="card">
            <h2>المحتوى القادم</h2>
            <div className="list">
              {content.filter(c => c.status !== 'published').slice(0, 4).map(c => (
                <div className="item" key={c.id}><span>{c.title}</span><span>{c.publish_date.slice(5)} · {label(CONTENT_STATUS, c.status)}</span></div>
              ))}
              {content.filter(c => c.status !== 'published').length === 0 && <div className="empty">لا يوجد محتوى مجدول</div>}
            </div>
          </div>
        </section>
      </>)}

      {current === 'campaigns' && (
        <section className="card">
          <div className="card-head">
            <h2>الحملات الإعلانية</h2>
            <button className="btn btn-sm" onClick={() => setModal({ kind: 'campaign' })}>+ حملة جديدة</button>
          </div>
          {campRows.length === 0 ? <div className="empty">ما فيه حملات بعد. أضف أول حملة، وبعدها سجّل نتائجها من مدير الإعلانات في المنصة.</div> : (
            <div className="scroll"><table>
              <thead><tr><th>الحملة</th><th>المنصة</th><th>الفترة</th><th>الميزانية</th><th>المصروف</th><th>الطلبات</th><th>الإيراد</th><th>ROAS</th><th>CPA</th><th>الحالة</th><th></th></tr></thead>
              <tbody>{campRows.map(({ c, sp, rv, od }) => (
                <tr key={c.id}>
                  <td>{c.name}{c.coupon_code && <span className="code-tag">{c.coupon_code}</span>}</td>
                  <td>{label(AD_PLATFORMS, c.platform)}</td>
                  <td className="nowrap">{c.start_date.slice(5)}{c.end_date ? ` ← ${c.end_date.slice(5)}` : ''}</td>
                  <td>{money(c.budget)}</td><td>{money(sp)}</td><td>{num(od)}</td><td>{money(rv)}</td>
                  <td><RoasPill rev={rv} spend={sp} /></td><td>{od > 0 ? money(sp / od) : '-'}</td>
                  <td><span className={'pill st-' + c.status}>{label(CAMP_STATUS, c.status)}</span></td>
                  <td className="row-actions">
                    <button className="btn-secondary btn-xs" onClick={() => setModal({ kind: 'stat', row: c })}>+ نتائج</button>
                    <button className="link-action" onClick={() => setModal({ kind: 'campaign', row: c })}>تعديل</button>
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          <p className="hint">الأرقام حسب الفترة المختارة فوق. سجّل النتائج من تقارير مدير الإعلانات في كل منصة.</p>
        </section>
      )}

      {current === 'influencers' && (<>
        <section className="card">
          <div className="card-head">
            <h2>الاتفاقيات الإعلانية</h2>
            <div className="row-actions">
              <button className="btn-secondary btn-sm" onClick={() => setModal({ kind: 'influencer' })}>+ مؤثر جديد</button>
              <button className="btn btn-sm" disabled={influencers.length === 0} onClick={() => setModal({ kind: 'deal' })}>+ اتفاق جديد</button>
            </div>
          </div>
          {deals.length === 0 ? <div className="empty">{influencers.length === 0 ? 'أضف المؤثرين أولا، بعدها سجّل كل إعلان كاتفاق.' : 'لا توجد اتفاقيات في هذه الفترة.'}</div> : (
            <div className="scroll"><table>
              <thead><tr><th>المؤثر</th><th>تاريخ النشر</th><th>التكلفة</th><th>الكود</th><th>الطلبات</th><th>الإيراد</th><th>ROAS</th><th>CPA</th><th>الحالة</th><th></th></tr></thead>
              <tbody>{deals.map(d => (
                <tr key={d.id}>
                  <td>{influencers.find(i => i.id === d.influencer_id)?.name}</td>
                  <td className="nowrap">{d.publish_date}</td><td>{money(d.cost)}</td><td className="ltr-inline">{d.coupon_code || '-'}</td>
                  <td>{num(d.orders)}</td><td>{money(d.revenue)}</td><td><RoasPill rev={Number(d.revenue)} spend={Number(d.cost)} /></td>
                  <td>{d.orders > 0 ? money(d.cost / d.orders) : '-'}</td>
                  <td><span className={'pill st-' + d.status}>{label(DEAL_STATUS, d.status)}</span></td>
                  <td><button className="link-action" onClick={() => setModal({ kind: 'deal', row: d })}>تعديل</button></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </section>
        <section className="card">
          <h2>قائمة المؤثرين</h2>
          {influencers.length === 0 ? <div className="empty">لا يوجد مؤثرون مسجلون.</div> : (
            <div className="scroll"><table>
              <thead><tr><th>الاسم</th><th>المنصة</th><th>المتابعون</th><th>إجمالي الإنفاق</th><th>الطلبات</th><th>ROAS</th><th></th></tr></thead>
              <tbody>{influencers.map(i => {
                const ds = deals.filter(d => d.influencer_id === i.id && d.status !== 'cancelled')
                const c = ds.reduce((a, d) => a + Number(d.cost), 0), rv = ds.reduce((a, d) => a + Number(d.revenue), 0)
                return (
                  <tr key={i.id}>
                    <td>{i.profile_url ? <a href={i.profile_url} target="_blank" rel="noreferrer">{i.name}</a> : i.name}</td>
                    <td>{label(INF_PLATFORMS, i.platform)}</td><td>{i.followers ? num(i.followers) : '-'}</td>
                    <td>{money(c)}</td><td>{num(ds.reduce((a, d) => a + Number(d.orders), 0))}</td><td><RoasPill rev={rv} spend={c} /></td>
                    <td><button className="link-action" onClick={() => setModal({ kind: 'influencer', row: i })}>تعديل</button></td>
                  </tr>
                )
              })}</tbody>
            </table></div>
          )}
          <p className="hint">الإنفاق والطلبات حسب الفترة المختارة.</p>
        </section>
      </>)}

      {current === 'budgets' && (
        <section className="card">
          <div className="card-head">
            <h2>الميزانيات الشهرية</h2>
            <button className="btn btn-sm" onClick={() => setModal({ kind: 'budget' })}>+ تحديد ميزانية</button>
          </div>
          {budgets.length === 0 ? <div className="empty">ما فيه ميزانيات معتمدة لهذه الفترة. حدد ميزانية كل منصة لكل شهر، والنظام ينبهك لما يقرب المصروف منها.</div> : (
            <div className="scroll"><table>
              <thead><tr><th>الشهر</th><th>المنصة</th><th>المعتمد</th><th>المصروف</th><th>المتبقي</th><th>المستخدم</th><th></th></tr></thead>
              <tbody>{budgets.slice().sort((a, b) => a.month.localeCompare(b.month)).map(b => {
                const m = b.month.slice(0, 7)
                const sp = b.platform === 'influencers'
                  ? deals.filter(d => d.publish_date.startsWith(m) && d.status !== 'cancelled').reduce((a, d) => a + Number(d.cost), 0)
                  : stats.filter(s => s.stat_date.startsWith(m) && campOf[s.campaign_id]?.platform === b.platform).reduce((a, s) => a + Number(s.spend), 0)
                const used = ratio(sp, Number(b.amount))
                return (
                  <tr key={b.id}>
                    <td className="nowrap">{m}</td><td>{label(BUDGET_PLATFORMS, b.platform)}</td><td>{money(b.amount)}</td><td>{money(sp)}</td>
                    <td>{money(Math.max(0, Number(b.amount) - sp))}</td>
                    <td><span className={'pill ' + (used > 1 ? 'at_risk' : used > 0.85 ? 'declining' : 'st-active')}>{pct(used)}</span></td>
                    <td><button className="link-action" onClick={() => setModal({ kind: 'budget', row: b })}>تعديل</button></td>
                  </tr>
                )
              })}</tbody>
            </table></div>
          )}
        </section>
      )}

      {current === 'content' && (
        <section className="card">
          <div className="card-head">
            <h2>تقويم المحتوى</h2>
            <button className="btn btn-sm" onClick={() => setModal({ kind: 'content' })}>+ محتوى جديد</button>
          </div>
          <div className="pipeline">
            {CONTENT_STATUS.map(([s, l]) => (
              <div key={s} className="pipe-col">
                <div className="pipe-head"><span>{l}</span><strong>{num(content.filter(c => c.status === s).length)}</strong></div>
                {content.filter(c => c.status === s).map(c => (
                  <button key={c.id} className="pipe-card" onClick={() => setModal({ kind: 'content', row: c })}>
                    <span className="pipe-title">{c.title}</span>
                    <span className="hint">{c.publish_date} · {label(CONTENT_PLATFORMS, c.platform)} · {label(FORMATS, c.format)}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
          <p className="hint">يعرض المحتوى من بداية الفترة المختارة وما بعدها. اضغط على أي بطاقة لتعديلها أو نقلها للمرحلة التالية.</p>
        </section>
      )}
      </>)}

      {renderModal()}
    </>
  )
}

function RoasPill({ rev, spend }: { rev: number; spend: number }) {
  if (spend <= 0) return <span className="hint">-</span>
  const r = rev / spend
  return <span className={'pill ' + (r >= 3 ? 'st-active' : r >= 1 ? 'declining' : 'at_risk')}>{r.toFixed(2)}x</span>
}
