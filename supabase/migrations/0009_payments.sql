-- 0009: التحصيل وتسجيل الدفعات على الطلبات
-- كل دفعة مربوطة بطلب. لا حذف للدفعات، الخطأ يُلغى بسبب ويبقى في السجل.
-- مدة السداد الافتراضية 30 يوم من تاريخ الفاتورة، وتتعدل من شاشة التحصيل.

alter table public.settings add column if not exists credit_days int not null default 30 check (credit_days between 0 and 365);

create table if not exists public.order_payments (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id),
  order_id uuid not null references public.sales_orders(id),
  account_id uuid not null references public.accounts(id),
  amount numeric(12,2) not null check (amount > 0),
  paid_at date not null default ((now() at time zone 'Asia/Riyadh')::date),
  method text not null default 'transfer' check (method in ('transfer','cash','cheque','pos')),
  reference text,
  notes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text
);
create index if not exists order_payments_order_idx on public.order_payments(order_id) where voided_at is null;
create index if not exists order_payments_account_idx on public.order_payments(account_id, paid_at);

alter table public.order_payments enable row level security;
drop policy if exists op_read on public.order_payments;
drop policy if exists op_insert on public.order_payments;
drop policy if exists op_void on public.order_payments;
create policy op_read on public.order_payments for select
  using (public.is_manager() or public.my_role() = 'accountant' or public.owns_account(account_id));
create policy op_insert on public.order_payments for insert
  with check (public.is_manager() or public.my_role() = 'accountant');
create policy op_void on public.order_payments for update
  using (public.is_manager() or public.my_role() = 'accountant')
  with check (public.is_manager() or public.my_role() = 'accountant');
-- لا توجد سياسة حذف، فالحذف ممنوع على الجميع
grant select, insert, update on public.order_payments to authenticated;

-- قبل الحفظ: العميل والعلامة من الطلب، ومنع الدفع على طلب ملغي أو أكثر من المتبقي.
-- التعديل مسموح فقط لإلغاء الدفعة مع ذكر السبب.
create or replace function public.order_payment_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare o record; v_paid numeric;
begin
  if tg_op = 'INSERT' then
    select id, brand_id, account_id, total, status, deleted_at into o from public.sales_orders where id = new.order_id;
    if o.id is null then raise exception 'الطلب غير موجود'; end if;
    if o.status = 'cancelled' or o.deleted_at is not null then raise exception 'لا يمكن تسجيل دفعة على طلب ملغي'; end if;
    select coalesce(sum(amount), 0) into v_paid from public.order_payments where order_id = new.order_id and voided_at is null;
    if new.amount > o.total - v_paid + 0.005 then
      raise exception 'المبلغ أكبر من المتبقي على الفاتورة (المتبقي %)', round(o.total - v_paid, 2);
    end if;
    new.brand_id := o.brand_id; new.account_id := o.account_id;
    new.voided_at := null; new.voided_by := null; new.void_reason := null;
    new.created_by := coalesce(auth.uid(), new.created_by);
    return new;
  end if;
  if new.order_id <> old.order_id or new.amount <> old.amount or new.paid_at <> old.paid_at
     or new.account_id <> old.account_id or new.method <> old.method then
    raise exception 'الدفعة المسجلة لا تتعدل. ألغها بسبب وسجل دفعة جديدة';
  end if;
  if old.voided_at is not null then raise exception 'الدفعة ملغاة من قبل'; end if;
  if new.voided_at is null or coalesce(trim(new.void_reason), '') = '' then raise exception 'اكتب سبب إلغاء الدفعة'; end if;
  new.voided_by := auth.uid();
  return new;
end $$;
drop trigger if exists order_payments_guard on public.order_payments;
create trigger order_payments_guard before insert or update on public.order_payments
  for each row execute function public.order_payment_guard();
drop trigger if exists order_payments_audit on public.order_payments;
create trigger order_payments_audit after insert or update or delete on public.order_payments
  for each row execute function public.audit_trigger();

-- رصيد كل فاتورة: المدفوع والمتبقي والتأخير
create or replace view public.order_balance with (security_invoker = true) as
with t as (select (now() at time zone 'Asia/Riyadh')::date as today)
select o.id as order_id, o.account_id, o.order_no, o.order_date, o.total,
  coalesce(p.paid, 0) as paid,
  round(o.total - coalesce(p.paid, 0), 2) as due,
  p.last_paid_at,
  o.order_date + s.credit_days as due_date,
  t.today - o.order_date as days_old,
  greatest(0, t.today - (o.order_date + s.credit_days)) as days_overdue,
  case when o.total - coalesce(p.paid, 0) <= 0.005 then 'paid'
       when coalesce(p.paid, 0) > 0 then 'partial' else 'unpaid' end as pay_status
from public.sales_orders o
cross join t
join public.settings s on s.brand_id = o.brand_id
left join (select order_id, sum(amount) paid, max(paid_at) last_paid_at
           from public.order_payments where voided_at is null group by order_id) p on p.order_id = o.id
where o.status <> 'cancelled' and o.deleted_at is null;
grant select on public.order_balance to authenticated;

-- تحديث مديونية العملاء (الرصيد والمتأخر وأقدم تأخير)
create or replace function public.refresh_balances(p_account uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Asia/Riyadh')::date;
begin
  with b as (
    select o.account_id,
      sum(o.total - coalesce(p.paid, 0)) as due,
      sum(case when v_today > o.order_date + s.credit_days then o.total - coalesce(p.paid, 0) else 0 end) as overdue,
      max(case when o.total - coalesce(p.paid, 0) > 0.005 then greatest(0, v_today - (o.order_date + s.credit_days)) else 0 end) as max_days
    from public.sales_orders o
    join public.settings s on s.brand_id = o.brand_id
    left join (select order_id, sum(amount) paid from public.order_payments where voided_at is null group by order_id) p on p.order_id = o.id
    where o.status <> 'cancelled' and o.deleted_at is null and (p_account is null or o.account_id = p_account)
    group by o.account_id
  )
  update public.accounts a set
    balance = round(coalesce(b.due, 0), 2),
    overdue_amount = round(coalesce(b.overdue, 0), 2),
    max_overdue_days = coalesce(b.max_days, 0)
  from (select id from public.accounts where p_account is null or id = p_account) x
  left join b on b.account_id = x.id
  where a.id = x.id
    and (a.balance, a.overdue_amount, a.max_overdue_days)
        is distinct from (round(coalesce(b.due, 0), 2), round(coalesce(b.overdue, 0), 2), coalesce(b.max_days, 0));
end $$;
grant execute on function public.refresh_balances(uuid) to authenticated;

create or replace function public.balances_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.refresh_balances(coalesce(new.account_id, old.account_id));
  if tg_table_name = 'sales_orders' and tg_op = 'UPDATE' and new.account_id <> old.account_id then
    perform public.refresh_balances(old.account_id);
  end if;
  return null;
end $$;
drop trigger if exists order_payments_balances on public.order_payments;
create trigger order_payments_balances after insert or update on public.order_payments
  for each row execute function public.balances_after_change();
drop trigger if exists sales_orders_balances on public.sales_orders;
create trigger sales_orders_balances after insert or update of subtotal, coupon_amount, status, account_id, deleted_at, order_date on public.sales_orders
  for each row execute function public.balances_after_change();

-- منع إلغاء طلب عليه دفعات قائمة، حتى لا تضيع الدفعة من الحساب
create or replace function public.order_cancel_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled'
     and exists (select 1 from public.order_payments where order_id = new.id and voided_at is null) then
    raise exception 'على هذا الطلب دفعات مسجلة. ألغ الدفعات أولا من شاشة التحصيل';
  end if;
  return new;
end $$;
drop trigger if exists sales_orders_cancel_guard on public.sales_orders;
create trigger sales_orders_cancel_guard before update of status on public.sales_orders
  for each row execute function public.order_cancel_guard();

-- التأخير يزيد مع الأيام، فنحدث الأرصدة يوميا قبل مهمة الساعة 6 صباحا
select cron.unschedule('refresh-balances') where exists (select 1 from cron.job where jobname = 'refresh-balances');
select cron.schedule('refresh-balances', '50 2 * * *', 'select public.refresh_balances()');

select public.refresh_balances();
