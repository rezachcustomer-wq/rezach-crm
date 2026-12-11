\set ON_ERROR_STOP 1
insert into auth.users(id, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','{"full_name":"محمد"}'),
 ('00000000-0000-0000-0000-00000000000b','{"full_name":"المندوب"}');
update public.profiles set role='admin' where id='00000000-0000-0000-0000-00000000000a';
select full_name, role from public.profiles order by role;

insert into public.accounts(brand_id, legal_name, owner_id, credit_limit)
select id, 'عميل المندوب', '00000000-0000-0000-0000-00000000000b', 5000 from brands;
insert into public.accounts(brand_id, legal_name) select id, 'عميل آخر' from brands;
insert into public.products(brand_id, sku, name, unit_cost, boxes_per_unit) select id,'J1','جيوفن مستطيل',20,12 from brands;
insert into public.price_lists(brand_id, product_id, price_type, price) select brand_id, id, 'corporate', 35 from products;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b', false);
select 'rep sees accounts' t, count(*) from accounts;
select 'rep sees products with cost' t, count(*) from products;
select 'rep catalog' t, count(*) from products_catalog;
do $$ begin
  update accounts set credit_limit = 99999;
  raise exception 'SHOULD NOT PASS';
exception when others then raise notice 'credit blocked: %', sqlerrm; end $$;
do $$ begin
  insert into sales_orders(brand_id, source, account_id, coupon_amount) select brand_id,'rep',id,10 from accounts;
  raise exception 'SHOULD NOT PASS';
exception when others then raise notice 'coupon blocked: %', sqlerrm; end $$;
insert into sales_orders(brand_id, source, account_id, order_no) select brand_id,'rep',id,'R-1' from accounts;
select add_order_item((select id from sales_orders), (select id from products_catalog), 5);
select 'order' t, subtotal, total from sales_orders;
do $$ begin
  update profiles set role='admin' where id = auth.uid();
  raise exception 'SHOULD NOT PASS';
exception when others then raise notice 'role change blocked: %', sqlerrm; end $$;
reset role;
select qty, unit_price, boxes, unit_cost from order_items;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a', false);
select 'admin sees accounts' t, count(*) from accounts;
reset role;

update sales_orders set order_date = current_date - 25;
select refresh_account_metrics();
select legal_name, status, abc_class, last_order_at from accounts order by legal_name;
select count(*) audit_rows from audit_log;
