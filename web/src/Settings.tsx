import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { arabicError } from './ui'

// الإعدادات: قواعد النظام، مراحل الصفقات، المستخدمون وصلاحياتهم، وسجل التغييرات
type Settings = Record<string, number | number[] | string>
type Stage = { id: string; name: string; sort_order: number; is_won: boolean; is_lost: boolean }
type Prof = { id: string; full_name: string; phone: string | null; role: string; is_active: boolean }
type Log = { id: number; at: string; table_name: string; action: string; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null }

const RULES: [string, string, string, number?][] = [
  ['credit_days', 'أيام الآجل للفاتورة', 'بعدها تعتبر الفاتورة متأخرة'],
  ['days_declining', 'عميل متراجع بعد (يوم)', 'بدون طلب'],
  ['days_at_risk', 'عميل معرض للفقدان بعد (يوم)', 'بدون طلب'],
  ['days_stopped', 'عميل متوقف بعد (يوم)', 'بدون طلب'],
  ['new_customer_days', 'العميل جديد لمدة (يوم)', 'من أول طلب'],
  ['overdue_alert_days', 'تنبيه الدين المتأخر بعد (يوم)', 'يظهر في لوحة التحكم'],
  ['abc_window_days', 'فترة حساب فئات العملاء (يوم)', 'المبيعات خلال هذي الفترة'],
  ['abc_a_cutoff', 'حد الفئة A (%)', 'العملاء اللي يجيبون أول هذي النسبة من المبيعات', 100],
  ['abc_b_cutoff', 'حد الفئة B (%)', 'الباقي فئة C', 100],
]
const ROLES: [string, string][] = [['admin', 'مدير النظام'], ['manager', 'المدير'], ['rep', 'المندوب'], ['accountant', 'المحاسب'], ['marketing', 'مسؤول التسويق'], ['content', 'مسؤول المحتوى'], ['viewer', 'مندوب مطلع']]
const TBL: Record<string, string> = { sales_orders: 'طلب', accounts: 'عميل', order_payments: 'دفعة', order_items: 'صنف طلب', products: 'منتج', targets: 'مستهدف', activities: 'زيارة', deals: 'صفقة', settings: 'إعدادات', profiles: 'مستخدم', marketing_settings: 'إعدادات التسويق', contacts: 'جهة اتصال' }
const ACT: Record<string, string> = { insert: 'إضافة', update: 'تعديل', delete: 'حذف', delete_reason: 'سبب حذف' }
const label = (d: Record<string, unknown> | null) => d ? String(d.legal_name ?? d.order_no ?? d.name ?? d.full_name ?? d.title ?? d.key ?? '') : ''

export default function SettingsPage() {
  const [s, setS] = useState<Settings | null>(null)
  const [stages, setStages] = useState<Stage[]>([])
  const [users, setUsers] = useState<Prof[]>([])
  const [logs, setLogs] = useState<Log[]>([])
  const [meId, setMeId] = useState('')
  const [role, setRole] = useState('')
  const [brandId, setBrandId] = useState('')
  const [msg, setMsg] = useState('')
  const [tab, setTab] = useState<'rules' | 'stages' | 'users' | 'log'>('rules')
  const [onlyDel, setOnlyDel] = useState(false)
  const [newStage, setNewStage] = useState('')

  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 2500) }
  const load = useCallback(async () => {
    const u = await supabase.auth.getUser()
    const id = u.data.user?.id || ''
    setMeId(id)
    const [b, st, ds, pr, lg] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.from('settings').select('*').limit(1),
      supabase.from('deal_stages').select('*').order('sort_order'),
      supabase.from('profiles').select('id, full_name, phone, role, is_active').order('created_at'),
      supabase.from('audit_log').select('id, at, table_name, action, old_data, new_data').order('id', { ascending: false }).limit(200),
    ])
    setBrandId(b.data?.[0]?.id || '')
    setS((st.data?.[0] || null) as Settings | null)
    setStages((ds.data || []) as Stage[])
    const ps = (pr.data || []) as Prof[]
    setUsers(ps); setRole(ps.find(p => p.id === id)?.role || '')
    setLogs((lg.data || []) as Log[])
  }, [])
  useEffect(() => { load() }, [load])

  const isAdmin = role === 'admin', isMgr = isAdmin || role === 'manager'

  async function saveRules() {
    if (!s) return
    const patch: Record<string, number> = {}
    for (const [k, , , mul] of RULES) { const v = Number(s[k]); if (!(v >= 0)) { flash('تأكد من الأرقام'); return } patch[k] = mul ? v / mul : v }
    if (patch.abc_a_cutoff >= patch.abc_b_cutoff) { flash('حد الفئة A لازم يكون أقل من حد الفئة B'); return }
    const r = await supabase.from('settings').update({ ...patch, updated_at: new Date().toISOString() }).eq('brand_id', s.brand_id as string)
    flash(r.error ? 'تعذر الحفظ: ' + arabicError(r.error.message) : 'تم حفظ الإعدادات')
    await load()
  }
  async function stageUpdate(st: Stage, patch: Partial<Stage>) {
    const r = await supabase.from('deal_stages').update(patch).eq('id', st.id)
    if (r.error) flash('تعذر الحفظ: ' + arabicError(r.error.message)); else await load()
  }
  async function stageMove(i: number, dir: -1 | 1) {
    const a = stages[i], b = stages[i + dir]; if (!a || !b) return
    await supabase.from('deal_stages').update({ sort_order: b.sort_order }).eq('id', a.id)
    await supabase.from('deal_stages').update({ sort_order: a.sort_order }).eq('id', b.id)
    await load()
  }
  async function stageAdd() {
    if (!newStage.trim()) return
    const won = stages.findIndex(x => x.is_won || x.is_lost)
    const order = won >= 0 ? stages[won].sort_order : (stages[stages.length - 1]?.sort_order || 0) + 1
    for (const x of stages.filter(x => x.sort_order >= order)) await supabase.from('deal_stages').update({ sort_order: x.sort_order + 1 }).eq('id', x.id)
    const r = await supabase.from('deal_stages').insert({ brand_id: brandId, name: newStage.trim(), sort_order: order })
    if (r.error) flash('تعذر الإضافة: ' + arabicError(r.error.message)); else { setNewStage(''); await load() }
  }
  async function stageDel(st: Stage) {
    const c = await supabase.from('deals').select('id', { count: 'exact', head: true }).eq('stage_id', st.id)
    if ((c.count || 0) > 0) { flash(`المرحلة فيها ${c.count} صفقة. انقلها أول`); return }
    const r = await supabase.from('deal_stages').delete().eq('id', st.id)
    if (r.error) flash('تعذر الحذف: ' + arabicError(r.error.message)); else await load()
  }
  async function userUpdate(u: Prof, patch: Partial<Prof>) {
    if (u.id === meId && (patch.role && patch.role !== 'admin' || patch.is_active === false)) { flash('ما تقدر تشيل صلاحية المدير عن نفسك'); return }
    const r = await supabase.from('profiles').update(patch).eq('id', u.id)
    flash(r.error ? 'تعذر الحفظ: ' + arabicError(r.error.message) : 'تم الحفظ')
    await load()
  }

  const shownLogs = logs.filter(l => !onlyDel || l.action === 'delete' || l.action === 'delete_reason')

  return (
    <>
      <header className="page-head">
        <div>
          <h1>الإعدادات</h1>
          <p>قواعد النظام، مراحل الصفقات، المستخدمون، وسجل كل تغيير صار في البيانات</p>
        </div>
      </header>
      <nav className="tabs" aria-label="أقسام الإعدادات">
        {([['rules', 'قواعد النظام'], ['stages', 'مراحل الصفقات'], ['users', 'المستخدمون'], ['log', 'سجل التغييرات']] as const).map(([k, l]) =>
          <button key={k} className={'tab' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>{l}</button>)}
      </nav>
      {msg && <div className={'msg ' + (msg.startsWith('تم') ? 'ok' : 'err')}>{msg}</div>}

      {tab === 'rules' && (s ? <section className="card">
        <div className="form-grid">
          {RULES.map(([k, l, h, mul]) => (
            <label className="field" key={k}><span>{l}</span>
              <input type="number" min={0} step="any" disabled={!isAdmin} value={mul ? Math.round(Number(s[k]) * mul * 100) / 100 : String(s[k] ?? '')}
                onChange={e => setS({ ...s, [k]: mul ? Number(e.target.value) / mul : e.target.value })} />
              <small className="hint">{h}</small>
            </label>
          ))}
        </div>
        {isAdmin ? <div className="form-actions"><button className="btn" onClick={saveRules}>حفظ الإعدادات</button></div> : <p className="muted">التعديل لمدير النظام فقط.</p>}
      </section> : <div className="loading">جاري التحميل...</div>)}

      {tab === 'stages' && <section className="card">
        <div className="scroll"><table className="mini-table">
          <thead><tr><th>الترتيب</th><th>اسم المرحلة</th><th>النوع</th><th></th></tr></thead>
          <tbody>{stages.map((st, i) => (
            <tr key={st.id}>
              <td>{i + 1}</td>
              <td><input className="search-input" defaultValue={st.name} disabled={!isMgr} onBlur={e => e.target.value.trim() && e.target.value !== st.name && stageUpdate(st, { name: e.target.value.trim() })} aria-label="اسم المرحلة" /></td>
              <td>{st.is_won ? 'نجاح' : st.is_lost ? 'عدم نجاح' : 'مرحلة متابعة'}</td>
              <td><div className="row-actions">{isMgr && !st.is_won && !st.is_lost && <>
                <button className="btn-secondary btn-xs" disabled={i === 0} onClick={() => stageMove(i, -1)}>أعلى</button>
                <button className="btn-secondary btn-xs" disabled={!!stages[i + 1]?.is_won || !!stages[i + 1]?.is_lost || i === stages.length - 1} onClick={() => stageMove(i, 1)}>أسفل</button>
                <button className="btn-secondary btn-xs danger" onClick={() => stageDel(st)}>حذف</button></>}</div></td>
            </tr>
          ))}</tbody>
        </table></div>
        {isMgr && <div className="toolbar">
          <input className="search-input" placeholder="اسم مرحلة جديدة" value={newStage} onChange={e => setNewStage(e.target.value)} style={{ maxWidth: 260 }} />
          <button className="btn btn-sm" onClick={stageAdd}>إضافة مرحلة</button>
        </div>}
        <p className="muted" style={{ margin: 0 }}>غيّر الاسم واضغط خارج الخانة يتحفظ. مرحلتا النجاح وعدم النجاح ثابتتين في آخر القمع.</p>
      </section>}

      {tab === 'users' && <section className="card">
        <div className="scroll"><table className="mini-table">
          <thead><tr><th>الاسم</th><th>الجوال</th><th>الصلاحية</th><th>الحالة</th></tr></thead>
          <tbody>{users.map(u => (
            <tr key={u.id}>
              <td><input className="search-input" defaultValue={u.full_name} disabled={!isAdmin && u.id !== meId} onBlur={e => e.target.value !== u.full_name && userUpdate(u, { full_name: e.target.value })} aria-label="الاسم" />{u.id === meId && <small className="muted"> (أنت)</small>}</td>
              <td><input className="search-input ltr" defaultValue={u.phone || ''} disabled={!isAdmin && u.id !== meId} onBlur={e => e.target.value !== (u.phone || '') && userUpdate(u, { phone: e.target.value || null })} aria-label="الجوال" /></td>
              <td><select value={u.role} disabled={!isAdmin} onChange={e => userUpdate(u, { role: e.target.value })}>{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
              <td>{isAdmin && u.id !== meId ? <button className={'btn-secondary btn-xs' + (u.is_active ? '' : ' danger')} onClick={() => userUpdate(u, { is_active: !u.is_active })}>{u.is_active ? 'نشط' : 'موقوف'}</button> : (u.is_active ? 'نشط' : 'موقوف')}</td>
            </tr>
          ))}</tbody>
        </table></div>
        <div className="msg warn">إضافة مستخدم جديد تتم بدعوة من لوحة Supabase (Authentication، ثم Invite user) بإيميله. أول ما يدخل يظهر هنا، وتعطيه الصلاحية من هذي الصفحة. أقدر أرسل الدعوة لك إذا عطيتني إيميل الموظف.</div>
        <table className="mini-table"><thead><tr><th>الصلاحية</th><th>وش يشوف</th></tr></thead><tbody>
          <tr><td>مدير النظام</td><td>كل شي، والإعدادات والحذف</td></tr>
          <tr><td>المدير</td><td>كل البيانات والحذف، بدون قواعد النظام</td></tr>
          <tr><td>المندوب</td><td>عملاءه وطلباته وزياراته فقط</td></tr>
          <tr><td>المحاسب</td><td>الفواتير والتحصيل والمستهدفات</td></tr>
          <tr><td>مسؤول التسويق</td><td>صفحات التسويق والحملات والمؤثرين</td></tr>
          <tr><td>مسؤول المحتوى</td><td>صفحة المحتوى فقط</td></tr>
          <tr><td>مندوب مطلع</td><td>يشوف كل النظام، ويسجل فواتير مبيعات جديدة فقط</td></tr>
        </tbody></table>
      </section>}

      {tab === 'log' && <section className="card">
        <div className="toolbar">
          <label className="check-row" style={{ border: 0 }}><input type="checkbox" checked={onlyDel} onChange={e => setOnlyDel(e.target.checked)} /><span>الحذف فقط</span></label>
          <span className="muted">آخر 200 تغيير. نسخة كل شي محذوف محفوظة هنا، وأقدر أرجعها لك.</span>
        </div>
        {!isMgr ? <div className="empty">السجل للمدير فقط</div> : shownLogs.length === 0 ? <div className="empty">ما فيه تغييرات</div> : (
          <div className="scroll"><table className="stack">
            <thead><tr><th>الوقت</th><th>النوع</th><th>العملية</th><th>السجل</th><th>التفاصيل</th></tr></thead>
            <tbody>{shownLogs.map(l => (
              <tr key={l.id}>
                <td data-l="الوقت" className="nowrap">{new Date(l.at).toLocaleString('ar-SA-u-ca-gregory-nu-latn', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Riyadh' })}</td>
                <td data-l="النوع">{TBL[l.table_name] || l.table_name}</td>
                <td data-l="العملية"><span className={'pill ' + (l.action.startsWith('delete') ? 'at_risk' : l.action === 'insert' ? 'st-active' : 'st-planned')}>{ACT[l.action] || l.action}</span></td>
                <td data-l="السجل">{label(l.old_data) || label(l.new_data) || '-'}</td>
                <td data-l="التفاصيل">{l.action === 'delete_reason' ? 'السبب: ' + String(l.new_data?.reason || '') : l.action === 'update' && l.old_data && l.new_data ? Object.keys(l.new_data).filter(k => !['updated_at'].includes(k) && JSON.stringify(l.new_data![k]) !== JSON.stringify(l.old_data![k])).slice(0, 4).join('، ') : ''}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>}
    </>
  )
}
