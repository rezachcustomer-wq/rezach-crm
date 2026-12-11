import { useState } from 'react'
import { Modal } from './ui'

// استيراد ملفات Excel وCSV: يقرأ أول ورقة، يطابق الأعمدة تلقائيا، يعرض معاينة، ويرفض الأسطر الغلط بسبب واضح
export type ImportField = { key: string; label: string; type: 'date' | 'number' | 'text'; required?: boolean; synonyms?: string[] }
type Cell = string | number | boolean | Date | null

const norm = (s: string) => s.toString().trim().toLowerCase().replace(/[\s_\-./()]+/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')

function parseCSV(text: string): Cell[][] {
  const rows: Cell[][] = []; let row: Cell[] = []; let cur = ''; let q = false
  const sep = (text.split('\n')[0].match(/;/g)?.length || 0) > (text.split('\n')[0].match(/,/g)?.length || 0) ? ';' : ','
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += c; continue }
    if (c === '"') q = true
    else if (c === sep) { row.push(cur); cur = '' }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = '' }
    else if (c !== '\r') cur += c
  }
  if (cur || row.length) { row.push(cur); rows.push(row) }
  return rows
}

function toDate(v: Cell): string | null {
  if (v == null || v === '') return null
  if (v instanceof Date) return isNaN(+v) ? null : v.toISOString().slice(0, 10)
  if (typeof v === 'number') { // رقم تاريخ إكسل
    if (v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + v * 864e5).toISOString().slice(0, 10)
    return null
  }
  const s = String(v).trim().replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}
function toNum(v: Cell): number | null {
  if (v == null || v === '') return null
  if (typeof v === 'number') return v
  const s = String(v).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[,\s٬ر.س SAR%]/gi, m => (m === '.' ? '.' : ''))
  const n = Number(s)
  return isFinite(n) ? n : null
}

export function downloadTemplate(name: string, fields: ImportField[], example?: (string | number)[]) {
  const lines = [fields.map(f => f.label).join(',')]
  if (example) lines.push(example.join(','))
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export default function Importer({ title, fields, hint, onImport, onClose, templateName, example }: {
  title: string; fields: ImportField[]; hint?: string; templateName: string; example?: (string | number)[]
  onImport: (rows: Record<string, string | number | null>[]) => Promise<string | null | { skipped: number[]; why: string }>; onClose: () => void
}) {
  const [file, setFile] = useState('')
  const [head, setHead] = useState<string[]>([])
  const [body, setBody] = useState<Cell[][]>([])
  const [map, setMap] = useState<Record<string, number>>({})
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')

  async function read(f: File) {
    setErr(''); setDone(''); setFile(f.name)
    try {
      let rows: Cell[][]
      if (/\.xlsx$/i.test(f.name)) {
        const { readSheet } = await import('read-excel-file/browser')
        rows = (await readSheet(f)) as Cell[][]
      } else if (/\.(csv|txt)$/i.test(f.name)) {
        rows = parseCSV((await f.text()).replace(/^﻿/, ''))
      } else { setErr('الملف لازم يكون Excel بصيغة xlsx أو CSV. ملفات xls القديمة احفظها xlsx من إكسل أول.'); return }
      rows = rows.filter(r => r.some(c => c != null && String(c).trim() !== ''))
      if (rows.length < 2) { setErr('الملف فاضي أو ما فيه إلا سطر العناوين'); return }
      const h = rows[0].map(c => String(c ?? '').trim())
      setHead(h); setBody(rows.slice(1))
      const m: Record<string, number> = {}
      for (const fl of fields) {
        const keys = [fl.label, fl.key, ...(fl.synonyms || [])].map(norm)
        const i = h.findIndex(x => keys.includes(norm(x)))
        if (i >= 0) m[fl.key] = i
      }
      setMap(m)
    } catch { setErr('تعذر قراءة الملف. تأكد إنه غير محمي بكلمة مرور وإنه بصيغة xlsx أو CSV') }
  }

  const parsed = body.map((r, i) => {
    const o: Record<string, string | number | null> = {}; const bad: string[] = []
    for (const f of fields) {
      const ix = map[f.key]; const raw = ix == null ? null : r[ix] ?? null
      const v = f.type === 'date' ? toDate(raw) : f.type === 'number' ? toNum(raw) : (raw == null || String(raw).trim() === '' ? null : String(raw).trim())
      if (v == null && raw != null && String(raw).trim() !== '') bad.push(`${f.label} غير مفهوم`)
      if (v == null && f.required) bad.push(`${f.label} فاضي`)
      o[f.key] = v
    }
    return { line: i + 2, o, bad }
  })
  const good = parsed.filter(p => !p.bad.length)
  const missing = fields.filter(f => f.required && map[f.key] == null)

  async function go() {
    setBusy(true); setErr('')
    const e = await onImport(good.map(g => g.o))
    setBusy(false)
    if (typeof e === 'string') { setErr(e); return }
    const sk = e ? e.skipped.map(i => good[i - 2]?.line ?? i) : []
    const ignored = parsed.length - good.length + sk.length
    setDone(`تم استيراد ${good.length - sk.length} سطر${ignored ? `، وتم تجاهل ${ignored} سطر` : ''}${e && sk.length ? `. ${e.why} في الأسطر: ${sk.slice(0, 10).join('، ')}` : ''}`)
  }

  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="form-grid">
        {hint && <p className="full muted" style={{ margin: 0 }}>{hint}</p>}
        <div className="full imp-pick">
          <label className="btn-secondary btn-sm imp-file">اختر ملف Excel أو CSV
            <input type="file" accept=".xlsx,.csv,.txt" onChange={e => e.target.files?.[0] && read(e.target.files[0])} />
          </label>
          <button type="button" className="link-btn" onClick={() => downloadTemplate(templateName, fields, example)}>تحميل نموذج فاضي</button>
          {file && <span className="muted">{file}</span>}
        </div>
        {head.length > 0 && <>
          <div className="full imp-map">
            <strong>مطابقة الأعمدة</strong>
            <div className="imp-grid">{fields.map(f => (
              <label key={f.key} className="field"><span>{f.label}{f.required && <em className="req"> *</em>}</span>
                <select value={map[f.key] ?? ''} onChange={e => setMap({ ...map, [f.key]: e.target.value === '' ? undefined as unknown as number : Number(e.target.value) })}>
                  <option value="">غير موجود في الملف</option>
                  {head.map((h, i) => <option key={i} value={i}>{h || `عمود ${i + 1}`}</option>)}
                </select>
              </label>
            ))}</div>
          </div>
          <div className="full scroll"><table className="mini-table cc-table">
            <thead><tr><th>السطر</th>{fields.map(f => <th key={f.key}>{f.label}</th>)}<th>الحالة</th></tr></thead>
            <tbody>{parsed.slice(0, 6).map(p => (
              <tr key={p.line}><td>{p.line}</td>{fields.map(f => <td key={f.key}>{p.o[f.key] ?? '-'}</td>)}<td className={p.bad.length ? 'neg-text' : ''}>{p.bad.length ? p.bad.join('، ') : 'سليم'}</td></tr>
            ))}</tbody>
          </table></div>
          <p className="full" style={{ margin: 0 }}><strong>{good.length}</strong> سطر سليم من {parsed.length}{parsed.length - good.length > 0 && <span className="neg-text">، و{parsed.length - good.length} سطر فيه خطأ وما راح ينستورد</span>}</p>
          {missing.length > 0 && <div className="msg err full">حدد الأعمدة المطلوبة: {missing.map(m => m.label).join('، ')}</div>}
        </>}
        {err && <div className="msg err full">{err}</div>}
        {done && <div className="msg ok full">{done}</div>}
        <div className="form-actions full">
          <button type="button" className="btn-secondary" onClick={onClose}>{done ? 'إغلاق' : 'إلغاء'}</button>
          {!done && <button className="btn" disabled={busy || !good.length || missing.length > 0} onClick={go}>{busy ? 'جاري الاستيراد...' : `استيراد ${good.length} سطر`}</button>}
        </div>
      </div>
    </Modal>
  )
}
