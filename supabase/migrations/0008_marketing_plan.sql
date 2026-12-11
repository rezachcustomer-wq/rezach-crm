-- 0008: خطة إطلاق التسويق وبطاقات منصات السوشيال (ملف التسليم 11 ديسمبر)
-- إعدادات مرنة بصيغة JSON: موعد الإطلاق، قائمة التجهيز، بيانات كل منصة

create table if not exists public.marketing_settings (
  brand_id uuid not null references public.brands(id),
  key text not null,
  value jsonb not null default '{}'::jsonb,
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (brand_id, key)
);
alter table public.marketing_settings enable row level security;
drop policy if exists ms_read on public.marketing_settings;
drop policy if exists ms_write on public.marketing_settings;
create policy ms_read on public.marketing_settings for select using (public.is_content());
create policy ms_write on public.marketing_settings for all using (public.is_marketing()) with check (public.is_marketing());
drop trigger if exists marketing_settings_audit on public.marketing_settings;
create trigger marketing_settings_audit after insert or update or delete on public.marketing_settings
  for each row execute function public.audit_trigger();

insert into public.marketing_settings (brand_id, key, value)
select b.id, v.key, v.value::jsonb
from (select id from public.brands order by created_at limit 1) b,
(values
  ('plan', '{"startDate":"2026-12-20","cap":15500,"done":{}}'),
  ('social', '{"tiktok":{"handle":"rezach.chocolate","followers":6},"fb":{"handle":""}}')
) v(key, value)
on conflict (brand_id, key) do nothing;
