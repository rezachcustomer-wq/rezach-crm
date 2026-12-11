import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import Login from './Login'
import SetPassword from './SetPassword'
import Layout from './Layout'

// رابط الدعوة أو استعادة كلمة المرور يحمل type=invite أو type=recovery
const initialHash = window.location.hash
const cameToSetPassword = /type=(invite|recovery)/.test(initialHash)

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [needPassword, setNeedPassword] = useState(cameToSetPassword)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setReady(true)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'PASSWORD_RECOVERY') setNeedPassword(true)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  if (!ready) return <div className="loading">جاري التحميل...</div>
  if (session && needPassword)
    return <SetPassword onDone={() => { setNeedPassword(false); history.replaceState(null, '', location.pathname) }} />
  if (!session) return <Login />
  return <Layout session={session} />
}
