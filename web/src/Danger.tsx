import { useEffect, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import { Modal, arabicError } from './ui'
import { sar2 } from './Products'

// نافذة الحذف: تعرض وش بينحذف، وتطلب سبب وكتابة كلمة «حذف» قبل التنفيذ
// الحذف يتم في قاعدة البيانات بدالة للمدير فقط، ونسخة كل صف تنحفظ في سجل التدقيق
export function DeleteDialog({ title, summary, options, onConfirm, onClose }: {
  title: string
  summary: ReactNode
  options?: [string, string, string][]
  onConfirm: (reason: string, option: string) => Promise<string | null>
  onClose: () => void
}) {
  const [opt, setOpt] = useState(options?.[0]?.[0] || '')
  const [reason, setReason] = useState('')
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const ready = reason.trim().length > 1 && word.trim() === 'حذف' && !busy
  async function go() {
    setBusy(true); setErr('')
    const e = await onConfirm(reason.trim(), opt)
    setBusy(false)
    if (e) setErr(e)
  }
  return (
    <Modal title={title} onClose={onClose}>
      <div className="del-dialog">
        <div className="msg err">{summary}</div>
        {options && <div className="del-opts" role="radiogroup" aria-label="نوع الحذف">
          {options.map(([k, l, d]) => (
            <label key={k} className={'del-opt' + (opt === k ? ' on' : '')}>
              <input type="radio" name="del-opt" checked={opt === k} onChange={() => setOpt(k)} />
              <span><strong>{l}</strong><small>{d}</small></span>
            </label>
          ))}
        </div>}
        <label className="field"><span>سبب الحذف</span><textarea rows={2} value={reason} onChange={e => setReason(e.target.value)} placeholder="مثال: طلب تجريبي، أو عميل مكرر" /></label>
        <label className="field"><span>اكتب كلمة «حذف» للتأكيد</span><input value={word} onChange={e => setWord(e.target.value)} autoComplete="off" /></label>
        {err && <div className="msg err">{err}</div>}
        <div className="form-actions">
          <button className="btn btn-danger" disabled={!ready} onClick={go}>{busy ? 'جاري الحذف...' : 'حذف نهائي'}</button>
          <button className="btn-secondary" onClick={onClose}>تراجع</button>
        </div>
        <small className="muted">نسخة من كل شي ينحذف تنحفظ في سجل التدقيق.</small>
      </div>
    </Modal>
  )
}

// حذف عميل أو مبيعاته: يحسب عدد الطلبات والمبالغ قبل ما تأكد
export function CustomerDelete({ id, name, onDone, onClose }: { id: string; name: string; onDone: (msg: string) => void; onClose: () => void }) {
  const [info, setInfo] = useState<{ n: number; total: number; paid: number } | null>(null)
  useEffect(() => {
    Promise.all([
      supabase.from('sales_orders').select('total').eq('account_id', id),
      supabase.from('order_payments').select('amount').eq('account_id', id).is('voided_at', null),
    ]).then(([o, p]) => setInfo({
      n: (o.data || []).length,
      total: (o.data || []).reduce((s, x: { total: number }) => s + Number(x.total), 0),
      paid: (p.data || []).reduce((s, x: { amount: number }) => s + Number(x.amount), 0),
    }))
  }, [id])
  return (
    <DeleteDialog
      title={'حذف: ' + name}
      summary={info == null ? 'جاري حساب البيانات...' : <>للعميل {info.n} طلب بإجمالي {sar2(info.total)}{info.paid > 0 ? <> وعليها دفعات مسجلة {sar2(info.paid)}</> : null}. الطلبات تنحذف مع أصنافها ودفعاتها، والأرقام في اللوحة والتقارير تتغير.</>}
      options={[
        ['sales', 'مسح مبيعات العميل فقط', 'تنحذف كل طلباته ودفعاتها، ويبقى العميل في القائمة برصيد صفر'],
        ['account', 'مسح العميل ومبيعاته', 'ينحذف العميل وكل طلباته ودفعاته وجهات اتصاله وأسعاره الخاصة'],
      ]}
      onClose={onClose}
      onConfirm={async (reason, opt) => {
        const r = opt === 'account'
          ? await supabase.rpc('delete_account', { p_id: id, p_reason: reason })
          : await supabase.rpc('delete_account_sales', { p_id: id, p_reason: reason })
        if (r.error) return arabicError(r.error.message)
        onDone(opt === 'account' ? `تم حذف العميل ${name} ومبيعاته` : `تم حذف ${r.data ?? 0} طلب للعميل ${name}`)
        return null
      }}
    />
  )
}
