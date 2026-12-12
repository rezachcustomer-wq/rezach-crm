// صور المنتجات: الصورة محفوظة في web/public/products باسم رمز المنتج SKU
// لإضافة صورة منتج جديد ارفع ملف باسم الرمز، مثل RZ-M.webp
const BY_NAME: Record<string, string> = { 'ريزاتش كبير': 'RZ-L', 'ريزاتش صغير': 'RZ-S' }
const KNOWN = new Set(['RZ-L', 'RZ-S'])

export function productImg(name?: string | null, sku?: string | null) {
  const code = sku && KNOWN.has(sku) ? sku : name ? BY_NAME[name.trim()] : undefined
  return code ? `/products/${code}.webp` : null
}

export function ProductThumb({ name, sku, size = 36 }: { name?: string | null; sku?: string | null; size?: number }) {
  const src = productImg(name, sku)
  const initial = (name || '؟').replace('ريزاتش ', '').trim().charAt(0)
  return (
    <span className="pthumb" style={{ width: size, height: size }} aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" width={size} height={size} /> : <b>{initial}</b>}
    </span>
  )
}

export function ProductName({ name, sku, size = 36, sub }: { name?: string | null; sku?: string | null; size?: number; sub?: React.ReactNode }) {
  return (
    <span className="pname">
      <ProductThumb name={name} sku={sku} size={size} />
      <span className="pname-txt">{name}{sub}</span>
    </span>
  )
}
