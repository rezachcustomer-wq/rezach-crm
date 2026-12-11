create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to authenticated, anon;

-- grants (run after 0001_init.sql)
-- grant select, insert, update, delete on all tables in schema public to authenticated;
-- grant usage on all sequences in schema public to authenticated;
-- grant execute on all functions in schema auth to authenticated;
