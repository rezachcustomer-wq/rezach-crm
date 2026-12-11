\set ON_ERROR_STOP 1
-- مستخدمون: مدير، مندوب، مسؤول تسويق، مسؤول محتوى
insert into auth.users(id, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','{"full_name":"محمد"}'),
 ('00000000-0000-0000-0000-00000000000b','{"full_name":"المندوب"}'),
 ('00000000-0000-0000-0000-00000000000c','{"full_name":"التسويق"}'),
 ('00000000-0000-0000-0000-00000000000d','{"full_name":"المحتوى"}');
update public.profiles set role='admin' where id='00000000-0000-0000-0000-00000000000a';
update public.profiles set role='marketing' where id='00000000-0000-0000-0000-00000000000c';
update public.profiles set role='content' where id='00000000-0000-0000-0000-00000000000d';

-- مسؤول التسويق يضيف حملة ونتائج وميزانية ومؤثر
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c', false);
insert into campaigns(brand_id, name, platform, objective, start_date, budget, coupon_code)
  select id, 'حملة اليوم الوطني', 'snapchat', 'sales', current_date - 5, 3000, 'NATIONAL' from brands;
insert into campaign_stats(brand_id, campaign_id, stat_date, spend, impressions, clicks, conversions, revenue)
  select brand_id, id, current_date - 1, 500, 40000, 900, 12, 2400 from campaigns;
insert into marketing_budgets(brand_id, platform, month, amount)
  select id, 'snapchat', date_trunc('month', current_date)::date, 10000 from brands;
insert into influencers(brand_id, name, platform, followers) select id, 'مؤثر تجريبي', 'snapchat', 250000 from brands;
insert into influencer_deals(brand_id, influencer_id, publish_date, cost, coupon_code, orders, revenue)
  select brand_id, id, current_date, 2000, 'INF10', 8, 1600 from influencers;
select 'marketing sees campaigns' t, count(*) from campaigns;
select 'ROAS' t, round(sum(revenue)/nullif(sum(spend),0),2) roas, round(sum(spend)/nullif(sum(conversions),0),2) cpa from campaign_stats;

-- المندوب لا يرى ولا يضيف
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b', false);
select 'rep sees campaigns' t, count(*) from campaigns;
select 'rep sees budgets' t, count(*) from marketing_budgets;
select 'rep sees influencers' t, count(*) from influencers;
do $$ begin
  insert into campaigns(brand_id, name, platform, start_date) select id,'x','tiktok',current_date from brands;
  raise exception 'SHOULD NOT PASS';
exception when others then raise notice 'rep insert blocked: %', sqlerrm; end $$;

-- مسؤول المحتوى: يرى الحملات للربط، يضيف للتقويم، ولا يرى الميزانيات ولا المؤثرين
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d', false);
select 'content sees campaigns' t, count(*) from campaigns;
select 'content sees budgets' t, count(*) from marketing_budgets;
insert into content_items(brand_id, title, platform, format, publish_date)
  select id, 'فيديو تغليف بوكس الهدايا', 'tiktok', 'reel', current_date + 2 from brands;
select 'content items' t, count(*) from content_items;
do $$ begin
  update campaigns set budget = 1;
  if found then raise exception 'SHOULD NOT PASS'; end if;
  raise notice 'content cannot edit campaigns (0 rows)';
end $$;

-- المدير يرى كل شيء
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a', false);
select 'admin campaigns/stats/budgets/deals/content' t,
  (select count(*) from campaigns),(select count(*) from campaign_stats),(select count(*) from marketing_budgets),
  (select count(*) from influencer_deals),(select count(*) from content_items);
reset role;
select 'audit rows (marketing)' t, count(*) from audit_log where table_name in ('campaigns','campaign_stats','marketing_budgets','influencers','influencer_deals','content_items');
