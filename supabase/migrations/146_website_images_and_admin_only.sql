-- Migration 146: website photo storage + website admin limited to CRM admins (Dec 22 2026)
--
-- Part A: a public "website-images" bucket so website photos live in our own storage instead of
-- Google links (Jonathan approved Dec 21). Anyone can view the photos; only admins can add,
-- change or remove them.
--
-- Part B: until now any logged-in CRM user (foremen, sales reps, PMs) could edit the website
-- tables. Writes are now limited to admins (public.is_admin(): Jonathan, Thomas, Mahnoor).
-- Public read policies are not touched, so the website itself is unaffected.

BEGIN;

-- Part A: bucket
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('website-images', 'website-images', true, 15728640,
        ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "website_images_admin_select" ON storage.objects;
DROP POLICY IF EXISTS "website_images_admin_insert" ON storage.objects;
DROP POLICY IF EXISTS "website_images_admin_update" ON storage.objects;
DROP POLICY IF EXISTS "website_images_admin_delete" ON storage.objects;

CREATE POLICY "website_images_admin_select" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'website-images' AND public.is_admin());
CREATE POLICY "website_images_admin_insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'website-images' AND public.is_admin());
CREATE POLICY "website_images_admin_update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'website-images' AND public.is_admin())
  WITH CHECK (bucket_id = 'website-images' AND public.is_admin());
CREATE POLICY "website_images_admin_delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'website-images' AND public.is_admin());

-- Part B: website tables, admin-only writes
DROP POLICY IF EXISTS "admin_write_articles" ON public.website_articles;
CREATE POLICY "admin_write_articles" ON public.website_articles FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "admin_write_calculator_config" ON public.website_calculator_config;
CREATE POLICY "admin_write_calculator_config" ON public.website_calculator_config FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "admin_write_pages" ON public.website_pages;
CREATE POLICY "admin_write_pages" ON public.website_pages FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "admin_write_projects" ON public.website_projects;
CREATE POLICY "admin_write_projects" ON public.website_projects FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "admin_write_promotions_config" ON public.website_promotions_config;
CREATE POLICY "admin_write_promotions_config" ON public.website_promotions_config FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "admin_write_tiers" ON public.website_service_tiers;
CREATE POLICY "admin_write_tiers" ON public.website_service_tiers FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "admin_write_services" ON public.website_services;
CREATE POLICY "admin_write_services" ON public.website_services FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "admin_write_testimonials" ON public.website_testimonials;
CREATE POLICY "admin_write_testimonials" ON public.website_testimonials FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

COMMIT;
