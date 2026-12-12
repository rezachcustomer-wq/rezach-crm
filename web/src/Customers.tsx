import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { money, num, daysBetween } from './format'
import { FormModal, clean, arabicError, type Field } from './ui'
import { CustomerDelete } from './Danger'

// شاشة العملاء: بطاقات، فلاتر، بحث، وتعديل الحالة من نافذة العميل
export type Account = {
  id: string; legacy_id: string | null; legal_name: string; region_label: string | null; relation: 'customer' | 'prospect'
  branches_count: number; abc_class: string | null; abc_manual: string | null; last_order_at: string | null
  phone: string | null; customer_type: string; vat_mode: 'in' | 'ex'; review_note: string | null
}
type OrderSum = { account_id: string; total: number; status: string }

const INACTIVE_DAYS = 20
const REL: [string, string][] = [['customer', 'عميل'], ['prospect', 'عميل محتمل']]
const TYPES: [string, string][] = [['b2b', 'شركة أو محل (B2B)'], ['wholesale', 'موزع جملة'], ['b2c', 'فرد (تجزئة)']]
const VAT: [string, string][] = [['in', 'الأسعار شاملة الضريبة'], ['ex', 'الأسعار بدون ضريبة، تضاف 15% في الفاتورة']]
const ABC: [string, string][] = [['A', 'A'], ['B', 'B'], ['C', 'C']]
export const abcOf = (a: Account) => a.abc_manual || a.abc_class || ''

export default function Customers() {
  const [rows, setRows] = useState<Account[]>([])
  const [sales, setSales] = useState<Record<string, number>>({})
  const [brandId, setBrandId] = useState('')
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [q, setQ] = useState(() => { const v = sessionStorage.getItem('rz-cust-q') || ''; sessionStorage.removeItem('rz-cust-q'); return v })
  const [rel, setRel] = useState<'' | 'customer' | 'prospect'>('')
  const [abc, setAbc] = useState('')
  const [modal, setModal] = useState<Account | 'new' | null>(null)
  const [del, setDel] = useState<Account | null>(null)
  const [note, setNote] = useState('')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [b, me, a, o] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.auth.getUser().then(u => supabase.from('profiles').select('role').eq('id', u.data.user?.id || '').single()),
      supabase.from('accounts').select('id, legacy_id, legal_name, region_label, relation, branches_count, abc_class, abc_manual, last_order_at, phone, customer_type, vat_mode, review_note').order('legal_name'),
      supabase.from('sales_orders').select('account_id, total, status').neq('status', 'cancelled'),
    ])
    setBrandId(b.data?.[0]?.id || '')
    setRole((me.data as { role?: string } | null)?.role || '')
    if (a.error) setError(a.error.message)
    setRows((a.data || []) as Account[])
    const m: Record<string, number> = {}
    for (const x of (o.data || []) as OrderSum[]) m[x.account_id] = (m[x.account_id] || 0) + Number(x.total || 0)
    setSales(m)
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const canEdit = ['admin', 'manager'].includes(role)
  const inactive = (a: Account) => a.relation === 'customer' && !!a.last_order_at && daysBetween(a.last_order_at) > INACTIVE_DAYS

  const list = useMemo(() => {
    const t = q.trim()
    return rows.filter(a =>
      (!t || a.legal_name.includes(t) || (a.region_label || '').includes(t)) &&
      (!rel || a.relation === rel) && (!abc || abcOf(a) === abc)
    ).sort((x, y) => (sales[y.id] || 0) - (sales[x.id] || 0) || y.branches_count - x.branches_count || x.legal_name.localeCompare(y.legal_name, 'ar'))
  }, [rows, q, rel, abc, sales])

  const k = {
    customers: rows.filter(a => a.relation === 'customer').length,
    prospects: rows.filter(a => a.relation === 'prospect').length,
    a: rows.filter(a => abcOf(a) === 'A').length,
    branches: rows.reduce((s, a) => s + (a.branches_count || 0), 0),
    inactive: rows.filter(inactive).length,
    review: rows.filter(a => a.review_note).length,
  }

  const fields: Field[] = [
    { name: 'legal_name', label: 'اسم العميل', required: true, full: true },
    { name: 'region_label', label: 'المنطقة', hint: 'مثل: الرياض، الأحساء، المزاحمية' },
    { name: 'relation', label: 'الحالة', type: 'select', options: REL, required: true },
    { name: 'branches_count', label: 'عدد الفروع', type: 'number', min: 0 },
    { name: 'phone', label: 'الجوال', ltr: true, hint: 'بصيغة 9665XXXXXXXX' },
    { name: 'customer_type', label: 'نوع العميل', type: 'select', options: TYPES, required: true },
    { name: 'vat_mode', label: 'الضريبة في فاتورة هذا العميل', type: 'select', options: VAT, required: true },
    ...(canEdit ? [{ name: 'abc_manual', label: 'تثبيت الفئة يدويا', type: 'select' as const, options: ABC, hint: 'اتركها "بدون" ليحسبها النظام تلقائيا' }] : []),
    { name: 'review_note', label: 'ملاحظة مراجعة', full: true },
  ]

  async function save(v: Record<string, string>) {
    const c = clean(v, ['branches_count'])
    if (c.phone && !/^9665\d{8}$/.test(String(c.phone))) return 'رقم الجوال بصيغة 9665 ثم 8 أرقام'
    const name = String(c.legal_name)
    if (rows.some(a => a.legal_name.trim() === name.trim() && (modal === 'new' || a.id !== (modal as Account).id))) return 'يوجد عميل بنفس الاسم'
    const res = modal === 'new'
      ? await supabase.from('accounts').insert({ ...c, brand_id: brandId })
      : await supabase.from('accounts').update(c).eq('id', (modal as Account).id)
    if (res.error) return arabicError(res.error.message)
    await load()
    return null
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>العملاء</h1>
          <p>{num(rows.length)} عميل. الفئة تحسب تلقائيا من مبيعات آخر 12 شهر، والعميل يصير غير نشط بعد {num(INACTIVE_DAYS)} يوم بلا طلب</p>
        </div>
        {canEdit && <button className="btn btn-sm" onClick={() => setModal('new')}>+ عميل جديد</button>}
      </header>

      {error && <div className="msg err">تعذر تحميل العملاء: {error}</div>}
      {note && <div className="msg ok">{note}</div>}

      <section className="kpis">
        <div className="kpi primary"><div className="label">عملاء</div><div className="value">{num(k.customers)}</div><div className="sub">لهم فواتير</div></div>
        <div className="kpi"><div className="label">عملاء محتملون</div><div className="value">{num(k.prospects)}</div><div className="sub">بدون فواتير بعد</div></div>
        <div className="kpi"><div className="label">عملاء فئة A</div><div className="value">{num(k.a)}</div><div className="sub">أول 80% من المبيعات</div></div>
        <div className="kpi"><div className="label">إجمالي الفروع</div><div className="value">{num(k.branches)}</div><div className="sub">عند كل العملاء</div></div>
        <div className="kpi"><div className="label">غير نشطين</div><div className={'value' + (k.inactive ? ' neg' : '')}>{num(k.inactive)}</div><div className="sub">آخر طلب قبل أكثر من {num(INACTIVE_DAYS)} يوم</div></div>
      </section>

      <section className="card">
        <div className="toolbar">
          <input className="search-input" type="search" placeholder="ابحث بالاسم أو المنطقة" value={q} onChange={e => setQ(e.target.value)} aria-label="بحث" />
          <div className="seg" role="group" aria-label="الحالة">
            {([['', 'الكل'], ['customer', 'عميل'], ['prospect', 'عميل محتمل']] as const).map(([v, l]) => (
              <button key={v} className={rel === v ? 'on' : ''} onClick={() => setRel(v)}>{l}</button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="الفئة">
            {['', 'A', 'B', 'C'].map(v => <button key={v} className={abc === v ? 'on' : ''} onClick={() => setAbc(v)}>{v || 'كل الفئات'}</button>)}
          </div>
          <span className="count">{num(list.length)} نتيجة</span>
        </div>

        {k.review > 0 && !q && !rel && !abc && (
          <div className="msg warn">{num(k.review)} أسماء مكررة محتملة تحتاج مراجعتك. افتح العميل وعدل الاسم أو امسح الملاحظة.</div>
        )}

        {loading ? <div className="loading">جاري تحميل العملاء...</div> : list.length === 0 ? <div className="empty">لا يوجد عملاء بهذا البحث</div> : (
          <div className="scroll"><table className="stack">
            <thead><tr><th>العميل</th><th>الحالة</th><th>الفئة</th><th>الفروع</th><th>المشتريات</th><th>آخر طلب</th>{canEdit && <th></th>}</tr></thead>
            <tbody>{list.map(a => {
              const cls = abcOf(a)
              const off = inactive(a)
              return (
                <tr key={a.id}>
                  <td data-l="العميل">
                    <div className="who"><span className={'av ' + cls}>{(a.legal_name.replace(/^ال/, '') || '?')[0]}</span>
                      <div><strong>{a.legal_name}</strong><small>{a.region_label || 'المنطقة غير محددة'}</small>
                        {a.review_note && <span className="code-tag warn-tag">{a.review_note}</span>}</div></div>
                  </td>
                  <td data-l="الحالة">
                    <span className={'pill ' + (a.relation === 'customer' ? 'st-active' : 'st-planned')}>{a.relation === 'customer' ? 'عميل' : 'عميل محتمل'}</span>
                    {off && <span className="pill declining" style={{ marginInlineStart: 6 }}>غير نشط</span>}
                  </td>
                  <td data-l="الفئة">{cls ? <span className={'abc ' + cls}>{cls}</span> : '-'}{a.abc_manual && <small className="muted"> يدوي</small>}</td>
                  <td data-l="الفروع">{num(a.branches_count)}</td>
                  <td data-l="المشتريات">{sales[a.id] ? money(sales[a.id]) : '-'}</td>
                  <td data-l="آخر طلب">{a.last_order_at ? <>{a.last_order_at}<small className="muted"> {daysBetween(a.last_order_at) === 0 ? 'اليوم' : <>قبل {num(daysBetween(a.last_order_at))} يوم</>}</small></> : '-'}</td>
                  {canEdit && <td><div className="row-actions"><button className="btn-secondary btn-xs" onClick={() => setModal(a)}>تعديل</button><button className="btn-secondary btn-xs danger" onClick={() => setDel(a)}>حذف</button></div></td>}
                </tr>
              )
            })}</tbody>
          </table></div>
        )}
      </section>

      {del && <CustomerDelete id={del.id} name={del.legal_name} onClose={() => setDel(null)}
        onDone={async m => { setDel(null); setNote(m); setTimeout(() => setNote(''), 4000); await load() }} />}
      {modal && (
        <FormModal
          title={modal === 'new' ? 'عميل جديد' : 'تعديل: ' + modal.legal_name}
          fields={fields}
          initial={modal === 'new' ? { relation: 'prospect', customer_type: 'b2b', vat_mode: 'in', branches_count: 0 } : modal}
          onSubmit={save}
          onClose={() => setModal(null)}
        />
      )}
    </>
  )
}
