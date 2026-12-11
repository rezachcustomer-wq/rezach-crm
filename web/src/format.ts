const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

// عزل الأرقام باتجاه LTR داخل النص العربي (U+2066 ... U+2069)
// حتى تظهر 7% وليس %7، ويبقى الرقم ملتصقا بالعملة بمسافة غير قابلة للكسر
const ltr = (s: string) => `\u2066${s}\u2069`
export const money = (n: number) => `${ltr(nf.format(Math.round(n || 0)))}\u00A0ر.س`
export const num = (n: number) => ltr(nf.format(Math.round(n || 0)))
export const pct = (n: number) => ltr(`${Math.round((n || 0) * 100)}%`)

export const iso = (d: Date) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
  return z.toISOString().slice(0, 10)
}

export const daysBetween = (a: string, b: Date = new Date()) =>
  Math.floor((b.getTime() - new Date(a + 'T00:00:00').getTime()) / 86400000)

export type Period = 'today' | 'week' | 'month' | 'year'

// يرجع بداية ونهاية الفترة الحالية والفترة السابقة لها بنفس الطول
export function periodRange(p: Period, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (p === 'week') {
    // الأسبوع يبدأ يوم السبت
    const back = (start.getDay() + 1) % 7
    start.setDate(start.getDate() - back)
  } else if (p === 'month') start.setDate(1)
  else if (p === 'year') start.setMonth(0, 1)
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const len = Math.round((end.getTime() - start.getTime()) / 86400000) + 1
  const prevEnd = new Date(start); prevEnd.setDate(prevEnd.getDate() - 1)
  const prevStart = new Date(prevEnd); prevStart.setDate(prevStart.getDate() - (len - 1))
  return { from: iso(start), to: iso(end), prevFrom: iso(prevStart), prevTo: iso(prevEnd), days: len }
}

export const periodLabel: Record<Period, string> = {
  today: 'اليوم', week: 'هذا الأسبوع', month: 'هذا الشهر', year: 'هذه السنة',
}
export const prevLabel: Record<Period, string> = {
  today: 'بالأمس', week: 'بالأسبوع الماضي', month: 'بالشهر الماضي', year: 'بالسنة الماضية',
}
