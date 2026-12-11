import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { FormModal, arabicError, type Field } from './ui'
import { VAT, sar2 } from './Products'
import Importer, { type ImportField } from './Importer'
import { BarChart, ChartCard, Metric, PLATFORM_COLOR, PLATFORM_NAME, RankBars, compact } from './Charts'

// المؤثرون وصناع المحتوى: التقييم حسب النتيجة والتكلفة والعائد، وليس عدد المتابعين
type Inf = { id: string; name: string; platform: string; profile_url: string | null; followers: number | null; engagement_rate: number | null; city: string | null; audience: string | null; phone: string | null; notes: string | null }
type Deal = { id: string; influencer_id: string; product_id: string | null; agreed_date: string | null; publish_date: string; cost: number; coupon_code: string | null; video_url: string | null; views: number; clicks: number; orders: number; revenue: number; status: string; rating: number | null; notes: string | null }
type Prod = { id: string; name: string; unit_cost: number; retail_price: number | null }
type Row = { inf: Inf; deals: Deal[]; cost: number; views: number; clicks: number; orders: number; revenue: number; profit: number; roas: number | null; cpa: number | null; cpm: number | null; cpc: number | null; rating: number | null; verdict: [string, string] }

const PLATFORMS: [string, string][] = [...Object.entries(PLATFORM_NAME), ['other', 'أخرى']]
const DEAL_ST: [string, string][] = [['agreed', 'متفق عليه'], ['published', 'تم النشر'], ['cancelled', 'ملغي']]
const SORTS: [string, string][] = [['profit', 'الربح بعد التكلفة'], ['roas', 'العائد على الإعلان ROAS'], ['cpa', 'تكلفة الطلب الأقل'], ['followers', 'عدد المتابعين']]
const r2 = (n: number) => Math.round(n * 100) / 100

export default function Influencers() {
  const [infs, setInfs] = useState<Inf[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const [prods, setProds] = useState<Prod[]>([])
  const [brandId, setBrandId] = useState('')
  const [role, setRole] = useState('')
  const [sort, setSort] = useState('profit')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState<null | { kind: 'inf' | 'deal' | 'import'; row?: Record<string, unknown> }>(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [b, me, i, d, p] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.auth.getUser().then(u => supabase.from('profiles').select('role').eq('id', u.data.user?.id || '').single()),
      supabase.from('influencers').select('*').is('deleted_at', null).order('name'),
      supabase.from('influencer_deals').select('*').order('publish_date', { ascending: false }),
      supabase.from('products').select('id, name, unit_cost, retail_price').is('deleted_at', null),
    ])
    const err = [i, d].find(x => x.error)?.error
    if (err) setError(err.message)
    setBrandId(b.data?.[0]?.id || '')
    setRole((me.data as { role?: string } | null)?.role || '')
    setInfs((i.data || []) as Inf[])
    setDeals(((d.data || []) as Deal[]).map(x => ({ ...x, cost: Number(x.cost), revenue: Number(x.revenue), views: Number(x.views || 0), clicks: Number(x.clicks || 0), orders: Number(x.orders || 0) })))
    setProds(((p.data || []) as Prod[]).map(x => ({ ...x, unit_cost: Number(x.unit_cost), retail_price: x.retail_price == null ? null : Number(x.retail_price) })))
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])
  const canEdit = ['admin', 'manager', 'marketing'].includes(role)

  // هامش التجزئة: ربحنا من كل ريال مبيعات شامل الضريبة. لكل منتج، والمتوسط إذا الاتفاق بدون منتج
  const margin = (pid: string | null) => {
    const m = (p: Prod) => p.retail_price ? (p.retail_price / VAT - p.unit_cost) / p.retail_price : 0
    const p = prods.find(x => x.id === pid)
    if (p) return m(p)
    const ok = prods.filter(x => x.retail_price)
    return ok.length ? ok.reduce((s, x) => s + m(x), 0) / ok.length : 0
  }
  const breakEven = (pid: string | null) => { const mg = margin(pid); return mg > 0 ? 1 / mg : null }

  const rows: Row[] = useMemo(() => infs.map(inf => {
    const ds = deals.filter(d => d.influencer_id === inf.id && d.status !== 'cancelled')
    const pub = ds.filter(d => d.status === 'published')
    const s = (k: keyof Deal) => pub.reduce((a, d) => a + Number(d[k] || 0), 0)
    const cost = ds.reduce((a, d) => a + d.cost, 0), revenue = s('revenue'), orders = s('orders'), views = s('views'), clicks = s('clicks')
    const profit = pub.reduce((a, d) => a + d.revenue * margin(d.product_id) - d.cost, 0) - ds.filter(d => d.status === 'agreed').reduce((a, d) => a + d.cost, 0)
    const roas = cost > 0 && pub.length ? revenue / cost : null
    const be = breakEven(pub[0]?.product_id ?? null)
    const rated = pub.filter(d => d.rating), rating = rated.length ? rated.reduce((a, d) => a + Number(d.rating), 0) / rated.length : null
    const verdict: [string, string] = !pub.length ? ['بانتظار النشر', 'off']
      : revenue === 0 && orders === 0 ? ['ما فيه طلبات متتبعة', 'bad']
      : roas != null && be != null && roas >= be * 1.2 ? ['مربح، كرر التعاون', 'ok']
      : roas != null && be != null && roas >= be ? ['قريب من التعادل', 'warn'] : ['خاسر، لا تكرر بنفس الشروط', 'bad']
    return { inf, deals: ds, cost, views, clicks, orders, revenue, profit, roas, cpa: orders ? cost / orders : null, cpm: views ? cost / views * 1000 : null, cpc: clicks ? cost / clicks : null, rating, verdict }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [infs, deals, prods])

  const sorted = [...rows].sort((a, b) => sort === 'roas' ? (b.roas ?? -1) - (a.roas ?? -1) : sort === 'cpa' ? (a.cpa ?? 1e12) - (b.cpa ?? 1e12) : sort === 'followers' ? (b.inf.followers || 0) - (a.inf.followers || 0) : b.profit - a.profit)
  const withPub = rows.filter(r => r.deals.some(d => d.status === 'published'))
  const tot = (k: 'cost' | 'revenue' | 'orders' | 'views' | 'clicks' | 'profit') => rows.reduce((s, r) => s + r[k], 0)
  const be = breakEven(null)

  async function saveInf(v: Record<string, string>) {
    const row = { name: v.name, platform: v.platform, profile_url: v.profile_url || null, followers: v.followers === '' ? null : Number(v.followers), engagement_rate: v.engagement_rate === '' ? null : Number(v.engagement_rate), city: v.city || null, audience: v.audience || null, phone: v.phone || null, notes: v.notes || null }
    if (row.engagement_rate != null && (row.engagement_rate < 0 || row.engagement_rate > 100)) return 'معدل التفاعل نسبة بين 0 و100'
    const id = modal?.row?.id as string | undefined
    const r = id ? await supabase.from('influencers').update(row).eq('id', id) : await supabase.from('influencers').insert({ ...row, brand_id: brandId })
    if (r.error) return arabicError(r.error.message)
    await load(); return null
  }
  async function saveDeal(v: Record<string, string>) {
    const n = (k: string) => v[k] === '' ? 0 : Number(v[k])
    const row = { influencer_id: v.influencer_id, product_id: v.product_id || null, agreed_date: v.agreed_date || null, publish_date: v.publish_date, cost: n('cost'), coupon_code: v.coupon_code || null, video_url: v.video_url || null, views: n('views'), clicks: n('clicks'), orders: n('orders'), revenue: n('revenue'), status: v.status, rating: v.rating === '' ? null : Number(v.rating), notes: v.notes || null }
    if ([row.cost, row.views, row.clicks, row.orders, row.revenue].some(x => x < 0)) return 'الأرقام ما تكون بالسالب'
    if (row.agreed_date && row.agreed_date > row.publish_date) return 'تاريخ الاتفاق لازم يكون قبل تاريخ النشر'
    const id = modal?.row?.id as string | undefined
    const r = id ? await supabase.from('influencer_deals').update(row).eq('id', id) : await supabase.from('influencer_deals').insert({ ...row, brand_id: brandId })
    if (r.error) return arabicError(r.error.message)
    await load(); return null
  }
  async function importInf(list: Record<string, string | number | null>[]) {
    const pf = (v: string | number | null) => { const t = String(v ?? '').trim().toLowerCase(); return Object.entries(PLATFORM_NAME).find(([k, l]) => k === t || l === t)?.[0] || (t.includes('snap') || t.includes('سناب') ? 'snapchat' : t.includes('tik') || t.includes('تيك') ? 'tiktok' : t.includes('insta') || t.includes('انست') || t.includes('إنست') ? 'instagram' : 'other') }
    const r = await supabase.from('influencers').insert(list.map(x => ({ brand_id: brandId, name: x.name, platform: pf(x.platform), profile_url: x.profile_url, followers: x.followers == null ? null : Math.round(Number(x.followers)), engagement_rate: x.engagement_rate, city: x.city, audience: x.audience, phone: x.phone })))
    if (r.error) return arabicError(r.error.message)
    await load(); return null
  }

  const infFields: Field[] = [
    { name: 'name', label: 'الاسم', required: true }, { name: 'platform', label: 'المنصة', type: 'select', options: PLATFORMS, required: true },
    { name: 'profile_url', label: 'رابط الحساب', type: 'url', full: true },
    { name: 'followers', label: 'عدد المتابعين', type: 'number', min: 0 }, { name: 'engagement_rate', label: 'معدل التفاعل %', type: 'number', min: 0 },
    { name: 'city', label: 'المدينة' }, { name: 'phone', label: 'الجوال', ltr: true },
    { name: 'audience', label: 'الجمهور', hint: 'مثال: أمهات في الرياض، مهتمين بالهدايا والضيافة', full: true },
    { name: 'notes', label: 'ملاحظات', type: 'textarea' },
  ]
  const dealFields: Field[] = [
    { name: 'influencer_id', label: 'المؤثر', type: 'select', options: infs.map(i => [i.id, `${i.name} (${PLATFORM_NAME[i.platform] || 'أخرى'})`] as [string, string]), required: true },
    { name: 'product_id', label: 'المنتج المعلن عنه', type: 'select', options: prods.map(p => [p.id, p.name] as [string, string]) },
    { name: 'agreed_date', label: 'تاريخ الاتفاق', type: 'date' }, { name: 'publish_date', label: 'تاريخ النشر', type: 'date', required: true },
    { name: 'cost', label: 'تكلفة الإعلان بالريال', type: 'number', min: 0, required: true },
    { name: 'coupon_code', label: 'كود الخصم أو التتبع', ltr: true, hint: 'كود خاص لكل مؤثر يربط الطلبات فيه' },
    { name: 'status', label: 'الحالة', type: 'select', options: DEAL_ST, required: true },
    { name: 'video_url', label: 'رابط الفيديو', type: 'url', full: true },
    { name: 'views', label: 'المشاهدات', type: 'number', min: 0 }, { name: 'clicks', label: 'النقرات', type: 'number', min: 0 },
    { name: 'orders', label: 'الطلبات', type: 'number', min: 0 }, { name: 'revenue', label: 'الإيرادات بالريال شامل الضريبة', type: 'number', min: 0 },
    { name: 'rating', label: 'تقييمك للتعاون', type: 'select', options: [['5', '5 ممتاز'], ['4', '4 جيد جدا'], ['3', '3 مقبول'], ['2', '2 ضعيف'], ['1', '1 سيئ']] },
    { name: 'notes', label: 'ملاحظات', type: 'textarea' },
  ]
  const impFields: ImportField[] = [
    { key: 'name', label: 'الاسم', type: 'text', required: true, synonyms: ['name', 'اسم المؤثر'] },
    { key: 'platform', label: 'المنصة', type: 'text', synonyms: ['platform'] },
    { key: 'profile_url', label: 'رابط الحساب', type: 'text', synonyms: ['url', 'link', 'الرابط'] },
    { key: 'followers', label: 'المتابعون', type: 'number', synonyms: ['followers', 'عدد المتابعين'] },
    { key: 'engagement_rate', label: 'معدل التفاعل', type: 'number', synonyms: ['engagement', 'er', 'engagement rate'] },
    { key: 'city', label: 'المدينة', type: 'text', synonyms: ['city'] },
    { key: 'audience', label: 'الجمهور', type: 'text', synonyms: ['audience'] },
    { key: 'phone', label: 'الجوال', type: 'text', synonyms: ['phone', 'mobile', 'رقم الجوال'] },
  ]
  const pct = (v: number | null) => v == null ? '-' : `⁦${v.toFixed(2)}%⁩`
  const x = (v: number | null) => v == null ? '-' : `⁦${v.toFixed(2)}x⁩`

  return (
    <>
      <header className="page-head">
        <div><h1>المؤثرون وصناع المحتوى</h1><p>الترتيب حسب الربح بعد التكلفة والعائد، وليس حسب عدد المتابعين. نقطة التعادل للتجزئة {x(be)}: أي مؤثر عائده أقل منها يخسرك</p></div>
        {canEdit && <div className="row-actions">
          <button className="btn-secondary btn-sm" onClick={() => setModal({ kind: 'import' })}>استيراد قائمة</button>
          <button className="btn-secondary btn-sm" onClick={() => setModal({ kind: 'inf', row: { platform: 'snapchat' } })}>+ مؤثر</button>
          <button className="btn btn-sm" disabled={!infs.length} onClick={() => setModal({ kind: 'deal', row: { status: 'agreed', publish_date: new Date().toISOString().slice(0, 10), influencer_id: infs[0]?.id } })}>+ اتفاق إعلاني</button>
        </div>}
      </header>
      {error && <div className="msg err">تعذر التحميل: {error}</div>}
      {loading ? <div className="loading">جاري التحميل...</div> : (<>
        <section className="kpis">
          <Metric label="تكلفة المؤثرين" value={tot('cost')} fmt={sar2} sub={`${deals.filter(d => d.status !== 'cancelled').length} اتفاق`} />
          <Metric label="الإيرادات المتتبعة" value={tot('revenue')} fmt={sar2} sub={`${tot('orders')} طلب`} />
          <Metric label="العائد على الإعلان" value={tot('cost') ? tot('revenue') / tot('cost') : null} fmt={v => x(v)} sub={`نقطة التعادل ${x(be)}`} />
          <Metric label="الربح بعد تكلفة المؤثرين" value={tot('profit')} fmt={sar2} sub="ربح المنتج ناقص التكلفة" />
          <Metric label="تكلفة الطلب الواحد" value={tot('orders') ? tot('cost') / tot('orders') : null} fmt={sar2} />
          <Metric label="تكلفة 1000 مشاهدة" value={tot('views') ? tot('cost') / tot('views') * 1000 : null} fmt={sar2} />
        </section>

        {withPub.length > 0 && <div className="grid2">
          <ChartCard title="العائد على الإعلان لكل مؤثر" sub={`الخط الفاصل: نقطة التعادل ${x(be)}`} table={{ head: ['المؤثر', 'ROAS', 'التقييم'], rows: withPub.map(r => [r.inf.name, x(r.roas), r.verdict[0]]) }}>
            <RankBars rows={withPub.map(r => ({ label: r.inf.name, value: r.roas || 0, color: (r.roas || 0) >= (be || 0) ? '#2E8B3A' : '#A8325E', note: r.verdict[0] })).sort((a, b) => b.value - a.value)} fmt={v => `${v.toFixed(2)}x`} />
          </ChartCard>
          <ChartCard title="التكلفة مقابل الإيرادات" table={{ head: ['المؤثر', 'التكلفة', 'الإيرادات', 'الربح'], rows: withPub.map(r => [r.inf.name, sar2(r.cost), sar2(r.revenue), sar2(r.profit)]) }}>
            <BarChart cats={withPub.map(r => r.inf.name)} fmt={v => compact(v)} series={[
              { key: 'c', name: 'التكلفة', color: '#BDB2A4', values: withPub.map(r => r.cost) },
              { key: 'r', name: 'الإيرادات', color: '#C0661F', values: withPub.map(r => r.revenue) }]} />
          </ChartCard>
        </div>}

        <section className="card">
          <div className="toolbar-row">
            <h3 style={{ margin: 0 }}>مقارنة المؤثرين</h3>
            <label className="filters">ترتيب حسب <select className="mini-select" value={sort} onChange={e => setSort(e.target.value)}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          </div>
          {sorted.length === 0 ? <div className="empty">أضف المؤثرين، وبعدها سجل كل اتفاق إعلاني مع نتائجه</div> : <div className="scroll"><table className="stack">
            <thead><tr><th>المؤثر</th><th>المتابعون</th><th>التفاعل</th><th>المدينة والجمهور</th><th>التكلفة</th><th>المشاهدات</th><th>النقرات</th><th>الطلبات</th><th>الإيرادات</th><th>ROAS</th><th>تكلفة الطلب</th><th>تكلفة 1000 مشاهدة</th><th>الربح بعد التكلفة</th><th>التقييم</th><th></th></tr></thead>
            <tbody>{sorted.map(r => <tr key={r.inf.id}>
              <td data-l="المؤثر"><strong>{r.inf.name}</strong><span className="pf" style={{ display: 'flex', fontWeight: 400, fontSize: 12 }}><i style={{ background: PLATFORM_COLOR[r.inf.platform] || '#BDB2A4' }} />{PLATFORM_NAME[r.inf.platform] || 'أخرى'}{r.inf.profile_url && <a href={r.inf.profile_url} target="_blank" rel="noreferrer"> الحساب</a>}</span></td>
              <td data-l="المتابعون">{r.inf.followers == null ? '-' : compact(r.inf.followers)}</td>
              <td data-l="التفاعل">{pct(r.inf.engagement_rate)}</td>
              <td data-l="المدينة والجمهور">{[r.inf.city, r.inf.audience].filter(Boolean).join('، ') || '-'}</td>
              <td data-l="التكلفة" className="nowrap">{sar2(r.cost)}</td><td data-l="المشاهدات">{compact(r.views)}</td><td data-l="النقرات">{compact(r.clicks)}</td>
              <td data-l="الطلبات">{r.orders}</td><td data-l="الإيرادات" className="nowrap">{sar2(r.revenue)}</td>
              <td data-l="ROAS">{x(r.roas)}</td><td data-l="تكلفة الطلب" className="nowrap">{r.cpa == null ? '-' : sar2(r2(r.cpa))}</td>
              <td data-l="تكلفة 1000 مشاهدة" className="nowrap">{r.cpm == null ? '-' : sar2(r2(r.cpm))}</td>
              <td data-l="الربح بعد التكلفة" className={'nowrap' + (r.profit < 0 ? ' neg-text' : '')}><strong>{sar2(r2(r.profit))}</strong></td>
              <td data-l="التقييم"><span className={'conn ' + r.verdict[1]}>{r.verdict[0]}</span>{r.rating && <small className="muted" style={{ display: 'block' }}>تقييمك {r.rating.toFixed(1)} من 5</small>}</td>
              <td>{canEdit && <div className="row-actions">
                <button className="btn-secondary btn-xs" onClick={() => setModal({ kind: 'deal', row: { influencer_id: r.inf.id, status: 'agreed', publish_date: new Date().toISOString().slice(0, 10) } })}>اتفاق</button>
                <button className="btn-secondary btn-xs" onClick={() => setModal({ kind: 'inf', row: r.inf as unknown as Record<string, unknown> })}>تعديل</button></div>}</td>
            </tr>)}</tbody>
          </table></div>}
        </section>

        <section className="card">
          <h3 style={{ margin: 0 }}>سجل الاتفاقات الإعلانية</h3>
          {deals.length === 0 ? <div className="empty">ما فيه اتفاقات مسجلة</div> : <div className="scroll"><table className="stack">
            <thead><tr><th>المؤثر</th><th>المنتج</th><th>الاتفاق</th><th>النشر</th><th>التكلفة</th><th>الكود</th><th>المشاهدات</th><th>النقرات</th><th>الطلبات</th><th>الإيرادات</th><th>الحالة</th><th></th></tr></thead>
            <tbody>{deals.map(d => <tr key={d.id}>
              <td data-l="المؤثر">{infs.find(i => i.id === d.influencer_id)?.name}{d.video_url && <a href={d.video_url} target="_blank" rel="noreferrer" style={{ display: 'block', fontSize: 12 }}>الفيديو</a>}</td>
              <td data-l="المنتج">{prods.find(p => p.id === d.product_id)?.name || '-'}</td>
              <td data-l="الاتفاق" className="nowrap">{d.agreed_date || '-'}</td><td data-l="النشر" className="nowrap">{d.publish_date}</td>
              <td data-l="التكلفة" className="nowrap">{sar2(d.cost)}</td><td data-l="الكود" className="ltr">{d.coupon_code || '-'}</td>
              <td data-l="المشاهدات">{compact(d.views)}</td><td data-l="النقرات">{compact(d.clicks)}</td><td data-l="الطلبات">{d.orders}</td>
              <td data-l="الإيرادات" className="nowrap">{sar2(d.revenue)}</td><td data-l="الحالة">{DEAL_ST.find(s => s[0] === d.status)?.[1]}</td>
              <td>{canEdit && <button className="btn-secondary btn-xs" onClick={() => setModal({ kind: 'deal', row: d as unknown as Record<string, unknown> })}>تعديل</button>}</td>
            </tr>)}</tbody>
          </table></div>}
          <p className="muted" style={{ margin: 0 }}>الإيرادات شاملة الضريبة. الربح = الإيرادات × هامش ربح المنتج للتجزئة ناقص تكلفة الإعلان. الطلبات تنحسب صح لما يكون لكل مؤثر كود خاص أو رابط UTM.</p>
        </section>
      </>)}

      {modal?.kind === 'inf' && <FormModal title={modal.row?.id ? 'تعديل المؤثر' : 'مؤثر جديد'} fields={infFields} initial={modal.row} onSubmit={saveInf} onClose={() => setModal(null)} />}
      {modal?.kind === 'deal' && <FormModal title={modal.row?.id ? 'تعديل الاتفاق' : 'اتفاق إعلاني جديد'} fields={dealFields} initial={modal.row} onSubmit={saveDeal} onClose={() => setModal(null)} />}
      {modal?.kind === 'import' && <Importer title="استيراد قائمة مؤثرين" fields={impFields} templateName="rezach-influencers-template.csv" example={['اسم المؤثر', 'سناب شات', 'https://snapchat.com/add/name', 85000, 4.2, 'الرياض', 'أمهات ومهتمين بالضيافة', '9665xxxxxxxx']}
        hint="كل سطر مؤثر جديد. الاتفاقات ونتائجها تسجلها بعدها من زر اتفاق إعلاني." onImport={importInf} onClose={() => setModal(null)} />}
    </>
  )
}
