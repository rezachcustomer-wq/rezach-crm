import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { FormModal, arabicError, type Field } from './ui'
import { sar2 } from './Products'
import Importer, { type ImportField } from './Importer'
import { BarChart, ChartCard, LineChart, Metric, PLATFORM_COLOR, PLATFORM_NAME, RangePicker, RankBars, compact, rangeOf } from './Charts'

// إدارة حسابات السوشيال: الأرقام اليومية لكل حساب، المقارنة بين الحسابات والفترات
type Account = { id: string; platform: string; handle: string; brand_label: string; profile_url: string | null; connection: string; last_synced_at: string | null; notes: string | null }
type Stat = { account_id: string; stat_date: string; followers: number | null; views: number; reach: number; engagements: number; shares: number; saves: number; clicks: number; store_visits: number; orders: number | null; revenue: number | null; source: string }
type Agg = { followers: number | null; growth: number | null; views: number; reach: number; engagements: number; shares: number; saves: number; clicks: number; store_visits: number; orders: number | null; revenue: number | null; er: number | null; days: number }

const PLATFORMS: [string, string][] = Object.entries(PLATFORM_NAME)
export const CONN: Record<string, [string, string]> = {
  manual: ['إدخال يدوي', 'off'], import: ['استيراد ملف', 'warn'], api_tested: ['ربط مباشر مختبر', 'ok'], api_error: ['خطأ في الربط', 'bad'],
}
const METRICS: [keyof Agg, string][] = [['views', 'المشاهدات'], ['reach', 'الوصول'], ['engagements', 'التفاعل'], ['shares', 'المشاركات'], ['saves', 'الحفظ'], ['clicks', 'النقرات'], ['store_visits', 'زيارات المتجر'], ['growth', 'نمو المتابعين']]
const NUMS = ['followers', 'views', 'reach', 'engagements', 'shares', 'saves', 'clicks', 'store_visits', 'orders', 'revenue']
const pct1 = (r: number | null) => r == null ? '-' : `⁦${(r * 100).toFixed(2)}%⁩`

function aggregate(stats: Stat[], from: string, to: string, before: Stat[]): Agg {
  const cur = stats.filter(s => s.stat_date >= from && s.stat_date <= to).sort((a, b) => a.stat_date.localeCompare(b.stat_date))
  const sum = (k: keyof Stat) => cur.reduce((s, x) => s + Number(x[k] || 0), 0)
  const fEnd = [...cur].reverse().find(s => s.followers != null)?.followers ?? null
  const fStart = [...before].sort((a, b) => a.stat_date.localeCompare(b.stat_date)).reverse().find(s => s.followers != null)?.followers
    ?? cur.find(s => s.followers != null)?.followers ?? null
  const tracked = cur.some(s => s.orders != null || s.revenue != null)
  const reach = sum('reach'), views = sum('views'), eng = sum('engagements')
  return {
    followers: fEnd, growth: fEnd != null && fStart != null ? fEnd - fStart : null,
    views, reach, engagements: eng, shares: sum('shares'), saves: sum('saves'), clicks: sum('clicks'), store_visits: sum('store_visits'),
    orders: tracked ? sum('orders') : null, revenue: tracked ? sum('revenue') : null,
    er: reach > 0 ? eng / reach : views > 0 ? eng / views : null, days: cur.length,
  }
}

export default function Social() {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [stats, setStats] = useState<Stat[]>([])
  const [brandId, setBrandId] = useState('')
  const [role, setRole] = useState('')
  const [rk, setRk] = useState('30')
  const [metric, setMetric] = useState<keyof Agg>('views')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState<null | { kind: 'account' | 'stat' | 'import'; row?: Record<string, unknown> }>(null)
  const r = useMemo(() => rangeOf(rk), [rk])

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [b, me, a, s] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.auth.getUser().then(u => supabase.from('profiles').select('role').eq('id', u.data.user?.id || '').single()),
      supabase.from('social_accounts').select('*').is('deleted_at', null).order('created_at'),
      supabase.from('social_stats').select('account_id, stat_date, followers, views, reach, engagements, shares, saves, clicks, store_visits, orders, revenue, source').lte('stat_date', r.to).order('stat_date'),
    ])
    const err = [a, s].find(x => x.error)?.error
    if (err) setError(err.message)
    setBrandId(b.data?.[0]?.id || '')
    setRole((me.data as { role?: string } | null)?.role || '')
    setAccounts((a.data || []) as Account[])
    setStats(((s.data || []) as Stat[]).map(x => ({ ...x, views: Number(x.views), reach: Number(x.reach), engagements: Number(x.engagements), revenue: x.revenue == null ? null : Number(x.revenue) })))
    setLoading(false)
  }, [r.to])
  useEffect(() => { load() }, [load])

  const canEdit = ['admin', 'manager', 'marketing', 'content'].includes(role)
  const by = useMemo(() => {
    const m: Record<string, { cur: Agg; prev: Agg; series: Stat[] }> = {}
    for (const a of accounts) {
      const st = stats.filter(s => s.account_id === a.id)
      m[a.id] = {
        cur: aggregate(st, r.from, r.to, st.filter(s => s.stat_date < r.from)),
        prev: aggregate(st, r.pFrom, r.pTo, st.filter(s => s.stat_date < r.pFrom)),
        series: st.filter(s => s.stat_date >= r.from),
      }
    }
    return m
  }, [accounts, stats, r])
  const name = (a: Account) => `${PLATFORM_NAME[a.platform] || a.platform}${accounts.filter(x => x.platform === a.platform).length > 1 ? ' @' + a.handle : ''}`
  const total = (k: keyof Agg, p: 'cur' | 'prev') => {
    const vals = accounts.map(a => by[a.id]?.[p][k] as number | null).filter(v => v != null) as number[]
    return vals.length ? vals.reduce((s, v) => s + v, 0) : null
  }
  const totEr = (p: 'cur' | 'prev') => { const e = total('engagements', p) || 0, rr = total('reach', p) || 0, v = total('views', p) || 0; return rr > 0 ? e / rr : v > 0 ? e / v : null }
  const daily = (k: keyof Stat) => r.days.map(d => stats.filter(s => s.stat_date === d).reduce((s, x) => s + Number(x[k] || 0), 0))
  const tracked = accounts.some(a => by[a.id]?.cur.revenue != null)

  // سلسلة المتابعين: آخر رقم معروف لكل يوم
  const followerSeries = accounts.map(a => {
    let last: number | null = null
    const st = stats.filter(s => s.account_id === a.id && s.followers != null)
    const before = st.filter(s => s.stat_date < r.from).pop()
    if (before) last = before.followers
    const vals = r.days.map(d => { const hit = st.find(s => s.stat_date === d); if (hit) last = hit.followers; return last })
    return { key: a.id, name: name(a), color: PLATFORM_COLOR[a.platform], values: vals }
  }).filter(s => s.values.some(v => v != null))

  async function saveAccount(v: Record<string, string>) {
    const row = { platform: v.platform, handle: v.handle.replace(/^@/, '').trim(), brand_label: v.brand_label || 'ريزاتش', profile_url: v.profile_url || null, notes: v.notes || null }
    const id = modal?.row?.id as string | undefined
    const q = id ? supabase.from('social_accounts').update(row).eq('id', id) : supabase.from('social_accounts').insert({ ...row, brand_id: brandId })
    const res = await q
    if (res.error) return arabicError(res.error.message)
    await load(); return null
  }
  async function saveStat(v: Record<string, string>) {
    const o: Record<string, unknown> = { brand_id: brandId, account_id: v.account_id, stat_date: v.stat_date, source: 'manual' }
    for (const k of NUMS) o[k] = v[k] === '' ? (['followers', 'orders', 'revenue'].includes(k) ? null : 0) : Number(v[k])
    if (NUMS.some(k => o[k] != null && Number(o[k]) < 0)) return 'الأرقام ما تكون بالسالب'
    const res = await supabase.from('social_stats').upsert(o, { onConflict: 'account_id,stat_date' })
    if (res.error) return arabicError(res.error.message)
    await load(); return null
  }
  async function importRows(rows: Record<string, string | number | null>[]) {
    const n = (s: string) => s.toLowerCase().replace(/^@/, '').replace(/\s/g, '')
    const find = (v: string | number | null) => {
      const t = n(String(v ?? ''))
      const byHandle = accounts.find(a => n(a.handle) === t)
      if (byHandle) return byHandle
      const pf = Object.entries(PLATFORM_NAME).find(([k, l]) => n(k) === t || n(l) === t)?.[0]
      const list = accounts.filter(a => a.platform === pf)
      return list.length === 1 ? list[0] : null
    }
    const bad: number[] = []
    const out = rows.map((x, i) => {
      const a = find(x.account); if (!a) { bad.push(i + 2); return null }
      const o: Record<string, unknown> = { brand_id: brandId, account_id: a.id, stat_date: x.stat_date, source: 'import' }
      for (const k of NUMS) o[k] = x[k] == null ? (['followers', 'orders', 'revenue'].includes(k) ? null : 0) : Math.max(0, Number(x[k]))
      return o
    }).filter((o): o is Record<string, unknown> => o != null)
    if (!out.length) return 'ما عرفت ولا حساب. اكتب اسم الحساب بدون @ أو اسم المنصة، وتأكد إن الحساب مضاف في الشاشة'
    const res = await supabase.from('social_stats').upsert(out, { onConflict: 'account_id,stat_date' })
    if (res.error) return arabicError(res.error.message)
    await supabase.from('social_accounts').update({ connection: 'import', last_synced_at: new Date().toISOString() }).in('id', [...new Set(out.map(o => o!.account_id as string))]).eq('connection', 'manual')
    await load(); return bad.length ? { skipped: bad, why: 'ما عرفت الحساب' } : null
  }

  const accFields: Field[] = [
    { name: 'platform', label: 'المنصة', type: 'select', options: PLATFORMS, required: true },
    { name: 'handle', label: 'اسم الحساب بدون @', required: true, ltr: true },
    { name: 'brand_label', label: 'العلامة التجارية', hint: 'مثال: ريزاتش أو ساكورا' },
    { name: 'profile_url', label: 'رابط الحساب', type: 'url', full: true },
    { name: 'notes', label: 'ملاحظات', type: 'textarea' },
  ]
  const statFields: Field[] = [
    { name: 'account_id', label: 'الحساب', type: 'select', options: accounts.map(a => [a.id, `${PLATFORM_NAME[a.platform]} @${a.handle}`] as [string, string]), required: true },
    { name: 'stat_date', label: 'التاريخ', type: 'date', required: true },
    { name: 'followers', label: 'عدد المتابعين في نهاية اليوم', type: 'number', min: 0 },
    { name: 'views', label: 'المشاهدات', type: 'number', min: 0 }, { name: 'reach', label: 'الوصول', type: 'number', min: 0 },
    { name: 'engagements', label: 'التفاعل (إعجاب وتعليق)', type: 'number', min: 0 }, { name: 'shares', label: 'المشاركات', type: 'number', min: 0 },
    { name: 'saves', label: 'الحفظ', type: 'number', min: 0 }, { name: 'clicks', label: 'النقرات على الرابط', type: 'number', min: 0 },
    { name: 'store_visits', label: 'زيارات المتجر', type: 'number', min: 0 },
    { name: 'orders', label: 'الطلبات المتتبعة', type: 'number', min: 0, hint: 'اتركه فاضي إذا ما فيه تتبع' },
    { name: 'revenue', label: 'المبيعات المتتبعة بالريال', type: 'number', min: 0, hint: 'اتركه فاضي إذا ما فيه تتبع' },
  ]
  const impFields: ImportField[] = [
    { key: 'account', label: 'الحساب', type: 'text', required: true, synonyms: ['المنصة', 'platform', 'handle', 'account'] },
    { key: 'stat_date', label: 'التاريخ', type: 'date', required: true, synonyms: ['date', 'day', 'اليوم'] },
    { key: 'followers', label: 'المتابعون', type: 'number', synonyms: ['followers', 'المتابعين', 'عدد المتابعين'] },
    { key: 'views', label: 'المشاهدات', type: 'number', synonyms: ['views', 'video views', 'impressions', 'مرات الظهور'] },
    { key: 'reach', label: 'الوصول', type: 'number', synonyms: ['reach', 'accounts reached'] },
    { key: 'engagements', label: 'التفاعل', type: 'number', synonyms: ['engagements', 'engagement', 'interactions', 'likes'] },
    { key: 'shares', label: 'المشاركات', type: 'number', synonyms: ['shares'] },
    { key: 'saves', label: 'الحفظ', type: 'number', synonyms: ['saves', 'saved'] },
    { key: 'clicks', label: 'النقرات', type: 'number', synonyms: ['clicks', 'link clicks', 'website clicks'] },
    { key: 'store_visits', label: 'زيارات المتجر', type: 'number', synonyms: ['store visits', 'profile visits', 'visits'] },
    { key: 'orders', label: 'الطلبات', type: 'number', synonyms: ['orders', 'purchases'] },
    { key: 'revenue', label: 'المبيعات', type: 'number', synonyms: ['revenue', 'sales', 'purchase value'] },
  ]

  const cmpTable = { head: ['الحساب', 'المتابعون', 'النمو', 'المشاهدات', 'الوصول', 'التفاعل', 'معدل التفاعل', 'المشاركات', 'الحفظ', 'النقرات', 'زيارات المتجر', 'المبيعات'],
    rows: accounts.map(a => { const c = by[a.id]?.cur; return [name(a), c?.followers ?? '-', c?.growth ?? '-', c?.views ?? 0, c?.reach ?? 0, c?.engagements ?? 0, pct1(c?.er ?? null), c?.shares ?? 0, c?.saves ?? 0, c?.clicks ?? 0, c?.store_visits ?? 0, c?.revenue == null ? 'يحتاج تتبع' : sar2(c.revenue)] }) }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>حسابات السوشيال</h1>
          <p>أرقام كل حساب ومقارنتها بين الحسابات والفترات. مصدر الرقم ظاهر لكل حساب، ولا يعتبر أي حساب مربوط قبل اختبار الربط</p>
        </div>
        {canEdit && <div className="row-actions">
          <button className="btn-secondary btn-sm" onClick={() => setModal({ kind: 'import' })} disabled={!accounts.length}>استيراد Excel أو CSV</button>
          <button className="btn-secondary btn-sm" onClick={() => setModal({ kind: 'stat', row: { stat_date: r.to, account_id: accounts[0]?.id } })} disabled={!accounts.length}>+ أرقام يوم</button>
          <button className="btn btn-sm" onClick={() => setModal({ kind: 'account', row: { platform: 'instagram', brand_label: 'ريزاتش' } })}>+ حساب</button>
        </div>}
      </header>
      {error && <div className="msg err">تعذر التحميل: {error}</div>}
      <div className="toolbar-row"><RangePicker value={rk} onChange={setRk} /><span className="count">من {r.from} إلى {r.to}، مقارنة بـ {r.pFrom} إلى {r.pTo}</span></div>

      {loading ? <div className="loading">جاري التحميل...</div> : (<>
        <section className="kpis">
          <Metric label="إجمالي المتابعين" value={total('followers', 'cur')} prev={total('followers', 'prev')} />
          <Metric label="نمو المتابعين" value={total('growth', 'cur')} prev={total('growth', 'prev')} />
          <Metric label="المشاهدات" value={total('views', 'cur')} prev={total('views', 'prev')} spark={daily('views')} />
          <Metric label="الوصول" value={total('reach', 'cur')} prev={total('reach', 'prev')} spark={daily('reach')} />
          <Metric label="معدل التفاعل" value={totEr('cur')} prev={totEr('prev')} fmt={v => pct1(v)} sub="التفاعل ÷ الوصول" />
          <Metric label="النقرات" value={total('clicks', 'cur')} prev={total('clicks', 'prev')} spark={daily('clicks')} />
          <Metric label="زيارات المتجر" value={total('store_visits', 'cur')} prev={total('store_visits', 'prev')} />
          <Metric label="المبيعات الناتجة" value={tracked ? total('revenue', 'cur') : null} prev={tracked ? total('revenue', 'prev') : null} fmt={sar2} sub={tracked ? '' : 'تظهر بعد تفعيل التتبع'} />
        </section>

        <section className="acc-grid">
          {accounts.length === 0 && <div className="card empty">أضف حساباتك من زر "+ حساب"</div>}
          {accounts.map(a => {
            const c = by[a.id]?.cur, cn = CONN[a.connection] || [a.connection, 'off']
            return (
              <article key={a.id} className="card acc-card">
                <div className="acc-top">
                  <div><span className="pf"><i style={{ background: PLATFORM_COLOR[a.platform] }} />{PLATFORM_NAME[a.platform]}</span>
                    <small>{a.profile_url ? <a href={a.profile_url} target="_blank" rel="noreferrer">@{a.handle}</a> : '@' + a.handle}</small>
                    <small style={{ direction: 'rtl' }}>{a.brand_label}</small></div>
                  <span className={'conn ' + cn[1]} title={a.last_synced_at ? `آخر تحديث ${a.last_synced_at.slice(0, 10)}` : ''}>{cn[0]}</span>
                </div>
                <div className="acc-nums">
                  <div><span>المتابعون</span><b>{c?.followers == null ? '-' : compact(c.followers)}</b></div>
                  <div><span>النمو</span><b className={c?.growth ? (c.growth > 0 ? 'up' : 'down') : ''}>{c?.growth == null ? '-' : (c.growth > 0 ? '+' : '') + compact(c.growth)}</b></div>
                  <div><span>المشاهدات</span><b>{compact(c?.views || 0)}</b></div>
                  <div><span>الوصول</span><b>{compact(c?.reach || 0)}</b></div>
                  <div><span>التفاعل</span><b>{compact(c?.engagements || 0)}</b></div>
                  <div><span>معدل التفاعل</span><b>{pct1(c?.er ?? null)}</b></div>
                  <div><span>المشاركات</span><b>{compact(c?.shares || 0)}</b></div>
                  <div><span>الحفظ</span><b>{compact(c?.saves || 0)}</b></div>
                  <div><span>النقرات</span><b>{compact(c?.clicks || 0)}</b></div>
                  <div><span>زيارات المتجر</span><b>{compact(c?.store_visits || 0)}</b></div>
                  <div style={{ gridColumn: 'span 2' }}><span>المبيعات الناتجة</span><b>{c?.revenue == null ? <span className="muted" style={{ fontWeight: 400 }}>تحتاج تتبع</span> : `${sar2(c.revenue)} من ${compact(c.orders || 0)} طلب`}</b></div>
                </div>
                <small className="muted">{c?.days ? `${c.days} يوم مسجل في الفترة` : 'ما فيه أرقام مسجلة في هذي الفترة'}</small>
                {canEdit && <div className="row-actions">
                  <button className="btn-secondary btn-xs" onClick={() => setModal({ kind: 'stat', row: { account_id: a.id, stat_date: r.to } })}>أرقام يوم</button>
                  <button className="btn-secondary btn-xs" onClick={() => setModal({ kind: 'account', row: a as unknown as Record<string, unknown> })}>تعديل</button>
                </div>}
              </article>
            )
          })}
        </section>

        {accounts.length > 0 && <>
          <ChartCard title="مقارنة الحسابات مع الفترة السابقة" sub="اختر المؤشر، وكل حساب يظهر بعمودين: الفترة الحالية والسابقة"
            actions={<select className="mini-select" value={metric} onChange={e => setMetric(e.target.value as keyof Agg)} aria-label="المؤشر">{METRICS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
            table={{ head: ['الحساب', 'الفترة الحالية', 'الفترة السابقة'], rows: accounts.map(a => [name(a), Number(by[a.id]?.cur[metric] ?? 0), Number(by[a.id]?.prev[metric] ?? 0)]) }}>
            <BarChart cats={accounts.map(name)} series={[
              { key: 'cur', name: 'الفترة الحالية', color: '#C0661F', values: accounts.map(a => Number(by[a.id]?.cur[metric] ?? 0)) },
              { key: 'prev', name: 'الفترة السابقة', color: '#BDB2A4', values: accounts.map(a => Number(by[a.id]?.prev[metric] ?? 0)) },
            ]} />
          </ChartCard>
          <div className="grid2">
            <ChartCard title="نمو المتابعين" sub="آخر رقم مسجل لكل يوم" table={{ head: ['اليوم', ...followerSeries.map(s => s.name)], rows: r.days.map((d, i) => [d, ...followerSeries.map(s => s.values[i] ?? '-')]) }}>
              <LineChart x={r.days} series={followerSeries} />
            </ChartCard>
            <ChartCard title="معدل التفاعل لكل حساب" sub="التفاعل ÷ الوصول. الأعلى أفضل">
              <RankBars rows={accounts.map(a => ({ label: name(a), value: (by[a.id]?.cur.er || 0) * 100, color: PLATFORM_COLOR[a.platform] })).sort((x, y) => y.value - x.value)} fmt={v => `${v.toFixed(2)}%`} />
            </ChartCard>
          </div>
          <ChartCard title="المشاهدات اليومية لكل حساب" table={{ head: ['اليوم', ...accounts.map(name)], rows: r.days.map(d => [d, ...accounts.map(a => stats.find(s => s.account_id === a.id && s.stat_date === d)?.views ?? 0)]) }}>
            <LineChart x={r.days} series={accounts.map(a => ({ key: a.id, name: name(a), color: PLATFORM_COLOR[a.platform], values: r.days.map(d => { const s = stats.find(x => x.account_id === a.id && x.stat_date === d); return s ? s.views : null }) })).filter(s => s.values.some(v => v != null))} />
          </ChartCard>
          <ChartCard title="جدول المقارنة الكامل" sub="كل المؤشرات للفترة المختارة">
            <div className="scroll"><table className="stack">
              <thead><tr>{cmpTable.head.map(h => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>{cmpTable.rows.map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j} data-l={cmpTable.head[j]} className="nowrap">{typeof c === 'number' ? compact(c) : c}</td>)}</tr>)}</tbody>
            </table></div>
          </ChartCard>
        </>}
        <p className="muted" style={{ margin: 0 }}>الربط المباشر مع منصات السوشيال يحتاج تطبيق مطور معتمد من كل منصة. إلى ذلك الوقت سجل الأرقام يدويا أو صدرها من إحصائيات المنصة واستوردها هنا.</p>
      </>)}

      {modal?.kind === 'account' && <FormModal title={modal.row?.id ? 'تعديل الحساب' : 'حساب جديد'} fields={accFields} initial={modal.row} onSubmit={saveAccount} onClose={() => setModal(null)} />}
      {modal?.kind === 'stat' && <FormModal title="أرقام يوم" fields={statFields} initial={{ ...modal.row, ...(stats.find(s => s.account_id === modal.row?.account_id && s.stat_date === modal.row?.stat_date) || {}) }} onSubmit={saveStat} onClose={() => setModal(null)} submitLabel="حفظ الأرقام" />}
      {modal?.kind === 'import' && <Importer title="استيراد أرقام الحسابات" fields={impFields} templateName="rezach-social-template.csv" example={['rezach.chocolate', '2026-12-11', 6, 120, 90, 14, 2, 1, 3, 2, '', '']}
        hint="كل سطر = حساب واحد في يوم واحد. عمود الحساب يقبل اسم الحساب أو اسم المنصة. إذا اليوم مسجل من قبل تتحدث أرقامه." onImport={importRows} onClose={() => setModal(null)} />}
    </>
  )
}
