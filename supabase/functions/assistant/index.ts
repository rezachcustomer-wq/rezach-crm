// المساعد الذكي لنظام ريزاتش: يبني لقطة من بيانات النظام بصلاحيات المستخدم نفسه (RLS)
// ثم يرسل السؤال إلى Claude من Anthropic. المفتاح يبقى سرا في Supabase (ANTHROPIC_API_KEY) ولا يصل للمتصفح.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const r2 = (x: unknown) => Math.round((Number(x) || 0) * 100) / 100
const VAT = 1.15

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const key = Deno.env.get('ANTHROPIC_API_KEY')
  const model = Deno.env.get('ANTHROPIC_MODEL') || 'claude-sonnet-5-5'

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
  })
  const { data: u } = await sb.auth.getUser()
  if (!u?.user) return json({ error: 'UNAUTHORIZED' }, 401)

  const body = await req.json().catch(() => ({}))
  const mode = body.mode === 'marketing' ? 'marketing' : 'sales'
  const msgs = (Array.isArray(body.messages) ? body.messages : []).slice(-10)
    .filter((m: { role: string; content: string }) => m && typeof m.content === 'string' && m.content.length < 4000)

  // لقطة البيانات
  const today = new Date().toISOString().slice(0, 10)
  const [acc, ord, prof, prods, stock, cps, stats, deals, plan, bal] = await Promise.all([
    sb.from('accounts').select('id, legal_name, region_label, relation, branches_count, abc_class, abc_manual, last_order_at'),
    sb.from('sales_orders').select('id, order_no, account_id, order_date, status, total, order_items(qty, unit_price, products(name))').neq('status', 'cancelled'),
    sb.from('order_profit').select('order_id, profit, margin'),
    sb.from('products').select('id, sku, name, unit_cost, min_price, retail_price, pieces_per_carton, min_stock'),
    sb.from('product_stock').select('product_id, available'),
    sb.from('customer_prices').select('account_id, product_id, price'),
    sb.from('campaign_stats').select('spend, revenue, conversions, campaigns(platform, name)'),
    sb.from('influencer_deals').select('cost, revenue, orders, status'),
    sb.from('marketing_settings').select('key, value'),
    sb.from('order_balance').select('order_id, account_id, paid, due, due_date, days_overdue, pay_status'),
  ])
  const balRows = (bal.data || []) as { order_id: string; account_id: string; paid: number; due: number; due_date: string; days_overdue: number }[]
  const balMap = new Map(balRows.map(b => [b.order_id, b]))
  const pm = new Map((prof.data || []).map((p: { order_id: string; profit: number }) => [p.order_id, Number(p.profit)]))
  const orders = (ord.data || []) as { id: string; order_no: string; account_id: string; order_date: string; total: number; order_items: { qty: number; unit_price: number; products: { name: string } | null }[] }[]
  const products = (prods.data || []) as { id: string; sku: string; name: string; unit_cost: number; min_price: number; retail_price: number; pieces_per_carton: number; min_stock: number }[]
  const stockMap = new Map((stock.data || []).map((s: { product_id: string; available: number }) => [s.product_id, Number(s.available)]))
  const accName = new Map((acc.data || []).map((a: { id: string; legal_name: string }) => [a.id, a.legal_name]))
  const days = (d: string) => Math.round((Date.parse(today) - Date.parse(d)) / 864e5)

  const customers = ((acc.data || []) as { id: string; legal_name: string; region_label: string; relation: string; branches_count: number; abc_class: string; abc_manual: string; last_order_at: string }[])
    .map(a => {
      const os = orders.filter(o => o.account_id === a.id)
      const sales = os.reduce((s, o) => s + Number(o.total), 0), profit = os.reduce((s, o) => s + (pm.get(o.id) || 0), 0)
      return {
        name: a.legal_name, region: a.region_label, status: a.relation, branches: a.branches_count, abc: a.abc_manual || a.abc_class,
        orders: os.length, salesSAR: r2(sales), profitSAR: r2(profit), marginPct: sales ? r2(profit / sales * 100) : null,
        unpaidSAR: r2(balRows.filter(b => b.account_id === a.id).reduce((s, b) => s + Number(b.due), 0)), lastOrder: a.last_order_at, daysSinceLastOrder: a.last_order_at ? days(a.last_order_at) : null,
        specialPrices: (cps.data || []).filter((c: { account_id: string }) => c.account_id === a.id)
          .map((c: { product_id: string; price: number }) => ({ product: products.find(p => p.id === c.product_id)?.name, price: Number(c.price) })),
      }
    })
  const totalSales = orders.reduce((s, o) => s + Number(o.total), 0), totalProfit = orders.reduce((s, o) => s + (pm.get(o.id) || 0), 0)
  const byMonth: Record<string, { sales: number; profit: number }> = {}
  for (const o of orders) { const m = o.order_date.slice(0, 7); const e = byMonth[m] || (byMonth[m] = { sales: 0, profit: 0 }); e.sales = r2(e.sales + Number(o.total)); e.profit = r2(e.profit + (pm.get(o.id) || 0)) }
  const unit = (p: { unit_cost: number; retail_price: number }) => { const pf = Number(p.retail_price) / VAT - Number(p.unit_cost); return { profit: r2(pf), breakEvenROAS: pf > 0 ? r2(Number(p.retail_price) / pf) : null } }
  const spend: Record<string, { spend: number; revenue: number; orders: number }> = {}
  for (const s of (stats.data || []) as unknown as { spend: number; revenue: number; conversions: number; campaigns: { platform: string } | null }[]) {
    const k = s.campaigns?.platform || 'other'; const e = spend[k] || (spend[k] = { spend: 0, revenue: 0, orders: 0 }); e.spend += Number(s.spend); e.revenue += Number(s.revenue); e.orders += Number(s.conversions)
  }
  for (const d of (deals.data || []) as { cost: number; revenue: number; orders: number; status: string }[]) if (d.status !== 'cancelled') {
    const e = spend.influencers || (spend.influencers = { spend: 0, revenue: 0, orders: 0 }); e.spend += Number(d.cost); e.revenue += Number(d.revenue); e.orders += Number(d.orders)
  }

  const snapshot = {
    today, currency: 'SAR',
    rules: 'أسعار البيع وإجمالي الفواتير شاملة ضريبة 15%. التكلفة قبل الضريبة. الربح = السعر ÷ 1.15 − التكلفة. الهامش = الربح ÷ إجمالي الفاتورة شامل الضريبة. الحد الأدنى لطلب الجملة 500 ر.س. لا خصومات على طلبات المندوب. العميل غير نشط بعد 20 يوم بلا طلب. المرجع الرسمي للفواتير والمديونية أونكس برو.',
    totals: { salesSAR: r2(totalSales), profitSAR: r2(totalProfit), marginPct: totalSales ? r2(totalProfit / totalSales * 100) : 0, collectedSAR: r2(balRows.reduce((s, b) => s + Number(b.paid), 0)), unpaidSAR: r2(balRows.reduce((s, b) => s + Number(b.due), 0)), overdueSAR: r2(balRows.filter(b => b.days_overdue > 0).reduce((s, b) => s + Number(b.due), 0)), note: 'المتبقي بعد الدفعات المسجلة في شاشة التحصيل' },
    products: products.map(p => ({ name: p.name, sku: p.sku, cost: Number(p.unit_cost), minWholesalePrice: Number(p.min_price), retail: Number(p.retail_price), perCarton: p.pieces_per_carton, stock: stockMap.get(p.id) ?? null, reorderLevel: p.min_stock, ...unit(p) })),
    customersWithOrders: customers.filter(c => c.orders > 0),
    customersCount: { total: customers.length, customers: customers.filter(c => c.status === 'customer').length, prospects: customers.filter(c => c.status === 'prospect').length },
    salesByMonth: byMonth,
    openInvoices: orders.filter(o => Number(balMap.get(o.id)?.due ?? o.total) > 0.005).map(o => { const b = balMap.get(o.id); return { no: o.order_no, customer: accName.get(o.account_id), date: o.order_date, daysOld: days(o.order_date), totalSAR: r2(o.total), paidSAR: r2(b?.paid), dueSAR: r2(b?.due ?? o.total), dueDate: b?.due_date, daysOverdue: b?.days_overdue ?? 0 } }),
    marketing: { spendByPlatform: spend, plan: (plan.data || []).find((x: { key: string }) => x.key === 'plan')?.value || null, budgetCapSAR: 15500 },
  }

  const sys = mode === 'marketing'
    ? `أنت خبير تسويق رقمي وسوشيال ميديا لعلامة ريزاتش في السعودية: علب شوكولاتة إيطالية فاخرة، بوكس كبير 125 ريال وصغير 49 ريال للمستهلك شامل الضريبة. شعار العلامة: «ريزاتش.. حضور يليق بالذوق الرفيع». تخاطب محمد مدير المبيعات والتسويق.
القواعد: لهجة سعودية بيضاء بسيطة للنصوص الإعلانية، وعربية واضحة مختصرة في الشرح. لا خصومات ولا أكواد خصم. الإفصاح أن المحتوى إعلان. صناع المحتوى بترخيص «موثوق». لا مقارنة مع علامات أخرى. لا ادعاءات صحية. الربح قبل المظاهر: لا تقترح صرفا فوق حد التعادل إلا بمبرر. لا تخترع أرقاما، وإذا البيانات ما تكفي قل ذلك. إجابات عملية مرقمة وقصيرة بدون نجوم أو رموز تنسيق.`
    : `أنت مستشار مبيعات وتحليل أرباح لشركة ريزاتش (علب شوكولاتة إيطالية) في السعودية، وتخاطب مديرها محمد.
القواعد: عربية بسيطة مختصرة بلهجة سعودية بيضاء. ابدأ بالمعلومة المهمة. جمل قصيرة بدون نجوم أو رموز تنسيق. اعتمد فقط على البيانات أدناه ولا تخترع أرقاما، وإذا ما تكفي قل ذلك ووضح وش لازم يتسجل. اذكر الربح بالريال والهامش كنسبة منفصلة. نبه إذا سعر عميل قريب من الحد الأدنى أو تحته. لا تجامل: إذا الفكرة ضعيفة قل السبب. لا خصومات. توصيات عملية مرقمة مربوطة بالأرقام وأثرها على الربح. لا تنفذ أي تعديل، فقط اقترح.`

  // النسخة المجانية: ترجع التعليمات والبيانات فقط، والسؤال يُفتح في Claude.ai باشتراك المستخدم
  if (body.export) return json({ prompt: sys + '\n\nبيانات النظام الحالية (JSON):\n' + JSON.stringify(snapshot) })
  if (!key) return json({ error: 'NO_KEY' }, 503)

  const messages = msgs.map((m: { role: string; content: string }) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }))
  while (messages.length && messages[0].role !== 'user') messages.shift()
  if (!messages.length) return json({ error: 'EMPTY' }, 400)

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      temperature: 0.4,
      system: sys + '\n\nبيانات النظام الحالية (JSON):\n' + JSON.stringify(snapshot),
      messages,
    }),
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) return json({ error: res.status === 429 ? 'RATE_LIMIT' : (res.status === 401 || /credit/i.test(out?.error?.message || '') ? 'BAD_KEY' : 'AI_ERROR'), detail: out?.error?.message || res.statusText }, res.status === 429 ? 429 : 502)
  const text = (out?.content || []).map((p: { type: string; text?: string }) => p.type === 'text' ? p.text || '' : '').join('').trim()
  return json({ text: text || 'ما قدرت أطلع إجابة. جرب تعيد صياغة السؤال.' })
})
