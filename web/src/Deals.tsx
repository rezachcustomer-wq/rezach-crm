import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { num } from './format'
import { sar2 } from './Products'
import { pct2 } from './Orders'
import { FormModal, clean, arabicError, type Field } from './ui'
import { Metric, Funnel } from './Charts'

// الصفقات: كل عميل محتمل أو شركة نتابعها لين يصير عميل نشط. المراحل من إعدادات النظام
const SOURCES: [string, string][] = [['visit', 'زيارة ميدانية'], ['referral', 'توصية'], ['social', 'السوشيال'], ['inbound', 'تواصل معنا'], ['event', 'معرض أو مناسبة'], ['other', 'أخرى']]

type Stage = { id: string; name: string; sort_order: number; is_won: boolean; is_lost: boolean }
type Deal = { id: string; account_id: string; stage_id: string; expected_value: number | null; source: string | null; lost_reason: string | null; created_at: string; updated_at: string; accounts: { legal_name: string; region_label: string | null } | null }

export default function Deals() {
  const [stages, setStages] = useState<Stage[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const [accs, setAccs] = useState<[string, string][]>([])
  const [brandId, setBrandId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [edit, setEdit] = useState<Deal | 'new' | null>(null)
  const [lose, setLose] = useState<Deal | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [b, s, d, a] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.from('deal_stages').select('*').order('sort_order'),
      supabase.from('deals').select('id, account_id, stage_id, expected_value, source, lost_reason, created_at, updated_at, accounts(legal_name, region_label)').is('deleted_at', null).order('updated_at', { ascending: false }),
      supabase.from('accounts').select('id, legal_name').order('legal_name'),
    ])
    const e = [s, d].find(x => x.error)?.error
    if (e) setError(e.message)
    setBrandId(b.data?.[0]?.id || '')
    setStages((s.data || []) as Stage[])
    setDeals(((d.data || []) as unknown as Deal[]).map(x => ({ ...x, expected_value: x.expected_value == null ? null : Number(x.expected_value) })))
    setAccs(((a.data || []) as { id: string; legal_name: string }[]).map(x => [x.id, x.legal_name]))
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const open = stages.filter(s => !s.is_won && !s.is_lost)
  const won = stages.find(s => s.is_won), lost = stages.find(s => s.is_lost)
  const inStage = (id: string) => deals.filter(d => d.stage_id === id)
  const openDeals = deals.filter(d => open.some(s => s.id === d.stage_id))
  const wonN = won ? inStage(won.id).length : 0, lostN = lost ? inStage(lost.id).length : 0
  const pipe = openDeals.reduce((s, d) => s + (d.expected_value || 0), 0)

  async function move(d: Deal, stageId: string, reason?: string) {
    const r = await supabase.from('deals').update({ stage_id: stageId, lost_reason: reason ?? null }).eq('id', d.id)
    if (r.error) { setError(arabicError(r.error.message)); return }
    await load()
  }

  const fields: Field[] = [
    { name: 'account_id', label: 'العميل', type: 'select', options: accs, required: true, full: true, hint: 'لو العميل مو موجود، أضفه أول من صفحة العملاء كعميل محتمل' },
    { name: 'stage_id', label: 'المرحلة', type: 'select', options: stages.map(s => [s.id, s.name]), required: true },
    { name: 'expected_value', label: 'القيمة المتوقعة شهريا (ر.س)', type: 'number', min: 0 },
    { name: 'source', label: 'مصدر الصفقة', type: 'select', options: SOURCES },
  ]
  async function save(v: Record<string, string>) {
    const c = clean(v, ['expected_value'])
    const r = edit === 'new' ? await supabase.from('deals').insert({ ...c, brand_id: brandId }) : await supabase.from('deals').update(c).eq('id', (edit as Deal).id)
    if (r.error) return arabicError(r.error.message)
    await load()
    return null
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>الصفقات</h1>
          <p>تابع كل متجر أو شركة من أول تواصل لين يصير عميل نشط. انقل الصفقة للمرحلة التالية بضغطة</p>
        </div>
        <button className="btn btn-sm" onClick={() => setEdit('new')}>+ صفقة جديدة</button>
      </header>
      {error && <div className="msg err">{error}</div>}
      {loading ? <div className="loading">جاري التحميل...</div> : (<>
        <section className="kpis">
          <div className="kpi primary"><div className="label">صفقات مفتوحة</div><div className="value">{num(openDeals.length)}</div><div className="sub">قيمتها المتوقعة {sar2(pipe)} شهريا</div></div>
          <Metric label="تحولت لعملاء" value={wonN} sub={won?.name || ''} />
          <Metric label="نسبة النجاح" value={wonN + lostN ? wonN / (wonN + lostN) : null} fmt={v => pct2(v)} sub="من الصفقات المقفلة" />
          <Metric label="لم تنجح" value={lostN} sub="مع سبب كل صفقة" />
        </section>

        {deals.length > 0 && <section className="card">
          <h2>قمع الصفقات</h2>
          <Funnel steps={stages.filter(s => !s.is_lost).map((s, i, arr) => ({ label: s.name, value: deals.filter(d => arr.slice(i).some(x => x.id === d.stage_id)).length }))} />
        </section>}

        <section className="deals-board">
          {stages.map(s => {
            const ds = inStage(s.id), idx = open.findIndex(x => x.id === s.id)
            return (
              <div className={'col' + (s.is_won ? ' won' : s.is_lost ? ' lost' : '')} key={s.id}>
                <div className="col-head"><strong>{s.name}</strong><span>{num(ds.length)} · {sar2(ds.reduce((a, d) => a + (d.expected_value || 0), 0))}</span></div>
                {ds.length === 0 && <div className="empty small">فاضية</div>}
                {ds.map(d => (
                  <div className="deal" key={d.id}>
                    <button className="deal-name" onClick={() => setEdit(d)}>{d.accounts?.legal_name || '-'}</button>
                    <small>{[d.accounts?.region_label, SOURCES.find(x => x[0] === d.source)?.[1], d.expected_value ? sar2(d.expected_value) : null].filter(Boolean).join(' · ')}</small>
                    {d.lost_reason && <small className="neg-text">السبب: {d.lost_reason}</small>}
                    {!s.is_won && !s.is_lost && <div className="row-actions">
                      {idx < open.length - 1 && <button className="btn-secondary btn-xs" onClick={() => move(d, open[idx + 1].id)}>← {open[idx + 1].name}</button>}
                      {won && <button className="btn-secondary btn-xs" onClick={() => move(d, won.id)}>نجحت</button>}
                      {lost && <button className="btn-secondary btn-xs danger" onClick={() => setLose(d)}>لم تنجح</button>}
                    </div>}
                    {(s.is_won || s.is_lost) && open[0] && <div className="row-actions"><button className="btn-secondary btn-xs" onClick={() => move(d, open[0].id)}>إرجاع للبداية</button></div>}
                  </div>
                ))}
              </div>
            )
          })}
        </section>
        <p className="muted" style={{ margin: 0 }}>المراحل تقدر تعدلها من صفحة الإعدادات.</p>
      </>)}
      {edit && <FormModal title={edit === 'new' ? 'صفقة جديدة' : 'تعديل: ' + (edit.accounts?.legal_name || '')} fields={fields}
        initial={edit === 'new' ? { stage_id: open[0]?.id, source: 'visit' } : edit} onSubmit={save} onClose={() => setEdit(null)} />}
      {lose && lost && <FormModal title={'لم تنجح: ' + (lose.accounts?.legal_name || '')}
        fields={[{ name: 'reason', label: 'سبب عدم النجاح', type: 'select', required: true, options: [['السعر', 'السعر'], ['عنده مورد ثاني', 'عنده مورد ثاني'], ['ما يناسب نشاطه', 'ما يناسب نشاطه'], ['ما رد', 'ما رد'], ['أخرى', 'أخرى']] }]}
        onSubmit={async v => { await move(lose, lost.id, v.reason); return null }} onClose={() => setLose(null)} submitLabel="تسجيل" />}
    </>
  )
}
