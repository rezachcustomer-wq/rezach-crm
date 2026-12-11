-- 0004: صلاحيات الوصول للمستخدمين المسجلين
-- Supabase لم يمنح المستخدمين المسجلين صلاحية على جداول 0001 تلقائيا.
-- هذا الملف يمنحها، وقواعد RLS تبقى هي التي تحدد من يرى ماذا.
-- لا صلاحيات للزوار غير المسجلين (anon).

do $$
declare t text;
begin
  -- حماية: لا نمنح أي صلاحية إذا كان هناك جدول بدون RLS
  select string_agg(c.relname, ', ') into t
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  if t is not null then
    raise exception 'جداول بدون RLS: %', t;
  end if;
end $$;

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- الجداول الجديدة مستقبلا تأخذ نفس الصلاحية
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;

-- الزوار بدون تسجيل دخول لا يصلون لأي جدول
revoke all on all tables in schema public from anon;
