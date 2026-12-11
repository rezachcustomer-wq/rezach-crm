-- 0006: المنتجات والأسعار الخاصة بكل عميل والمخزون (ملف التسليم 11 ديسمبر)
-- كل أسعار البيع شاملة ضريبة 15%. التكلفة قبل الضريبة.
-- وحدة البيع = البوكس (حبة). الكرتون فيه 24 كبير أو 80 صغير.

-- 1) حقول المنتج
alter table public.products add column if not exists min_price numeric(12,4);      -- الحد الأدنى للجملة شامل الضريبة
alter table public.products add column if not exists retail_price numeric(12,4);   -- سعر المستهلك شامل الضريبة
alter table public.products add column if not exists pieces_per_carton int;
alter table public.products alter column unit_cost type numeric(12,4);

-- 2) دقة 4 خانات للأسعار حتى تطابق الفواتير (مثل 93.438 و89.2148)
alter table public.price_lists alter column price type numeric(12,4);
alter table public.order_items drop column if exists line_total;
alter table public.order_items alter column unit_price type numeric(12,4);
alter table public.order_items alter column unit_cost type numeric(12,4);
alter table public.order_items add column line_total numeric(14,4) generated always as (qty * unit_price) stored;

-- 3) أسعار خاصة لكل عميل
create table if not exists public.customer_prices (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  account_id uuid not null references public.accounts(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  price numeric(12,4) not null check (price >= 0),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, product_id)
);
alter table public.customer_prices enable row level security;
drop policy if exists cp_read on public.customer_prices;
drop policy if exists cp_write on public.customer_prices;
create policy cp_read on public.customer_prices for select using (
  public.is_manager() or public.my_role() = 'accountant' or public.owns_account(account_id));
create policy cp_write on public.customer_prices for all using (public.is_manager()) with check (public.is_manager());
drop trigger if exists customer_prices_audit on public.customer_prices;
create trigger customer_prices_audit after insert or update or delete on public.customer_prices
  for each row execute function public.audit_trigger();
drop trigger if exists customer_prices_updated on public.customer_prices;
create trigger customer_prices_updated before update on public.customer_prices
  for each row execute function public.set_updated_at();

-- 4) حركات المخزون: المخزون = مجموع الحركات - الكميات في الطلبات غير الملغاة
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  product_id uuid not null references public.products(id),
  qty numeric(12,2) not null check (qty <> 0),
  reason text not null check (reason in ('opening','purchase','adjustment','damage')),
  move_date date not null default current_date,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.stock_movements enable row level security;
drop policy if exists sm_read on public.stock_movements;
drop policy if exists sm_write on public.stock_movements;
create policy sm_read on public.stock_movements for select using (public.is_staff());
create policy sm_write on public.stock_movements for insert with check (public.is_manager());
drop trigger if exists stock_movements_audit on public.stock_movements;
create trigger stock_movements_audit after insert or update or delete on public.stock_movements
  for each row execute function public.audit_trigger();

create or replace view public.product_stock with (security_invoker = true) as
select p.id as product_id,
  coalesce((select sum(m.qty) from public.stock_movements m where m.product_id = p.id), 0)
  - coalesce((select sum(i.qty) from public.order_items i join public.sales_orders o on o.id = i.order_id
              where i.product_id = p.id and o.status <> 'cancelled' and o.deleted_at is null), 0) as available
from public.products p where p.deleted_at is null;
grant select on public.product_stock to authenticated;

-- 5) سعر سطر الطلب للمندوب: السعر الخاص بالعميل أولا، ثم قائمة الأسعار
create or replace function public.fill_order_item()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  ptype text;
  acc uuid;
  p record;
begin
  select * into p from public.products where id = new.product_id;
  new.unit_cost := p.unit_cost;
  new.boxes := new.qty * p.boxes_per_unit;
  if not public.is_manager() then
    select o.account_id, case a.customer_type when 'b2c' then 'retail' when 'wholesale' then 'wholesale' else 'corporate' end
      into acc, ptype
      from public.sales_orders o join public.accounts a on a.id = o.account_id
      where o.id = new.order_id;
    new.unit_price := null;
    select cp.price into new.unit_price from public.customer_prices cp
      where cp.account_id = acc and cp.product_id = new.product_id;
    if new.unit_price is null then
      select pl.price into new.unit_price from public.price_lists pl
        where pl.product_id = new.product_id and pl.price_type = ptype and pl.valid_from <= current_date
        order by pl.valid_from desc limit 1;
    end if;
    if new.unit_price is null then
      raise exception 'لا يوجد سعر معتمد لهذا المنتج';
    end if;
  end if;
  return new;
end $$;

-- 6) البيانات: المنتجان، الأسعار الأساسية، الأسعار الخاصة، الرصيد الافتتاحي
insert into public.products (brand_id, sku, name, category, unit_cost, boxes_per_unit, min_stock, min_price, retail_price, pieces_per_carton)
select b.id, v.sku, v.name, 'بوكسات شوكولاتة', v.cost, 1, 300, v.minp, v.retail, v.carton
from (select id from public.brands order by created_at limit 1) b,
(values ('RZ-L','ريزاتش كبير',67.05,96,125,24), ('RZ-S','ريزاتش صغير',25.45,36,49,80)) as v(sku,name,cost,minp,retail,carton)
on conflict (brand_id, sku) do update set name = excluded.name, unit_cost = excluded.unit_cost, min_stock = excluded.min_stock,
  min_price = excluded.min_price, retail_price = excluded.retail_price, pieces_per_carton = excluded.pieces_per_carton, boxes_per_unit = 1;

insert into public.price_lists (brand_id, product_id, price_type, price, valid_from)
select p.brand_id, p.id, t.ptype, case t.ptype when 'retail' then p.retail_price else p.min_price end, date '2026-11-01'
from public.products p cross join (values ('wholesale'),('corporate'),('retail')) t(ptype)
where p.sku in ('RZ-L','RZ-S')
on conflict (product_id, price_type, valid_from) do update set price = excluded.price;

insert into public.customer_prices (brand_id, account_id, product_id, price, note)
select a.brand_id, a.id, p.id, v.price, v.note
from (values
  ('c01','RZ-L',93.438,'استثناء مقصود تحت الحد الأدنى'), ('c01','RZ-S',36.628,null),
  ('c02','RZ-L',95,'استثناء مقصود تحت الحد الأدنى'),     ('c02','RZ-S',36.628,null),
  ('c03','RZ-L',95,'فاتورته الفعلية 89.2148 بعد الخصم'), ('c03','RZ-S',36.628,'فاتورته الفعلية 34.3974 بعد الخصم'),
  ('c04','RZ-L',105,null), ('c04','RZ-S',39.2,null),
  ('c05','RZ-L',95,'استثناء مقصود تحت الحد الأدنى'),     ('c05','RZ-S',36.628,null),
  ('c06','RZ-L',105,null), ('c06','RZ-S',39.2,null),
  ('c07','RZ-L',105,null), ('c07','RZ-S',39.2,null),
  ('c08','RZ-L',105,null), ('c08','RZ-S',39.2,null),
  ('c09','RZ-L',105,null), ('c09','RZ-S',39.2,null)
) v(legacy, sku, price, note)
join public.accounts a on a.legacy_id = v.legacy
join public.products p on p.sku = v.sku and p.brand_id = a.brand_id
on conflict (account_id, product_id) do update set price = excluded.price, note = excluded.note;

insert into public.stock_movements (brand_id, product_id, qty, reason, move_date, note)
select p.brand_id, p.id, v.qty, 'opening', date '2026-11-25', 'رصيد افتتاحي من ملف التسليم'
from (values ('RZ-L',6000), ('RZ-S',1200)) v(sku, qty)
join public.products p on p.sku = v.sku
where not exists (select 1 from public.stock_movements m where m.product_id = p.id and m.reason = 'opening');
