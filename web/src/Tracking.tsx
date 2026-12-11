import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { FormModal, arabicError, type Field } from './ui'
import { sar2 } from './Products'
import Importer, { type ImportField } from './Importer'
import { BarChart, ChartCard, Funnel, Metric, RangePicker, RankBars, SERIES, compact, rangeOf } from './Charts'

// تتبع الإعلانات والتحويلات: حالة كل بكسل حسب الأحداث المستلمة فعلا، وليس حسب التركيب فقط
type Setup = { id: string; kind: string; public_id: string | null; installed_on: string | null; status: string; last_event_at: string | null; last_checked_at: string | null; notes: string | null }
type Ev = { kind: string; event_date: string; event_name: string; event_count: number; event_value: number | null }
type Issue = { id: string; kind: string; found_on: string; severity: string; issue: string; resolved_at: string | null; resolution: string | null }
type Ord = { id: string; order_no: string | null; order_date: string; total: number; channel: string | null; utm_source: string | null; utm_medium: string | null; utm_campaign: string | null; status: string; accounts: { legal_name: string } | null }

export const KINDS: Record<string, [string, string]> = {
  meta_pixel: ['Meta Pixel', 'إنستقرام وفيسبوك'], tiktok_pixel: ['TikTok Pixel', 'تيك توك'], snap_pixel: ['Snapchat Pixel', 'سناب شات'],
  ga4: ['Google Analytics 4', 'تحليلات المتجر وقوقل'], gtm: ['Google Tag Manager', 'حاوية الأكواد'], utm: ['UTM Parameters', 'روابط الحملات'],
}
const VERIFY: Record<string, string[]> = {
  meta_pixel: ['افتح Events Manager ثم Test Events، وزر المتجر من جوالك', 'تأكد إن الأحداث الأربعة توصل بالترتيب', 'قارن عدد Purchase مع طلبات المتجر لنفس الأيام', 'فعّل Conversions API من سلة إذا متاح حتى ما تضيع أحداث متصفح الآيفون'],
  tiktok_pixel: ['افتح TikTok Events Manager ثم Test Events', 'جرب شراء تجريبي وتأكد إن Purchase وصل مع القيمة', 'تأكد إن العملة SAR والقيمة شاملة الضريبة بنفس طريقة المتجر'],
  snap_pixel: ['استخدم Snap Pixel Helper في متصفح كروم', 'تأكد من ظهور PAGE_VIEW وVIEW_CONTENT وADD_CART وPURCHASE', 'قارن المشتريات مع طلبات المتجر'],
  ga4: ['افتح GA4 ثم Admin ثم DebugView أو Realtime', 'تأكد من view_item وadd_to_cart وbegin_checkout وpurchase', 'تأكد إن transaction_id ما يتكرر حتى ما تنحسب الطلبات مرتين'],
  gtm: ['افتح Preview في Tag Manager وزر المتجر', 'تأكد إن كل وسم يشتغل مرة وحدة بس في الصفحة', 'انشر النسخة بعد الاختبار، ثم أعد الفحص على الموقع الحقيقي'],
  utm: ['كل رابط إعلان أو مؤثر لازم يكون فيه utm_source وutm_medium وutm_campaign', 'استخدم مولد الروابط تحت حتى تكون الأسماء موحدة', 'تأكد إن الطلبات في المتجر تحفظ مصدر الزيارة'],
}
const ST: Record<string, [string, string]> = { not_set: ['غير مركب', 'off'], installed_unverified: ['مركب ولم يتم التحقق', 'warn'], receiving: ['يستقبل أحداث', 'ok'], errors: ['فيه أخطاء', 'bad'] }
const EVENTS = ['ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase']
const EV_AR: Record<string, string> = { ViewContent: 'مشاهدة منتج', AddToCart: 'إضافة للسلة', InitiateCheckout: 'بدء الدفع', Purchase: 'شراء' }
export const CHANNELS: [string, string][] = [['tiktok', 'تيك توك'], ['snapchat', 'سناب شات'], ['instagram', 'إنستقرام'], ['facebook', 'فيسبوك'], ['google', 'قوقل'], ['youtube', 'يوتيوب'], ['x', 'إكس'], ['influencer', 'مؤثر'], ['whatsapp', 'واتساب'], ['direct', 'زيارة مباشرة'], ['wholesale', 'جملة عن طريق المندوب'], ['delivery_app', 'تطبيق توصيل'], ['other', 'أخرى']]
const SEV: Record<string, [string, string]> = { critical: ['حرج', 'bad'], warning: ['تحذير', 'warn'], info: ['ملاحظة', 'off'] }
const UTM_PRESETS: [string, string, string][] = [['tiktok', 'paid_social', 'تيك توك إعلان'], ['snapchat', 'paid_social', 'سناب إعلان'], ['instagram', 'paid_social', 'إنستقرام إعلان'], ['instagram', 'organic', 'إنستقرام بايو'], ['influencer', 'influencer', 'مؤثر'], ['whatsapp', 'message', 'واتساب'], ['google', 'cpc', 'قوقل إعلان']]

export default function Tracking() {
  const [setups, setSetups] = useState<Setup[]>([])
  const [events, setEvents] = useState<Ev[]>([])
  const [issues, setIssues] = useState<Issue[]>([])
  const [orders, setOrders] = useState<Ord[]>([])
  const [storeOrders, setStoreOrders] = useState(0)
  const [brandId, setBrandId] = useState('')
  const [role, setRole] = useState('')
  const [rk, setRk] = useState('30')
  const [px, setPx] = useState('meta_pixel')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState<null | { kind: 'setup' | 'issue' | 'resolve' | 'import' | 'order'; row?: Record<string, unknown> }>(null)
  const [utm, setUtm] = useState({ url: 'https://rezach.com', source: 'tiktok', medium: 'paid_social', campaign: '', content: '' })
  const [copied, setCopied] = useState('')
  const r = useMemo(() => rangeOf(rk), [rk])

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [b, me, s, e, i, o, ss] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.auth.getUser().then(u => supabase.from('profiles').select('role').eq('id', u.data.user?.id || '').single()),
      supabase.from('tracking_setups').select('*'),
      supabase.from('tracking_events').select('kind, event_date, event_name, event_count, event_value').gte('event_date', r.pFrom).lte('event_date', r.to),
      supabase.from('tracking_issues').select('*').order('found_on', { ascending: false }),
      supabase.from('sales_orders').select('id, order_no, order_date, total, channel, utm_source, utm_medium, utm_campaign, status, accounts(legal_name)').is('deleted_at', null).neq('status', 'cancelled').gte('order_date', r.from).lte('order_date', r.to).order('order_date', { ascending: false }),
      supabase.from('store_stats').select('orders').gte('stat_date', r.from).lte('stat_date', r.to),
    ])
    const err = [s, e, i, o].find(x => x.error)?.error
    if (err) setError(err.message)
    setBrandId(b.data?.[0]?.id || '')
    setRole((me.data as { role?: string } | null)?.role || '')
    const order = Object.keys(KINDS)
    setSetups(((s.data || []) as Setup[]).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)))
    setEvents(((e.data || []) as Ev[]).map(x => ({ ...x, event_count: Number(x.event_count), event_value: x.event_value == null ? null : Number(x.event_value) })))
    setIssues((i.data || []) as Issue[])
    setOrders(((o.data || []) as unknown as Ord[]).map(x => ({ ...x, total: Number(x.total) })))
    setStoreOrders(((ss.data || []) as { orders: number }[]).reduce((a, x) => a + Number(x.orders), 0))
    setLoading(false)
  }, [r])
  useEffect(() => { load() }, [load])
  const canEdit = ['admin', 'manager', 'marketing'].includes(role)

  const evSum = (kind: string, name: string, from = r.from, to = r.to) => events.filter(e => e.kind === kind && e.event_name === name && e.event_date >= from && e.event_date <= to).reduce((s, e) => s + e.event_count, 0)
  const lastEvent = (kind: string) => events.filter(e => e.kind === kind && e.event_count > 0).map(e => e.event_date).sort().pop() || null
  const online = orders.filter(o => o.channel !== 'wholesale').length + storeOrders
  // الحالة الفعلية: "يستقبل" لازم يثبتها حدث مسجل خلال آخر 7 أيام
  const effective = (s: Setup): [string, string, string] => {
    const le = lastEvent(s.kind), recent = le && le >= rangeOf('7').from
    const open = issues.filter(i => i.kind === s.kind && !i.resolved_at && i.severity === 'critical').length
    if (s.kind === 'utm') {
      const tagged = orders.filter(o => o.channel !== 'wholesale' && o.utm_source).length, onl = orders.filter(o => o.channel !== 'wholesale').length
      if (!onl) return s.status === 'not_set' ? [...ST.not_set, ''] : [...ST.installed_unverified, 'ما فيه طلبات أونلاين في الفترة نتحقق منها']
      return tagged / onl >= 0.8 ? [...ST.receiving, `${tagged} من ${onl} طلب فيها UTM`] : [...ST.errors, `${tagged} من ${onl} طلب فقط فيها UTM`]
    }
    if (open) return [...ST.errors, `${open} خطأ حرج مفتوح`]
    if (s.status === 'not_set') return [...ST.not_set, '']
    if (s.kind === 'gtm') return s.status === 'receiving' ? [...ST.receiving, 'حسب آخر فحص Preview'] : [...ST[s.status] || ST.installed_unverified, '']
    if (!le) return [...ST.installed_unverified, 'ما فيه أحداث مسجلة تثبت إنه يشتغل']
    if (!recent) return [...ST.errors, `آخر حدث مسجل ${le}، ما وصل شي خلال 7 أيام`]
    return [...ST.receiving, `آخر حدث ${le}`]
  }
  const match = (kind: string) => { const p = evSum(kind, 'Purchase'); return online ? p / online : null }
  const matchNote = (m: number | null) => m == null ? ['ما فيه طلبات أونلاين للمقارنة', 'off'] : m < 0.8 ? ['أحداث شراء ناقصة', 'bad'] : m > 1.2 ? ['أحداث شراء مكررة غالبا', 'bad'] : ['متطابق مع الطلبات', 'ok']

  const chSales = CHANNELS.map(([k, l]) => ({ k, label: l, value: orders.filter(o => o.channel === k).reduce((s, o) => s + o.total, 0), n: orders.filter(o => o.channel === k).length })).filter(x => x.n > 0)
  const unknown = orders.filter(o => !o.channel)
  const utmLink = (() => { try { const u = new URL(utm.url); const q: [string, string][] = [['utm_source', utm.source], ['utm_medium', utm.medium], ['utm_campaign', utm.campaign], ['utm_content', utm.content]]; q.forEach(([k, v]) => v.trim() && u.searchParams.set(k, v.trim().toLowerCase().replace(/\s+/g, '_'))); return u.toString() } catch { return '' } })()

  async function saveSetup(v: Record<string, string>) {
    const row = { public_id: v.public_id || null, installed_on: v.installed_on || null, status: v.status, notes: v.notes || null, last_checked_at: new Date().toISOString() }
    if (v.public_id && /secret|token|key|كلمة/i.test(v.notes || '')) return 'لا تحفظ مفاتيح أو كلمات مرور هنا. المعرف العام للبكسل فقط'
    const r1 = await supabase.from('tracking_setups').update(row).eq('id', modal?.row?.id as string)
    if (r1.error) return arabicError(r1.error.message)
    await load(); return null
  }
  async function saveIssue(v: Record<string, string>) {
    const r1 = await supabase.from('tracking_issues').insert({ brand_id: brandId, kind: v.kind, found_on: v.found_on, severity: v.severity, issue: v.issue })
    if (r1.error) return arabicError(r1.error.message)
    await load(); return null
  }
  async function resolve(v: Record<string, string>) {
    if (!v.resolution?.trim()) return 'اكتب كيف انحل الخطأ'
    const r1 = await supabase.from('tracking_issues').update({ resolved_at: new Date().toISOString(), resolution: v.resolution }).eq('id', modal?.row?.id as string)
    if (r1.error) return arabicError(r1.error.message)
    await load(); return null
  }
  async function saveOrder(v: Record<string, string>) {
    const r1 = await supabase.from('sales_orders').update({ channel: v.channel || null, utm_source: v.utm_source || null, utm_medium: v.utm_medium || null, utm_campaign: v.utm_campaign || null }).eq('id', modal?.row?.id as string)
    if (r1.error) return arabicError(r1.error.message)
    await load(); return null
  }
  async function importEvents(rows: Record<string, string | number | null>[]) {
    const k = (v: string | number | null) => { const t = String(v ?? '').toLowerCase(); return t.includes('meta') || t.includes('facebook') || t.includes('ميتا') ? 'meta_pixel' : t.includes('tik') || t.includes('تيك') ? 'tiktok_pixel' : t.includes('snap') || t.includes('سناب') ? 'snap_pixel' : t.includes('ga4') || t.includes('google') || t.includes('قوقل') ? 'ga4' : null }
    const e = (v: string | number | null) => { const t = String(v ?? '').toLowerCase().replace(/[\s_]/g, ''); return { viewcontent: 'ViewContent', viewitem: 'ViewContent', addtocart: 'AddToCart', addcart: 'AddToCart', initiatecheckout: 'InitiateCheckout', begincheckout: 'InitiateCheckout', startcheckout: 'InitiateCheckout', purchase: 'Purchase' }[t] || null }
    const bad: number[] = []
    const out = rows.map((x, i) => { const kind = k(x.kind), name = e(x.event_name); if (!kind || !name) { bad.push(i + 2); return null } return { brand_id: brandId, kind, event_date: x.event_date, event_name: name, event_count: Math.max(0, Math.round(Number(x.event_count || 0))), event_value: x.event_value, source: 'import' } }).filter(<T,>(o: T | null): o is T => o != null)
    if (!out.length) return 'ما عرفت المنصة أو اسم الحدث في أي سطر'
    const r1 = await supabase.from('tracking_events').upsert(out, { onConflict: 'brand_id,kind,event_date,event_name' })
    if (r1.error) return arabicError(r1.error.message)
    await load(); return bad.length ? { skipped: bad, why: 'ما عرفت المنصة أو اسم الحدث' } : null
  }

  const pxSetups = setups.filter(s => !['gtm', 'utm'].includes(s.kind))
  const pxDays = r.days

  return (
    <>
      <header className="page-head">
        <div><h1>التتبع والتحويلات</h1><p>البكسل المركب ما يعني إنه يشتغل صح. الحالة هنا تعتمد على الأحداث المستلمة فعلا ومطابقتها مع الطلبات الحقيقية</p></div>
        {canEdit && <div className="row-actions">
          <button className="btn-secondary btn-sm" onClick={() => setModal({ kind: 'import' })}>استيراد أحداث</button>
          <button className="btn btn-sm" onClick={() => setModal({ kind: 'issue', row: { kind: 'meta_pixel', severity: 'warning', found_on: r.to } })}>+ تسجيل خطأ تتبع</button>
        </div>}
      </header>
      {error && <div className="msg err">تعذر التحميل: {error}</div>}
      <div className="toolbar-row"><RangePicker value={rk} onChange={setRk} /><span className="count">طلبات أونلاين في الفترة: {online}</span></div>
      {loading ? <div className="loading">جاري التحميل...</div> : (<>
        <section className="acc-grid">
          {setups.map(s => {
            const [l, c, why] = effective(s), m = s.kind !== 'gtm' && s.kind !== 'utm' ? match(s.kind) : null, mn = matchNote(m)
            return <article key={s.id} className="card acc-card">
              <div className="acc-top"><div><strong>{KINDS[s.kind][0]}</strong><small style={{ direction: 'rtl' }}>{KINDS[s.kind][1]}</small></div><span className={'conn ' + c}>{l}</span></div>
              {why && <small className="muted">{why}</small>}
              <div className="acc-nums">
                <div><span>المعرف</span><b className="ltr">{s.public_id || '-'}</b></div>
                <div><span>مكان التركيب</span><b style={{ direction: 'rtl' }}>{s.installed_on || '-'}</b></div>
                <div><span>آخر فحص</span><b>{s.last_checked_at?.slice(0, 10) || '-'}</b></div>
                {s.kind !== 'gtm' && s.kind !== 'utm' && <>
                  <div><span>شراء مسجل</span><b>{compact(evSum(s.kind, 'Purchase'))}</b></div>
                  <div style={{ gridColumn: 'span 2' }}><span>المطابقة مع الطلبات</span><b>{m == null ? '-' : `⁦${(m * 100).toFixed(0)}%⁩`} <span className={'conn ' + mn[1]}>{mn[0]}</span></b></div>
                </>}
              </div>
              <details><summary className="link-action">طريقة التحقق</summary><ul className="check-list">{VERIFY[s.kind].map(t => <li key={t}>{t}</li>)}</ul></details>
              {canEdit && <div className="row-actions"><button className="btn-secondary btn-xs" onClick={() => setModal({ kind: 'setup', row: s as unknown as Record<string, unknown> })}>تحديث الحالة</button></div>}
            </article>
          })}
        </section>

        <div className="grid2">
          <ChartCard title="قمع التحويل" sub="من مشاهدة المنتج إلى الشراء، حسب أحداث البكسل المستوردة"
            actions={<select className="mini-select" value={px} onChange={e => setPx(e.target.value)} aria-label="المصدر">{pxSetups.map(s => <option key={s.kind} value={s.kind}>{KINDS[s.kind][0]}</option>)}</select>}
            table={{ head: ['الحدث', 'الفترة الحالية', 'الفترة السابقة'], rows: EVENTS.map(n => [EV_AR[n], evSum(px, n), evSum(px, n, r.pFrom, r.pTo)]) }}>
            {EVENTS.every(n => !evSum(px, n)) ? <div className="empty">ما فيه أحداث مسجلة لهذا المصدر. صدّر الأحداث اليومية من مدير الأحداث في المنصة واستوردها</div>
              : <Funnel steps={EVENTS.map(n => ({ label: EV_AR[n], value: evSum(px, n) }))} />}
          </ChartCard>
          <ChartCard title="أحداث الشراء لكل بكسل" sub="مقارنة بالفترة السابقة" table={{ head: ['اليوم', ...pxSetups.map(s => KINDS[s.kind][0])], rows: pxDays.map(d => [d, ...pxSetups.map(s => evSum(s.kind, 'Purchase', d, d))]) }}>
            <BarChart cats={pxSetups.map(s => KINDS[s.kind][0])} series={[
              { key: 'cur', name: 'الفترة الحالية', color: SERIES[0], values: pxSetups.map(s => evSum(s.kind, 'Purchase')) },
              { key: 'prev', name: 'الفترة السابقة', color: '#BDB2A4', values: pxSetups.map(s => evSum(s.kind, 'Purchase', r.pFrom, r.pTo)) }]} />
          </ChartCard>
        </div>

        <section className="kpis">
          <Metric label="طلبات معروفة المصدر" value={orders.length - unknown.length} sub={`من ${orders.length} طلب في الفترة`} />
          <Metric label="طلبات بدون مصدر" value={unknown.length} sub={unknown.length ? 'حدد مصدرها من الجدول تحت' : 'كل الطلبات مصدرها معروف'} />
          <Metric label="طلبات فيها UTM" value={orders.filter(o => o.utm_source).length} />
        </section>
        <div className="grid2">
          <ChartCard title="المبيعات حسب مصدر الطلب" sub="شامل الضريبة" table={{ head: ['المصدر', 'الطلبات', 'المبيعات'], rows: chSales.map(c => [c.label, c.n, sar2(c.value)]) }}>
            <RankBars rows={chSales.map(c => ({ label: c.label, value: c.value, note: `${c.n} طلب` })).sort((a, b) => b.value - a.value)} fmt={v => compact(v)} />
          </ChartCard>
          <ChartCard title="مولد روابط UTM" sub="استخدمه لكل إعلان ومؤثر ورسالة واتساب حتى تعرف مصدر كل طلب">
            <div className="form-grid">
              <label className="field full"><span>رابط الصفحة</span><input className="ltr" value={utm.url} onChange={e => setUtm({ ...utm, url: e.target.value })} /></label>
              <div className="full chips">{UTM_PRESETS.map(([s, m, l]) => <button key={l} type="button" className="chip" onClick={() => setUtm({ ...utm, source: s, medium: m })}>{l}</button>)}</div>
              <label className="field"><span>المصدر utm_source</span><input className="ltr" value={utm.source} onChange={e => setUtm({ ...utm, source: e.target.value })} /></label>
              <label className="field"><span>الوسيلة utm_medium</span><input className="ltr" value={utm.medium} onChange={e => setUtm({ ...utm, medium: e.target.value })} /></label>
              <label className="field"><span>الحملة utm_campaign</span><input className="ltr" value={utm.campaign} placeholder="ramadan_2027" onChange={e => setUtm({ ...utm, campaign: e.target.value })} /></label>
              <label className="field"><span>المحتوى أو اسم المؤثر utm_content</span><input className="ltr" value={utm.content} onChange={e => setUtm({ ...utm, content: e.target.value })} /></label>
              <div className="full code-box">{utmLink || 'الرابط غير صحيح'}</div>
              <div className="full row-actions"><button className="btn btn-sm" disabled={!utmLink || !utm.campaign} onClick={() => navigator.clipboard.writeText(utmLink).then(() => setCopied('تم النسخ')).catch(() => setCopied('تعذر النسخ'))}>نسخ الرابط</button>{!utm.campaign && <small className="muted">اكتب اسم الحملة</small>}{copied && <small>{copied}</small>}</div>
            </div>
          </ChartCard>
        </div>

        <section className="card">
          <h3 style={{ margin: 0 }}>مصدر كل طلب في الفترة</h3>
          {orders.length === 0 ? <div className="empty">ما فيه طلبات في الفترة</div> : <div className="scroll"><table className="stack">
            <thead><tr><th>رقم</th><th>التاريخ</th><th>العميل</th><th>الإجمالي</th><th>المصدر</th><th>UTM</th><th></th></tr></thead>
            <tbody>{orders.map(o => <tr key={o.id}>
              <td data-l="رقم"><strong>{o.order_no || '-'}</strong></td><td data-l="التاريخ" className="nowrap">{o.order_date}</td><td data-l="العميل">{o.accounts?.legal_name || '-'}</td>
              <td data-l="الإجمالي" className="nowrap">{sar2(o.total)}</td>
              <td data-l="المصدر">{o.channel ? CHANNELS.find(c => c[0] === o.channel)?.[1] : <span className="conn warn">غير معروف</span>}</td>
              <td data-l="UTM" className="ltr">{[o.utm_source, o.utm_medium, o.utm_campaign].filter(Boolean).join(' / ') || '-'}</td>
              <td>{canEdit && <button className="btn-secondary btn-xs" onClick={() => setModal({ kind: 'order', row: o as unknown as Record<string, unknown> })}>تحديد المصدر</button>}</td>
            </tr>)}</tbody>
          </table></div>}
        </section>

        <section className="card">
          <h3 style={{ margin: 0 }}>أخطاء التتبع</h3>
          {issues.length === 0 ? <div className="empty">ما فيه أخطاء مسجلة. سجل أي خطأ تلاحظه في مدير الأحداث أو عند المطابقة</div> : <div className="scroll"><table className="stack">
            <thead><tr><th>التاريخ</th><th>المصدر</th><th>الخطورة</th><th>الخطأ</th><th>الحالة</th><th></th></tr></thead>
            <tbody>{issues.map(i => <tr key={i.id}>
              <td data-l="التاريخ" className="nowrap">{i.found_on}</td><td data-l="المصدر">{KINDS[i.kind]?.[0] || i.kind}</td>
              <td data-l="الخطورة"><span className={'conn ' + SEV[i.severity][1]}>{SEV[i.severity][0]}</span></td><td data-l="الخطأ">{i.issue}</td>
              <td data-l="الحالة">{i.resolved_at ? <span className="conn ok">انحل: {i.resolution}</span> : <span className="conn warn">مفتوح</span>}</td>
              <td>{canEdit && !i.resolved_at && <button className="btn-secondary btn-xs" onClick={() => setModal({ kind: 'resolve', row: i as unknown as Record<string, unknown> })}>تم الحل</button>}</td>
            </tr>)}</tbody>
          </table></div>}
          <p className="muted" style={{ margin: 0 }}>الربط المباشر مع واجهات المنصات يحتاج تطبيق مطور معتمد ومفاتيح تنحفظ في الخادم فقط. إلى ذلك الوقت صدّر أحداث كل يوم من مدير الأحداث واستوردها هنا.</p>
        </section>
      </>)}

      {modal?.kind === 'setup' && <FormModal title={`تحديث ${KINDS[modal.row?.kind as string]?.[0]}`} initial={modal.row} onClose={() => setModal(null)} onSubmit={saveSetup} fields={[
        { name: 'public_id', label: 'المعرف العام', ltr: true, hint: 'رقم البكسل أو G-XXXX أو GTM-XXXX. لا تكتب أي مفتاح سري' },
        { name: 'installed_on', label: 'مكان التركيب', hint: 'مثال: سلة عن طريق الربط الرسمي' },
        { name: 'status', label: 'الحالة حسب آخر فحص', type: 'select', required: true, options: Object.entries(ST).map(([k, v]) => [k, v[0]] as [string, string]), hint: 'حالة "يستقبل" ما تظهر إلا إذا فيه أحداث مسجلة خلال 7 أيام' },
        { name: 'notes', label: 'ملاحظات الفحص', type: 'textarea' },
      ] as Field[]} />}
      {modal?.kind === 'issue' && <FormModal title="تسجيل خطأ تتبع" initial={modal.row} onClose={() => setModal(null)} onSubmit={saveIssue} fields={[
        { name: 'kind', label: 'المصدر', type: 'select', required: true, options: Object.entries(KINDS).map(([k, v]) => [k, v[0]] as [string, string]) },
        { name: 'found_on', label: 'تاريخ الملاحظة', type: 'date', required: true },
        { name: 'severity', label: 'الخطورة', type: 'select', required: true, options: Object.entries(SEV).map(([k, v]) => [k, v[0]] as [string, string]) },
        { name: 'issue', label: 'وصف الخطأ', type: 'textarea', hint: 'مثال: حدث الشراء يوصل مرتين لنفس الطلب' },
      ] as Field[]} />}
      {modal?.kind === 'resolve' && <FormModal title="إغلاق خطأ التتبع" initial={{}} onClose={() => setModal(null)} onSubmit={resolve} fields={[{ name: 'resolution', label: 'كيف انحل', type: 'textarea' }]} submitLabel="إغلاق الخطأ" />}
      {modal?.kind === 'order' && <FormModal title={`مصدر الطلب ${modal.row?.order_no || ''}`} initial={modal.row} onClose={() => setModal(null)} onSubmit={saveOrder} fields={[
        { name: 'channel', label: 'المصدر', type: 'select', options: CHANNELS },
        { name: 'utm_source', label: 'utm_source', ltr: true }, { name: 'utm_medium', label: 'utm_medium', ltr: true }, { name: 'utm_campaign', label: 'utm_campaign', ltr: true },
      ] as Field[]} />}
      {modal?.kind === 'import' && <Importer title="استيراد أحداث التتبع اليومية" templateName="rezach-events-template.csv" example={['Meta', '2026-12-11', 'Purchase', 3, 375]} onImport={importEvents} onClose={() => setModal(null)}
        hint="صدّر من مدير الأحداث في كل منصة عدد كل حدث لكل يوم. كل سطر: المنصة، التاريخ، اسم الحدث، العدد، والقيمة إن وجدت. إعادة الاستيراد لنفس اليوم تحدث الأرقام."
        fields={[
          { key: 'kind', label: 'المنصة', type: 'text', required: true, synonyms: ['platform', 'source', 'pixel'] },
          { key: 'event_date', label: 'التاريخ', type: 'date', required: true, synonyms: ['date', 'day'] },
          { key: 'event_name', label: 'الحدث', type: 'text', required: true, synonyms: ['event', 'event name', 'اسم الحدث'] },
          { key: 'event_count', label: 'العدد', type: 'number', required: true, synonyms: ['count', 'events', 'total'] },
          { key: 'event_value', label: 'القيمة', type: 'number', synonyms: ['value', 'purchase value', 'revenue'] },
        ] as ImportField[]} />}
    </>
  )
}
