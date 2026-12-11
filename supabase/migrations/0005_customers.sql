-- 0005: حقول العملاء المطلوبة في ملف التسليم 11 ديسمبر
-- المنطقة نص حر، حالة العلاقة (عميل / عميل محتمل)، رقم الاستيراد، الضريبة لكل عميل، ملاحظة مراجعة

alter table public.accounts add column if not exists legacy_id text;
alter table public.accounts add column if not exists region_label text;
alter table public.accounts add column if not exists relation text not null default 'customer';
alter table public.accounts add column if not exists vat_mode text not null default 'in';
alter table public.accounts add column if not exists review_note text;

alter table public.accounts drop constraint if exists accounts_relation_check;
alter table public.accounts add constraint accounts_relation_check check (relation in ('customer','prospect'));
alter table public.accounts drop constraint if exists accounts_vat_mode_check;
alter table public.accounts add constraint accounts_vat_mode_check check (vat_mode in ('in','ex'));
alter table public.accounts alter column branches_count set default 0;

create unique index if not exists accounts_legacy_idx on public.accounts(brand_id, legacy_id) where legacy_id is not null;
create index if not exists accounts_relation_idx on public.accounts(relation);

-- تصنيف ABC من مبيعات آخر 12 شهرا، وعدم النشاط بعد 20 يوما بلا طلب
update public.settings set abc_window_days = 365, days_declining = 20;
