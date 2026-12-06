-- Migration 140: map positions for the Completed tab's Installation Map
--
-- WHY (Jonathan, Dec 4 2026, Slack "Completed Tab - Map"): a map on the Completed tab with a pin for every completed
-- job. Client addresses are plain text, so each address is turned into a map position (latitude/longitude) once by the
-- geocode-client-locations Edge Function (US Census geocoder, free) and saved here.
--
-- Stored in its own table on purpose, NOT in clients.location_lat/lng: any UPDATE on clients fires its audit trigger
-- and bumps clients.updated_at, which the Completed list shows as the completed date.
--
-- Additive and safe to re-run. No existing data is touched.

CREATE TABLE IF NOT EXISTS public.client_locations (
  client_id     uuid PRIMARY KEY REFERENCES public.clients(id) ON DELETE CASCADE,
  lat           numeric(10,7),
  lng           numeric(10,7),
  address_used  text NOT NULL,                       -- the address text that was looked up; re-looked-up if the client's address changes
  status        text NOT NULL CHECK (status IN ('ok', 'not_found', 'manual')),
  source        text,                                -- 'census' | 'photon' | 'nominatim' | 'approx_street' | 'approx_zip' | 'manual'
  geocoded_at   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.client_locations IS
  'Map position of a client address for the Installation Map. Written by the geocode-client-locations Edge Function. status not_found = address could not be placed on the map.';

ALTER TABLE public.client_locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "client_locations_read_authenticated" ON public.client_locations;
CREATE POLICY "client_locations_read_authenticated" ON public.client_locations
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "client_locations_admin_write" ON public.client_locations;
CREATE POLICY "client_locations_admin_write" ON public.client_locations
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));
