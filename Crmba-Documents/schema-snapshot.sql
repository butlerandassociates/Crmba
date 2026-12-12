-- LIVE SCHEMA SNAPSHOT (read-only: reads the database's own catalog, changes nothing)
-- Run in Supabase Dashboard > SQL Editor. Two queries: select ONE query at a time and click Run
-- (the editor only shows the last result if you run both together).
--   QUERY 1 result -> save as Crmba-Documents/live-schema.json
--   QUERY 2 result -> save as Crmba-Documents/live-functions.json
-- Re-run after any dashboard change, or about monthly. Claude updates the files after each migration.

-- ===================== QUERY 1: structure, security, access =====================
select json_build_object(
  'generated_at', now(),
  'extensions', (select json_agg(json_build_object('name', extname, 'version', extversion) order by extname) from pg_extension),
  'enums', (
    select json_agg(json_build_object('type', t.typname, 'values',
             (select json_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid)) order by t.typname)
      from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype = 'e'
  ),
  'tables', (
    select json_agg(t order by t.table_name) from (
      select c.relname as table_name,
             c.relrowsecurity as rls_enabled,
             c.relforcerowsecurity as rls_forced,
             (select json_agg(json_build_object(
                        'column', a.attname,
                        'type', format_type(a.atttypid, a.atttypmod),
                        'not_null', a.attnotnull,
                        'default', pg_get_expr(d.adbin, d.adrelid)) order by a.attnum)
                from pg_attribute a
                left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
               where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns,
             (select json_agg(json_build_object('name', k.conname, 'type', k.contype::text, 'def', pg_get_constraintdef(k.oid)) order by k.conname)
                from pg_constraint k where k.conrelid = c.oid) as constraints,
             (select json_agg(json_build_object('name', i.indexname, 'def', i.indexdef) order by i.indexname)
                from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indexes
        from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
    ) t
  ),
  'views', (select json_agg(viewname order by viewname) from pg_views where schemaname = 'public'),
  'functions', (
    select json_agg(f order by f.name, f.args) from (
      select p.proname as name,
             pg_get_function_identity_arguments(p.oid) as args,
             pg_get_function_result(p.oid) as returns,
             p.prosecdef as security_definer,
             p.proconfig as config,
             l.lanname as language,
             pg_get_userbyid(p.proowner) as owner,
             p.proacl::text as grants
        from pg_proc p
        join pg_language l on l.oid = p.prolang
       where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
    ) f
  ),
  'policies', (
    select json_agg(json_build_object(
             'schema', schemaname, 'table', tablename, 'name', policyname, 'cmd', cmd,
             'roles', roles, 'permissive', permissive, 'using', qual, 'check', with_check)
           order by schemaname, tablename, policyname)
      from pg_policies where schemaname in ('public', 'storage')
  ),
  'triggers', (
    select json_agg(json_build_object(
             'schema', c.relnamespace::regnamespace::text, 'table', c.relname, 'name', t.tgname,
             'function', t.tgfoid::regproc::text, 'enabled', t.tgenabled::text, 'def', pg_get_triggerdef(t.oid))
           order by c.relname, t.tgname)
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
     where c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace, 'storage'::regnamespace) and not t.tgisinternal
  ),
  'table_grants', (
    select json_agg(json_build_object('table', table_name, 'grantee', grantee, 'privilege', privilege_type)
           order by table_name, grantee, privilege_type)
      from information_schema.role_table_grants
     where table_schema = 'public' and grantee in ('anon', 'authenticated')
  ),
  'realtime_tables', (
    select json_agg(tablename order by tablename) from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public'
  ),
  'storage_buckets', (
    select json_agg(json_build_object('id', id, 'public', public, 'file_size_limit', file_size_limit,
             'allowed_mime_types', allowed_mime_types) order by id)
      from storage.buckets
  ),
  'cron_jobs', (
    -- secrets inside job commands (Bearer tokens, API keys) are masked
    select json_agg(json_build_object('name', jobname, 'schedule', schedule, 'active', active,
             'command', regexp_replace(command, '(Bearer\s+|apikey["'']?\s*[:=]\s*["'']?)[A-Za-z0-9._\-]{20,}', '\1***', 'gi'))
           order by jobname)
      from cron.job
  )
) as schema;

-- ===================== QUERY 2: function code + view definitions =====================
select json_build_object(
  'generated_at', now(),
  'function_definitions', (
    select json_agg(json_build_object('name', p.proname, 'args', pg_get_function_identity_arguments(p.oid),
             'definition', pg_get_functiondef(p.oid)) order by p.proname)
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
  ),
  'view_definitions', (
    select json_agg(json_build_object('view', viewname, 'definition', definition) order by viewname)
      from pg_views where schemaname = 'public'
  )
) as definitions;
