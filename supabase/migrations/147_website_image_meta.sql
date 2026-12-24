-- Migration 147: SEO title + description for website photos (Dec 24 2026)
--
-- Jonathan asked to add SEO details (title, description) when uploading photos. One row per
-- photo link, so it works for every photo on the site (service/project heroes, galleries,
-- article and page photos) without changing the existing website tables.
-- Anyone can read (the website needs it); only admins can add, change or remove.

BEGIN;

CREATE TABLE IF NOT EXISTS public.website_image_meta (
  url         text PRIMARY KEY,
  title       text NOT NULL DEFAULT '',
  alt         text NOT NULL DEFAULT '',
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid DEFAULT auth.uid()
);

ALTER TABLE public.website_image_meta ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_read_image_meta" ON public.website_image_meta;
CREATE POLICY "public_read_image_meta" ON public.website_image_meta FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "admin_write_image_meta" ON public.website_image_meta;
CREATE POLICY "admin_write_image_meta" ON public.website_image_meta FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

GRANT SELECT ON public.website_image_meta TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.website_image_meta TO authenticated;

COMMIT;

-- Verify (should return 2):
-- SELECT count(*) FROM pg_policies WHERE tablename = 'website_image_meta';
