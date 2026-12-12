import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

// رسوم بيانية بنمط لوحات التحليل: خطوط رفيعة، شبكة هادئة، تلميح عند المرور، وعرض جدول لكل رسم
// الألوان الفئوية ثابتة لكل منصة ولا تتغير مع الفلترة (فحصت بأداة التحقق من التمييز لعمى الألوان)
export const SERIES = ['#1E3A66', '#E07B39', '#14967F', '#8E5CC9', '#C9A227', '#C2415D']
export const PLATFORM_COLOR: Record<string, string> = {
  tiktok: SERIES[0], instagram: SERIES[1], x: SERIES[2], snapchat: SERIES[3], facebook: SERIES[4], youtube: SERIES[5],
}
export const PLATFORM_NAME: Record<string, string> = {
  tiktok: 'تيك توك', instagram: 'إنستقرام', snapchat: 'سناب شات', facebook: 'فيسبوك', youtube: 'يوتيوب', x: 'إكس',
}

const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })
export const compact = (n: number) => {
  const a = Math.abs(n)
  if (a >= 1e6) return nf.format(n / 1e6) + 'M'
  if (a >= 1e4) return nf.format(n / 1e3) + 'K'
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: a < 10 ? 2 : 0 }).format(n)
}
const iso = (s: string) => `⁦${s}⁩`

function niceTicks(max: number, count = 4) {
  if (!(max > 0)) return [0, 1]
  const raw = max / count, p = Math.pow(10, Math.floor(Math.log10(raw)))
  const step = [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= raw) || raw
  const out: number[] = []
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(+v.toFixed(10))
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + step)
  return out
}

// عرض الرسم الفعلي حتى تبقى الخطوط والنصوص بحجمها الطبيعي في البطاقات الصغيرة
function useWidth(fallback = 720) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(fallback)
  useEffect(() => {
    const el = ref.current; if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))))
    ro.observe(el); return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

// ---------- غلاف البطاقة مع عرض كجدول ----------
export function ChartCard({ title, sub, children, table, actions }: {
  title: string; sub?: string; children: ReactNode; table?: { head: string[]; rows: (string | number)[][] }; actions?: ReactNode
}) {
  const [asTable, setAsTable] = useState(false)
  return (
    <section className="card chart-card">
      <div className="cc-head">
        <div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>
        <div className="cc-actions">{actions}{table && <button className="btn-secondary btn-xs" onClick={() => setAsTable(!asTable)} aria-pressed={asTable}>{asTable ? 'عرض الرسم' : 'عرض كجدول'}</button>}</div>
      </div>
      {asTable && table ? (
        <div className="scroll"><table className="mini-table cc-table">
          <thead><tr>{table.head.map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{typeof c === 'number' ? compact(c) : c}</td>)}</tr>)}</tbody>
        </table></div>
      ) : children}
    </section>
  )
}

export function Legend({ items }: { items: { name: string; color: string; line?: boolean }[] }) {
  if (items.length < 2) return null
  return <div className="lg">{items.map(i => <span key={i.name}><i className={i.line ? 'ln' : ''} style={{ background: i.color }} />{i.name}</span>)}</div>
}

// ---------- خط زمني متعدد السلاسل مع مؤشر عمودي ----------
export type Series = { key: string; name: string; color: string; values: (number | null)[] }
export function LineChart({ x, series, height = 240, fmt = compact, area = false }: {
  x: string[]; series: Series[]; height?: number; fmt?: (n: number) => string; area?: boolean
}) {
  const [box, W] = useWidth()
  const H = height, L = 44, R = series.length <= 4 ? 64 : 14, T = 12, B = 26
  const [hi, setHi] = useState<number | null>(null)
  const ref = useRef<SVGSVGElement>(null)
  const max = Math.max(0, ...series.flatMap(s => s.values.map(v => v ?? 0)))
  const ticks = niceTicks(max)
  const top = ticks[ticks.length - 1] || 1
  const px = (i: number) => L + (x.length <= 1 ? (W - L - R) / 2 : i * (W - L - R) / (x.length - 1))
  const py = (v: number) => T + (H - T - B) * (1 - v / top)
  const every = Math.max(1, Math.ceil(x.length / Math.max(3, Math.floor(W / 95))))
  if (!x.length || !series.length) return <div className="empty" ref={box}>ما فيه بيانات للفترة المختارة</div>
  const path = (vals: (number | null)[]) => {
    let d = '', pen = false
    vals.forEach((v, i) => { if (v == null) { pen = false; return } d += `${pen ? 'L' : 'M'}${px(i).toFixed(1)},${py(v).toFixed(1)}`; pen = true })
    return d
  }
  const move = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    const sx = (e.clientX - r.left) * W / r.width
    const i = Math.round((sx - L) / ((W - L - R) / Math.max(1, x.length - 1)))
    setHi(Math.max(0, Math.min(x.length - 1, i)))
  }
  const lastIdx = (s: Series) => { for (let i = s.values.length - 1; i >= 0; i--) if (s.values[i] != null) return i; return -1 }
  // أسماء نهاية الخطوط تظهر فقط إذا ما تتداخل، وإلا تكفي وسيلة الإيضاح
  const ends0 = series.length <= 4 ? series.map(s => ({ s, i: lastIdx(s) })).filter(e => e.i >= 0) : []
  const ends = ends0.every((e, k) => ends0.every((f, j) => j === k || Math.abs(py(e.s.values[e.i]!) - py(f.s.values[f.i]!)) > 14)) ? ends0 : []
  return (
    <div className="chart-wrap" ref={box}>
      <Legend items={series.map(s => ({ name: s.name, color: s.color, line: true }))} />
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="chart" style={{ direction: 'ltr' }} role="img"
        onPointerMove={move} onPointerLeave={() => setHi(null)}>
        {ticks.map(t => <g key={t}><line x1={L} x2={W - R} y1={py(t)} y2={py(t)} className="grid" /><text x={L - 8} y={py(t) + 4} className="ax" textAnchor="end">{fmt(t)}</text></g>)}
        {x.map((d, i) => i % every === 0 || i === x.length - 1 ? <text key={d + i} x={px(i)} y={H - 6} className="ax" textAnchor="middle">{d.slice(5)}</text> : null)}
        {area && series.length === 1 && <path d={`${path(series[0].values)}L${px(lastIdx(series[0]))},${py(0)}L${px(series[0].values.findIndex(v => v != null))},${py(0)}Z`} fill={series[0].color} opacity={0.12} />}
        {series.map(s => <path key={s.key} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
        {series.map(s => s.values.length === 1 || s.values.filter(v => v != null).length === 1 ? s.values.map((v, i) => v == null ? null : <circle key={s.key + i} cx={px(i)} cy={py(v)} r={4} fill={s.color} stroke="#fff" strokeWidth={2} />) : null)}
        {ends.map(({ s, i }) => <text key={s.key} x={px(i) + 8} y={py(s.values[i]!) + 4} className="end-lbl">{s.name}</text>)}
        {hi != null && <g>
          <line x1={px(hi)} x2={px(hi)} y1={T} y2={H - B} className="xh" />
          {series.map(s => s.values[hi] != null ? <circle key={s.key} cx={px(hi)} cy={py(s.values[hi]!)} r={4.5} fill={s.color} stroke="#fff" strokeWidth={2} /> : null)}
        </g>}
      </svg>
      {hi != null && <div className="tip" style={{ left: `${(px(hi) / W) * 100}%` }}>
        <b>{iso(x[hi])}</b>
        {series.map(s => <span key={s.key}><i style={{ background: s.color }} />{s.name}<em>{s.values[hi] == null ? '-' : fmt(s.values[hi]!)}</em></span>)}
      </div>}
    </div>
  )
}

// ---------- أعمدة مجمعة رأسية ----------
export function BarChart({ cats, series, height = 240, fmt = compact }: {
  cats: string[]; series: Series[]; height?: number; fmt?: (n: number) => string
}) {
  const [box, W] = useWidth()
  const H = height, L = 44, R = 12, T = 18, B = 30
  const [hi, setHi] = useState<{ c: number; s: number } | null>(null)
  const max = Math.max(0, ...series.flatMap(s => s.values.map(v => v ?? 0)))
  const ticks = niceTicks(max), top = ticks[ticks.length - 1] || 1
  const band = (W - L - R) / Math.max(1, cats.length), inner = band * 0.72
  const bw = Math.max(4, (inner - 2 * (series.length - 1)) / Math.max(1, series.length))
  const py = (v: number) => T + (H - T - B) * (1 - v / top)
  if (!cats.length) return <div className="empty" ref={box}>ما فيه بيانات</div>
  return (
    <div className="chart-wrap" ref={box}>
      <Legend items={series.map(s => ({ name: s.name, color: s.color }))} />
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" onPointerLeave={() => setHi(null)}>
        {ticks.map(t => <g key={t}><line x1={L} x2={W - R} y1={py(t)} y2={py(t)} className="grid" /><text x={L - 8} y={py(t) + 4} className="ax" textAnchor="end">{fmt(t)}</text></g>)}
        {cats.map((c, ci) => {
          // من اليمين لليسار لتناسب القراءة العربية
          const x0 = W - R - band * (ci + 1) + (band - inner) / 2
          return <g key={c}>
            {series.map((s, si) => {
              const v = s.values[ci] ?? 0, x = x0 + si * (bw + 2), y = py(v), h = Math.max(0, H - B - y)
              const r = Math.min(4, bw / 2, h)
              const on = hi && hi.c === ci && hi.s === si
              return <g key={s.key} onPointerEnter={() => setHi({ c: ci, s: si })} tabIndex={0} onFocus={() => setHi({ c: ci, s: si })} onBlur={() => setHi(null)}>
                <rect x={x - 1} y={T} width={bw + 2} height={H - B - T} fill="transparent" />
                <path d={`M${x},${H - B}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${H - B}Z`} fill={s.color} opacity={hi && !on ? 0.55 : 1} />
                {series.length === 1 && cats.length <= 10 && v > 0 && <text x={x + bw / 2} y={y - 5} className="val" textAnchor="middle">{fmt(v)}</text>}
              </g>
            })}
            <text x={x0 + inner / 2} y={H - 9} className="ax" textAnchor="middle">{band < 60 && c.length > 6 ? c.slice(0, 5) + '…' : c.length > 14 ? c.slice(0, 13) + '…' : c}</text>
          </g>
        })}
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} className="base" />
      </svg>
      {hi && <div className="tip" style={{ left: `${((W - R - band * (hi.c + 0.5)) / W) * 100}%` }}>
        <b>{cats[hi.c]}</b>
        {series.map(s => <span key={s.key}><i style={{ background: s.color }} />{s.name}<em>{fmt(s.values[hi.c] ?? 0)}</em></span>)}
      </div>}
    </div>
  )
}

// ---------- ترتيب أفقي مع القيمة بجانب كل شريط ----------
export function RankBars({ rows, fmt = compact, color = SERIES[0] }: {
  rows: { label: string; value: number; color?: string; note?: string }[]; fmt?: (n: number) => string; color?: string
}) {
  const max = Math.max(0, ...rows.map(r => r.value)) || 1
  if (!rows.length) return <div className="empty">ما فيه بيانات</div>
  return (
    <div className="rank">
      {rows.map(r => (
        <div key={r.label} className="rank-row" title={`${r.label}: ${fmt(r.value)}`}>
          <span className="rank-lbl">{r.label}{r.note && <small>{r.note}</small>}</span>
          <span className="rank-track"><i style={{ width: `${Math.max(1.5, r.value / max * 100)}%`, background: r.color || color }} /></span>
          <b>{fmt(r.value)}</b>
        </div>
      ))}
    </div>
  )
}

// ---------- قمع التحويل ----------
export function Funnel({ steps, color = SERIES[0] }: { steps: { label: string; value: number }[]; color?: string }) {
  const max = steps[0]?.value || 1
  return (
    <div className="funnel">
      {steps.map((s, i) => {
        const conv = i > 0 && steps[i - 1].value > 0 ? s.value / steps[i - 1].value : null
        return (
          <div key={s.label} className="fn-row">
            <span className="fn-lbl">{s.label}</span>
            <span className="fn-track"><i style={{ width: `${Math.max(1.5, s.value / max * 100)}%`, background: color, opacity: 1 - i * 0.15 }} /></span>
            <b>{compact(s.value)}</b>
            <small>{conv == null ? '' : `${iso((conv * 100).toFixed(1) + '%')} من السابق`}</small>
          </div>
        )
      })}
    </div>
  )
}

// ---------- خط صغير داخل البطاقات ----------
export function Spark({ values, color = SERIES[0] }: { values: number[]; color?: string }) {
  const W = 120, H = 32
  const d = useMemo(() => {
    if (values.length < 2) return ''
    const mx = Math.max(...values), mn = Math.min(...values), rg = mx - mn || 1
    return values.map((v, i) => `${i ? 'L' : 'M'}${(i * W / (values.length - 1)).toFixed(1)},${(H - 3 - (v - mn) / rg * (H - 6)).toFixed(1)}`).join('')
  }, [values])
  return <svg viewBox={`0 0 ${W} ${H}`} className="spark" aria-hidden="true">{d && <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" />}</svg>
}

// ---------- بطاقة مؤشر مع المقارنة بالفترة السابقة ----------
export function Metric({ label, value, prev, fmt = compact, sub, invert = false, spark, color }: {
  label: string; value: number | null; prev?: number | null; fmt?: (n: number) => string; sub?: string; invert?: boolean; spark?: number[]; color?: string
}) {
  const ch = value != null && prev != null && prev > 0 ? (value - prev) / prev : null
  const good = ch == null ? null : invert ? ch < 0 : ch > 0
  return (
    <div className="kpi metric">
      <div className="label">{label}</div>
      <div className="value">{value == null ? '-' : fmt(value)}</div>
      <div className="sub">
        {ch != null && <span className={'delta ' + (ch === 0 ? '' : good ? 'up' : 'down')}>{ch > 0 ? '▲' : ch < 0 ? '▼' : '■'} {iso(Math.abs(ch * 100).toFixed(1) + '%')}</span>}
        {ch != null ? ' عن الفترة السابقة' : sub || ''}
      </div>
      {spark && spark.length > 1 && <Spark values={spark} color={color} />}
    </div>
  )
}

// ---------- فترات التحليل ----------
export type Range = { from: string; to: string; pFrom: string; pTo: string; days: string[] }
export const RANGES: [string, string][] = [['7', 'آخر 7 أيام'], ['30', 'آخر 30 يوم'], ['90', 'آخر 90 يوم'], ['month', 'هذا الشهر'], ['prev_month', 'الشهر الماضي']]
export function rangeOf(k: string, now = new Date(Date.now() + 3 * 3600e3)): Range {
  const d = (x: Date) => x.toISOString().slice(0, 10)
  const add = (x: Date, n: number) => { const y = new Date(x); y.setUTCDate(y.getUTCDate() + n); return y }
  const today = new Date(d(now) + 'T00:00:00Z')
  let from: Date, to: Date
  if (k === 'month') { from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)); to = today }
  else if (k === 'prev_month') { from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)); to = add(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)), -1) }
  else { const n = Number(k) || 30; to = today; from = add(today, -(n - 1)) }
  const len = Math.round((to.getTime() - from.getTime()) / 864e5) + 1
  const days: string[] = []
  for (let i = 0; i < len; i++) days.push(d(add(from, i)))
  return { from: d(from), to: d(to), pFrom: d(add(from, -len)), pTo: d(add(from, -1)), days }
}
export function RangePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="seg" role="group" aria-label="الفترة">
      {RANGES.map(([k, l]) => <button key={k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  )
}
