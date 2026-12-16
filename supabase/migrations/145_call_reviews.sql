-- Migration 145: "Calls to review" (Jonathan approved Dec 16 2026)
-- Checked against the live snapshot (Crmba-Documents/live-schema.json): clients, client_notes, activity_log,
-- stage_history, lead_sources, pipeline_stages, profiles and their columns all exist as used here.
--
-- Short answered calls are saved here by the receive-callrail-lead function instead of becoming a client. Staff then
-- move a call to Prospects (which creates the client, exactly like the function does) or mark it "Not a lead".
-- Adds one new table + one new function. No existing table, client or lead is changed.

begin;

create table public.call_reviews (
  id               uuid primary key default gen_random_uuid(),
  call_id          text unique,
  caller_name      text,
  caller_phone     text not null,
  phone_digits     text generated always as (right(regexp_replace(caller_phone, '\D', '', 'g'), 10)) stored,
  city             text,
  state            text,
  zip              text,
  lead_source_id   uuid references public.lead_sources(id) on delete set null,
  tracking_number  text,
  duration_seconds integer not null default 0,
  recording_url    text,
  called_at        timestamptz not null default now(),
  status           text not null default 'pending' check (status in ('pending', 'moved', 'dismissed')),
  client_id        uuid references public.clients(id) on delete set null,
  reviewed_by      uuid references public.profiles(id) on delete set null,
  reviewed_at      timestamptz,
  created_at       timestamptz not null default now()
);

create index call_reviews_status_called_at_idx on public.call_reviews (status, called_at desc);
create index call_reviews_phone_digits_idx on public.call_reviews (phone_digits);

alter table public.call_reviews enable row level security;
revoke all on public.call_reviews from anon, authenticated;
grant select, update on public.call_reviews to authenticated;
grant all on public.call_reviews to service_role;

-- The phone calls are only for the people who work the Prospects list. New calls are inserted by the edge function
-- (service role), so there is no insert or delete policy on purpose.
create policy call_reviews_staff_read on public.call_reviews for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active and p.role in ('admin', 'sales_rep')));
create policy call_reviews_staff_update on public.call_reviews for update to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active and p.role in ('admin', 'sales_rep')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active and p.role in ('admin', 'sales_rep')));

-- One transaction + row lock: a double click or two people at once can never create the client twice.
create function public.move_call_to_prospects(p_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = public, extensions
as $$
declare
  c public.call_reviews;
  v_client uuid;
  v_source text;
  v_name text;
begin
  select * into c from public.call_reviews where id = p_id for update;
  if not found then
    raise exception 'Call not found';
  end if;
  if c.status = 'moved' then
    return c.client_id;
  end if;

  select name into v_source from public.lead_sources where id = c.lead_source_id;
  v_name := regexp_replace(trim(coalesce(c.caller_name, '')), '\s+', ' ', 'g');

  insert into public.clients (first_name, last_name, phone, city, state, zip, lead_source_id, pipeline_stage_id, status, created_at)
  values (
    coalesce(nullif(split_part(v_name, ' ', 1), ''), 'Unknown'),
    case when position(' ' in v_name) > 0 then substr(v_name, position(' ' in v_name) + 1) else '' end,
    c.caller_phone, c.city, c.state, c.zip, c.lead_source_id,
    (select id from public.pipeline_stages where name = 'Prospect' limit 1),
    'prospect', c.called_at
  )
  returning id into v_client;

  insert into public.client_notes (client_id, content, is_system_generated, action_type)
  values (v_client, concat_ws(E'\n',
    'Call type: answered',
    'Duration: ' || (c.duration_seconds / 60) || 'm ' || (c.duration_seconds % 60) || 's',
    'Tracking number: ' || c.tracking_number || coalesce(' (' || v_source || ')', ''),
    'Call ID: ' || c.call_id,
    'Caller location: ' || nullif(concat_ws(', ', c.city, c.state), ''),
    'Recording: ' || c.recording_url
  ), true, 'lead_received');

  insert into public.activity_log (client_id, action_type, description, performed_by)
  values (v_client, 'lead_received', 'Moved to Prospects from Calls to review' || coalesce(' — ' || v_source || ' call', ''), auth.uid());

  -- Other short calls from the same number belong to the same person.
  update public.call_reviews
     set status = 'moved', client_id = v_client, reviewed_by = auth.uid(), reviewed_at = now()
   where id = c.id or (phone_digits = c.phone_digits and phone_digits <> '' and status = 'pending');

  return v_client;
end;
$$;

revoke execute on function public.move_call_to_prospects(uuid) from public, anon;
grant execute on function public.move_call_to_prospects(uuid) to authenticated, service_role;

alter publication supabase_realtime add table public.call_reviews;

commit;

-- VERIFY after running (one row: rls = true, policies = 2, realtime = 1):
-- select c.relrowsecurity as rls, (select count(*) from pg_policies where tablename = 'call_reviews') as policies, (select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'call_reviews') as realtime from pg_class c where c.oid = 'public.call_reviews'::regclass;
