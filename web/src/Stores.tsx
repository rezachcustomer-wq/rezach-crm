import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { FormModal, Modal, arabicError, type Field } from './ui'
import { sar2 } from './Products'
import Importer, { type ImportField } from './Importer'
import { BarChart, ChartCard, LineChart, Metric, RangePicker, RankBars, SERIES, compact, rangeOf } from './Charts'

// المتاجر وقنوات البيع: الأرقام من الاستيراد أو الإدخال، والربط المباشر لا يظهر إلا بعد اختباره
type Ch = { id: string; kind: string; name: string; mode: string; status: string; store_url: string | null; last_import_at: string | null; last_tested_at: string | null; notes: string | null }
type St = { channel_id: string; stat_date: string; orders: number; gross_sales: number; visits: number | null; units: number | null; cancellations: number; returns: number; return_value: number }
type Tr = { channel_id: string; stat_date: string; traffic_source: string; visits: number; orders: number; sales: number }
type Pr = { channel_id: string; stat_date: string; product_name: string; units: number; sales: number }

const STATUS: Record<string, [string, string]> = { not_connected: ['غير مربوط', 'off'], import_ready: ['يعتمد على الاستيراد', 'warn'], api_tested: ['ربط مباشر مختبر', 'ok'], api_error: ['خطأ في الربط', 'bad'] }
const MODE: Record<string, string> = { api: 'API رسمي', import: 'استيراد Excel أو CSV', manual: 'إدخال يدوي' }
const HOW: Record<string, string> = {
  salla: 'سلة توفر واجهة رسمية للمطورين عن طريق Salla Partners. الربط يحتاج إنشاء تطبيق واعتماده. إلى ذلك الوقت صدّر تقرير الطلبات من لوحة سلة واستورده.',
  zid: 'زد توفر واجهة رسمية عن طريق Zid Partners. الربط يحتاج تطبيق معتمد. إلى ذلك الوقت صدّر التقارير من لوحة زد واستوردها.',
  custom: 'حسب منصة المتجر. إذا المتجر على ووكومرس أو شوبيفاي فيه واجهات رسمية، وإلا استورد التقارير.',
  hungerstation: 'ما فيه ربط مختبر. صدّر تقرير المبيعات من بوابة التاجر واستورده.',
  jahez: 'ما فيه ربط مختبر. صدّر تقرير المبيعات من بوابة التاجر واستورده.',
  keeta: 'ما فيه ربط مختبر. صدّر تقرير المبيعات من بوابة التاجر واستورده.',
  ninja: 'ما فيه ربط مختبر. صدّر تقرير المبيعات من بوابة التاجر واستورده.',
  whatsapp: 'طلبات واتساب تتسجل يدويا أو من شاشة الطلبات مع مصدر "واتساب". واجهة واتساب للأعمال للرسائل وليست تقرير مبيعات.',
}
const TYPES: [string, string][] = [['daily', 'الطلبات والمبيعات اليومية'], ['traffic', 'مصادر الزيارات'], ['products', 'مبيعات المنتجات']]

export default function Stores() {
  const [chs, setChs] = useState<Ch[]>([])
  const [st, setSt] = useState<St[]>([])
  const [tr, setTr] = useState<Tr[]>([])
  const [pr, setPr] = useState<Pr[]>([])
  const [brandId, setBrandId] = useState('')
  const [role, setRole] = useState('')
  const [rk, setRk] = useState('30')
  const [sel, setSel] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState<null | { kind: 'edit' | 'pick' | 'import' | 'day'; row?: Record<string, unknown> }>(null)
  const [pick, setPick] = useState({ channel: '', type: 'daily' })
  const r = useMemo(() => rangeOf(rk), [rk])

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [b, me, c, s, t, p] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.auth.getUser().then(u => supabase.from('profiles').select('role').eq('id', u.data.user?.id || '').single()),
      supabase.from('store_channels').select('*'),
      supabase.from('store_stats').select('channel_id, stat_date, orders, gross_sales, visits, units, cancellations, returns, return_value').gte('stat_date', r.pFrom).lte('stat_date', r.to),
      supabase.from('store_traffic').select('channel_id, stat_date, traffic_source, visits, orders, sales').gte('stat_date', r.from).lte('stat_date', r.to),
      supabase.from('store_product_stats').select('channel_id, stat_date, product_name, units, sales').gte('stat_date', r.from).lte('stat_date', r.to),
    ])
    const err = [c, s, t, p].find(x => x.error)?.error
    if (err) setError(err.message)
    setBrandId(b.data?.[0]?.id || '')
    setRole((me.data as { role?: string } | null)?.role || '')
    const order = ['salla', 'zid', 'custom', 'hungerstation', 'jahez', 'keeta', 'ninja', 'whatsapp']
    setChs(((c.data || []) as Ch[]).filter(x => x.kind !== 'zid').sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)))
    const n = <T,>(rows: T[], keys: (keyof T)[]) => rows.map(x => { const o = { ...x }; keys.forEach(k => { if (o[k] != null) (o[k] as unknown) = Number(o[k]) }); return o })
    setSt(n((s.data || []) as St[], ['orders', 'gross_sales', 'visits', 'units', 'cancellations', 'returns', 'return_value']))
    setTr(n((t.data || []) as Tr[], ['visits', 'orders', 'sales']))
    setPr(n((p.data || []) as Pr[], ['units', 'sales']))
    setLoading(false)
  }, [r])
  useEffect(() => { load() }, [load])
  const canEdit = ['admin', 'manager', 'marketing'].includes(role)

  const inSel = (id: string) => sel === 'all' || sel === id
  const agg = (from: string, to: string, id?: string) => {
    const rows = st.filter(x => x.stat_date >= from && x.stat_date <= to && (id ? x.channel_id === id : inSel(x.channel_id)))
    const s = (k: keyof St) => rows.reduce((a, x) => a + Number(x[k] || 0), 0)
    const withVisits = rows.filter(x => x.visits != null)
    const orders = s('orders'), sales = s('gross_sales')
    return { orders, sales, aov: orders ? sales / orders : null, visits: withVisits.length ? withVisits.reduce((a, x) => a + Number(x.visits), 0) : null,
      conv: withVisits.length && withVisits.reduce((a, x) => a + Number(x.visits), 0) > 0 ? withVisits.reduce((a, x) => a + x.orders, 0) / withVisits.reduce((a, x) => a + Number(x.visits), 0) : null,
      cancel: s('cancellations'), returns: s('returns'), retVal: s('return_value'), cancelRate: orders + s('cancellations') ? s('cancellations') / (orders + s('cancellations')) : null, retRate: orders ? s('returns') / orders : null, days: rows.length }
  }
  const cur = agg(r.from, r.to), prev = agg(r.pFrom, r.pTo)
  const daily = r.days.map(d => st.filter(x => x.stat_date === d && inSel(x.channel_id)).reduce((a, x) => a + x.gross_sales, 0))
  const hasDaily = st.some(x => x.stat_date >= r.from && inSel(x.channel_id))
  const sources = Object.entries(tr.filter(x => inSel(x.channel_id)).reduce((m, x) => { const e = m[x.traffic_source] || (m[x.traffic_source] = { visits: 0, orders: 0, sales: 0 }); e.visits += x.visits; e.orders += x.orders; e.sales += x.sales; return m }, {} as Record<string, { visits: number; orders: number; sales: number }>))
  const products = Object.entries(pr.filter(x => inSel(x.channel_id)).reduce((m, x) => { const e = m[x.product_name] || (m[x.product_name] = { units: 0, sales: 0 }); e.units += x.units; e.sales += x.sales; return m }, {} as Record<string, { units: number; sales: number }>))
  const active = chs.filter(c => st.some(x => x.channel_id === c.id && x.stat_date >= r.from))
  const pct = (v: number | null) => v == null ? '-' : `⁦${(v * 100).toFixed(1)}%⁩`

  async function saveEdit(v: Record<string, string>) {
    const row: Record<string, unknown> = { store_url: v.store_url || null, notes: v.notes || null, mode: v.mode }
    if (v.mode === 'api' && modal?.row?.status !== 'api_tested') row.mode = 'api'
    const r1 = await supabase.from('store_channels').update(row).eq('id', modal?.row?.id as string)
    if (r1.error) return arabicError(r1.error.message)
    await load(); return null
  }
  async function saveDay(v: Record<string, string>) {
    const n = (k: string) => v[k] === '' ? 0 : Number(v[k])
    const row = { brand_id: brandId, channel_id: v.channel_id, stat_date: v.stat_date, orders: n('orders'), gross_sales: n('gross_sales'), visits: v.visits === '' ? null : n('visits'), units: v.units === '' ? null : n('units'), cancellations: n('cancellations'), returns: n('returns'), return_value: n('return_value'), source: 'manual' }
    if (Object.values(row).some(x => typeof x === 'number' && x < 0)) return 'الأرقام ما تكون بالسالب'
    const r1 = await supabase.from('store_stats').upsert(row, { onConflict: 'channel_id,stat_date' })
    if (r1.error) return arabicError(r1.error.message)
    await markImported(v.channel_id); await load(); return null
  }
  async function markImported(id: string) {
    const c = chs.find(x => x.id === id)
    await supabase.from('store_channels').update({ last_import_at: new Date().toISOString(), ...(c?.status === 'not_connected' ? { status: 'import_ready' } : {}) }).eq('id', id)
  }
  async function importRows(rows: Record<string, string | number | null>[]) {
    const ch = pick.channel, base = { brand_id: brandId, channel_id: ch }
    const z = (x: string | number | null) => x == null ? 0 : Math.max(0, Number(x))
    let res
    if (pick.type === 'daily') res = await supabase.from('store_stats').upsert(rows.map(x => ({ ...base, stat_date: x.stat_date, orders: Math.round(z(x.orders)), gross_sales: z(x.gross_sales), visits: x.visits == null ? null : Math.round(z(x.visits)), units: x.units == null ? null : Math.round(z(x.units)), cancellations: Math.round(z(x.cancellations)), returns: Math.round(z(x.returns)), return_value: z(x.return_value), source: 'import' })), { onConflict: 'channel_id,stat_date' })
    else if (pick.type === 'traffic') res = await supabase.from('store_traffic').upsert(rows.map(x => ({ ...base, stat_date: x.stat_date, traffic_source: String(x.traffic_source), visits: Math.round(z(x.visits)), orders: Math.round(z(x.orders)), sales: z(x.sales) })), { onConflict: 'channel_id,stat_date,traffic_source' })
    else res = await supabase.from('store_product_stats').upsert(rows.map(x => ({ ...base, stat_date: x.stat_date, product_name: String(x.product_name), units: Math.round(z(x.units)), sales: z(x.sales) })), { onConflict: 'channel_id,stat_date,product_name' })
    if (res.error) return arabicError(res.error.message)
    await markImported(ch); await load(); return null
  }
  const impFields: Record<string, ImportField[]> = {
    daily: [
      { key: 'stat_date', label: 'التاريخ', type: 'date', required: true, synonyms: ['date', 'day', 'تاريخ الطلب'] },
      { key: 'orders', label: 'الطلبات', type: 'number', required: true, synonyms: ['orders', 'عدد الطلبات'] },
      { key: 'gross_sales', label: 'المبيعات', type: 'number', required: true, synonyms: ['sales', 'total', 'revenue', 'إجمالي المبيعات', 'الإجمالي'] },
      { key: 'visits', label: 'الزيارات', type: 'number', synonyms: ['visits', 'sessions', 'الجلسات'] },
      { key: 'units', label: 'القطع المباعة', type: 'number', synonyms: ['units', 'quantity', 'الكمية'] },
      { key: 'cancellations', label: 'الإلغاءات', type: 'number', synonyms: ['cancelled', 'cancellations', 'الطلبات الملغاة'] },
      { key: 'returns', label: 'المرتجعات', type: 'number', synonyms: ['returns', 'refunds'] },
      { key: 'return_value', label: 'قيمة المرتجعات', type: 'number', synonyms: ['refund amount', 'returns value'] },
    ],
    traffic: [
      { key: 'stat_date', label: 'التاريخ', type: 'date', required: true, synonyms: ['date'] },
      { key: 'traffic_source', label: 'المصدر', type: 'text', required: true, synonyms: ['source', 'channel', 'referrer', 'مصدر الزيارة'] },
      { key: 'visits', label: 'الزيارات', type: 'number', required: true, synonyms: ['visits', 'sessions'] },
      { key: 'orders', label: 'الطلبات', type: 'number', synonyms: ['orders'] },
      { key: 'sales', label: 'المبيعات', type: 'number', synonyms: ['sales', 'revenue'] },
    ],
    products: [
      { key: 'stat_date', label: 'التاريخ', type: 'date', required: true, synonyms: ['date'] },
      { key: 'product_name', label: 'المنتج', type: 'text', required: true, synonyms: ['product', 'name', 'اسم المنتج'] },
      { key: 'units', label: 'الكمية', type: 'number', required: true, synonyms: ['units', 'quantity', 'qty'] },
      { key: 'sales', label: 'المبيعات', type: 'number', synonyms: ['sales', 'revenue', 'total'] },
    ],
  }
  const examples: Record<string, (string | number)[]> = { daily: ['2026-12-11', 12, 1500, 640, 18, 1, 0, 0], traffic: ['2026-12-11', 'tiktok', 220, 4, 500], products: ['2026-12-11', 'ريزاتش كبير', 8, 1000] }

  return (
    <>
      <header className="page-head">
        <div><h1>المتاجر وقنوات البيع</h1><p>الأرقام من الاستيراد أو الإدخال اليدوي. أي قناة ما تظهر "مربوطة" إلا بعد اختبار الربط المباشر فعليا</p></div>
        {canEdit && <div className="row-actions">
          <button className="btn-secondary btn-sm" onClick={() => setModal({ kind: 'day', row: { channel_id: chs[0]?.id, stat_date: r.to } })}>+ أرقام يوم</button>
          <button className="btn btn-sm" onClick={() => { setPick({ channel: chs[0]?.id || '', type: 'daily' }); setModal({ kind: 'pick' }) }}>استيراد Excel أو CSV</button>
        </div>}
      </header>
      {error && <div className="msg err">تعذر التحميل: {error}</div>}

      {loading ? <div className="loading">جاري التحميل...</div> : (<>
        <section className="acc-grid">
          {chs.map(c => { const a = agg(r.from, r.to, c.id); const s = STATUS[c.status]; return (
            <article key={c.id} className={'card acc-card' + (sel === c.id ? ' sel' : '')}>
              <div className="acc-top"><div><strong>{c.name}</strong><small style={{ direction: 'rtl' }}>{MODE[c.mode]}</small></div><span className={'conn ' + s[1]}>{s[0]}</span></div>
              <div className="acc-nums">
                <div><span>الطلبات</span><b>{compact(a.orders)}</b></div><div><span>المبيعات</span><b>{compact(a.sales)}</b></div><div><span>متوسط الطلب</span><b>{a.aov == null ? '-' : compact(a.aov)}</b></div>
              </div>
              <small className="muted">{c.last_import_at ? `آخر تحديث ${c.last_import_at.slice(0, 10)}` : HOW[c.kind]}</small>
              <div className="row-actions">
                <button className="btn-secondary btn-xs" onClick={() => setSel(sel === c.id ? 'all' : c.id)}>{sel === c.id ? 'كل القنوات' : 'عرض هذي القناة'}</button>
                {canEdit && <button className="btn-secondary btn-xs" onClick={() => { setPick({ channel: c.id, type: 'daily' }); setModal({ kind: 'pick' }) }}>استيراد</button>}
                {canEdit && <button className="btn-secondary btn-xs" onClick={() => setModal({ kind: 'edit', row: c as unknown as Record<string, unknown> })}>الإعدادات</button>}
              </div>
            </article>) })}
        </section>

        <div className="toolbar-row"><RangePicker value={rk} onChange={setRk} /><span className="count">{sel === 'all' ? 'كل القنوات' : chs.find(c => c.id === sel)?.name}</span></div>
        <section className="kpis">
          <Metric label="الطلبات" value={cur.orders} prev={prev.orders} spark={r.days.map(d => st.filter(x => x.stat_date === d && inSel(x.channel_id)).reduce((a, x) => a + x.orders, 0))} />
          <Metric label="المبيعات" value={cur.sales} prev={prev.sales} fmt={sar2} spark={daily} />
          <Metric label="متوسط قيمة الطلب" value={cur.aov} prev={prev.aov} fmt={sar2} />
          <Metric label="معدل التحويل" value={cur.conv} prev={prev.conv} fmt={v => pct(v)} sub={cur.conv == null ? 'يحتاج أرقام الزيارات' : 'الطلبات ÷ الزيارات'} />
          <Metric label="نسبة الإلغاء" value={cur.cancelRate} prev={prev.cancelRate} fmt={v => pct(v)} invert sub={`${cur.cancel} طلب ملغي`} />
          <Metric label="نسبة المرتجعات" value={cur.retRate} prev={prev.retRate} fmt={v => pct(v)} invert sub={`قيمتها ${sar2(cur.retVal)}`} />
        </section>

        {!hasDaily ? <div className="card empty">ما فيه أرقام مبيعات للقنوات في هذي الفترة. ابدأ باستيراد تقرير الطلبات من سلة</div> : <>
          <ChartCard title="المبيعات اليومية" sub="شامل الضريبة" table={{ head: ['اليوم', 'المبيعات', 'الطلبات'], rows: r.days.map((d, i) => [d, sar2(daily[i]), st.filter(x => x.stat_date === d && inSel(x.channel_id)).reduce((a, x) => a + x.orders, 0)]) }}>
            <LineChart x={r.days} area series={[{ key: 's', name: 'المبيعات', color: SERIES[0], values: daily }]} />
          </ChartCard>
          <div className="grid2">
            <ChartCard title="المبيعات حسب القناة" table={{ head: ['القناة', 'الطلبات', 'المبيعات', 'متوسط الطلب', 'التحويل', 'الإلغاء', 'المرتجع'], rows: active.map(c => { const a = agg(r.from, r.to, c.id); return [c.name, a.orders, sar2(a.sales), a.aov == null ? '-' : sar2(a.aov), pct(a.conv), pct(a.cancelRate), pct(a.retRate)] }) }}>
              <RankBars rows={active.map(c => ({ label: c.name, value: agg(r.from, r.to, c.id).sales, note: `${agg(r.from, r.to, c.id).orders} طلب` })).sort((a, b) => b.value - a.value)} />
            </ChartCard>
            <ChartCard title="الفترة الحالية مقابل السابقة" table={{ head: ['القناة', 'الحالية', 'السابقة'], rows: active.map(c => [c.name, sar2(agg(r.from, r.to, c.id).sales), sar2(agg(r.pFrom, r.pTo, c.id).sales)]) }}>
              <BarChart cats={active.map(c => c.name)} series={[
                { key: 'c', name: 'الفترة الحالية', color: SERIES[0], values: active.map(c => agg(r.from, r.to, c.id).sales) },
                { key: 'p', name: 'الفترة السابقة', color: '#BDB2A4', values: active.map(c => agg(r.pFrom, r.pTo, c.id).sales) }]} />
            </ChartCard>
          </div>
        </>}
        <div className="grid2">
          <ChartCard title="مصادر الزيارات" sub="من تقرير مصادر الزيارات المستورد" table={{ head: ['المصدر', 'الزيارات', 'الطلبات', 'المبيعات', 'التحويل'], rows: sources.map(([k, v]) => [k, v.visits, v.orders, sar2(v.sales), pct(v.visits ? v.orders / v.visits : null)]) }}>
            {sources.length ? <RankBars rows={sources.map(([k, v]) => ({ label: k, value: v.visits, note: `${v.orders} طلب، تحويل ${v.visits ? (v.orders / v.visits * 100).toFixed(1) : 0}%` })).sort((a, b) => b.value - a.value)} />
              : <div className="empty">استورد تقرير مصادر الزيارات من المتجر</div>}
          </ChartCard>
          <ChartCard title="المنتجات الأكثر مبيعا" table={{ head: ['المنتج', 'الكمية', 'المبيعات'], rows: products.map(([k, v]) => [k, v.units, sar2(v.sales)]) }}>
            {products.length ? <RankBars rows={products.map(([k, v]) => ({ label: k, value: v.units, note: sar2(v.sales) })).sort((a, b) => b.value - a.value)} />
              : <div className="empty">استورد تقرير مبيعات المنتجات</div>}
          </ChartCard>
        </div>
      </>)}

      {modal?.kind === 'pick' && <Modal title="استيراد تقرير" onClose={() => setModal(null)}>
        <div className="form-grid">
          <label className="field"><span>القناة</span><select value={pick.channel} onChange={e => setPick({ ...pick, channel: e.target.value })}>{chs.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="field"><span>نوع التقرير</span><select value={pick.type} onChange={e => setPick({ ...pick, type: e.target.value })}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <small className="hint full">{HOW[chs.find(c => c.id === pick.channel)?.kind || 'salla']}</small>
          <div className="form-actions full"><button className="btn-secondary" onClick={() => setModal(null)}>إلغاء</button><button className="btn" disabled={!pick.channel} onClick={() => setModal({ kind: 'import' })}>متابعة</button></div>
        </div>
      </Modal>}
      {modal?.kind === 'import' && <Importer title={`استيراد ${TYPES.find(t => t[0] === pick.type)?.[1]}: ${chs.find(c => c.id === pick.channel)?.name}`} fields={impFields[pick.type]} example={examples[pick.type]} templateName={`rezach-${pick.type}-template.csv`}
        hint="كل سطر يوم واحد. إذا اليوم مستورد من قبل تتحدث أرقامه بدل ما تتكرر. المبالغ بالريال شامل الضريبة." onImport={importRows} onClose={() => setModal(null)} />}
      {modal?.kind === 'edit' && <FormModal title={`إعدادات ${modal.row?.name}`} initial={modal.row} onClose={() => setModal(null)} onSubmit={saveEdit} fields={[
        { name: 'mode', label: 'طريقة جلب البيانات', type: 'select', required: true, options: Object.entries(MODE), hint: 'اختيار API ما يعني إنه مربوط. الحالة تتغير لمربوط بعد اختبار الربط فقط' },
        { name: 'store_url', label: 'رابط المتجر أو البوابة', type: 'url', full: true },
        { name: 'notes', label: 'ملاحظات', type: 'textarea' },
      ] as Field[]} />}
      {modal?.kind === 'day' && <FormModal title="أرقام يوم لقناة" initial={modal.row} onClose={() => setModal(null)} onSubmit={saveDay} submitLabel="حفظ الأرقام" fields={[
        { name: 'channel_id', label: 'القناة', type: 'select', required: true, options: chs.map(c => [c.id, c.name] as [string, string]) },
        { name: 'stat_date', label: 'التاريخ', type: 'date', required: true },
        { name: 'orders', label: 'الطلبات', type: 'number', min: 0, required: true }, { name: 'gross_sales', label: 'المبيعات شامل الضريبة', type: 'number', min: 0, required: true },
        { name: 'visits', label: 'الزيارات', type: 'number', min: 0 }, { name: 'units', label: 'القطع المباعة', type: 'number', min: 0 },
        { name: 'cancellations', label: 'الإلغاءات', type: 'number', min: 0 }, { name: 'returns', label: 'المرتجعات', type: 'number', min: 0 },
        { name: 'return_value', label: 'قيمة المرتجعات', type: 'number', min: 0 },
      ] as Field[]} />}
    </>
  )
}
