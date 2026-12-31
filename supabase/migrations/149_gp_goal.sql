-- Migration 149: GP goal for the dashboard goal tracker (Jonathan, Jan 1 2027)
-- RUN on production by Mahnoor, Jan 1 2027.
-- Monthly GP $ goal (scales with the selected period, like the revenue and sales goals) + target GP %.
-- Only adds two columns to company_settings; existing RLS (admin write, read) already covers them.

ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS monthly_gp_goal numeric(12, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gp_target_percent numeric(5, 2) DEFAULT 0;

