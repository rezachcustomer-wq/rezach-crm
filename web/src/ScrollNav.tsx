import { useEffect, useState } from 'react'

// زر طلوع ونزول لصفحات النظام، مستقل عن العمود الجانبي
export default function ScrollNav() {
  const [st, setSt] = useState({ can: false, top: true, bottom: false })
  useEffect(() => {
    const check = () => {
      const el = document.documentElement
      const max = el.scrollHeight - window.innerHeight
      setSt({ can: max > 120, top: window.scrollY < 40, bottom: window.scrollY > max - 40 })
    }
    check()
    window.addEventListener('scroll', check, { passive: true })
    window.addEventListener('resize', check)
    const ro = new ResizeObserver(check)
    ro.observe(document.body)
    return () => { window.removeEventListener('scroll', check); window.removeEventListener('resize', check); ro.disconnect() }
  }, [])
  if (!st.can) return null
  const go = (to: number) => window.scrollTo({ top: to, behavior: 'smooth' })
  return (
    <div className="scroll-nav" role="group" aria-label="التنقل في الصفحة">
      <button type="button" disabled={st.top} onClick={() => go(0)} aria-label="لأعلى الصفحة" title="لأعلى الصفحة">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <button type="button" disabled={st.bottom} onClick={() => go(document.documentElement.scrollHeight)} aria-label="لأسفل الصفحة" title="لأسفل الصفحة">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
    </div>
  )
}
