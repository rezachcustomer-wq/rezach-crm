-- 0011: حذف الطلبات والعملاء (للمدير فقط، مع سبب)
-- كل صف ينحذف تنحفظ نسخته كاملة في سجل التدقيق audit_log، فيقدر المدير يرجع لها
-- الطلب يُحذف مع أصنافه ودفعاته ومرتجعاته، والأرصدة تنحسب من جديد

create or replace function public.delete_orders(p_ids uuid[], p_reason text)
returns int language plpgsql security definer set search_path = public as $$
declare v_acc uuid[]; v_n int;
begin
  if not public.is_manager() then raise exception 'الحذف متاح للمدير فقط'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'اكتب سبب الحذف'; end if;
  if p_ids is null or cardinality(p_ids) = 0 then return 0; end if;
  select array_agg(distinct account_id) into v_acc from public.sales_orders where id = any(p_ids);
  insert into public.audit_log(user_id, table_name, row_id, action, old_data, new_data)
    select auth.uid(), 'sales_orders', o.id::text, 'delete_reason', to_jsonb(o), jsonb_build_object('reason', p_reason)
    from public.sales_orders o where o.id = any(p_ids);
  delete from public.order_payments where order_id = any(p_ids);
  delete from public.returns where order_id = any(p_ids);
  delete from public.sales_orders where id = any(p_ids);
  get diagnostics v_n = row_count;
  perform public.refresh_balances(a) from unnest(coalesce(v_acc, '{}'::uuid[])) a;
  return v_n;
end $$;

-- مسح كل مبيعات عميل، ويبقى العميل نفسه
create or replace function public.delete_account_sales(p_id uuid, p_reason text)
returns int language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'الحذف متاح للمدير فقط'; end if;
  return public.delete_orders(array(select id from public.sales_orders where account_id = p_id), p_reason);
end $$;

-- مسح العميل مع كل مبيعاته وبياناته
create or replace function public.delete_account(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'الحذف متاح للمدير فقط'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'اكتب سبب الحذف'; end if;
  perform public.delete_orders(array(select id from public.sales_orders where account_id = p_id), p_reason);
  insert into public.audit_log(user_id, table_name, row_id, action, old_data, new_data)
    select auth.uid(), 'accounts', a.id::text, 'delete_reason', to_jsonb(a), jsonb_build_object('reason', p_reason)
    from public.accounts a where a.id = p_id;
  delete from public.order_payments where account_id = p_id;
  delete from public.deals where account_id = p_id;
  delete from public.quotes where account_id = p_id;
  delete from public.invoices where account_id = p_id;
  delete from public.aging_snapshots where account_id = p_id;
  update public.activities set account_id = null where account_id = p_id;
  update public.alerts set account_id = null where account_id = p_id;
  delete from public.accounts where id = p_id;
end $$;

revoke all on function public.delete_orders(uuid[], text) from public;
revoke all on function public.delete_account_sales(uuid, text) from public;
revoke all on function public.delete_account(uuid, text) from public;
grant execute on function public.delete_orders(uuid[], text) to authenticated;
grant execute on function public.delete_account_sales(uuid, text) to authenticated;
grant execute on function public.delete_account(uuid, text) to authenticated;
