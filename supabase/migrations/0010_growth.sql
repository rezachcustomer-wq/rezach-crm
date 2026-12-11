-- 0010: حسابات السوشيال، تقويم المحتوى ومكتبة الأفكار، المؤثرون، تتبع الإعلانات والتحويلات، المتاجر والقنوات
-- القاعدة: كل رقم مصدره واضح (يدوي، استيراد ملف، أو API مختبر). لا يعتبر أي ربط شغال قبل اختباره.

-- =====================================================================
-- 1) حسابات السوشيال وأرقامها
-- =====================================================================
create table if not exists public.social_accounts (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  platform text not null check (platform in ('tiktok','instagram','snapchat','facebook','youtube','x')),
  handle text not null,
  brand_label text not null default 'ريزاتش',
  profile_url text,
  connection text not null default 'manual' check (connection in ('manual','import','api_tested','api_error')),
  last_synced_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (brand_id, platform, handle)
);

-- سطر لكل حساب لكل يوم. المتابعون = العدد في نهاية اليوم. باقي الأرقام = حصيلة اليوم
create table if not exists public.social_stats (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  account_id uuid not null references public.social_accounts(id) on delete cascade,
  stat_date date not null,
  followers int check (followers is null or followers >= 0),
  views bigint not null default 0 check (views >= 0),
  reach bigint not null default 0 check (reach >= 0),
  engagements bigint not null default 0 check (engagements >= 0),
  shares int not null default 0 check (shares >= 0),
  saves int not null default 0 check (saves >= 0),
  clicks int not null default 0 check (clicks >= 0),
  store_visits int not null default 0 check (store_visits >= 0),
  orders int check (orders is null or orders >= 0),
  revenue numeric(12,2) check (revenue is null or revenue >= 0),
  source text not null default 'manual' check (source in ('manual','import','api')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (account_id, stat_date)
);
create index if not exists social_stats_date_idx on public.social_stats(stat_date);

-- =====================================================================
-- 2) تقويم المحتوى: حالات جديدة وحقول كاملة
-- =====================================================================
alter table public.content_items drop constraint if exists content_items_status_check;
update public.content_items set status = case status when 'writing' then 'preparing' when 'design' then 'preparing' when 'scheduled' then 'ready' else status end
  where status in ('writing','design','scheduled');
alter table public.content_items add constraint content_items_status_check
  check (status in ('idea','preparing','pending_approval','ready','published','analyzed'));
alter table public.content_items drop constraint if exists content_items_platform_check;
alter table public.content_items add constraint content_items_platform_check
  check (platform in ('tiktok','instagram','snapchat','facebook','youtube','x','website','whatsapp','other'));
alter table public.content_items drop constraint if exists content_items_format_check;
alter table public.content_items add constraint content_items_format_check
  check (format in ('post','reel','story','video','carousel','image','ugc','live','article','other'));
alter table public.content_items
  add column if not exists product_id uuid references public.products(id),
  add column if not exists goal text check (goal is null or goal in ('sales','awareness','engagement','traffic','followers','retention','other')),
  add column if not exists audience text,
  add column if not exists script text,
  add column if not exists owner_name text,
  add column if not exists publish_time time,
  add column if not exists media_url text,
  add column if not exists approved_by uuid,
  add column if not exists approved_at timestamptz,
  add column if not exists res_views bigint,
  add column if not exists res_reach bigint,
  add column if not exists res_engagements bigint,
  add column if not exists res_shares int,
  add column if not exists res_saves int,
  add column if not exists res_clicks int,
  add column if not exists res_orders int,
  add column if not exists res_revenue numeric(12,2),
  add column if not exists res_notes text;

-- مكتبة: أفكار إبداعية، عبارات تسويقية، سيناريوهات فيديو
create table if not exists public.content_library (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  kind text not null check (kind in ('idea','phrase','script')),
  title text not null,
  body text not null,
  platform text,
  product_id uuid references public.products(id),
  tags text,
  used_count int not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- =====================================================================
-- 3) المؤثرون: حقول التقييم والنتائج
-- =====================================================================
alter table public.influencers drop constraint if exists influencers_platform_check;
alter table public.influencers add constraint influencers_platform_check
  check (platform in ('tiktok','snapchat','instagram','facebook','x','youtube','other'));
alter table public.influencers
  add column if not exists city text,
  add column if not exists audience text,
  add column if not exists engagement_rate numeric(6,2) check (engagement_rate is null or engagement_rate between 0 and 100);
alter table public.influencer_deals
  add column if not exists product_id uuid references public.products(id),
  add column if not exists agreed_date date,
  add column if not exists video_url text,
  add column if not exists views bigint not null default 0,
  add column if not exists clicks int not null default 0,
  add column if not exists rating int check (rating is null or rating between 1 and 5);

-- =====================================================================
-- 4) تتبع الإعلانات والتحويلات
-- =====================================================================
create table if not exists public.tracking_setups (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  kind text not null check (kind in ('meta_pixel','tiktok_pixel','snap_pixel','ga4','gtm','utm')),
  public_id text,           -- معرف عام مثل رقم البكسل أو G-XXXX، ليس سرا
  installed_on text,        -- مكان التركيب: سلة، زد، متجر مستقل
  status text not null default 'not_set' check (status in ('not_set','installed_unverified','receiving','errors')),
  last_event_at timestamptz,
  last_checked_at timestamptz,
  notes text,
  updated_at timestamptz not null default now(),
  unique (brand_id, kind)
);

create table if not exists public.tracking_events (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  kind text not null check (kind in ('meta_pixel','tiktok_pixel','snap_pixel','ga4')),
  event_date date not null,
  event_name text not null check (event_name in ('ViewContent','AddToCart','InitiateCheckout','Purchase')),
  event_count int not null default 0 check (event_count >= 0),
  event_value numeric(12,2),
  source text not null default 'import' check (source in ('manual','import','api')),
  created_at timestamptz not null default now(),
  unique (brand_id, kind, event_date, event_name)
);

create table if not exists public.tracking_issues (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  kind text not null,
  found_on date not null default ((now() at time zone 'Asia/Riyadh')::date),
  severity text not null default 'warning' check (severity in ('critical','warning','info')),
  issue text not null,
  resolved_at timestamptz,
  resolution text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- مصدر الطلب
alter table public.sales_orders
  add column if not exists channel text check (channel is null or channel in
    ('tiktok','snapchat','instagram','facebook','google','youtube','x','influencer','whatsapp','direct','wholesale','delivery_app','other')),
  add column if not exists store_channel text,
  add column if not exists utm_source text,
  add column if not exists utm_medium text,
  add column if not exists utm_campaign text,
  add column if not exists influencer_id uuid references public.influencers(id);
-- الطلبات الحالية كلها لعملاء جملة عن طريق المندوب، فمصدرها معروف
update public.sales_orders o set channel = 'wholesale'
  from public.accounts a where a.id = o.account_id and o.channel is null and a.customer_type <> 'b2c';

-- =====================================================================
-- 5) المتاجر وقنوات البيع
-- =====================================================================
create table if not exists public.store_channels (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  kind text not null check (kind in ('salla','zid','custom','hungerstation','jahez','keeta','ninja','whatsapp')),
  name text not null,
  mode text not null default 'import' check (mode in ('api','import','manual')),
  status text not null default 'not_connected' check (status in ('not_connected','import_ready','api_tested','api_error')),
  store_url text,
  last_import_at timestamptz,
  last_tested_at timestamptz,
  notes text,
  updated_at timestamptz not null default now(),
  unique (brand_id, kind)
);

create table if not exists public.store_stats (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  channel_id uuid not null references public.store_channels(id) on delete cascade,
  stat_date date not null,
  orders int not null default 0 check (orders >= 0),
  gross_sales numeric(12,2) not null default 0 check (gross_sales >= 0),
  visits int check (visits is null or visits >= 0),
  units int check (units is null or units >= 0),
  cancellations int not null default 0 check (cancellations >= 0),
  returns int not null default 0 check (returns >= 0),
  return_value numeric(12,2) not null default 0 check (return_value >= 0),
  source text not null default 'import' check (source in ('manual','import','api')),
  created_at timestamptz not null default now(),
  unique (channel_id, stat_date)
);

create table if not exists public.store_traffic (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  channel_id uuid not null references public.store_channels(id) on delete cascade,
  stat_date date not null,
  traffic_source text not null,
  visits int not null default 0 check (visits >= 0),
  orders int not null default 0 check (orders >= 0),
  sales numeric(12,2) not null default 0 check (sales >= 0),
  unique (channel_id, stat_date, traffic_source)
);

create table if not exists public.store_product_stats (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  channel_id uuid not null references public.store_channels(id) on delete cascade,
  stat_date date not null,
  product_name text not null,
  units int not null default 0 check (units >= 0),
  sales numeric(12,2) not null default 0 check (sales >= 0),
  unique (channel_id, stat_date, product_name)
);

-- =====================================================================
-- 6) الحماية والصلاحيات وسجل التدقيق
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['social_accounts','social_stats','content_library','tracking_setups','tracking_events','tracking_issues','store_channels','store_stats','store_traffic','store_product_stats']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists g_read on public.%I', t);
    execute format('drop policy if exists g_write on public.%I', t);
    execute format('drop policy if exists g_update on public.%I', t);
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t, t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  -- المحتوى والسوشيال: فريق المحتوى يقرأ ويضيف، الحذف ممنوع (الحذف بإخفاء السطر)
  foreach t in array array['social_accounts','social_stats','content_library']
  loop
    execute format('create policy g_read on public.%I for select using (public.is_content())', t);
    execute format('create policy g_write on public.%I for insert with check (public.is_content())', t);
    execute format('create policy g_update on public.%I for update using (public.is_content()) with check (public.is_content())', t);
  end loop;
  -- التتبع والمتاجر: التسويق والإدارة
  foreach t in array array['tracking_setups','tracking_events','tracking_issues','store_channels','store_stats','store_traffic','store_product_stats']
  loop
    execute format('create policy g_read on public.%I for select using (public.is_marketing())', t);
    execute format('create policy g_write on public.%I for insert with check (public.is_marketing())', t);
    execute format('create policy g_update on public.%I for update using (public.is_marketing()) with check (public.is_marketing())', t);
  end loop;
end $$;

do $$
declare t text;
begin
  foreach t in array array['social_accounts','content_library','tracking_setups','store_channels']
  loop
    execute format('drop trigger if exists %I_updated on public.%I', t, t);
    execute format('create trigger %I_updated before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

-- إعادة الاستيراد لنفس اليوم تستبدل الأرقام، فنسمح بحذف أسطر الأرقام اليومية فقط
do $$
declare t text;
begin
  foreach t in array array['social_stats','tracking_events','store_stats','store_traffic','store_product_stats']
  loop
    execute format('drop policy if exists g_delete on public.%I', t);
    execute format('create policy g_delete on public.%I for delete using (public.is_marketing())', t);
  end loop;
end $$;

-- =====================================================================
-- 7) البيانات الأولية: المنصات والقنوات بحالة "غير مربوط"
-- =====================================================================
insert into public.social_accounts (brand_id, platform, handle, profile_url)
select b.id, v.p, v.h, v.u from (select id from public.brands order by created_at limit 1) b,
(values ('tiktok','rezach.chocolate','https://www.tiktok.com/@rezach.chocolate')) v(p, h, u)
on conflict do nothing;

insert into public.tracking_setups (brand_id, kind)
select b.id, k from (select id from public.brands order by created_at limit 1) b,
unnest(array['meta_pixel','tiktok_pixel','snap_pixel','ga4','gtm','utm']) k
on conflict do nothing;

insert into public.store_channels (brand_id, kind, name, mode)
select b.id, v.k, v.n, v.m from (select id from public.brands order by created_at limit 1) b,
(values ('salla','سلة','import'), ('zid','زد','import'), ('custom','متجر مستقل','import'),
        ('hungerstation','هنقرستيشن','import'), ('jahez','جاهز','import'), ('keeta','كيتا','import'),
        ('ninja','نينجا','import'), ('whatsapp','واتساب للأعمال','manual')) v(k, n, m)
on conflict do nothing;

-- رقم البداية من ملف التسليم: تيك توك 6 متابعين بتاريخ 11 ديسمبر 2026
insert into public.social_stats (brand_id, account_id, stat_date, followers, source)
select a.brand_id, a.id, date '2026-12-11', 6, 'manual'
from public.social_accounts a where a.platform = 'tiktok' and a.handle = 'rezach.chocolate'
on conflict (account_id, stat_date) do nothing;
