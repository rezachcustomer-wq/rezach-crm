import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { num } from './format'
import { VAT, sar2 } from './Products'
import { pct2 } from './Orders'

// خطة إطلاق التسويق قبل رمضان + منصات السوشيال (من ملف التسليم 11 ديسمبر)
const CAP = 15500
const PHASES = [
  { name: 'التجهيز', d: [-8, -1], budget: 1500, items: 'محتوى وتصوير 1,500', goal: 'التتبع والمحتوى جاهزان قبل أي ريال إعلان', gate: 'لا إطلاق قبل اكتمال قائمة التجهيز' },
  { name: 'الاختبار', d: [0, 13], budget: 5300, items: 'إعلانات 4,000 + صانع محتوى متوسط 1,300', goal: 'نعرف أي منصة وأي فيديو يبيع بربح', gate: 'ROAS الفعلي فوق حد التعادل بعد 14 يوم' },
  { name: 'التوسع قبل رمضان', d: [14, 49], budget: 8700, items: 'إعلانات 5,500 + صانعا محتوى 2,600 + محتوى 600', goal: 'نضاعف الأقوى ونوقف الأضعف', gate: 'يبدأ فقط إذا نجح الاختبار' },
]
const PL: [string, number, number][] = [['سناب شات', 1200, 1400], ['تيك توك', 1200, 1400], ['إنستغرام وفيسبوك', 1000, 1400], ['قوقل (الاسم والهدايا)', 200, 500], ['إعادة الاستهداف', 400, 800]]
const CHECK: [string, string, number][] = [
  ['pix', 'تركيب بكسل سناب وتيك توك وميتا والتأكد من وصول الأحداث', -7], ['utm', 'روابط UTM لكل منصة ولكل صانع محتوى', -6],
  ['wa', 'رابط واتساب مختلف لكل قناة برسالة جاهزة', -6], ['pg', 'صفحتا المنتجين في سلة: صور وسعر 125 و49 ووصف', -5],
  ['shoot', 'جلسة تصوير: 8 فيديوهات قصيرة + فتح بوكس + صور المنتج', -5], ['cr', 'التعاقد مع صانع محتوى مرخص من «موثوق» وأخذ رقم الترخيص', -4],
  ['fill', '9 منشورات على الأقل في كل حساب قبل أول إعلان', -4], ['ship', 'جاهزية الشحن والتغليف لطلبات الأفراد', -3],
  ['ask', 'سؤال «كيف عرفتوا ريزاتش؟» عند الدفع وفي واتساب', -3], ['base', 'لقطة خط الأساس: المتابعون والمشاهدات وزيارات المتجر', -1],
]
const WEEKS: [string, string, string][] = [
  ['التعريف: من ريزاتش؟', 'سناب + تيك توك', 'فيديو تعريفي، فتح البوكس الكبير، لقطات التغليف'],
  ['الحشوة والتفاصيل', 'سناب + تيك توك + ميتا', 'الحشوة عن قرب، فتح البوكس الصغير، أول صانع محتوى'],
  ['قرار التوسع', 'الأقوى فقط', 'ضاعف الإعلان الأفضل، أوقف أضعف 20%'],
  ['لحظة الإهداء', 'تيك توك + ميتا', 'فتح بوكس هدية، أي بوكس يناسب مناسبتك، تجارب العملاء'],
  ['صناع المحتوى وإعادة الاستهداف', 'ميتا + سناب + إعادة الاستهداف', 'صانعا محتوى، إعادة استهداف المشاهدين وزوار المتجر'],
  ['العد التنازلي لرمضان', 'كل المنصات', 'ضيافة رمضان، بوكسات المجلس، وين تلقى ريزاتش'],
  ['جاهزية رمضان', 'إعادة الاستهداف + قوقل', 'حجز مبكر للهدايا والضيافة، تذكير الجمهور المهتم'],
]
const SEASON: [string, string][] = [['رمضان (تقريبي)', '2027-02-08'], ['يوم التأسيس', '2027-02-22'], ['عيد الفطر (تقريبي)', '2027-03-10']]
const RULES = [
  'كل يوم أحد قارن الفعلي بالهدف في قسم التسويق.',
  'أوقف أضعف 20% من الإعلانات بعد 3 أيام، وانقل ميزانيتها لأقوى إعلان.',
  'ROAS فوق حد التعادل: زد الميزانية 20%. بين 70% و100% من الحد: بدّل الإعلان. تحت 70%: أوقف المنصة وراجع الفيديو.',
  'إعادة الاستهداف ما تبدأ قبل اليوم 6.',
  'لا خصومات. الحافز الوحيد بطاقة إهداء بخط اليد. الإفصاح أن المحتوى إعلان، ولا مقارنة مع علامات ثانية.',
]
type Social = { k: string; n: string; role: string; met: boolean; base?: string; noPosts?: boolean; pl?: string }
const SOCIAL: Social[] = [
  { k: 'snap', n: 'سناب شات', role: 'الوصول الواسع وإعلانات الفيديو العمودية', met: false, pl: 'snapchat' },
  { k: 'tiktok', n: 'تيك توك', role: 'الانتشار والفيديو القصير من 7 إلى 15 ثانية', met: true, base: '6 متابعين · فيديو واحد · 38 مشاهدة خلال 30 يوم', pl: 'tiktok' },
  { k: 'insta', n: 'إنستغرام', role: 'الصورة الفاخرة: ريلز وكاروسيل وقصص', met: false, pl: 'meta' },
  { k: 'fb', n: 'فيسبوك', role: 'إعادة نشر الريلز، ومنه تدار إعلانات ميتا (act_798356851645437)', met: true, base: '5 منشورات خلال 30 يوم', pl: 'meta' },
  { k: 'google', n: 'قوقل', role: 'حماية اسم ريزاتش والبحث عن الهدايا', met: false, noPosts: true, pl: 'google' },
  { k: 'salla', n: 'متجر سلة', role: 'نقطة البيع النهائية للأفراد (rezach.com)', met: false, noPosts: true },
  { k: 'wa', n: 'واتساب', role: 'الاستفسارات وطلبات الهدايا', met: false, noPosts: true },
]
const SOC_CHECK: [string, string][] = [['profile', 'الملف جاهز: صورة وبايو ورابط المتجر'], ['posts', '9 منشورات على الأقل'], ['pixel', 'بكسل التتبع مركب'], ['link', 'رابط تتبع خاص بالمنصة']]
const TABS = [['plan', 'الخطة'], ['econ', 'الاقتصاديات'], ['cal', 'التقويم'], ['social', 'منصات السوشيال']] as const
type Tab = typeof TABS[number][0]

const addDays = (s: string, n: number) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const fmtD = (s: string) => new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(s + 'T00:00:00Z'))
type Plan = { startDate: string; cap: number; done: Record<string, boolean> }
type SocialData = Record<string, { handle?: string; followers?: number | null; ready?: Record<string, boolean> }>
type Prod = { sku: string; unit_cost: number; retail_price: number }

export default function LaunchPlan() {
  const [tab, setTab] = useState<Tab>('plan')
  const [brandId, setBrandId] = useState('')
  const [role, setRole] = useState('')
  const [plan, setPlan] = useState<Plan>({ startDate: '2026-12-20', cap: CAP, done: {} })
  const [social, setSocial] = useState<SocialData>({})
  const [prods, setProds] = useState<Prod[]>([])
  const [spend, setSpend] = useState<Record<string, { spend: number; revenue: number; orders: number }>>({})
  const [msg, setMsg] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    const [b, me, s, p, cs, inf] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.auth.getUser().then(u => supabase.from('profiles').select('role').eq('id', u.data.user?.id || '').single()),
      supabase.from('marketing_settings').select('key, value'),
      supabase.from('products').select('sku, unit_cost, retail_price').is('deleted_at', null),
      supabase.from('campaign_stats').select('spend, revenue, conversions, campaigns(platform)'),
      supabase.from('influencer_deals').select('cost, revenue, orders, status'),
    ])
    setBrandId(b.data?.[0]?.id || '')
    setRole((me.data as { role?: string } | null)?.role || '')
    for (const r of (s.data || []) as { key: string; value: unknown }[]) {
      if (r.key === 'plan') setPlan({ startDate: '2026-12-20', cap: CAP, done: {}, ...(r.value as Partial<Plan>) })
      if (r.key === 'social') setSocial(r.value as SocialData)
    }
    setProds(((p.data || []) as Prod[]).map(x => ({ ...x, unit_cost: Number(x.unit_cost), retail_price: Number(x.retail_price) })))
    const m: Record<string, { spend: number; revenue: number; orders: number }> = {}
    const add = (k: string, sp: number, rv: number, od: number) => { const o = m[k] || (m[k] = { spend: 0, revenue: 0, orders: 0 }); o.spend += sp; o.revenue += rv; o.orders += od }
    for (const x of (cs.data || []) as unknown as { spend: number; revenue: number; conversions: number; campaigns: { platform: string } | null }[]) add(x.campaigns?.platform || 'other', Number(x.spend), Number(x.revenue), Number(x.conversions))
    for (const x of (inf.data || []) as { cost: number; revenue: number; orders: number; status: string }[]) if (x.status !== 'cancelled') add('influencers', Number(x.cost), Number(x.revenue), Number(x.orders))
    setSpend(m)
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const canEdit = ['admin', 'manager', 'marketing'].includes(role)
  async function saveKey(key: string, value: unknown) {
    const r = await supabase.from('marketing_settings').upsert({ brand_id: brandId, key, value }, { onConflict: 'brand_id,key' })
    setMsg(r.error ? 'تعذر الحفظ: ' + r.error.message : 'تم الحفظ')
    setTimeout(() => setMsg(''), 2500)
  }

  // اقتصاديات الوحدة: الربح = السعر ÷ 1.15 − التكلفة. حد التعادل = السعر ÷ الربح
  const unit = (sku: string) => {
    const p = prods.find(x => x.sku === sku)
    if (!p) return { r: 0, c: 0, pf: 0, be: Infinity }
    const pf = p.retail_price / VAT - p.unit_cost
    return { r: p.retail_price, c: p.unit_cost, pf, be: pf > 0 ? p.retail_price / pf : Infinity }
  }
  const econ = (share: number) => {
    const a = unit('RZ-L'), b = unit('RZ-S')
    const price = share * a.r + (1 - share) * b.r, profit = share * a.pf + (1 - share) * b.pf
    return { a, b, price, profit, margin: price ? profit / price : 0, be: profit > 0 ? price / profit : Infinity }
  }
  const e = econ(0.7)
  const tot = Object.values(spend).reduce((s, x) => ({ spend: s.spend + x.spend, revenue: s.revenue + x.revenue, orders: s.orders + x.orders }), { spend: 0, revenue: 0, orders: 0 })
  const roas = tot.spend ? tot.revenue / tot.spend : 0
  const start = plan.startDate
  const doneCount = CHECK.filter(c => plan.done?.[c[0]]).length

  const [calc, setCalc] = useState({ spend: '4000', roas: '3', share: '70' })
  const cq = useMemo(() => {
    const q = econ(Math.min(100, Math.max(0, Number(calc.share) || 0)) / 100), rev = (Number(calc.spend) || 0) * (Number(calc.roas) || 0)
    const prof = rev * q.margin
    return { rev, prof, net: prof - (Number(calc.spend) || 0), orders: q.price ? rev / q.price : 0, be: q.be, maxCpa: q.profit, toCover: q.profit > 0 ? Math.ceil(plan.cap / q.profit) : 0 }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calc, prods, plan.cap])

  return (
    <>
      <header className="page-head">
        <div>
          <h1>خطة الإطلاق والسوشيال</h1>
          <p>ميزانية {num(plan.cap)} ر.س على 3 مراحل حتى رمضان. البداية {fmtD(start)}. حد التعادل {Number.isFinite(e.be) ? e.be.toFixed(2) : '-'} ريال مبيعات لكل ريال إعلان</p>
        </div>
      </header>
      <nav className="tabs" aria-label="أقسام الخطة">
        {TABS.map(([k, l]) => <button key={k} className={'tab' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>{l}</button>)}
      </nav>
      {msg && <div className={'msg ' + (msg.startsWith('تعذر') ? 'err' : 'ok')}>{msg}</div>}
      {loading ? <div className="loading">جاري التحميل...</div> : (<>

      {tab === 'plan' && (<>
        <section className="kpis">
          <div className="kpi primary"><div className="label">المصروف من السقف</div><div className="value">{sar2(tot.spend)}</div><div className="bar"><div style={{ width: `${Math.min(100, tot.spend / plan.cap * 100)}%` }} /></div><div className="sub">المتبقي {sar2(plan.cap - tot.spend)} من {sar2(plan.cap)}</div></div>
          <div className="kpi"><div className="label">ROAS الفعلي</div><div className="value">{tot.spend ? roas.toFixed(2) : '-'}</div><div className="sub">{!tot.spend ? 'يبدأ بعد أول صرف' : roas >= e.be ? 'فوق حد التعادل' : roas >= e.be * 0.7 ? 'قريب: بدّل الإعلانات' : 'تحت 70% من التعادل: أوقف وراجع'}</div></div>
          <div className="kpi"><div className="label">ربح تقديري بعد الإعلان</div><div className={'value' + (tot.revenue * e.margin - tot.spend < 0 ? ' neg' : '')}>{sar2(tot.revenue * e.margin - tot.spend)}</div><div className="sub">الإيراد × هامش {pct2(e.margin)} ناقص الصرف</div></div>
          <div className="kpi"><div className="label">قائمة التجهيز</div><div className="value">{num(doneCount)} من {num(CHECK.length)}</div><div className="sub">لا صرف على إعلان قبل اكتمالها</div></div>
        </section>
        <section className="card">
          <div className="card-head"><h2>موعد الإطلاق</h2></div>
          <div className="toolbar">
            <input type="date" className="search-input" style={{ maxWidth: 200 }} value={start} disabled={!canEdit} onChange={e2 => setPlan({ ...plan, startDate: e2.target.value })} aria-label="موعد الإطلاق" />
            {canEdit && <button className="btn btn-sm" onClick={() => saveKey('plan', plan)}>حفظ الموعد</button>}
            <span className="muted">كل مواعيد الخطة تتحرك مع هذا التاريخ</span>
          </div>
        </section>
        <section className="card">
          <h2>المراحل</h2>
          <div className="scroll"><table className="stack">
            <thead><tr><th>المرحلة</th><th>من</th><th>إلى</th><th>الميزانية</th><th>التفصيل</th><th>الهدف</th><th>شرط المرور</th></tr></thead>
            <tbody>{PHASES.map(p => <tr key={p.name}><td data-l="المرحلة"><strong>{p.name}</strong></td><td data-l="من">{fmtD(addDays(start, p.d[0]))}</td><td data-l="إلى">{fmtD(addDays(start, p.d[1]))}</td><td data-l="الميزانية" className="nowrap">{sar2(p.budget)}</td><td data-l="التفصيل">{p.items}</td><td data-l="الهدف">{p.goal}</td><td data-l="شرط المرور">{p.gate}</td></tr>)}</tbody>
          </table></div>
        </section>
        <section className="grid3">
          <div className="card">
            <h2>توزيع الإعلانات</h2>
            <div className="scroll"><table className="mini-table"><thead><tr><th>المنصة</th><th>اختبار</th><th>توسع</th></tr></thead>
              <tbody>{PL.map(x => <tr key={x[0]}><td>{x[0]}</td><td>{sar2(x[1])}</td><td>{sar2(x[2])}</td></tr>)}
                <tr><td><strong>الإجمالي</strong></td><td>{sar2(PL.reduce((s, x) => s + x[1], 0))}</td><td>{sar2(PL.reduce((s, x) => s + x[2], 0))}</td></tr></tbody></table></div>
          </div>
          <div className="card">
            <h2>قائمة التجهيز قبل الإطلاق</h2>
            {CHECK.map(([k, t, o]) => (
              <label key={k} className="check-row">
                <input type="checkbox" checked={!!plan.done?.[k]} disabled={!canEdit} onChange={async e2 => { const np = { ...plan, done: { ...plan.done, [k]: e2.target.checked } }; setPlan(np); await saveKey('plan', np) }} />
                <span className={plan.done?.[k] ? 'done' : ''}>{t}</span><small className="muted nowrap">قبل {fmtD(addDays(start, o))}</small>
              </label>
            ))}
          </div>
          <div className="card">
            <h2>قواعد القرار الأسبوعية</h2>
            <ol className="rules">{RULES.map(r => <li key={r}>{r}</li>)}</ol>
          </div>
        </section>
      </>)}

      {tab === 'econ' && (
        <section className="grid3">
          <div className="card">
            <h2>الربح لكل بوكس بسعر المستهلك</h2>
            <table className="mini-table"><thead><tr><th>المنتج</th><th>السعر</th><th>الربح</th><th>حد التعادل</th></tr></thead><tbody>
              <tr><td>الكبير</td><td>{sar2(e.a.r)}</td><td>{sar2(e.a.pf)}</td><td><strong>{e.a.be.toFixed(2)}</strong></td></tr>
              <tr><td>الصغير</td><td>{sar2(e.b.r)}</td><td>{sar2(e.b.pf)}</td><td><strong>{e.b.be.toFixed(2)}</strong></td></tr>
              <tr><td>خليط 70/30</td><td>{sar2(e.price)}</td><td>{sar2(e.profit)}</td><td><strong>{e.be.toFixed(2)}</strong></td></tr>
            </tbody></table>
            <p className="muted" style={{ margin: 0 }}>الربح = السعر ÷ 1.15 ناقص التكلفة. حد التعادل = السعر ÷ الربح. أي إعلان عائده أقل من الحد يخسر. هامش الخليط {pct2(e.margin)}.</p>
          </div>
          <div className="card">
            <h2>حاسبة الإعلان</h2>
            <div className="form-grid">
              <label className="field"><span>الإنفاق (ر.س)</span><input type="number" value={calc.spend} onChange={x => setCalc({ ...calc, spend: x.target.value })} /></label>
              <label className="field"><span>ROAS المتوقع</span><input type="number" step="0.1" value={calc.roas} onChange={x => setCalc({ ...calc, roas: x.target.value })} /></label>
              <label className="field"><span>نسبة الكبير من الطلبات %</span><input type="number" value={calc.share} onChange={x => setCalc({ ...calc, share: x.target.value })} /></label>
            </div>
            <table className="mini-table totals"><tbody>
              <tr><td>مبيعات متوقعة شامل الضريبة</td><td>{sar2(cq.rev)}</td></tr>
              <tr><td>عدد الطلبات التقريبي</td><td>{num(cq.orders)}</td></tr>
              <tr><td>ربح البضاعة</td><td>{sar2(cq.prof)}</td></tr>
              <tr className="grand"><td>صافي بعد الإعلان</td><td className={cq.net < 0 ? 'neg-text' : ''}>{sar2(cq.net)}</td></tr>
              <tr><td>حد التعادل لهذا الخليط</td><td>{Number.isFinite(cq.be) ? cq.be.toFixed(2) : '-'}</td></tr>
              <tr><td>أعلى تكلفة طلب مسموحة</td><td>{sar2(cq.maxCpa)}</td></tr>
              <tr><td>طلبات لتغطية الحملة كاملة</td><td>{num(cq.toCover)}</td></tr>
            </tbody></table>
          </div>
        </section>
      )}

      {tab === 'cal' && (<>
        <section className="card">
          <h2>تقويم الأسابيع السبعة</h2>
          <div className="scroll"><table className="stack">
            <thead><tr><th>الأسبوع</th><th>من</th><th>المرحلة</th><th>الموضوع</th><th>المنصات</th><th>المحتوى</th><th>إعلانات الأسبوع</th></tr></thead>
            <tbody>{WEEKS.map((w, i) => <tr key={i}><td data-l="الأسبوع">{num(i + 1)}</td><td data-l="من">{fmtD(addDays(start, i * 7))}</td><td data-l="المرحلة">{i < 2 ? 'اختبار' : 'توسع'}</td><td data-l="الموضوع"><strong>{w[0]}</strong></td><td data-l="المنصات">{w[1]}</td><td data-l="المحتوى">{w[2]}</td><td data-l="إعلانات الأسبوع" className="nowrap">{sar2(i < 2 ? 2000 : 1100)}</td></tr>)}</tbody>
          </table></div>
          <p className="muted" style={{ margin: 0 }}>الأسبوعان الأولان ثابتان. الباقي يتغير حسب نتيجة الاختبار. عيد الحب محذوف من الخطة عمدا.</p>
        </section>
        <section className="card">
          <h2>مواعيد الموسم</h2>
          <table className="mini-table"><tbody>{SEASON.map(([n, d]) => <tr key={n}><td>{n}</td><td>{fmtD(d)}</td><td>بعد {num(Math.round((Date.parse(d) - Date.parse(start)) / 864e5))} يوم من الإطلاق</td></tr>)}</tbody></table>
          <p className="muted" style={{ margin: 0 }}>مواعيد رمضان والعيد تقريبية وتعتمد على رؤية الهلال.</p>
        </section>
      </>)}

      {tab === 'social' && (<>
        <div className="msg warn">حساباتك الحين شبه فاضية: تيك توك 6 متابعين وفيديو واحد، وفيسبوك 5 منشورات في شهر. اللي يضغط على إعلانك يزور الحساب أول. جهّز 9 منشورات على الأقل في كل منصة قبل أول ريال إعلان. ولم تطلق أي حملة بعد.</div>
        <section className="pgrid">{SOCIAL.map(p => {
          const d = social[p.k] || {}, r = d.ready || {}, chk = SOC_CHECK.filter(([k]) => !(p.noPosts && k === 'posts')), a = p.pl ? spend[p.pl] : undefined
          const upd = (patch: Partial<SocialData[string]>) => { const ns = { ...social, [p.k]: { ...d, ...patch } }; setSocial(ns); return ns }
          return (
            <div className="card" key={p.k}>
              <div className="card-head"><h2>{p.n}</h2><span className={'pill ' + (p.met ? 'st-active' : 'st-planned')}>{p.met ? 'مربوط في ميتريكول' : 'غير مربوط في ميتريكول'}</span></div>
              <p className="muted" style={{ margin: 0 }}>{p.role}</p>
              <div className="form-grid">
                <label className="field"><span>الحساب أو الرابط</span><input className="ltr" value={d.handle || ''} disabled={!canEdit} onChange={x => upd({ handle: x.target.value })} onBlur={() => saveKey('social', social)} /></label>
                {!p.noPosts && <label className="field"><span>المتابعون</span><input type="number" min={0} value={d.followers ?? ''} disabled={!canEdit} onChange={x => upd({ followers: x.target.value === '' ? null : Number(x.target.value) })} onBlur={() => saveKey('social', social)} /></label>}
              </div>
              {p.base && <small className="muted">خط الأساس من ميتريكول 11 ديسمبر: {p.base}</small>}
              {a && <small className="muted">الصرف {sar2(a.spend)} · ROAS {a.spend ? (a.revenue / a.spend).toFixed(2) : '-'}</small>}
              <div>{chk.map(([k, t]) => (
                <label key={k} className="check-row">
                  <input type="checkbox" checked={!!r[k]} disabled={!canEdit} onChange={async x => { const ns = upd({ ready: { ...r, [k]: x.target.checked } }); await saveKey('social', ns) }} />
                  <span className={r[k] ? 'done' : ''}>{t}</span>
                </label>
              ))}</div>
            </div>
          )
        })}</section>
        <p className="muted">ميتريكول: العلامة «Rezach ريزاتش». مربوط: فيسبوك وتيك توك وحساب إعلانات ميتا. غير مربوط: إنستغرام وسناب وإعلانات تيك توك وقوقل. إدخال الأرقام يدوي حاليا من قسم التسويق.</p>
      </>)}
      </>)}
    </>
  )
}
