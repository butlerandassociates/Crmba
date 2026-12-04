-- Migration 139: mileage can be paid at any time
--
-- WHY (Jonathan, Dec 6 2026): "Mileage should be able to be paid out at any time, not a specific period of time."
-- Trips are still grouped by week, but the old rule UNIQUE (period_id, user_id) allowed only ONE record per person per
-- week, so once a week had been paid, any trip added later for that week was refused. Replace it with: at most one
-- UNPAID record per person per week. Paid records can accumulate next to it.
--
-- Changes no data. Safe to run more than once.

ALTER TABLE public.mileage_submissions
  DROP CONSTRAINT IF EXISTS mileage_submissions_period_id_user_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS mileage_submissions_one_open_per_week
  ON public.mileage_submissions (period_id, user_id)
  WHERE status <> 'paid' AND is_active;
