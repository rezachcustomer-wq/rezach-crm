-- =====================================================================
-- نظام ريزاتش: قاعدة البيانات، الإصدار الأول
-- 32 جدولا + الصلاحيات (RLS) + سجل التدقيق + حساب حالات العملاء
-- =====================================================================

-- ---------- دوال مساعدة عامة ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- =====================================================================
-- 1) الأساس
-- =====================================================================
create table public.brands (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  name_en text,
  logo_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.regions (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table public.cities (
  id uuid primary key default gen_random_uuid(),
  region_id uuid not null references public.regions(id),
  name text not null,
  created_at timestamptz not null default now(),
  unique (region_id, name)
);

create table public.settings (
  brand_id uuid primary key references public.brands(id),
  days_declining int not null default 20,
  days_at_risk int not null default 40,
  days_stopped int not null default 60,
  new_customer_days int not null default 30,
  decline_ratio numeric(4,2) not null default 0.50,
  abc_a_cutoff numeric(4,2) not null default 0.80,
  abc_b_cutoff numeric(4,2) not null default 0.95,
  abc_window_days int not null default 90,
  overdue_alert_days int not null default 60,
  work_days int[] not null default array[6,0,1,2,3,4], -- السبت إلى الخميس (0 = الأحد)
  updated_at timestamptz not null default now()
);

-- =====================================================================
-- 2) المستخدمون والصلاحيات
-- =====================================================================
create table public.roles (
  code text primary key check (code in ('admin','manager','rep','accountant')),
  name_ar text not null
);

create table public.role_permissions (
  role_code text not null references public.roles(code),
  module text not null,
  can_view boolean not null default false,
  can_add boolean not null default false,
  can_edit boolean not null default false,
  can_delete boolean not null default false,
  can_approve boolean not null default false,
  can_export boolean not null default false,
  primary key (role_code, module)
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  brand_id uuid references public.brands(id),
  full_name text not null default '',
  phone text,
  role text not null default 'rep' references public.roles(code),
  region_id uuid references public.regions(id),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  table_name text not null,
  row_id text,
  action text not null,
  old_data jsonb,
  new_data jsonb
);

-- دوال الصلاحيات (تقرأ دور المستخدم الحالي)
create or replace function public.my_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;

create or replace function public.is_manager()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','manager'), false)
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'admin', false)
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select public.my_role() is not null
$$;

-- منع المستخدم من تغيير دوره أو علامته بنفسه
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() and (new.role is distinct from old.role
     or new.brand_id is distinct from old.brand_id
     or new.is_active is distinct from old.is_active) then
    raise exception 'تغيير الدور أو الحالة متاح لمدير النظام فقط';
  end if;
  return new;
end $$;

-- سجل التدقيق العام
create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log(user_id, table_name, row_id, action, old_data, new_data)
  values (
    auth.uid(), tg_table_name,
    coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id', ''),
    lower(tg_op),
    case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

-- =====================================================================
-- 3) العملاء
-- =====================================================================
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  onyx_code text,
  legal_name text not null,
  short_name text,
  phone text check (phone is null or phone ~ '^9665[0-9]{8}$'),
  customer_type text not null default 'b2b' check (customer_type in ('b2b','wholesale','b2c')),
  activity text,
  city_id uuid references public.cities(id),
  district text,
  branches_count int not null default 1,
  owner_id uuid references public.profiles(id),
  credit_limit numeric(12,2) not null default 0,
  payment_method text not null default 'cash' check (payment_method in ('cash','credit','transfer')),
  is_related_party boolean not null default false,
  status text not null default 'new' check (status in ('new','active','declining','at_risk','stopped')),
  high_debt boolean not null default false,
  abc_class text check (abc_class in ('A','B','C')),
  abc_manual text check (abc_manual in ('A','B','C')),
  abc_manual_reason text,
  first_order_at date,
  last_order_at date,
  balance numeric(12,2) not null default 0,
  overdue_amount numeric(12,2) not null default 0,
  max_overdue_days int not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (brand_id, onyx_code)
);
create index accounts_owner_idx on public.accounts(owner_id);
create index accounts_status_idx on public.accounts(status);

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  account_id uuid not null references public.accounts(id) on delete cascade,
  full_name text not null,
  phone text,
  title text,
  is_responsive boolean,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.account_branches (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null,
  city_id uuid references public.cities(id),
  district text,
  manager_name text,
  manager_phone text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.account_notes (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  account_id uuid not null references public.accounts(id) on delete cascade,
  kind text not null default 'note' check (kind in ('note','complaint','call')),
  body text not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.account_social (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  account_id uuid not null references public.accounts(id) on delete cascade,
  platform text not null check (platform in ('instagram','tiktok','snapchat','x','facebook','youtube')),
  url text,
  followers int,
  updated_at timestamptz not null default now()
);

-- =====================================================================
-- 4) المنتجات
-- =====================================================================
create table public.products (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  sku text not null,
  name text not null,
  category text,
  unit_cost numeric(12,2) not null default 0,
  boxes_per_unit int not null default 1 check (boxes_per_unit > 0),
  stock_qty numeric(12,2),
  min_stock numeric(12,2),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (brand_id, sku)
);

create table public.price_lists (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  product_id uuid not null references public.products(id) on delete cascade,
  price_type text not null check (price_type in ('wholesale','retail','corporate')),
  price numeric(12,2) not null check (price >= 0),
  valid_from date not null default current_date,
  created_at timestamptz not null default now(),
  unique (product_id, price_type, valid_from)
);

-- =====================================================================
-- 5) المبيعات
-- =====================================================================
create table public.deal_stages (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  name text not null,
  sort_order int not null,
  is_won boolean not null default false,
  is_lost boolean not null default false
);

create table public.deals (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  account_id uuid not null references public.accounts(id),
  stage_id uuid not null references public.deal_stages(id),
  owner_id uuid references public.profiles(id),
  expected_value numeric(12,2),
  source text,
  lost_reason text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.sales_orders (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  order_no text,
  source text not null check (source in ('rep','salla','other')),
  account_id uuid not null references public.accounts(id),
  rep_id uuid references public.profiles(id),
  order_date date not null default current_date,
  delivery_date date,
  status text not null default 'new' check (status in ('new','preparing','shipping','delivered','cancelled')),
  subtotal numeric(12,2) not null default 0,
  coupon_amount numeric(12,2) not null default 0,
  delivery_cost numeric(12,2) not null default 0,
  total numeric(12,2) generated always as (subtotal - coupon_amount) stored,
  onyx_invoice_no text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (brand_id, source, order_no)
);
create index sales_orders_account_idx on public.sales_orders(account_id, order_date);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  order_id uuid not null references public.sales_orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  qty numeric(12,2) not null check (qty > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  boxes numeric(12,2) not null default 0,
  unit_cost numeric(12,2) not null default 0,
  line_total numeric(12,2) generated always as (qty * unit_price) stored
);

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  account_id uuid not null references public.accounts(id),
  rep_id uuid references public.profiles(id),
  valid_until date,
  status text not null default 'draft' check (status in ('draft','sent','accepted','rejected','expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.quote_items (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  quote_id uuid not null references public.quotes(id) on delete cascade,
  product_id uuid not null references public.products(id),
  qty numeric(12,2) not null check (qty > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0)
);

create table public.returns (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  order_id uuid not null references public.sales_orders(id),
  product_id uuid not null references public.products(id),
  qty numeric(12,2) not null check (qty > 0),
  reason text,
  amount numeric(12,2) not null default 0,
  return_date date not null default current_date,
  created_at timestamptz not null default now()
);

-- =====================================================================
-- 6) الأنشطة والزيارات
-- =====================================================================
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  kind text not null check (kind in ('visit','call','task')),
  account_id uuid references public.accounts(id),
  owner_id uuid references public.profiles(id) default auth.uid(),
  due_at timestamptz,
  status text not null default 'planned' check (status in ('planned','done','cancelled')),
  next_follow_up date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index activities_owner_due_idx on public.activities(owner_id, due_at);

create table public.visit_details (
  activity_id uuid primary key references public.activities(id) on delete cascade,
  brand_id uuid not null references public.brands(id),
  goal text check (goal in ('activate','open_account','grow_basket','collect','pricing_issue')),
  result text check (result in ('ordered','follow_up','refused','absent')),
  stock_cartons numeric(12,2),
  stock_value numeric(12,2),
  fast_items text,
  slow_items text,
  problem text,
  action_taken text,
  photo_url text
);

-- =====================================================================
-- 7) المالية (من أونكس)
-- =====================================================================
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  onyx_invoice_no text not null,
  account_id uuid not null references public.accounts(id),
  invoice_date date not null,
  amount numeric(12,2) not null,
  pay_type text not null default 'credit' check (pay_type in ('cash','credit')),
  due_date date,
  created_at timestamptz not null default now(),
  unique (brand_id, onyx_invoice_no)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  paid_at date not null,
  method text,
  created_at timestamptz not null default now()
);

create table public.aging_snapshots (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  account_id uuid not null references public.accounts(id),
  snapshot_date date not null,
  total_due numeric(12,2) not null default 0,
  d0_30 numeric(12,2) not null default 0,
  d31_60 numeric(12,2) not null default 0,
  d61_90 numeric(12,2) not null default 0,
  d90_plus numeric(12,2) not null default 0,
  unique (account_id, snapshot_date)
);

-- =====================================================================
-- 8) الأهداف
-- =====================================================================
create table public.targets (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  level text not null check (level in ('company','region','product','rep')),
  rep_id uuid references public.profiles(id),
  region_id uuid references public.regions(id),
  product_id uuid references public.products(id),
  period_start date not null,
  period_end date not null,
  amount numeric(12,2) not null default 0,
  boxes numeric(12,2) not null default 0,
  created_at timestamptz not null default now(),
  check (period_end >= period_start)
);

create table public.commission_rules (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  name text not null,
  min_achievement numeric(5,2) not null default 1.00,
  rate numeric(5,4) not null default 0,
  status text not null default 'draft' check (status in ('draft','approved')),
  approved_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- =====================================================================
-- 9) التشغيل
-- =====================================================================
create table public.alerts (
  id bigint generated always as identity primary key,
  brand_id uuid not null references public.brands(id),
  kind text not null,
  account_id uuid references public.accounts(id),
  invoice_id uuid references public.invoices(id),
  recipient_id uuid references public.profiles(id),
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  source text not null check (source in ('onyx_accounts','onyx_invoices','onyx_products','salla_orders','legacy_files')),
  file_name text,
  total_rows int not null default 0,
  accepted_rows int not null default 0,
  rejected_rows int not null default 0,
  status text not null default 'review' check (status in ('review','approved','cancelled')),
  uploaded_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.import_errors (
  id bigint generated always as identity primary key,
  batch_id uuid not null references public.import_batches(id) on delete cascade,
  row_no int not null,
  reason text not null,
  raw jsonb
);

-- =====================================================================
-- المشغلات (updated_at + سجل التدقيق)
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['brands','profiles','accounts','contacts','products','deals','sales_orders','quotes','activities']
  loop
    execute format('create trigger %I_updated before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
  foreach t in array array['accounts','contacts','products','price_lists','deals','sales_orders','order_items','quotes','returns','activities','invoices','payments','targets','commission_rules','profiles','settings']
  loop
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t, t);
  end loop;
end $$;

create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

-- إنشاء ملف مستخدم تلقائيا عند التسجيل
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, full_name, brand_id, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''),
          (select id from public.brands order by created_at limit 1),
          'rep')
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- =====================================================================
-- الصلاحيات على مستوى الصفوف (RLS)
-- =====================================================================
-- هل العميل تابع للمندوب الحالي؟
create or replace function public.owns_account(acc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.accounts a where a.id = acc and a.owner_id = auth.uid())
$$;

do $$
declare t text;
begin
  foreach t in array array['brands','regions','cities','settings','roles','role_permissions','profiles','audit_log',
    'accounts','contacts','account_branches','account_notes','account_social','products','price_lists',
    'deal_stages','deals','sales_orders','order_items','quotes','quote_items','returns','activities','visit_details',
    'invoices','payments','aging_snapshots','targets','commission_rules','alerts','import_batches','import_errors']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- قوائم مرجعية: كل الموظفين يقرؤونها، والمدير يعدلها
create policy ref_read on public.brands for select using (public.is_staff());
create policy ref_write on public.brands for all using (public.is_admin()) with check (public.is_admin());
create policy ref_read on public.regions for select using (public.is_staff());
create policy ref_write on public.regions for all using (public.is_manager()) with check (public.is_manager());
create policy ref_read on public.cities for select using (public.is_staff());
create policy ref_write on public.cities for all using (public.is_manager()) with check (public.is_manager());
create policy ref_read on public.settings for select using (public.is_staff());
create policy ref_write on public.settings for all using (public.is_admin()) with check (public.is_admin());
create policy ref_read on public.roles for select using (public.is_staff());
create policy ref_read on public.role_permissions for select using (public.is_staff());
create policy ref_write on public.role_permissions for all using (public.is_admin()) with check (public.is_admin());
create policy ref_read on public.deal_stages for select using (public.is_staff());
create policy ref_write on public.deal_stages for all using (public.is_manager()) with check (public.is_manager());

-- الملفات الشخصية: كل شخص يقرأ ملفه، والمدير يقرأ الكل
create policy prof_read on public.profiles for select using (id = auth.uid() or public.is_manager());
create policy prof_self on public.profiles for update using (id = auth.uid() or public.is_admin());

-- سجل التدقيق: المدير فقط يقرأ، ولا أحد يعدل
create policy audit_read on public.audit_log for select using (public.is_manager());

-- العملاء: المدير والمحاسب يرون الكل، والمندوب يرى عملاءه
create policy acc_read on public.accounts for select using (
  deleted_at is null and (public.is_manager() or public.my_role() = 'accountant' or owner_id = auth.uid()));
create policy acc_insert on public.accounts for insert with check (
  public.is_manager() or (public.my_role() = 'rep' and owner_id = auth.uid()));
create policy acc_update on public.accounts for update using (
  public.is_manager() or owner_id = auth.uid());

-- منع المندوب من تعديل الحد الائتماني والفئة والمالك
create or replace function public.guard_account_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_manager() and (
       new.credit_limit is distinct from old.credit_limit
    or new.abc_manual is distinct from old.abc_manual
    or new.owner_id is distinct from old.owner_id
    or new.deleted_at is distinct from old.deleted_at) then
    raise exception 'هذا الحقل يعدله المدير فقط';
  end if;
  return new;
end $$;
create trigger accounts_guard before update on public.accounts
  for each row execute function public.guard_account_update();

-- الجداول التابعة للعميل: نفس قاعدة العميل
do $$
declare t text;
begin
  foreach t in array array['contacts','account_branches','account_notes','account_social']
  loop
    execute format('create policy child_read on public.%I for select using (public.is_manager() or public.my_role() = ''accountant'' or public.owns_account(account_id))', t);
    execute format('create policy child_write on public.%I for all using (public.is_manager() or public.owns_account(account_id)) with check (public.is_manager() or public.owns_account(account_id))', t);
  end loop;
end $$;

-- المنتجات: المدير والمحاسب يرون التكلفة. المندوب يقرأ من عرض بدون تكلفة
create policy prod_read on public.products for select using (public.is_manager() or public.my_role() = 'accountant');
create policy prod_write on public.products for all using (public.is_manager()) with check (public.is_manager());
create policy price_read on public.price_lists for select using (public.is_staff());
create policy price_write on public.price_lists for all using (public.is_manager()) with check (public.is_manager());

create view public.products_catalog with (security_barrier = true) as
  select p.id, p.brand_id, p.sku, p.name, p.category, p.boxes_per_unit, p.is_active
  from public.products p
  where p.deleted_at is null and public.is_staff();
grant select on public.products_catalog to authenticated;

-- الصفقات
create policy deal_read on public.deals for select using (deleted_at is null and (public.is_manager() or owner_id = auth.uid()));
create policy deal_write on public.deals for all using (public.is_manager() or owner_id = auth.uid())
  with check (public.is_manager() or owner_id = auth.uid());

-- الطلبات: المندوب يرى طلبات عملائه، ويضيف بالأسعار المعتمدة بدون خصم
create policy so_read on public.sales_orders for select using (
  deleted_at is null and (public.is_manager() or public.my_role() = 'accountant' or public.owns_account(account_id)));
create policy so_insert on public.sales_orders for insert with check (
  public.is_manager() or (public.owns_account(account_id) and source = 'rep' and coupon_amount = 0));
create policy so_update on public.sales_orders for update using (public.is_manager() or (public.owns_account(account_id) and status = 'new'));

create policy oi_read on public.order_items for select using (
  public.is_manager() or public.my_role() = 'accountant');
create policy oi_write on public.order_items for all using (public.is_manager()) with check (public.is_manager());

-- سطر الطلب: السعر والتكلفة والبوكسات تؤخذ من النظام، لا من المندوب
create or replace function public.fill_order_item()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  ptype text;
  p record;
begin
  select * into p from public.products where id = new.product_id;
  new.unit_cost := p.unit_cost;
  new.boxes := new.qty * p.boxes_per_unit;
  if not public.is_manager() then
    select case a.customer_type when 'b2c' then 'retail' when 'wholesale' then 'wholesale' else 'corporate' end
      into ptype
      from public.sales_orders o join public.accounts a on a.id = o.account_id
      where o.id = new.order_id;
    select pl.price into new.unit_price from public.price_lists pl
      where pl.product_id = new.product_id and pl.price_type = ptype and pl.valid_from <= current_date
      order by pl.valid_from desc limit 1;
    if new.unit_price is null then
      raise exception 'لا يوجد سعر معتمد لهذا المنتج';
    end if;
  end if;
  return new;
end $$;
create trigger order_items_fill before insert or update on public.order_items
  for each row execute function public.fill_order_item();

-- المندوب يضيف سطور الطلب عبر دالة آمنة
create or replace function public.add_order_item(p_order uuid, p_product uuid, p_qty numeric)
returns uuid language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if not (public.is_manager() or exists (
      select 1 from public.sales_orders o where o.id = p_order and o.status = 'new' and public.owns_account(o.account_id))) then
    raise exception 'غير مسموح';
  end if;
  insert into public.order_items(brand_id, order_id, product_id, qty, unit_price)
  select o.brand_id, p_order, p_product, p_qty, 0 from public.sales_orders o where o.id = p_order
  returning id into new_id;
  update public.sales_orders so set subtotal = (select coalesce(sum(line_total),0) from public.order_items where order_id = p_order)
    where so.id = p_order;
  return new_id;
end $$;
grant execute on function public.add_order_item(uuid, uuid, numeric) to authenticated;

-- عروض الأسعار والمرتجعات
create policy q_read on public.quotes for select using (deleted_at is null and (public.is_manager() or public.owns_account(account_id)));
create policy q_write on public.quotes for all using (public.is_manager() or public.owns_account(account_id))
  with check (public.is_manager() or public.owns_account(account_id));
create policy qi_read on public.quote_items for select using (public.is_manager() or exists (
  select 1 from public.quotes q where q.id = quote_id and public.owns_account(q.account_id)));
create policy qi_write on public.quote_items for all using (public.is_manager()) with check (public.is_manager());
create policy ret_read on public.returns for select using (public.is_manager() or public.my_role() = 'accountant');
create policy ret_write on public.returns for all using (public.is_manager()) with check (public.is_manager());

-- الأنشطة: المندوب يرى أنشطته، ويعدل زيارات اليوم فقط
create policy act_read on public.activities for select using (deleted_at is null and (public.is_manager() or owner_id = auth.uid()));
create policy act_insert on public.activities for insert with check (public.is_manager() or owner_id = auth.uid());
create policy act_update on public.activities for update using (
  public.is_manager() or (owner_id = auth.uid() and (due_at is null or due_at::date >= current_date - 1)));
create policy vd_read on public.visit_details for select using (public.is_manager() or exists (
  select 1 from public.activities a where a.id = activity_id and a.owner_id = auth.uid()));
create policy vd_write on public.visit_details for all using (public.is_manager() or exists (
  select 1 from public.activities a where a.id = activity_id and a.owner_id = auth.uid()))
  with check (public.is_manager() or exists (
  select 1 from public.activities a where a.id = activity_id and a.owner_id = auth.uid()));

-- المالية: المدير والمحاسب، والمندوب يقرأ مديونيات عملائه
create policy inv_read on public.invoices for select using (public.is_manager() or public.my_role() = 'accountant' or public.owns_account(account_id));
create policy inv_write on public.invoices for all using (public.is_admin() or public.my_role() = 'accountant')
  with check (public.is_admin() or public.my_role() = 'accountant');
create policy pay_read on public.payments for select using (public.is_manager() or public.my_role() = 'accountant' or exists (
  select 1 from public.invoices i where i.id = invoice_id and public.owns_account(i.account_id)));
create policy pay_write on public.payments for all using (public.is_admin() or public.my_role() = 'accountant')
  with check (public.is_admin() or public.my_role() = 'accountant');
create policy aging_read on public.aging_snapshots for select using (public.is_manager() or public.my_role() = 'accountant' or public.owns_account(account_id));
create policy aging_write on public.aging_snapshots for all using (public.is_admin() or public.my_role() = 'accountant')
  with check (public.is_admin() or public.my_role() = 'accountant');

-- الأهداف والعمولات
create policy tgt_read on public.targets for select using (public.is_manager() or rep_id = auth.uid() or public.my_role() = 'accountant');
create policy tgt_write on public.targets for all using (public.is_manager()) with check (public.is_manager());
create policy com_read on public.commission_rules for select using (public.is_manager() or (public.my_role() = 'accountant' and status = 'approved'));
create policy com_write on public.commission_rules for all using (public.is_manager()) with check (public.is_manager());

-- التنبيهات والاستيراد
create policy al_read on public.alerts for select using (recipient_id = auth.uid() or public.is_manager());
create policy al_update on public.alerts for update using (recipient_id = auth.uid() or public.is_manager());
create policy ib_all on public.import_batches for all using (public.is_manager() or public.my_role() = 'accountant')
  with check (public.is_manager() or public.my_role() = 'accountant');
create policy ie_all on public.import_errors for all using (public.is_manager() or public.my_role() = 'accountant')
  with check (public.is_manager() or public.my_role() = 'accountant');

-- =====================================================================
-- الحسابات اليومية: حالة العميل وتصنيف ABC والتنبيهات
-- =====================================================================
create or replace function public.refresh_account_metrics(p_brand uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare s record;
begin
  for s in select * from public.settings where p_brand is null or brand_id = p_brand loop

    -- تاريخ أول وآخر طلب
    update public.accounts a set
      first_order_at = x.first_o, last_order_at = x.last_o
    from (select account_id, min(order_date) first_o, max(order_date) last_o
          from public.sales_orders where status <> 'cancelled' and deleted_at is null and brand_id = s.brand_id
          group by account_id) x
    where a.id = x.account_id;

    -- الحالة
    update public.accounts a set status = case
        when a.last_order_at is null then 'new'
        when a.first_order_at >= current_date - s.new_customer_days then 'new'
        when current_date - a.last_order_at > s.days_stopped then 'stopped'
        when current_date - a.last_order_at > s.days_at_risk then 'at_risk'
        when current_date - a.last_order_at > s.days_declining then 'declining'
        when coalesce(r.recent,0) < s.decline_ratio * coalesce(r.avg20,0) then 'declining'
        else 'active' end
    from (
      select a2.id,
        (select coalesce(sum(o.total),0) from public.sales_orders o
          where o.account_id = a2.id and o.status <> 'cancelled' and o.deleted_at is null
            and o.order_date > current_date - s.days_declining) recent,
        (select coalesce(sum(o.total),0) / (90.0 / s.days_declining) from public.sales_orders o
          where o.account_id = a2.id and o.status <> 'cancelled' and o.deleted_at is null
            and o.order_date > current_date - 90) avg20
      from public.accounts a2 where a2.brand_id = s.brand_id) r
    where a.id = r.id and a.deleted_at is null;

    -- عالي المديونية
    update public.accounts a set high_debt =
      (a.max_overdue_days > s.overdue_alert_days) or (a.credit_limit > 0 and a.balance > a.credit_limit)
    where a.brand_id = s.brand_id;

    -- تصنيف ABC حسب آخر 90 يوما
    with sales as (
      select a.id, coalesce(sum(o.total),0) amt
      from public.accounts a
      left join public.sales_orders o on o.account_id = a.id and o.status <> 'cancelled'
        and o.deleted_at is null and o.order_date > current_date - s.abc_window_days
      where a.brand_id = s.brand_id and a.deleted_at is null
      group by a.id),
    ranked as (
      select id, amt,
        sum(amt) over (order by amt desc, id rows unbounded preceding) - amt as before_me,
        sum(amt) over () as grand
      from sales)
    update public.accounts a set abc_class = case
        when r.grand = 0 or r.amt = 0 then 'C'
        when r.before_me < s.abc_a_cutoff * r.grand then 'A'
        when r.before_me < s.abc_b_cutoff * r.grand then 'B'
        else 'C' end
    from ranked r where a.id = r.id;

  end loop;
end $$;

-- =====================================================================
-- البيانات الأولية
-- =====================================================================
insert into public.roles(code, name_ar) values
  ('admin','مدير النظام'), ('manager','المدير'), ('rep','المندوب'), ('accountant','المحاسب');

insert into public.brands(name, name_en) values ('ريزاتش', 'REZACH');
insert into public.settings(brand_id) select id from public.brands where name_en = 'REZACH';

insert into public.deal_stages(brand_id, name, sort_order, is_won, is_lost)
select b.id, s.name, s.ord, s.won, s.lost from public.brands b,
  (values ('استهداف',1,false,false), ('عرض المنتجات',2,false,false), ('أول طلب',3,false,false),
          ('عميل نشط',4,true,false), ('لم تنجح',5,false,true)) s(name, ord, won, lost)
where b.name_en = 'REZACH';

insert into public.regions(name) values
  ('الرياض'), ('الشرقية'), ('القصيم'), ('الجنوب'), ('مكة المكرمة'), ('المدينة المنورة'),
  ('حائل'), ('الشمالية'), ('الجوف'), ('تبوك'), ('الباحة'), ('جازان'), ('نجران'), ('عسير');

insert into public.cities(region_id, name)
select r.id, c.city from public.regions r join (values
  ('الرياض','الرياض'), ('الرياض','الخرج'), ('الرياض','المجمعة'), ('الرياض','الزلفي'), ('الرياض','الدلم'),
  ('الرياض','المزاحمية'), ('الرياض','القويعية'), ('الرياض','الأفلاج'), ('الرياض','وادي الدواسر'),
  ('الرياض','السليل'), ('الرياض','حوطة بني تميم'), ('الرياض','حوطة سدير'),
  ('الشرقية','الدمام'), ('الشرقية','الخبر'), ('الشرقية','الظهران'), ('الشرقية','القطيف'), ('الشرقية','الأحساء'),
  ('الشرقية','الجبيل'), ('الشرقية','الخفجي'), ('الشرقية','حفر الباطن'),
  ('القصيم','بريدة'), ('القصيم','عنيزة'), ('حائل','حائل'), ('الشمالية','رفحاء'),
  ('مكة المكرمة','جدة'), ('مكة المكرمة','مكة المكرمة'), ('المدينة المنورة','المدينة المنورة'),
  ('نجران','نجران'), ('عسير','أبها'), ('عسير','خميس مشيط'), ('جازان','جازان'), ('تبوك','تبوك')
) c(region, city) on c.region = r.name;

insert into public.role_permissions(role_code, module, can_view, can_add, can_edit, can_delete, can_approve, can_export)
values
  ('admin','all', true, true, true, true, true, true),
  ('manager','all', true, true, true, false, true, true),
  ('rep','accounts', true, true, true, false, false, false),
  ('rep','deals', true, true, true, false, false, false),
  ('rep','activities', true, true, true, false, false, false),
  ('rep','sales_orders', true, true, false, false, false, false),
  ('rep','reports', true, false, false, false, false, false),
  ('accountant','finance', true, true, true, false, false, true),
  ('accountant','accounts', true, false, false, false, false, false);
