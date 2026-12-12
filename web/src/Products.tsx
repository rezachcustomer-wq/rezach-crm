import { useCallback, useEffect, useMemo, useState } from 'react'
import { productImg } from './Thumb'
import { supabase } from './supabase'
import { money, num, pct } from './format'
import { FormModal, clean, arabicError, type Field } from './ui'

// المنتجات والأسعار والمخزون. كل أسعار البيع شاملة الضريبة، والتكلفة قبل الضريبة
export const VAT = 1.15
export const unitProfit = (priceInclVat: number, cost: number) => priceInclVat / VAT - cost
export const sar2 = (n: number) => `⁦${(Math.round((n || 0) * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}⁩ ر.س`

export type Product = {
  id: string; sku: string; name: string; unit_cost: number; min_price: number | null; retail_price: number | null
  pieces_per_carton: number | null; min_stock: number | null
}
type CPrice = { id: string; account_id: string; product_id: string; price: number; note: string | null; accounts: { legal_name: string; legacy_id: string | null } | null }
type Move = { id: string; product_id: string; qty: number; reason: string; move_date: string; note: string | null }
type Acc = { id: string; legal_name: string }

const REASONS: [string, string][] = [['opening', 'رصيد افتتاحي'], ['purchase', 'شراء / استلام'], ['adjustment', 'تسوية جرد'], ['damage', 'تالف']]
const TABS = [['products', 'المنتجات والمخزون'], ['prices', 'أسعار العملاء الخاصة'], ['moves', 'حركات المخزون']] as const
type Tab = typeof TABS[number][0]

export default function Products() {
  const [tab, setTab] = useState<Tab>('products')
  const [products, setProducts] = useState<Product[]>([])
  const [stock, setStock] = useState<Record<string, number>>({})
  const [prices, setPrices] = useState<CPrice[]>([])
  const [moves, setMoves] = useState<Move[]>([])
  const [accounts, setAccounts] = useState<Acc[]>([])
  const [brandId, setBrandId] = useState('')
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState<null | { kind: 'product' | 'move' | 'price'; row?: Record<string, unknown> }>(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [b, me, p, s, cp, m, a] = await Promise.all([
      supabase.from('brands').select('id').limit(1),
      supabase.auth.getUser().then(u => supabase.from('profiles').select('role').eq('id', u.data.user?.id || '').single()),
      supabase.from('products').select('id, sku, name, unit_cost, min_price, retail_price, pieces_per_carton, min_stock').is('deleted_at', null).order('sku'),
      supabase.from('product_stock').select('product_id, available'),
      supabase.from('customer_prices').select('id, account_id, product_id, price, note, accounts(legal_name, legacy_id)'),
      supabase.from('stock_movements').select('id, product_id, qty, reason, move_date, note').order('move_date', { ascending: false }).limit(100),
      supabase.from('accounts').select('id, legal_name').order('legal_name'),
    ])
    setBrandId(b.data?.[0]?.id || '')
    setRole((me.data as { role?: string } | null)?.role || '')
    const err = [p, s, cp, m].find(x => x.error)?.error
    if (err) setError(err.message)
    setProducts(((p.data || []) as Product[]).map(x => ({ ...x, unit_cost: Number(x.unit_cost), min_price: x.min_price == null ? null : Number(x.min_price), retail_price: x.retail_price == null ? null : Number(x.retail_price) })))
    const st: Record<string, number> = {}
    for (const x of (s.data || []) as { product_id: string; available: number }[]) st[x.product_id] = Number(x.available)
    setStock(st)
    setPrices(((cp.data || []) as unknown as CPrice[]).map(x => ({ ...x, price: Number(x.price) })))
    setMoves((m.data || []) as Move[])
    setAccounts((a.data || []) as Acc[])
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const canEdit = ['admin', 'manager'].includes(role)
  const prodName = (id: string) => products.find(p => p.id === id)?.name.replace('ريزاتش ', '') || ''

  // جدول الأسعار الخاصة: صف لكل عميل وعمود لكل منتج
  const priceRows = useMemo(() => {
    const m = new Map<string, { account_id: string; name: string; legacy: string; items: Record<string, CPrice> }>()
    for (const x of prices) {
      const r = m.get(x.account_id) || { account_id: x.account_id, name: x.accounts?.legal_name || '', legacy: x.accounts?.legacy_id || '', items: {} }
      r.items[x.product_id] = x
      m.set(x.account_id, r)
    }
    return [...m.values()].sort((a, b) => a.legacy.localeCompare(b.legacy) || a.name.localeCompare(b.name, 'ar'))
  }, [prices])

  const productFields: Field[] = [
    { name: 'name', label: 'اسم المنتج', required: true },
    { name: 'sku', label: 'الرمز SKU', required: true, ltr: true },
    { name: 'unit_cost', label: 'التكلفة قبل الضريبة', type: 'number', min: 0, required: true },
    { name: 'min_price', label: 'الحد الأدنى لسعر الجملة (شامل الضريبة)', type: 'number', min: 0, required: true },
    { name: 'retail_price', label: 'سعر المستهلك (شامل الضريبة)', type: 'number', min: 0 },
    { name: 'pieces_per_carton', label: 'عدد البوكسات في الكرتون', type: 'number', min: 1 },
    { name: 'min_stock', label: 'حد إعادة الطلب', type: 'number', min: 0 },
  ]
  const moveFields: Field[] = [
    { name: 'product_id', label: 'المنتج', type: 'select', required: true, options: products.map(p => [p.id, p.name]) },
    { name: 'reason', label: 'النوع', type: 'select', required: true, options: REASONS },
    { name: 'qty', label: 'الكمية بالبوكس', type: 'number', required: true, hint: 'للنقص في التسوية اكتب رقم سالب. التالف يخصم تلقائيا' },
    { name: 'move_date', label: 'التاريخ', type: 'date', required: true },
    { name: 'note', label: 'ملاحظة', full: true },
  ]
  const priceFields: Field[] = [
    { name: 'account_id', label: 'العميل', type: 'select', required: true, options: accounts.map(a => [a.id, a.legal_name]), full: true },
    { name: 'product_id', label: 'المنتج', type: 'select', required: true, options: products.map(p => [p.id, p.name]) },
    { name: 'price', label: 'السعر الخاص للبوكس (شامل الضريبة)', type: 'number', min: 0, required: true },
    { name: 'note', label: 'ملاحظة', full: true, hint: 'مثل: استثناء مقصود تحت الحد الأدنى' },
  ]

  async function saveProduct(v: Record<string, string>) {
    const c = clean(v, ['unit_cost', 'min_price', 'retail_price', 'pieces_per_carton', 'min_stock'])
    if (Number(c.min_price) / VAT < Number(c.unit_cost)) return 'الحد الأدنى للسعر بعد خصم الضريبة أقل من التكلفة. راجع الأرقام'
    const id = modal?.row?.id as string | undefined
    const res = id ? await supabase.from('products').update(c).eq('id', id)
      : await supabase.from('products').insert({ ...c, brand_id: brandId, boxes_per_unit: 1 })
    if (res.error) return arabicError(res.error.message)
    await load(); return null
  }
  async function saveMove(v: Record<string, string>) {
    const c = clean(v, ['qty'])
    if (!c.qty) return 'اكتب الكمية'
    if (c.reason === 'damage') c.qty = -Math.abs(Number(c.qty))
    const res = await supabase.from('stock_movements').insert({ ...c, brand_id: brandId })
    if (res.error) return arabicError(res.error.message)
    await load(); return null
  }
  async function savePrice(v: Record<string, string>) {
    const c = clean(v, ['price'])
    const p = products.find(x => x.id === c.product_id)
    if (p && Number(c.price) / VAT < p.unit_cost) return `السعر بعد خصم الضريبة (${(Number(c.price) / VAT).toFixed(2)}) أقل من التكلفة ${p.unit_cost}`
    const res = await supabase.from('customer_prices').upsert({ ...c, brand_id: brandId }, { onConflict: 'account_id,product_id' })
    if (res.error) return arabicError(res.error.message)
    await load(); return null
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>المنتجات والأسعار</h1>
          <p>أسعار البيع شاملة الضريبة 15%. ربح البوكس = السعر ÷ 1.15 ناقص التكلفة. الهامش = الربح ÷ السعر شامل الضريبة</p>
        </div>
        {canEdit && <div className="row-actions">
          {tab === 'products' && <button className="btn btn-sm" onClick={() => setModal({ kind: 'product' })}>+ منتج جديد</button>}
          {tab === 'prices' && <button className="btn btn-sm" onClick={() => setModal({ kind: 'price' })}>+ سعر خاص</button>}
          {tab !== 'prices' && <button className="btn-secondary btn-sm" onClick={() => setModal({ kind: 'move', row: { move_date: new Date().toISOString().slice(0, 10), reason: 'purchase' } })}>+ حركة مخزون</button>}
        </div>}
      </header>

      <nav className="tabs" aria-label="أقسام المنتجات">
        {TABS.map(([k, l]) => <button key={k} className={'tab' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>{l}</button>)}
      </nav>

      {error && <div className="msg err">تعذر تحميل البيانات: {error}</div>}
      {loading ? <div className="loading">جاري التحميل...</div> : (<>

      {tab === 'products' && (
        <section className="pgrid">
          {products.length === 0 && <div className="card empty">لا توجد منتجات</div>}
          {products.map(p => {
            const minP = p.min_price || 0, retail = p.retail_price || 0
            const ourMin = unitProfit(minP, p.unit_cost), ourRetail = unitProfit(retail, p.unit_cost)
            const shop = retail - minP, vatAtMin = minP - minP / VAT
            const q = stock[p.id] || 0, ro = p.min_stock || 0, low = q <= ro
            const w = (v: number) => `${retail ? Math.max(0, v / retail * 100) : 0}%`
            return (
              <div className="card product" key={p.id}>
                {productImg(p.name, p.sku) && <div className="product-hero"><img src={productImg(p.name, p.sku)!} alt={p.name} loading="lazy" /></div>}
                <div className="card-head">
                  <h2>{p.name}</h2>
                  <span className="code-tag">{p.sku}</span>
                </div>
                <div className="mrow">
                  <div><small>التكلفة</small><b>{sar2(p.unit_cost)}</b></div>
                  <div><small>حد الجملة</small><b>{sar2(minP)}</b></div>
                  <div><small>المستهلك</small><b>{sar2(retail)}</b></div>
                  <div><small>الكرتون</small><b>{num(p.pieces_per_carton || 0)} بوكس</b></div>
                </div>
                <table className="mini-table"><tbody>
                  <tr><td>ربحنا بسعر الجملة الأدنى</td><td>{sar2(ourMin)}</td><td>{pct(minP ? ourMin / minP : 0)}</td></tr>
                  <tr><td>ربحنا لو بعنا بسعر المستهلك</td><td>{sar2(ourRetail)}</td><td>{pct(retail ? ourRetail / retail : 0)}</td></tr>
                  <tr><td>ربح المحل (المستهلك ناقص الجملة)</td><td>{sar2(shop)}</td><td>{pct(retail ? shop / retail : 0)}</td></tr>
                </tbody></table>
                <div>
                  <div className="ladder" role="img" aria-label="توزيع سعر المستهلك">
                    <i className="s-cost" style={{ width: w(p.unit_cost) }} />
                    <i className="s-our" style={{ width: w(ourMin) }} />
                    <i className="s-vat" style={{ width: w(vatAtMin) }} />
                    <i className="s-shop" style={{ width: w(shop) }} />
                  </div>
                  <div className="ladder-key"><span><i className="s-cost" />التكلفة</span><span><i className="s-our" />ربحنا</span><span><i className="s-vat" />الضريبة</span><span><i className="s-shop" />ربح المحل</span></div>
                </div>
                <div>
                  <div className="stock-line"><span>المخزون المتاح</span><strong className={low ? 'neg-text' : ''}>{num(q)} بوكس{p.pieces_per_carton ? <> · {num(Math.floor(q / p.pieces_per_carton))} كرتون</> : null}</strong></div>
                  <div className={'bar' + (low ? ' bad' : '')}><div style={{ width: `${Math.min(100, ro ? q / (ro * 4) * 100 : 100)}%` }} /></div>
                  {low && <div className="msg err" style={{ marginTop: 8 }}>المخزون عند حد إعادة الطلب ({num(ro)}) أو أقل. اطلب كمية جديدة.</div>}
                  {!low && <small className="muted">حد إعادة الطلب {num(ro)} بوكس</small>}
                </div>
                {canEdit && <button className="btn-secondary btn-sm" onClick={() => setModal({ kind: 'product', row: p })}>تعديل المنتج</button>}
              </div>
            )
          })}
        </section>
      )}

      {tab === 'prices' && (
        <section className="card">
          <div className="card-head"><h2>أسعار العملاء الخاصة</h2><span className="muted">{num(priceRows.length)} عميل</span></div>
          <p className="muted" style={{ margin: 0 }}>العميل بدون سعر خاص يأخذ الحد الأدنى للجملة. الأحمر أقل من التكلفة، والبرتقالي تحت الحد الأدنى (استثناء).</p>
          {priceRows.length === 0 ? <div className="empty">لا توجد أسعار خاصة</div> : (
            <div className="scroll"><table className="stack">
              <thead><tr><th>العميل</th>{products.map(p => <th key={p.id}>{prodName(p.id)}: السعر · ربحنا · الهامش</th>)}<th>ملاحظة</th></tr></thead>
              <tbody>{priceRows.map(r => (
                <tr key={r.account_id}>
                  <td data-l="العميل"><strong>{r.name}</strong></td>
                  {products.map(p => {
                    const it = r.items[p.id]
                    if (!it) return <td key={p.id} data-l={prodName(p.id)} className="muted">الحد الأدنى {sar2(p.min_price || 0)}</td>
                    const pf = unitProfit(it.price, p.unit_cost)
                    const cls = pf < 0 ? 'pill at_risk' : it.price < (p.min_price || 0) ? 'pill declining' : 'pill st-active'
                    return (
                      <td key={p.id} data-l={prodName(p.id)}>
                        <span className={cls}>{sar2(it.price)}</span> <span className="nowrap">{sar2(pf)} · {pct(pf / it.price)}</span>
                        {canEdit && <button className="link-action" onClick={() => setModal({ kind: 'price', row: it })}>تعديل</button>}
                      </td>
                    )
                  })}
                  <td data-l="ملاحظة"><small className="muted">{Object.values(r.items).map(x => x.note).filter(Boolean).join(' · ')}</small></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </section>
      )}

      {tab === 'moves' && (
        <section className="card">
          <div className="card-head"><h2>حركات المخزون</h2></div>
          <p className="muted" style={{ margin: 0 }}>المخزون المتاح = مجموع الحركات ناقص الكميات في الطلبات غير الملغاة</p>
          {moves.length === 0 ? <div className="empty">لا توجد حركات بعد</div> : (
            <div className="scroll"><table className="stack">
              <thead><tr><th>التاريخ</th><th>المنتج</th><th>النوع</th><th>الكمية</th><th>ملاحظة</th></tr></thead>
              <tbody>{moves.map(m => (
                <tr key={m.id}><td data-l="التاريخ">{m.move_date}</td><td data-l="المنتج">{prodName(m.product_id)}</td>
                  <td data-l="النوع">{REASONS.find(r => r[0] === m.reason)?.[1]}</td><td data-l="الكمية" className={m.qty < 0 ? 'neg-text' : ''}>{num(m.qty)}</td><td data-l="ملاحظة">{m.note || '-'}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </section>
      )}
      </>)}

      {modal?.kind === 'product' && <FormModal title={modal.row ? 'تعديل منتج' : 'منتج جديد'} fields={productFields} initial={modal.row} onSubmit={saveProduct} onClose={() => setModal(null)} />}
      {modal?.kind === 'move' && <FormModal title="حركة مخزون" fields={moveFields} initial={modal.row} onSubmit={saveMove} onClose={() => setModal(null)} />}
      {modal?.kind === 'price' && <FormModal title={modal.row ? 'تعديل سعر خاص' : 'سعر خاص لعميل'} fields={priceFields} initial={modal.row} onSubmit={savePrice} onClose={() => setModal(null)} />}
    </>
  )
}
