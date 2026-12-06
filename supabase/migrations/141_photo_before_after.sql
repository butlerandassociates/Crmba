-- Migration 141: Before / After tag on job site photos
--
-- WHY (Jonathan, Dec 6 2026, Slack "Completed Tab - Map": "Yes, add the ability for us to tag photos as before or after
-- please"): the Installation Map pop-up shows each photo with a BEFORE / AFTER label, and staff can later show clients
-- before/after shots. Set from the Job Site Photos gallery on the client page. NULL = not tagged.
--
-- Additive and safe to re-run. Only adds one optional column; no existing row is changed.

ALTER TABLE public.client_files
  ADD COLUMN IF NOT EXISTS photo_stage text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_files_photo_stage_check') THEN
    ALTER TABLE public.client_files
      ADD CONSTRAINT client_files_photo_stage_check CHECK (photo_stage IS NULL OR photo_stage IN ('before', 'after'));
  END IF;
END $$;

COMMENT ON COLUMN public.client_files.photo_stage IS
  'Job site photo tag: before | after | NULL (not tagged). Shown on the Installation Map and the Job Site Photos gallery.';
