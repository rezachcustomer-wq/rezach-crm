-- =====================================================================
-- نظام ريزاتش: وحدة التسويق
-- الحملات ونتائجها اليومية، الميزانيات، المؤثرون واتفاقياتهم، تقويم المحتوى
-- المؤشرات: ROAS = الإيراد ÷ المصروف، CPA = المصروف ÷ عدد الطلبات
-- =====================================================================

-- ---------- أدوار جديدة: مسؤول التسويق ومسؤول المحتوى ----------
alter table public.roles drop constraint if exists roles_code_check;
alter table public.roles add constraint roles_code_check
  check (code in ('admin','manager','rep','accountant','marketing','content'));
insert into public.roles(code, name_ar) values
  ('marketing','مسؤول التسويق'), ('content','مسؤول المحتوى')
on conflict (code) do nothing;

create or replace function public.is_marketing()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','manager','marketing'), false)
$$;

create or replace function public.is_content()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','manager','marketing','content'), false)
$$;

-- ---------- ربط الطلبات بالكوبون (لنسب طلبات سلة للحملة أو المؤثر) ----------
alter table public.sales_orders add column if not exists coupon_code text;
create index if not exists sales_orders_coupon_idx on public.sales_orders(upper(coupon_code));

-- ---------- الميزانيات: لكل منصة وشهر ----------
create table public.marketing_budgets (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  platform text not null check (platform in ('tiktok','snapchat','meta','google','x','influencers','other')),
  month date not null check (extract(day from month) = 1),
  amount numeric(12,2) not null default 0 check (amount >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand_id, platform, month)
);

-- ---------- الحملات ----------
create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  name text not null,
  platform text not null check (platform in ('tiktok','snapchat','meta','google','x','other')),
  objective text check (objective in ('sales','awareness','traffic','leads','other')),
  start_date date not null,
  end_date date,
  budget numeric(12,2) not null default 0 check (budget >= 0),
  coupon_code text,
  status text not null default 'active' check (status in ('planned','active','paused','ended')),
  notes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (end_date is null or end_date >= start_date)
);
create index campaigns_dates_idx on public.campaigns(start_date, end_date);

-- نتائج الحملة: سطر لكل يوم (أو لكل فترة تصدير)
create table public.campaign_stats (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  stat_date date not null,
  spend numeric(12,2) not null default 0 check (spend >= 0),
  impressions bigint not null default 0 check (impressions >= 0),
  clicks bigint not null default 0 check (clicks >= 0),
  conversions int not null default 0 check (conversions >= 0),
  revenue numeric(12,2) not null default 0 check (revenue >= 0),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (campaign_id, stat_date)
);
create index campaign_stats_date_idx on public.campaign_stats(stat_date);

-- ---------- المؤثرون ----------
create table public.influencers (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  name text not null,
  platform text not null check (platform in ('tiktok','snapchat','instagram','x','youtube','other')),
  profile_url text,
  followers int check (followers is null or followers >= 0),
  phone text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- اتفاقيات المؤثرين: كل إعلان أو نشر
create table public.influencer_deals (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  influencer_id uuid not null references public.influencers(id) on delete cascade,
  publish_date date not null,
  cost numeric(12,2) not null default 0 check (cost >= 0),
  coupon_code text,
  orders int not null default 0 check (orders >= 0),
  revenue numeric(12,2) not null default 0 check (revenue >= 0),
  status text not null default 'agreed' check (status in ('agreed','published','cancelled')),
  notes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index influencer_deals_date_idx on public.influencer_deals(publish_date);

-- ---------- تقويم المحتوى ----------
create table public.content_items (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  title text not null,
  platform text not null check (platform in ('tiktok','snapchat','instagram','x','youtube','website','other')),
  format text not null default 'post' check (format in ('post','reel','story','video','article','other')),
  publish_date date not null,
  status text not null default 'idea' check (status in ('idea','writing','design','scheduled','published')),
  caption text,
  link text,
  campaign_id uuid references public.campaigns(id) on delete set null,
  owner_id uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index content_items_date_idx on public.content_items(publish_date);

-- ---------- المشغلات: آخر تعديل وسجل التدقيق ----------
do $$
declare t text;
begin
  foreach t in array array['marketing_budgets','campaigns','influencers','influencer_deals','content_items']
  loop
    execute format('create trigger %I_updated before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
  foreach t in array array['marketing_budgets','campaigns','campaign_stats','influencers','influencer_deals','content_items']
  loop
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t, t);
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ---------- الصلاحيات ----------
-- التسويق: المدير ومسؤول التسويق يقرؤون ويعدلون. المندوب والمحاسب لا يرون الحملات.
create policy mk_all on public.marketing_budgets for all using (public.is_marketing()) with check (public.is_marketing());
create policy mk_read on public.campaigns for select using (public.is_content() and deleted_at is null);
create policy mk_write on public.campaigns for insert with check (public.is_marketing());
create policy mk_update on public.campaigns for update using (public.is_marketing());
create policy mk_all on public.campaign_stats for all using (public.is_marketing()) with check (public.is_marketing());
create policy mk_read on public.influencers for select using (public.is_marketing() and deleted_at is null);
create policy mk_write on public.influencers for insert with check (public.is_marketing());
create policy mk_update on public.influencers for update using (public.is_marketing());
create policy mk_all on public.influencer_deals for all using (public.is_marketing()) with check (public.is_marketing());
-- المحتوى: مسؤول المحتوى يضيف ويعدل التقويم
create policy ct_read on public.content_items for select using (public.is_content() and deleted_at is null);
create policy ct_write on public.content_items for insert with check (public.is_content());
create policy ct_update on public.content_items for update using (public.is_content());

grant select, insert, update, delete on public.marketing_budgets, public.campaigns, public.campaign_stats,
  public.influencers, public.influencer_deals, public.content_items to authenticated;

-- صلاحيات الأدوار الجديدة في جدول الصلاحيات
insert into public.role_permissions(role_code, module, can_view, can_add, can_edit, can_delete, can_approve, can_export)
values
  ('marketing','marketing', true, true, true, false, false, true),
  ('content','content', true, true, true, false, false, false)
on conflict do nothing;
