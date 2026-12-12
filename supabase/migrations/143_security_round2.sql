-- Migration 143: security round 2 (Dec 12 2026)
-- Built from the LIVE snapshot Crmba-Documents/live-schema.json + live-functions.json (generated Dec 12 2026).
--
-- 1) Fix search_path on the 23 functions that have none (Supabase advisor "function_search_path_mutable").
--    Set to "public, extensions" = exactly what they resolve today through the default search_path,
--    so behaviour is unchanged. generate_portal_token calls gen_random_bytes (pgcrypto, extensions schema),
--    which is why "extensions" is kept. The 6 functions that already pin search_path=public are not touched.
--
-- 2) Drop the two anon INSERT policies (migrations 042, 083). They let anyone on the internet add rows to
--    notifications / activity_log. They were added for the public proposal page, which now writes only through
--    SECURITY DEFINER functions owned by postgres (respond_to_public_proposal, mark_public_proposal_opened),
--    and those bypass RLS. Staff inserts use the existing "authenticated" policies; edge functions use the
--    service role. Nothing else inserts as anon (checked src/, public pages, portal, all live function bodies).

begin;

alter function public.compute_price_per_unit() set search_path = public, extensions;
alter function public.ensure_current_mileage_period() set search_path = public, extensions;
alter function public.fn_audit_created_by() set search_path = public, extensions;
alter function public.fn_audit_updated_by() set search_path = public, extensions;
alter function public.generate_portal_token(p_client_id uuid, p_created_by uuid) set search_path = public, extensions;
alter function public.get_portal_client_id(p_token text) set search_path = public, extensions;
alter function public.handle_updated_at() set search_path = public, extensions;
alter function public.init_phases_from_template(p_project_id uuid, p_template_id uuid) set search_path = public, extensions;
alter function public.init_project_phases(p_project_id uuid, p_labels text[]) set search_path = public, extensions;
alter function public.is_admin() set search_path = public, extensions;
alter function public.is_authenticated() set search_path = public, extensions;
alter function public.mileage_notify_deadline() set search_path = public, extensions;
alter function public.mileage_notify_week_open() set search_path = public, extensions;
alter function public.recalc_project_financials(p_id uuid) set search_path = public, extensions;
alter function public.record_portal_access(p_token text, p_ip text, p_ua text) set search_path = public, extensions;
alter function public.set_client_status_changed_at() set search_path = public, extensions;
alter function public.set_updated_at() set search_path = public, extensions;
alter function public.trg_crew_payments_recalc_financials() set search_path = public, extensions;
alter function public.trg_fio_items_recalc_financials() set search_path = public, extensions;
alter function public.trg_mileage_submission_recalc_financials() set search_path = public, extensions;
alter function public.trg_mileage_trip_recalc_financials() set search_path = public, extensions;
alter function public.trg_receipts_recalc_financials() set search_path = public, extensions;
alter function public.update_project_financials() set search_path = public, extensions;

drop policy if exists "anon_can_insert_activity_log" on public.activity_log;
drop policy if exists "anon_can_insert_notifications" on public.notifications;

commit;

-- VERIFY after running (should return 0 rows, then 0 rows):
-- select proname, proconfig from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f' and (proconfig is null or not array_to_string(proconfig, ',') like '%search_path=%');
-- select policyname from pg_policies where policyname in ('anon_can_insert_activity_log', 'anon_can_insert_notifications');
