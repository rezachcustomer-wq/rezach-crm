import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { num } from './format'
import { pct2 } from './Orders'
import { Modal, arabicError } from './ui'
import { BarChart, ChartCard, Metric, RankBars, SERIES } from './Charts'

// الزيارات الميدانية: تخطيط الزيارة، تسجيل نتيجتها، والمتابعة. تنحسب منها نسبة الإغلاق في حملة 90 يوم
const GOALS: [string, string][] = [['open_account', 'فتح حساب جديد'], ['activate', 'تنشيط عميل'], ['grow_basket', 'زيادة الطلب'], ['collect', 'تحصيل'], ['pricing_issue', 'مشكلة سعر']]
const RESULTS: [string, string, string][] = [['ordered', 'طلب', 'st-active'], ['follow_up', 'متابعة', 'st-planned'], ['refused', 'رفض', 'st-paused'], ['absent', 'غير موجود', 'st-ended']]
const WEEK_TARGET = 23
const lab = (l: [string, string, ...string[]][], k: string | null) => l.find(x => x[0] === k)?.[1] || '-'

type Visit = {
  id: string; account_id: string | null; due_at: string | null; status: string; next_follow_up: string | null; notes: string | null
  accounts: { legal_name: string; region_label: string | null } | null
  visit_details: { goal: string | null; result: string | null; problem: string | null; action_taken: string | null } | null
}
type Acc = { id: string; legal_name: string; relation: string }

const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10)
const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const dOf = (v: Visit) => (v.due_at || '').slice(0, 10)
const one = <T,>(x: T | T[] | null): T | null => Array.isArray(x) ? x[0] || null : x

export default function Visits() {
  const [rows, setRows] = useState<Visit[]>([])
  const [accs, setAccs] = useState<Acc[]>([])
  const [brandId, setBrandId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [tab, setTab] = useState<'plan' | 'done' | 'follow'>('plan')
  const [edit, setEdit] = useState<Visit | 'new' | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [b, v, a] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.from('activities').select('id, account_id, due_at, status, next_follow_up, notes, accounts(legal_name, region_label), visit_details(goal, result, problem, action_taken)').eq('kind', 'visit').is('deleted_at', null).order('due_at', { ascending: false }),
      supabase.from('accounts').select('id, legal_name, relation').order('legal_name'),
    ])
    if (v.error) setError(v.error.message)
    setBrandId(b.data?.[0]?.id || '')
    setRows(((v.data || []) as unknown as Visit[]).map(x => ({ ...x, visit_details: one(x.visit_details as unknown as Visit['visit_details'] | Visit['visit_details'][]) })))
    setAccs((a.data || []) as Acc[])
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const t = today(), wk = addDays(t, -6)
  const done = rows.filter(v => v.status === 'done')
  const planned = rows.filter(v => v.status === 'planned')
  const weekDone = done.filter(v => dOf(v) >= wk && dOf(v) <= t).length
  const ordered = done.filter(v => v.visit_details?.result === 'ordered').length
  const late = planned.filter(v => dOf(v) && dOf(v) < t).length
  const follow = rows.filter(v => v.next_follow_up && v.next_follow_up <= addDays(t, 7) && !rows.some(o => o.account_id === v.account_id && o.status === 'planned' && dOf(o) >= (v.next_follow_up || '')))
  const weeks = useMemo(() => Array.from({ length: 8 }, (_, i) => {
    const z = addDays(t, -7 * (7 - i)), a = addDays(z, -6)
    return { n: a.slice(5), v: done.filter(x => dOf(x) >= a && dOf(x) <= z).length }
  }), [done, t])
  const byGoal = GOALS.map(([k, l]) => ({ label: l, value: done.filter(v => v.visit_details?.goal === k).length, note: `${done.filter(v => v.visit_details?.goal === k && v.visit_details?.result === 'ordered').length} طلب` }))

  const list = tab === 'plan' ? [...planned].sort((a, b) => dOf(a).localeCompare(dOf(b))) : tab === 'done' ? done : follow

  async function quickResult(v: Visit, result: string) {
    const a = await supabase.from('activities').update({ status: 'done' }).eq('id', v.id)
    const d = await supabase.from('visit_details').upsert({ activity_id: v.id, brand_id: brandId, goal: v.visit_details?.goal || null, result }, { onConflict: 'activity_id' })
    const e = a.error || d.error
    if (e) { setError(arabicError(e.message)); return }
    setNote('تم تسجيل النتيجة'); setTimeout(() => setNote(''), 2500)
    await load()
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>الزيارات</h1>
          <p>خطط زياراتك للمتاجر والشركات، وسجل نتيجة كل زيارة وموعد المتابعة. الهدف {WEEK_TARGET} زيارة في الأسبوع ونسبة إغلاق 32%</p>
        </div>
        <button className="btn btn-sm" onClick={() => setEdit('new')}>+ زيارة جديدة</button>
      </header>
      {error && <div className="msg err">{error}</div>}
      {note && <div className="msg ok">{note}</div>}
      {loading ? <div className="loading">جاري التحميل...</div> : (<>
        <section className="kpis">
          <div className="kpi primary"><div className="label">زيارات آخر 7 أيام</div><div className="value">{num(weekDone)} / {WEEK_TARGET}</div><div className="bar"><div style={{ width: `${Math.min(100, weekDone / WEEK_TARGET * 100)}%` }} /></div><div className="sub">4.6 زيارة في اليوم</div></div>
          <Metric label="نسبة الإغلاق" value={done.length ? ordered / done.length : null} fmt={v => pct2(v)} sub={`${num(ordered)} طلب من ${num(done.length)} زيارة`} />
          <Metric label="زيارات مخططة" value={planned.length} sub={late ? `منها ${late} متأخرة` : 'ولا وحدة متأخرة'} />
          <Metric label="متابعات هذا الأسبوع" value={follow.length} sub="موعد المتابعة خلال 7 أيام" />
        </section>

        {done.length > 0 && <div className="grid2">
          <ChartCard title="الزيارات المنجزة كل أسبوع" sub={`الهدف ${WEEK_TARGET} في الأسبوع`} table={{ head: ['الأسبوع من', 'الزيارات'], rows: weeks.map(w => [w.n, w.v]) }}>
            <BarChart cats={weeks.map(w => w.n)} series={[{ key: 'v', name: 'زيارات', color: SERIES[0], values: weeks.map(w => w.v) }]} />
          </ChartCard>
          <ChartCard title="الزيارات حسب الهدف" sub="مع عدد الطلبات من كل هدف">
            <RankBars rows={byGoal} color={SERIES[2]} />
          </ChartCard>
        </div>}

        <section className="card">
          <div className="seg" role="group" aria-label="نوع القائمة">
            {([['plan', `المخططة (${planned.length})`], ['done', `المنجزة (${done.length})`], ['follow', `المتابعات (${follow.length})`]] as const).map(([k, l]) =>
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
          </div>
          {list.length === 0 ? <div className="empty">{tab === 'plan' ? 'ما فيه زيارات مخططة. اضغط «زيارة جديدة» وخطط أسبوعك.' : tab === 'done' ? 'ما فيه زيارات منجزة للحين' : 'ما فيه متابعات قريبة'}</div> : (
            <div className="scroll"><table className="stack">
              <thead><tr><th>التاريخ</th><th>العميل</th><th>الهدف</th><th>النتيجة</th><th>المتابعة</th><th>ملاحظات</th><th></th></tr></thead>
              <tbody>{list.map(v => {
                const r = RESULTS.find(x => x[0] === v.visit_details?.result)
                return (
                  <tr key={v.id}>
                    <td data-l="التاريخ" className="nowrap">{dOf(v) || '-'}{v.status === 'planned' && dOf(v) < t && <span className="pill at_risk" style={{ marginInlineStart: 6 }}>متأخرة</span>}</td>
                    <td data-l="العميل"><strong>{v.accounts?.legal_name || '-'}</strong><small className="muted" style={{ display: 'block' }}>{v.accounts?.region_label || ''}</small></td>
                    <td data-l="الهدف">{lab(GOALS, v.visit_details?.goal || null)}</td>
                    <td data-l="النتيجة">{r ? <span className={'pill ' + r[2]}>{r[1]}</span> : '-'}</td>
                    <td data-l="المتابعة" className="nowrap">{v.next_follow_up || '-'}</td>
                    <td data-l="ملاحظات">{[v.notes, v.visit_details?.problem].filter(Boolean).join(' · ') || '-'}</td>
                    <td><div className="row-actions">
                      {v.status === 'planned' && RESULTS.slice(0, 3).map(([k, l]) => <button key={k} className="btn-secondary btn-xs" onClick={() => quickResult(v, k)}>{l}</button>)}
                      <button className="btn-secondary btn-xs" onClick={() => setEdit(v)}>تعديل</button>
                    </div></td>
                  </tr>
                )
              })}</tbody>
            </table></div>
          )}
          <p className="muted" style={{ margin: 0 }}>أزرار «طلب» و«متابعة» و«رفض» تسجل الزيارة منجزة بنتيجتها بضغطة وحدة.</p>
        </section>
      </>)}
      {edit && <VisitForm v={edit === 'new' ? null : edit} accs={accs} brandId={brandId} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); setNote('تم الحفظ'); setTimeout(() => setNote(''), 2500); await load() }} />}
    </>
  )
}

function VisitForm({ v, accs, brandId, onClose, onSaved }: { v: Visit | null; accs: Acc[]; brandId: string; onClose: () => void; onSaved: () => void }) {
  const [q, setQ] = useState(v?.accounts?.legal_name || '')
  const [acc, setAcc] = useState(v?.account_id || '')
  const [date, setDate] = useState(v ? dOf(v) : today())
  const [status, setStatus] = useState(v?.status || 'planned')
  const [goal, setGoal] = useState(v?.visit_details?.goal || 'open_account')
  const [result, setResult] = useState(v?.visit_details?.result || '')
  const [follow, setFollow] = useState(v?.next_follow_up || '')
  const [notes, setNotes] = useState(v?.notes || '')
  const [problem, setProblem] = useState(v?.visit_details?.problem || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const matches = q && !acc ? accs.filter(a => a.legal_name.includes(q.trim())).slice(0, 8) : []

  async function save() {
    if (!acc) { setErr('اختر العميل من القائمة'); return }
    if (status === 'done' && !result) { setErr('اختر نتيجة الزيارة'); return }
    setBusy(true); setErr('')
    const row = { brand_id: brandId, kind: 'visit', account_id: acc, due_at: date + 'T09:00:00+03:00', status, next_follow_up: follow || null, notes: notes.trim() || null }
    const a = v ? await supabase.from('activities').update(row).eq('id', v.id).select('id').single() : await supabase.from('activities').insert(row).select('id').single()
    if (a.error) { setBusy(false); setErr(arabicError(a.error.message)); return }
    const d = await supabase.from('visit_details').upsert({ activity_id: a.data.id, brand_id: brandId, goal, result: status === 'done' ? result : null, problem: problem.trim() || null }, { onConflict: 'activity_id' })
    setBusy(false)
    if (d.error) { setErr(arabicError(d.error.message)); return }
    onSaved()
  }

  return (
    <Modal title={v ? 'تعديل زيارة' : 'زيارة جديدة'} onClose={onClose}>
      <div className="form-grid">
        <label className="field full"><span>العميل<em className="req"> *</em></span>
          <input value={q} onChange={e => { setQ(e.target.value); setAcc('') }} placeholder="اكتب اسم العميل" />
          {matches.length > 0 && <div className="pick-list">{matches.map(a => <button type="button" key={a.id} onClick={() => { setAcc(a.id); setQ(a.legal_name) }}>{a.legal_name}<small>{a.relation === 'prospect' ? 'عميل محتمل' : 'عميل'}</small></button>)}</div>}
          {q && !acc && matches.length === 0 && <small className="hint">ما لقيت عميل بهذا الاسم. أضفه أول من صفحة العملاء كعميل محتمل.</small>}
        </label>
        <label className="field"><span>التاريخ</span><input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
        <label className="field"><span>هدف الزيارة</span><select value={goal} onChange={e => setGoal(e.target.value)}>{GOALS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field"><span>الحالة</span><select value={status} onChange={e => setStatus(e.target.value)}><option value="planned">مخططة</option><option value="done">تمت</option><option value="cancelled">ألغيت</option></select></label>
        {status === 'done' && <label className="field"><span>النتيجة<em className="req"> *</em></span><select value={result} onChange={e => setResult(e.target.value)}><option value="">اختر</option>{RESULTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
        <label className="field"><span>موعد المتابعة</span><input type="date" value={follow} onChange={e => setFollow(e.target.value)} /></label>
        <label className="field full"><span>ملاحظات</span><textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="مثال: يبي عينة، المسؤول يرجع الأحد" /></label>
        <label className="field full"><span>اعتراض أو مشكلة</span><input value={problem} onChange={e => setProblem(e.target.value)} placeholder="مثال: السعر عالي، عنده مورد ثاني" /></label>
        {err && <div className="msg err full">{err}</div>}
        <div className="form-actions full">
          <button type="button" className="btn-secondary" onClick={onClose}>إلغاء</button>
          <button className="btn" disabled={busy} onClick={save}>{busy ? 'جاري الحفظ...' : 'حفظ'}</button>
        </div>
      </div>
    </Modal>
  )
}
