import { Fragment, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import Dashboard from './Dashboard'
import Marketing from './Marketing'
import Customers from './Customers'
import Products from './Products'
import Orders from './Orders'
import Campaign90 from './Campaign90'
import Visits from './Visits'
import Targets from './Targets'
import Deals from './Deals'
import Reports from './Reports'
import SettingsPage from './Settings'
import LaunchPlan from './LaunchPlan'
import Assistant from './Assistant'
import Collection from './Collection'
import Social from './Social'
import Content from './Content'
import Influencers from './Influencers'
import Tracking from './Tracking'
import Stores from './Stores'
import Topbar from './Topbar'

const NAV = [
  { key: 'dashboard', label: 'لوحة التحكم', ready: true },
  { key: 'marketing', label: 'التسويق', ready: true },
  { key: 'campaign90', label: 'حملة 90 يوم', ready: true },
  { key: 'launch', label: 'خطة الإطلاق والسوشيال', ready: true },
  { key: 'social', label: 'حسابات السوشيال', ready: true },
  { key: 'content', label: 'المحتوى', ready: true },
  { key: 'influencers', label: 'المؤثرون', ready: true },
  { key: 'tracking', label: 'التتبع والتحويلات', ready: true },
  { key: 'stores', label: 'المتاجر والقنوات', ready: true },
  { key: 'accounts', label: 'العملاء', ready: true },
  { key: 'orders', label: 'الطلبات والفواتير', ready: true },
  { key: 'products', label: 'المنتجات والأسعار', ready: true },
  { key: 'collection', label: 'التحصيل', ready: true },
  { key: 'deals', label: 'الصفقات', ready: true },
  { key: 'visits', label: 'الزيارات', ready: true },
  { key: 'targets', label: 'المستهدفات', ready: true },
  { key: 'reports', label: 'التقارير', ready: true },
  { key: 'settings', label: 'الإعدادات', ready: true },
]

type Profile = { full_name: string; role: string; roles: { name_ar: string } | null }

export default function Layout({ session }: { session: Session }) {
  const [page, setPage] = useState('dashboard')
  const [profile, setProfile] = useState<Profile | null>(null)
  const [nonce, setNonce] = useState(0)
  const go = (p: string) => { setPage(p); setNonce(n => n + 1) }

  useEffect(() => {
    supabase.from('profiles').select('full_name, role, roles(name_ar)').eq('id', session.user.id).single()
      .then(({ data }) => setProfile(data as unknown as Profile))
  }, [session.user.id])

  const current = NAV.find(n => n.key === page)!

  return (
    <div className="shell">
      <nav className="side" aria-label="القائمة الرئيسية">
        <div className="logo"><img src="/logo-gold.png" alt="ريزاتش REZACH" /></div>
        <button className="nav-item ai-item" onClick={() => window.dispatchEvent(new Event('open-assistant'))}><span>✧ المساعد الذكي</span></button>
        {NAV.map(n => (
          <button key={n.key} className={'nav-item' + (page === n.key ? ' active' : '')} onClick={() => setPage(n.key)}>
            <span>{n.label}</span>{!n.ready && <span className="soon">قريبا</span>}
          </button>
        ))}
        <div className="user">
          <strong>{profile?.full_name || session.user.email}</strong>
          <span>{profile?.roles?.name_ar || ''}</span>
          <button className="link-btn" onClick={() => supabase.auth.signOut()}>تسجيل الخروج</button>
        </div>
      </nav>
      <main className="main">
        <Topbar name={profile?.full_name || session.user.email || ''} role={profile?.roles?.name_ar || ''} title={current.label} onGo={go} />
        <Fragment key={nonce}>{page === 'dashboard' ? <Dashboard /> : page === 'marketing' ? <Marketing /> : page === 'accounts' ? <Customers /> : page === 'products' ? <Products /> : page === 'orders' ? <Orders /> : page === 'launch' ? <LaunchPlan /> : page === 'campaign90' ? <Campaign90 /> : page === 'collection' ? <Collection /> : page === 'social' ? <Social /> : page === 'content' ? <Content /> : page === 'influencers' ? <Influencers /> : page === 'tracking' ? <Tracking /> : page === 'stores' ? <Stores /> : page === 'visits' ? <Visits /> : page === 'targets' ? <Targets /> : page === 'deals' ? <Deals /> : page === 'reports' ? <Reports /> : page === 'settings' ? <SettingsPage /> : (
          <div className="card">
            <h2>{current.label}</h2>
            <div className="empty">هذي الشاشة تحت البناء، وبتكون جاهزة في المراحل الجاية.</div>
          </div>
        )}</Fragment>
      </main>
      <Assistant />
    </div>
  )
}
