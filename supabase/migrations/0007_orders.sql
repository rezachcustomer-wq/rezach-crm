-- 0007: الطلبات والفواتير (ملف التسليم 11 ديسمبر)
-- الضريبة لكل طلب حسب العميل: in = الأسعار شاملة الضريبة، ex = الضريبة 15% تضاف على الفاتورة
-- إجمالي الطلب (total) دائما شامل الضريبة. الربح = صافي السعر بدون ضريبة ناقص التكلفة.

alter table public.sales_orders add column if not exists vat_mode text not null default 'in';
alter table public.sales_orders add column if not exists notes text;
alter table public.sales_orders drop constraint if exists sales_orders_vat_mode_check;
alter table public.sales_orders add constraint sales_orders_vat_mode_check check (vat_mode in ('in','ex'));

-- سطر الطلب: الاستيراد من محرر SQL (بدون مستخدم) يحتفظ بالسعر المكتوب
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
  if auth.uid() is not null and not public.is_manager() then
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

-- إعادة حساب إجمالي الطلب من سطوره (شامل الضريبة)
create or replace function public.recalc_order(p_order uuid)
returns void language sql security definer set search_path = public as $$
  update public.sales_orders o set subtotal = round(
    (select coalesce(sum(i.line_total), 0) from public.order_items i where i.order_id = o.id)
    * case when o.vat_mode = 'ex' then 1.15 else 1 end, 2)
  where o.id = p_order
$$;
grant execute on function public.recalc_order(uuid) to authenticated;

-- ربح كل طلب: بالريال في خانة، والهامش في خانة منفصلة = الربح ÷ الإجمالي شامل الضريبة
create or replace view public.order_profit with (security_invoker = true) as
select o.id as order_id,
  round(coalesce(sum(i.qty * (case when o.vat_mode = 'ex' then i.unit_price else i.unit_price / 1.15 end - i.unit_cost)), 0), 2) as profit,
  round(o.total / 1.15, 2) as net_total,
  round(o.total - o.total / 1.15, 2) as vat_amount,
  case when o.total > 0 then round(coalesce(sum(i.qty * (case when o.vat_mode = 'ex' then i.unit_price else i.unit_price / 1.15 end - i.unit_cost)), 0) / o.total, 4) end as margin
from public.sales_orders o left join public.order_items i on i.order_id = o.id
group by o.id, o.vat_mode, o.total;
grant select on public.order_profit to authenticated;

-- استيراد الفواتير 1001 إلى 1008 (كلها غير مسددة وقت التصدير). آمن للتكرار
insert into public.sales_orders (brand_id, order_no, source, account_id, order_date, status, vat_mode, onyx_invoice_no, notes)
select a.brand_id, v.no, 'other', a.id, v.d::date, 'new', 'in', v.onyx, v.notes
from (values
  ('1001','c01','2026-11-25','ARINV-00113583','الديم فرع الشفاء'),
  ('1002','c01','2026-12-11',null,null),
  ('1003','c02','2026-12-11',null,null),
  ('1004','c03','2026-12-11','ARINV-00108915','بعد الخصم، غير مسددة'),
  ('1005','c05','2026-12-11',null,null),
  ('1006','c04','2026-12-11',null,null),
  ('1007','c06','2026-12-11',null,null),
  ('1008','c07','2026-12-11',null,null)
) v(no, legacy, d, onyx, notes)
join public.accounts a on a.legacy_id = v.legacy
on conflict (brand_id, source, order_no) do nothing;

insert into public.order_items (brand_id, order_id, product_id, qty, unit_price)
select o.brand_id, o.id, p.id, v.qty, v.price
from (values
  ('1001','RZ-L',5,93.438),   ('1001','RZ-S',5,36.628),
  ('1002','RZ-L',50,93.438),  ('1002','RZ-S',50,36.628),
  ('1003','RZ-L',50,95),      ('1003','RZ-S',50,36.628),
  ('1004','RZ-L',54,89.2148), ('1004','RZ-S',54,34.3974),
  ('1005','RZ-L',105,95),     ('1005','RZ-S',105,36.628),
  ('1006','RZ-L',20,105),     ('1006','RZ-S',20,39.2),
  ('1007','RZ-L',10,105),     ('1007','RZ-S',10,39.2),
  ('1008','RZ-L',10,105),     ('1008','RZ-S',10,39.2)
) v(no, sku, qty, price)
join public.sales_orders o on o.order_no = v.no and o.source = 'other'
join public.products p on p.sku = v.sku and p.brand_id = o.brand_id
where not exists (select 1 from public.order_items i where i.order_id = o.id and i.product_id = p.id);

select public.recalc_order(o.id) from public.sales_orders o where o.source = 'other' and o.order_no between '1001' and '1008';

-- تحديث آخر طلب وفئة ABC والحالة لكل العملاء
select public.refresh_account_metrics();
