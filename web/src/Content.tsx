import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { FormModal, Modal, arabicError, type Field } from './ui'
import { sar2 } from './Products'
import { BarChart, ChartCard, Metric, PLATFORM_COLOR, PLATFORM_NAME, RankBars, compact } from './Charts'

// إدارة المحتوى: تقويم، لوحة حالات، قائمة، مكتبة أفكار وعبارات وسيناريوهات، ونتائج النشر
type Item = {
  id: string; title: string; platform: string; format: string; publish_date: string; publish_time: string | null; status: string
  caption: string | null; script: string | null; goal: string | null; audience: string | null; product_id: string | null
  owner_name: string | null; media_url: string | null; link: string | null; approved_at: string | null
  res_views: number | null; res_reach: number | null; res_engagements: number | null; res_shares: number | null; res_saves: number | null
  res_clicks: number | null; res_orders: number | null; res_revenue: number | null; res_notes: string | null
}
type Lib = { id: string; kind: string; title: string; body: string; platform: string | null; product_id: string | null; tags: string | null; used_count: number }
type Prod = { id: string; name: string }

export const STATUS: [string, string, string][] = [
  ['idea', 'فكرة', '#BDB2A4'], ['preparing', 'قيد الإعداد', '#E3A21A'], ['pending_approval', 'بانتظار الاعتماد', '#A8325E'],
  ['ready', 'جاهز', '#00A389'], ['published', 'منشور', '#C0661F'], ['analyzed', 'تم تحليل النتائج', '#2E8B3A'],
]
const ST = Object.fromEntries(STATUS.map(s => [s[0], s]))
const PLATFORMS: [string, string][] = [...Object.entries(PLATFORM_NAME), ['website', 'المتجر'], ['whatsapp', 'واتساب'], ['other', 'أخرى']]
const FORMATS: [string, string][] = [['reel', 'فيديو قصير (ريلز)'], ['story', 'ستوري'], ['post', 'منشور'], ['carousel', 'كاروسيل'], ['image', 'صورة'], ['video', 'فيديو طويل'], ['ugc', 'محتوى عملاء UGC'], ['live', 'بث مباشر'], ['article', 'مقال'], ['other', 'أخرى']]
const GOALS: [string, string][] = [['sales', 'مبيعات'], ['awareness', 'وعي بالعلامة'], ['engagement', 'تفاعل'], ['traffic', 'زيارات للمتجر'], ['followers', 'متابعين جدد'], ['retention', 'ولاء العملاء'], ['other', 'أخرى']]
const KINDS: [string, string][] = [['idea', 'أفكار إبداعية'], ['phrase', 'عبارات تسويقية'], ['script', 'سيناريوهات فيديو']]
const lab = (l: [string, string][], v: string | null) => l.find(x => x[0] === v)?.[1] || v || '-'
const TABS: [string, string][] = [['calendar', 'التقويم'], ['board', 'لوحة الحالات'], ['list', 'القائمة'], ['library', 'المكتبة'], ['results', 'نتائج النشر']]
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10)
const RES = ['res_views', 'res_reach', 'res_engagements', 'res_shares', 'res_saves', 'res_clicks', 'res_orders', 'res_revenue']

// أمثلة جاهزة تضاف للمكتبة عند الطلب فقط
const STARTERS = [
  { kind: 'idea', title: 'لحظة فتح العلبة', body: 'لقطة قريبة لفتح علبة ريزاتش ببطء، صوت الورق، ثم أول قطعة. بدون كلام، موسيقى هادئة. مناسبة للتيك توك والريلز.' },
  { kind: 'idea', title: 'هدية آخر لحظة', body: 'شخص نسي هدية المناسبة، يمر على ريزاتش ويطلع بالبوكس الكبير جاهز التغليف. الرسالة: هدية فاخرة بدون تعب.' },
  { kind: 'idea', title: 'ضيافة المجلس', body: 'ترتيب صينية القهوة مع شوكولاتة ريزاتش قبل وصول الضيوف. يربط المنتج بالكرم والضيافة السعودية.' },
  { kind: 'phrase', title: 'العبارة الرئيسية', body: 'ريزاتش.. حضور يليق بالذوق الرفيع' },
  { kind: 'phrase', title: 'للهدايا', body: 'هديتك تتكلم عنك. خلها ريزاتش.' },
  { kind: 'phrase', title: 'للضيافة', body: 'ضيافتك تستاهل الأفضل، شوكولاتة إيطالية تليق بمجلسك.' },
  { kind: 'script', title: 'فيديو 7 ثواني: الهدية', body: 'ث 0 إلى 2: يد تقدم علبة ريزاتش مغلقة.\nث 2 إلى 5: فتح العلبة ولقطة قريبة للقطع.\nث 5 إلى 7: الشعار مع عبارة: حضور يليق بالذوق الرفيع.\nالنص على الشاشة: هدية ما تحتاج كلام.' },
  { kind: 'script', title: 'فيديو 15 ثانية: البوكس الكبير والصغير', body: 'ث 0 إلى 3: سؤال على الشاشة: كبير ولا صغير؟\nث 3 إلى 8: البوكس الكبير للمناسبات والضيافة.\nث 8 إلى 12: البوكس الصغير للهدية الشخصية.\nث 12 إلى 15: الأسعار 125 و49 ريال شامل الضريبة، ورابط المتجر.' },
]

export default function Content() {
  const [items, setItems] = useState<Item[]>([])
  const [lib, setLib] = useState<Lib[]>([])
  const [prods, setProds] = useState<Prod[]>([])
  const [brandId, setBrandId] = useState('')
  const [role, setRole] = useState('')
  const [tab, setTab] = useState('calendar')
  const [month, setMonth] = useState(today().slice(0, 7))
  const [fPlat, setFPlat] = useState('all')
  const [fStat, setFStat] = useState('all')
  const [kind, setKind] = useState('idea')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState<null | { kind: 'item' | 'results' | 'lib' | 'view'; row?: Record<string, unknown> }>(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [b, me, it, lb, pr] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.auth.getUser().then(u => supabase.from('profiles').select('role').eq('id', u.data.user?.id || '').single()),
      supabase.from('content_items').select('*').is('deleted_at', null).order('publish_date'),
      supabase.from('content_library').select('*').is('deleted_at', null).order('created_at', { ascending: false }),
      supabase.from('products').select('id, name').is('deleted_at', null).order('sku'),
    ])
    const err = [it, lb].find(x => x.error)?.error
    if (err) setError(err.message)
    setBrandId(b.data?.[0]?.id || '')
    setRole((me.data as { role?: string } | null)?.role || '')
    setItems((it.data || []) as Item[]); setLib((lb.data || []) as Lib[]); setProds((pr.data || []) as Prod[])
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const canEdit = ['admin', 'manager', 'marketing', 'content'].includes(role)
  const canApprove = ['admin', 'manager', 'marketing'].includes(role)
  const shown = items.filter(i => (fPlat === 'all' || i.platform === fPlat) && (fStat === 'all' || i.status === fStat))
  const pname = (id: string | null) => prods.find(p => p.id === id)?.name || '-'

  async function setStatus(it: Item, status: string) {
    const patch: Record<string, unknown> = { status }
    if (status === 'ready' && it.status === 'pending_approval') { patch.approved_at = new Date().toISOString(); patch.approved_by = (await supabase.auth.getUser()).data.user?.id }
    const r = await supabase.from('content_items').update(patch).eq('id', it.id)
    if (r.error) { setError(arabicError(r.error.message)); return }
    await load()
  }
  async function saveItem(v: Record<string, string>) {
    if (v.status === 'ready' && !canApprove) return 'تحويل المحتوى إلى جاهز يحتاج اعتماد المدير. اختر بانتظار الاعتماد'
    const row: Record<string, unknown> = {}
    for (const k of ['title', 'platform', 'format', 'publish_date', 'publish_time', 'status', 'caption', 'script', 'goal', 'audience', 'product_id', 'owner_name', 'media_url']) row[k] = v[k] === '' ? null : v[k]
    const id = modal?.row?.id as string | undefined
    const r = id ? await supabase.from('content_items').update(row).eq('id', id) : await supabase.from('content_items').insert({ ...row, brand_id: brandId })
    if (r.error) return arabicError(r.error.message)
    if (modal?.row?.from_lib) await supabase.from('content_library').update({ used_count: Number(modal.row.from_lib_count || 0) + 1 }).eq('id', modal.row.from_lib as string)
    await load(); return null
  }
  async function saveResults(v: Record<string, string>) {
    const row: Record<string, unknown> = { res_notes: v.res_notes || null, status: v.analyzed === 'yes' ? 'analyzed' : 'published' }
    for (const k of RES) { row[k] = v[k] === '' ? null : Number(v[k]); if (row[k] != null && Number(row[k]) < 0) return 'الأرقام ما تكون بالسالب' }
    const r = await supabase.from('content_items').update(row).eq('id', modal?.row?.id as string)
    if (r.error) return arabicError(r.error.message)
    await load(); return null
  }
  async function saveLib(v: Record<string, string>) {
    if (!v.body.trim()) return 'اكتب النص'
    const row = { kind: v.kind, title: v.title, body: v.body, platform: v.platform || null, product_id: v.product_id || null, tags: v.tags || null }
    const id = modal?.row?.id as string | undefined
    const r = id ? await supabase.from('content_library').update(row).eq('id', id) : await supabase.from('content_library').insert({ ...row, brand_id: brandId })
    if (r.error) return arabicError(r.error.message)
    await load(); return null
  }
  async function hide(table: 'content_items' | 'content_library', id: string) {
    const r = await supabase.from(table).update({ deleted_at: new Date().toISOString() }).eq('id', id)
    if (r.error) { setError(arabicError(r.error.message)); return }
    await load()
  }
  async function addStarters() {
    const r = await supabase.from('content_library').insert(STARTERS.map(s => ({ ...s, brand_id: brandId, tags: 'مثال جاهز' })))
    if (r.error) { setError(arabicError(r.error.message)); return }
    await load()
  }

  const itemFields: Field[] = [
    { name: 'title', label: 'فكرة المحتوى', required: true, full: true },
    { name: 'format', label: 'نوع المحتوى', type: 'select', options: FORMATS, required: true },
    { name: 'platform', label: 'المنصة', type: 'select', options: PLATFORMS, required: true },
    { name: 'product_id', label: 'المنتج', type: 'select', options: prods.map(p => [p.id, p.name] as [string, string]) },
    { name: 'goal', label: 'الهدف التسويقي', type: 'select', options: GOALS },
    { name: 'audience', label: 'الجمهور', hint: 'مثال: نساء 25 إلى 40 في الرياض، مهتمات بالهدايا', full: true },
    { name: 'caption', label: 'النص الإعلاني', type: 'textarea' },
    { name: 'script', label: 'السيناريو', type: 'textarea' },
    { name: 'owner_name', label: 'المسؤول عن التنفيذ' },
    { name: 'publish_date', label: 'موعد النشر', type: 'date', required: true },
    { name: 'publish_time', label: 'وقت النشر', type: 'text', hint: 'مثال 21:00', ltr: true },
    { name: 'status', label: 'الحالة', type: 'select', required: true, options: STATUS.filter(s => canApprove || s[0] !== 'ready').map(s => [s[0], s[1]] as [string, string]) },
    { name: 'media_url', label: 'رابط الصورة أو الفيديو', type: 'url', full: true },
  ]
  const resFields: Field[] = [
    { name: 'res_views', label: 'المشاهدات', type: 'number', min: 0 }, { name: 'res_reach', label: 'الوصول', type: 'number', min: 0 },
    { name: 'res_engagements', label: 'التفاعل', type: 'number', min: 0 }, { name: 'res_shares', label: 'المشاركات', type: 'number', min: 0 },
    { name: 'res_saves', label: 'الحفظ', type: 'number', min: 0 }, { name: 'res_clicks', label: 'النقرات', type: 'number', min: 0 },
    { name: 'res_orders', label: 'الطلبات المتتبعة', type: 'number', min: 0 }, { name: 'res_revenue', label: 'المبيعات المتتبعة بالريال', type: 'number', min: 0 },
    { name: 'res_notes', label: 'وش تعلمنا من هذا المحتوى', type: 'textarea' },
    { name: 'analyzed', label: 'الحالة بعد الحفظ', type: 'select', required: true, options: [['yes', 'تم تحليل النتائج'], ['no', 'منشور، التحليل لاحقا']] },
  ]
  const libFields: Field[] = [
    { name: 'kind', label: 'النوع', type: 'select', options: KINDS, required: true },
    { name: 'title', label: 'العنوان', required: true },
    { name: 'body', label: 'النص', type: 'textarea' },
    { name: 'platform', label: 'المنصة المناسبة', type: 'select', options: PLATFORMS },
    { name: 'product_id', label: 'المنتج', type: 'select', options: prods.map(p => [p.id, p.name] as [string, string]) },
    { name: 'tags', label: 'كلمات للبحث', hint: 'مثال: رمضان، هدايا، ضيافة' },
  ]

  // ----- التقويم -----
  const [y, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1)), daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const lead = (first.getUTCDay() + 1) % 7 // الأسبوع يبدأ السبت
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)]
  const shiftMonth = (n: number) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(d.toISOString().slice(0, 7)) }

  // ----- النتائج -----
  const done = items.filter(i => ['published', 'analyzed'].includes(i.status))
  const sum = (k: keyof Item, list = done) => list.reduce((s, i) => s + Number(i[k] || 0), 0)
  const er = (i: Item) => { const b = Number(i.res_reach || i.res_views || 0); return b > 0 ? Number(i.res_engagements || 0) / b : 0 }
  const byFormat = FORMATS.map(([k, l]) => { const g = done.filter(i => i.format === k && (i.res_reach || i.res_views)); return { label: l, value: g.length ? g.reduce((s, i) => s + er(i), 0) / g.length * 100 : 0, note: `${g.length} محتوى` } }).filter(x => x.note !== '0 محتوى').sort((a, b) => b.value - a.value)
  const plats = [...new Set(done.map(i => i.platform))]
  const tracked = done.some(i => i.res_revenue != null)

  return (
    <>
      <header className="page-head">
        <div><h1>المحتوى</h1><p>كل محتوى يمر بست مراحل: فكرة، قيد الإعداد، بانتظار الاعتماد، جاهز، منشور، تم تحليل النتائج</p></div>
        {canEdit && <div className="row-actions">
          <button className="btn-secondary btn-sm" onClick={() => setModal({ kind: 'lib', row: { kind } })}>+ للمكتبة</button>
          <button className="btn btn-sm" onClick={() => setModal({ kind: 'item', row: { publish_date: today(), status: 'idea', format: 'reel', platform: 'tiktok' } })}>+ محتوى</button>
        </div>}
      </header>
      <nav className="tabs" aria-label="أقسام المحتوى">{TABS.map(([k, l]) => <button key={k} className={'tab' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>{l}</button>)}</nav>
      {error && <div className="msg err">{error}</div>}
      {loading ? <div className="loading">جاري التحميل...</div> : (<>

        {['calendar', 'board', 'list'].includes(tab) && <div className="toolbar-row">
          <div className="filters">
            <select className="mini-select" value={fPlat} onChange={e => setFPlat(e.target.value)} aria-label="المنصة"><option value="all">كل المنصات</option>{PLATFORMS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            {tab !== 'board' && <select className="mini-select" value={fStat} onChange={e => setFStat(e.target.value)} aria-label="الحالة"><option value="all">كل الحالات</option>{STATUS.map(s => <option key={s[0]} value={s[0]}>{s[1]}</option>)}</select>}
          </div>
          <div className="lg">{STATUS.map(s => <span key={s[0]}><i style={{ background: s[2] }} />{s[1]} ({items.filter(i => i.status === s[0]).length})</span>)}</div>
        </div>}

        {tab === 'calendar' && <section className="card">
          <div className="toolbar-row">
            <button className="btn-secondary btn-xs" onClick={() => shiftMonth(1)}>الشهر التالي</button>
            <strong>{new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { month: 'long', year: 'numeric' }).format(first)}</strong>
            <button className="btn-secondary btn-xs" onClick={() => shiftMonth(-1)}>الشهر السابق</button>
          </div>
          <div className="cal">
            {['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'].map(d => <div key={d} className="cal-h">{d}</div>)}
            {cells.map((d, i) => d == null ? <div key={'o' + i} className="cal-d out" /> : (
              <div key={d} className={'cal-d' + (d === today() ? ' today' : '')}>
                <span>{Number(d.slice(8))}</span>
                {shown.filter(it => it.publish_date === d).map(it => <button key={it.id} className="cal-it" style={{ borderInlineStartColor: ST[it.status]?.[2] }} title={`${it.title} | ${ST[it.status]?.[1]}`} onClick={() => setModal({ kind: 'view', row: it as unknown as Record<string, unknown> })}>
                  <span style={{ color: PLATFORM_COLOR[it.platform] || 'inherit' }}>●</span> {it.title}</button>)}
                {canEdit && <button className="link-btn cal-add" onClick={() => setModal({ kind: 'item', row: { publish_date: d, status: 'idea', format: 'reel', platform: 'tiktok' } })} aria-label={`إضافة محتوى يوم ${d}`}>+</button>}
              </div>
            ))}
          </div>
        </section>}

        {tab === 'board' && <section className="board">
          {STATUS.map(([k, l, c]) => <div key={k} className="board-col">
            <h4><span><i className="dot" style={{ background: c }} /> {l}</span><span className="muted">{shown.filter(i => i.status === k).length}</span></h4>
            {shown.filter(i => i.status === k).map(it => <button key={it.id} className="board-card" onClick={() => setModal({ kind: 'view', row: it as unknown as Record<string, unknown> })}>
              <strong>{it.title}</strong>
              <span className="muted">{lab(PLATFORMS, it.platform)} · {lab(FORMATS, it.format)} · {it.publish_date}</span>
              {it.owner_name && <span>المسؤول: {it.owner_name}</span>}
            </button>)}
          </div>)}
        </section>}

        {tab === 'list' && <section className="card">
          {shown.length === 0 ? <div className="empty">ما فيه محتوى بهذي الفلاتر</div> : <div className="scroll"><table className="stack">
            <thead><tr><th>الموعد</th><th>الفكرة</th><th>المنصة</th><th>النوع</th><th>المنتج</th><th>الهدف</th><th>المسؤول</th><th>الحالة</th><th></th></tr></thead>
            <tbody>{shown.map(it => <tr key={it.id}>
              <td data-l="الموعد" className="nowrap">{it.publish_date}{it.publish_time && <small className="muted" style={{ display: 'block' }}>{it.publish_time.slice(0, 5)}</small>}</td>
              <td data-l="الفكرة"><strong>{it.title}</strong>{it.media_url && <a href={it.media_url} target="_blank" rel="noreferrer" style={{ display: 'block', fontSize: 12 }}>رابط الملف</a>}</td>
              <td data-l="المنصة"><span className="pf"><i style={{ background: PLATFORM_COLOR[it.platform] || '#BDB2A4' }} />{lab(PLATFORMS, it.platform)}</span></td>
              <td data-l="النوع">{lab(FORMATS, it.format)}</td><td data-l="المنتج">{pname(it.product_id)}</td><td data-l="الهدف">{lab(GOALS, it.goal)}</td>
              <td data-l="المسؤول">{it.owner_name || '-'}</td>
              <td data-l="الحالة"><span className="pill" style={{ background: ST[it.status]?.[2] + '26', color: '#29231F' }}>{ST[it.status]?.[1]}</span></td>
              <td><div className="row-actions"><button className="btn-secondary btn-xs" onClick={() => setModal({ kind: 'view', row: it as unknown as Record<string, unknown> })}>فتح</button></div></td>
            </tr>)}</tbody>
          </table></div>}
        </section>}

        {tab === 'library' && <>
          <div className="toolbar-row">
            <div className="seg" role="group">{KINDS.map(([k, l]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{l} ({lib.filter(x => x.kind === k).length})</button>)}</div>
            {canEdit && lib.length === 0 && <button className="btn-secondary btn-sm" onClick={addStarters}>أضف أمثلة جاهزة للبداية</button>}
          </div>
          <section className="lib-grid">
            {lib.filter(x => x.kind === kind).length === 0 && <div className="card empty">المكتبة فاضية. أضف من زر "+ للمكتبة"</div>}
            {lib.filter(x => x.kind === kind).map(x => <article key={x.id} className="card lib-card">
              <div className="acc-top"><strong>{x.title}</strong>{x.used_count > 0 && <span className="pill st-planned">استخدم {x.used_count}</span>}</div>
              <p>{x.body}</p>
              <small className="muted">{[x.platform && lab(PLATFORMS, x.platform), x.product_id && pname(x.product_id), x.tags].filter(Boolean).join(' · ')}</small>
              <div className="row-actions">
                <button className="btn-secondary btn-xs" onClick={() => navigator.clipboard.writeText(x.body).catch(() => null)}>نسخ</button>
                {canEdit && <button className="btn-secondary btn-xs" onClick={() => setModal({ kind: 'item', row: {
                  title: x.kind === 'idea' ? x.title : '', caption: x.kind === 'phrase' ? x.body : '', script: x.kind === 'script' ? x.body : (x.kind === 'idea' ? x.body : ''),
                  platform: x.platform || 'tiktok', product_id: x.product_id || '', publish_date: today(), status: 'idea', format: 'reel', from_lib: x.id, from_lib_count: x.used_count } })}>استخدمه في محتوى</button>}
                {canEdit && <button className="btn-secondary btn-xs" onClick={() => setModal({ kind: 'lib', row: x as unknown as Record<string, unknown> })}>تعديل</button>}
                {canEdit && <button className="btn-secondary btn-xs" onClick={() => hide('content_library', x.id)}>إخفاء</button>}
              </div>
            </article>)}
          </section>
        </>}

        {tab === 'results' && <>
          <section className="kpis">
            <Metric label="محتوى منشور" value={done.length} sub={`${items.filter(i => i.status === 'analyzed').length} منها تم تحليلها`} />
            <Metric label="المشاهدات" value={sum('res_views')} /><Metric label="الوصول" value={sum('res_reach')} />
            <Metric label="معدل التفاعل" value={sum('res_reach') ? sum('res_engagements') / sum('res_reach') : null} fmt={v => `⁦${(v * 100).toFixed(2)}%⁩`} sub="التفاعل ÷ الوصول" />
            <Metric label="النقرات" value={sum('res_clicks')} />
            <Metric label="المبيعات المتتبعة" value={tracked ? sum('res_revenue') : null} fmt={sar2} sub={tracked ? `${sum('res_orders')} طلب` : 'تحتاج تتبع'} />
          </section>
          {done.length === 0 ? <div className="card empty">النتائج تظهر بعد نشر المحتوى وتسجيل أرقامه</div> : <>
            <div className="grid2">
              <ChartCard title="المشاهدات والنقرات حسب المنصة" table={{ head: ['المنصة', 'المشاهدات', 'النقرات'], rows: plats.map(p => [lab(PLATFORMS, p), sum('res_views', done.filter(i => i.platform === p)), sum('res_clicks', done.filter(i => i.platform === p))]) }}>
                <BarChart cats={plats.map(p => lab(PLATFORMS, p))} series={[
                  { key: 'v', name: 'المشاهدات', color: '#C0661F', values: plats.map(p => sum('res_views', done.filter(i => i.platform === p))) },
                  { key: 'c', name: 'النقرات', color: '#00A389', values: plats.map(p => sum('res_clicks', done.filter(i => i.platform === p))) }]} />
              </ChartCard>
              <ChartCard title="أي نوع محتوى يتفاعل أكثر" sub="متوسط معدل التفاعل لكل نوع">
                <RankBars rows={byFormat} fmt={v => `${v.toFixed(2)}%`} />
              </ChartCard>
            </div>
            <ChartCard title="ترتيب المحتوى حسب النتيجة" sub="مرتب حسب المبيعات ثم النقرات ثم التفاعل">
              <div className="scroll"><table className="stack">
                <thead><tr><th>المحتوى</th><th>المنصة</th><th>المشاهدات</th><th>معدل التفاعل</th><th>المشاركات</th><th>الحفظ</th><th>النقرات</th><th>الطلبات</th><th>المبيعات</th><th>الحالة</th><th></th></tr></thead>
                <tbody>{[...done].sort((a, b) => Number(b.res_revenue || 0) - Number(a.res_revenue || 0) || Number(b.res_clicks || 0) - Number(a.res_clicks || 0) || er(b) - er(a)).map(it => <tr key={it.id}>
                  <td data-l="المحتوى"><strong>{it.title}</strong><small className="muted" style={{ display: 'block' }}>{it.publish_date}</small></td>
                  <td data-l="المنصة">{lab(PLATFORMS, it.platform)}</td><td data-l="المشاهدات">{compact(Number(it.res_views || 0))}</td>
                  <td data-l="معدل التفاعل">{`⁦${(er(it) * 100).toFixed(2)}%⁩`}</td><td data-l="المشاركات">{compact(Number(it.res_shares || 0))}</td>
                  <td data-l="الحفظ">{compact(Number(it.res_saves || 0))}</td><td data-l="النقرات">{compact(Number(it.res_clicks || 0))}</td>
                  <td data-l="الطلبات">{it.res_orders ?? '-'}</td><td data-l="المبيعات" className="nowrap">{it.res_revenue == null ? '-' : sar2(Number(it.res_revenue))}</td>
                  <td data-l="الحالة">{ST[it.status]?.[1]}</td>
                  <td>{canEdit && <button className="btn-secondary btn-xs" onClick={() => setModal({ kind: 'results', row: { ...it, analyzed: 'yes' } as unknown as Record<string, unknown> })}>النتائج</button>}</td>
                </tr>)}</tbody>
              </table></div>
            </ChartCard>
          </>}
        </>}
      </>)}

      {modal?.kind === 'view' && (() => {
        const it = modal.row as unknown as Item
        const idx = STATUS.findIndex(s => s[0] === it.status)
        const next = STATUS[idx + 1]
        const nextAllowed = next && (next[0] !== 'ready' || canApprove) && next[0] !== 'analyzed'
        return <Modal title={it.title} onClose={() => setModal(null)}>
          <div className="form-grid">
            <div className="full"><span className="pill" style={{ background: ST[it.status]?.[2] + '26', color: '#29231F' }}>{ST[it.status]?.[1]}</span>{it.approved_at && <small className="muted"> تم الاعتماد {it.approved_at.slice(0, 10)}</small>}</div>
            <table className="mini-table full"><tbody>
              <tr><td>المنصة والنوع</td><td>{lab(PLATFORMS, it.platform)} · {lab(FORMATS, it.format)}</td></tr>
              <tr><td>المنتج</td><td>{pname(it.product_id)}</td></tr><tr><td>الهدف</td><td>{lab(GOALS, it.goal)}</td></tr>
              <tr><td>الجمهور</td><td>{it.audience || '-'}</td></tr><tr><td>المسؤول</td><td>{it.owner_name || '-'}</td></tr>
              <tr><td>موعد النشر</td><td>{it.publish_date} {it.publish_time?.slice(0, 5) || ''}</td></tr>
            </tbody></table>
            {it.caption && <div className="full"><strong>النص الإعلاني</strong><p style={{ whiteSpace: 'pre-wrap', margin: '4px 0 0' }}>{it.caption}</p></div>}
            {it.script && <div className="full"><strong>السيناريو</strong><p style={{ whiteSpace: 'pre-wrap', margin: '4px 0 0' }}>{it.script}</p></div>}
            {it.media_url && <a className="full" href={it.media_url} target="_blank" rel="noreferrer">فتح الصورة أو الفيديو</a>}
            {canEdit && <div className="form-actions full">
              <button className="btn-secondary" onClick={() => hide('content_items', it.id).then(() => setModal(null))}>إخفاء</button>
              <button className="btn-secondary" onClick={() => setModal({ kind: 'item', row: modal.row })}>تعديل</button>
              {['published', 'analyzed'].includes(it.status) && <button className="btn" onClick={() => setModal({ kind: 'results', row: { ...modal.row, analyzed: 'yes' } })}>تسجيل النتائج</button>}
              {it.status === 'pending_approval' && canApprove && <button className="btn" onClick={() => setStatus(it, 'ready').then(() => setModal(null))}>اعتماد المحتوى</button>}
              {nextAllowed && it.status !== 'pending_approval' && <button className="btn" onClick={() => setStatus(it, next[0]).then(() => setModal(null))}>نقل إلى: {next[1]}</button>}
            </div>}
          </div>
        </Modal>
      })()}
      {modal?.kind === 'item' && <FormModal title={modal.row?.id ? 'تعديل المحتوى' : 'محتوى جديد'} fields={itemFields} initial={modal.row} onSubmit={saveItem} onClose={() => setModal(null)} />}
      {modal?.kind === 'results' && <FormModal title={`نتائج: ${modal.row?.title}`} fields={resFields} initial={modal.row} onSubmit={saveResults} onClose={() => setModal(null)} submitLabel="حفظ النتائج" />}
      {modal?.kind === 'lib' && <FormModal title={modal.row?.id ? 'تعديل في المكتبة' : 'إضافة للمكتبة'} fields={libFields} initial={modal.row} onSubmit={saveLib} onClose={() => setModal(null)} />}
    </>
  )
}
