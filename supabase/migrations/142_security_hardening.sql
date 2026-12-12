-- Migration 142: security hardening (Jonathan, Dec 10 2026: "do a thorough security check of our CRM and make sure no
-- one from the outside without proper credentials has access").
--
-- Safe to re-run. Changes no data rows. Five fixes:
--   1. A self-created account can no longer pick its own role. Before: handle_new_user copied role + permissions from
--      the sign-up request, so anyone could register as admin.
--   2. Only an admin can change a profile's role, permissions, active flag or commission rate. Before: the
--      profiles_update_own policy let any user edit every column of their own row, including role.
--   3. Notifications can no longer be read without logging in. Before: 1,050 rows (leads, commissions, payments) were
--      readable, editable and deletable with just the public key (policy "Admins can manage notifications" was
--      TO public USING true).
--   4. Database functions that staff screens or cron use can no longer be run without logging in. Before: anyone could
--      call generate_portal_token for any client, get a working portal link back, and cancel the client's real link.
--   5. Nobody can list the files in the client-files / onboarding-documents / phase-task-photos buckets without logging
--      in. Before: anyone could list (then download) every contract, receipt and photo. Direct file links keep working
--      (the buckets stay public), so photos, PDFs, the portal and the Installation Map are unaffected.

-- 1 ------------------------------------------------------------------------------------------------------------------
-- Role / permissions from the request are trusted only for accounts an admin created: invite-user (invited_at is set)
-- or an admin-created confirmed user. A public sign-up has neither, so it gets team_member with every permission off,
-- and team_member is not a staff role (edge functions refuse it; an admin can promote the person on the Team page).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
DECLARE
  v_role        text;
  v_permissions jsonb;
  v_trusted     boolean := (new.invited_at IS NOT NULL OR new.email_confirmed_at IS NOT NULL);
BEGIN
  IF v_trusted THEN
    v_role := COALESCE(new.raw_user_meta_data->>'role', 'team_member');
  ELSE
    v_role := 'team_member';
  END IF;

  IF v_trusted AND new.raw_user_meta_data ? 'permissions' THEN
    v_permissions := new.raw_user_meta_data->'permissions';
  ELSIF v_trusted THEN
    SELECT jsonb_object_agg(p.key, true)
    INTO v_permissions
    FROM public.role_permissions rp
    JOIN public.roles r ON r.id = rp.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = v_role;

    SELECT v_permissions || jsonb_object_agg(p.key, false)
    INTO v_permissions
    FROM public.permissions p
    WHERE NOT (v_permissions ? p.key);
  END IF;

  IF v_permissions IS NULL THEN
    SELECT jsonb_object_agg(p.key, false)
    INTO v_permissions
    FROM public.permissions p;
  END IF;

  INSERT INTO public.profiles (id, first_name, last_name, role, permissions, email)
  VALUES (
    new.id,
    COALESCE(new.raw_user_meta_data->>'first_name', split_part(new.raw_user_meta_data->>'name', ' ', 1), 'User'),
    COALESCE(new.raw_user_meta_data->>'last_name',  split_part(new.raw_user_meta_data->>'name', ' ', 2), ''),
    v_role,
    v_permissions,
    new.email
  );

  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 2 ------------------------------------------------------------------------------------------------------------------
-- Server-side code (service role, no auth.uid()) and admins may change these columns; nobody else, not even on their
-- own row. Everything else on a profile (name, phone, home address, ...) stays editable by its owner.
CREATE OR REPLACE FUNCTION public.guard_profile_privileges()
RETURNS trigger AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_admin() THEN
    RETURN new;
  END IF;
  IF new.role IS DISTINCT FROM old.role
     OR new.permissions IS DISTINCT FROM old.permissions
     OR new.is_active IS DISTINCT FROM old.is_active
     OR new.commission_rate IS DISTINCT FROM old.commission_rate THEN
    RAISE EXCEPTION 'Only an admin can change role, permissions, active status or commission rate';
  END IF;
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS guard_profile_privileges ON public.profiles;
CREATE TRIGGER guard_profile_privileges
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privileges();

-- 3 ------------------------------------------------------------------------------------------------------------------
-- The read policy on notifications was created in the dashboard (it is not in these migration files), so its name is
-- not known here. Every SELECT / ALL policy on notifications that lets in anon or "public" is narrowed to logged-in
-- users. What logged-in staff can see does not change. The anon INSERT policy from migration 042 (public proposal
-- accept / decline writes a notification) is INSERT-only and is left alone.
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'notifications'
      AND cmd IN ('SELECT', 'ALL')
      AND ('anon' = ANY (roles) OR 'public' = ANY (roles))
  LOOP
    EXECUTE format('ALTER POLICY %I ON public.notifications TO authenticated', pol.policyname);
    RAISE NOTICE 'notifications policy % now applies to logged-in users only', pol.policyname;
  END LOOP;
END $$;

-- 4 ------------------------------------------------------------------------------------------------------------------
-- Postgres gives EXECUTE to PUBLIC by default, so revoke from PUBLIC and anon, then give it back to logged-in users and
-- the service role. Cron jobs run as postgres and are unaffected. Left callable without login on purpose (the public
-- proposal page and the client portal need them): get_public_proposal, mark_public_proposal_opened,
-- respond_to_public_proposal, get_portal_client_id, record_portal_access.
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('generate_portal_token', 'recalc_project_financials', 'init_project_phases',
                        'init_phases_from_template', 'ensure_current_mileage_period', 'mileage_notify_deadline',
                        'mileage_notify_week_open')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', fn.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', fn.sig);
  END LOOP;
END $$;

-- 5 ------------------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  pol text;
BEGIN
  FOREACH pol IN ARRAY ARRAY['Public can view client files', 'Public can view phase task photos', 'ob_docs_select'] LOOP
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = pol) THEN
      EXECUTE format('ALTER POLICY %I ON storage.objects TO authenticated', pol);
    END IF;
  END LOOP;
END $$;
