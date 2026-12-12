-- 0012: صلاحية «مندوب مطلع»: يشوف كل النظام، وما يقدر يغيّر شي غير تسجيل فاتورة مبيعات جديدة

alter table public.roles drop constraint if exists roles_code_check;
alter table public.roles add constraint roles_code_check
  check (code in ('admin','manager','rep','accountant','marketing','content','viewer'));
insert into public.roles (code, name_ar) values ('viewer', 'مندوب مطلع') on conflict (code) do nothing;

create or replace function public.is_viewer()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'viewer', false)
$$;

do $$
declare t text;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
  loop
    -- قراءة كل الجداول
    execute format('drop policy if exists viewer_read on public.%I', t);
    execute format('create policy viewer_read on public.%I for select using (public.is_viewer())', t);
    -- منع أي تعديل أو حذف (سياسة مقيدة تنطبق فوق كل السياسات الثانية)
    execute format('drop policy if exists viewer_no_update on public.%I', t);
    execute format('create policy viewer_no_update on public.%I as restrictive for update using (not public.is_viewer())', t);
    execute format('drop policy if exists viewer_no_delete on public.%I', t);
    execute format('create policy viewer_no_delete on public.%I as restrictive for delete using (not public.is_viewer())', t);
    -- منع الإضافة إلا للطلبات وأصنافها
    execute format('drop policy if exists viewer_no_insert on public.%I', t);
    if t not in ('sales_orders', 'order_items') then
      execute format('create policy viewer_no_insert on public.%I as restrictive for insert with check (not public.is_viewer())', t);
    end if;
  end loop;
end $$;

-- تسجيل فاتورة مبيعات: طلب جديد بدون خصم، وأصناف لطلب سجله هو نفسه قبل قليل
drop policy if exists viewer_so_insert on public.sales_orders;
create policy viewer_so_insert on public.sales_orders for insert
  with check (public.is_viewer() and status = 'new' and coupon_amount = 0);
drop policy if exists viewer_oi_insert on public.order_items;
create policy viewer_oi_insert on public.order_items for insert
  with check (public.is_viewer() and exists (
    select 1 from public.sales_orders o
    where o.id = order_id and o.created_by = auth.uid() and o.status = 'new' and o.created_at > now() - interval '1 hour'));
