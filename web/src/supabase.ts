import { createClient } from '@supabase/supabase-js'

// المفتاح العام (publishable) آمن في المتصفح لأن الحماية RLS مفعلة على كل الجداول.
// لا يوضع هنا أبدا مفتاح secret أو service_role.
const URL = 'https://saowuypjoyvhoacfgbkm.supabase.co'
const KEY = 'sb_publishable_sYZNBURo1JjfHNsTI0krPQ_7Y_7sUcv'

export const supabase = createClient(URL, KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})
