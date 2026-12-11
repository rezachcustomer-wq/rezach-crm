import { useEffect, useState, type FormEvent, type ReactNode } from 'react'

// نافذة منبثقة موحدة للنظام
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="إغلاق">×</button>
        </div>
        {children}
      </div>
    </div>
  )
}

export type Field = {
  name: string
  label: string
  type?: 'text' | 'number' | 'date' | 'select' | 'textarea' | 'url'
  options?: [string, string][]
  required?: boolean
  min?: number
  hint?: string
  ltr?: boolean
  full?: boolean
}

// نموذج موحد: يبني الحقول ويرجع القيم عند الحفظ
export function FormModal({ title, fields, initial, onSubmit, onClose, submitLabel = 'حفظ' }: {
  title: string
  fields: Field[]
  initial?: Record<string, unknown>
  onSubmit: (v: Record<string, string>) => Promise<string | null>
  onClose: () => void
  submitLabel?: string
}) {
  const [v, setV] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = {}
    fields.forEach(f => {
      o[f.name] = initial?.[f.name] == null ? '' : String(initial[f.name])
      // القائمة الإجبارية تبدأ بأول خيار ظاهر حتى لا ترسل فاضية
      if (f.type === 'select' && f.required && o[f.name] === '' && f.options?.length) o[f.name] = f.options[0][0]
    })
    return o
  })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setErr('')
    const res = await onSubmit(v)
    setBusy(false)
    if (res) setErr(res)
    else onClose()
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        {fields.map(f => (
          <label key={f.name} className={'field' + (f.full || f.type === 'textarea' ? ' full' : '')}>
            <span>{f.label}{f.required && <em className="req"> *</em>}</span>
            {f.type === 'select' ? (
              <select value={v[f.name]} required={f.required} onChange={e => setV({ ...v, [f.name]: e.target.value })}>
                {!f.required && <option value="">بدون</option>}
                {f.options!.map(([val, lab]) => <option key={val} value={val}>{lab}</option>)}
              </select>
            ) : f.type === 'textarea' ? (
              <textarea rows={3} value={v[f.name]} onChange={e => setV({ ...v, [f.name]: e.target.value })} />
            ) : (
              <input
                className={f.ltr || f.type === 'url' ? 'ltr' : undefined}
                type={f.type || 'text'}
                value={v[f.name]}
                required={f.required}
                min={f.min}
                step={f.type === 'number' ? 'any' : undefined}
                inputMode={f.type === 'number' ? 'decimal' : undefined}
                onChange={e => setV({ ...v, [f.name]: e.target.value })}
              />
            )}
            {f.hint && <small className="hint">{f.hint}</small>}
          </label>
        ))}
        {err && <div className="msg err full">{err}</div>}
        <div className="form-actions full">
          <button type="button" className="btn-secondary" onClick={onClose}>إلغاء</button>
          <button className="btn" disabled={busy}>{busy ? 'جاري الحفظ...' : submitLabel}</button>
        </div>
      </form>
    </Modal>
  )
}

// تحويل قيم النموذج: النص الفارغ يصبح null والأرقام تتحول
// الأرقام الفارغة تصبح صفرا، إلا الحقول الاختيارية مثل عدد المتابعين فتبقى فارغة
const NULLABLE_NUMBERS = ['followers']
export function clean(v: Record<string, string>, numbers: string[] = []) {
  const o: Record<string, string | number | null> = {}
  Object.entries(v).forEach(([k, x]) => {
    const t = x.trim()
    if (numbers.includes(k)) o[k] = t === '' ? (NULLABLE_NUMBERS.includes(k) ? null : 0) : Number(t)
    else o[k] = t === '' ? null : t
  })
  return o
}

// رسائل الأخطاء بالعربي
export function arabicError(msg: string) {
  if (/row-level security/i.test(msg)) return 'ليس لديك صلاحية لهذا الإجراء'
  if (/duplicate key|unique/i.test(msg)) return 'هذا السجل موجود مسبقا لنفس التاريخ أو الشهر'
  if (/check constraint/i.test(msg)) return 'تأكد من القيم: الأرقام موجبة، وتاريخ النهاية بعد البداية'
  return msg
}
