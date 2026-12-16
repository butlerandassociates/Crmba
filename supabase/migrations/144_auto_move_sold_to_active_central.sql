-- Migration 144: nightly Sold -> Active move, on the right day and for the client too (Dec 16 2026)
-- Checked against the live snapshot (Crmba-Documents/live-schema.json) and the live Sold jobs.
--
-- Before: cron job "auto-move-to-active" ran at 00:00 UTC (6-7 PM Central the evening BEFORE the start date) and
--         changed only projects.status, so the client stayed under Sold until someone opened the client page.
-- After:  runs at 06:05 UTC (12:05 AM Central in winter, 1:05 AM in summer), compares against today's date in
--         Central time, and moves the project and its client together, with the same history entries the app writes.
--
-- Discarded clients are skipped. For a repeat client only the newest unfinished project decides.
-- Running this file changes no client or project: it only creates the function and reschedules the job.

begin;

create or replace function public.auto_move_sold_to_active()
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_today date := (now() at time zone 'America/Chicago')::date;
  v_stage uuid;
  v_moved integer := 0;
  r record;
begin
  select id into v_stage from public.pipeline_stages where lower(name) = 'active' limit 1;

  for r in
    select c.id as client_id, c.status as client_status, p.id as project_id, p.status as project_status
      from public.clients c
      join lateral (
        select pr.id, pr.status, pr.start_date
          from public.projects pr
         where pr.client_id = c.id and pr.status <> 'completed'
         order by pr.created_at desc
         limit 1
      ) p on true
     where not c.is_discarded
       and p.start_date <= v_today
       and (   (c.status = 'sold'   and p.status in ('sold', 'active'))
            or (c.status = 'active' and p.status = 'sold'))
  loop
    if r.project_status = 'sold' then
      update public.projects set status = 'active', active_at = now() where id = r.project_id;
    end if;

    if r.client_status = 'sold' then
      update public.clients
         set status = 'active', pipeline_stage_id = coalesce(v_stage, pipeline_stage_id)
       where id = r.client_id;
      insert into public.stage_history (client_id, from_stage, to_stage) values (r.client_id, 'sold', 'active');
      insert into public.activity_log (client_id, action_type, description)
      values (r.client_id, 'status_changed', 'Automatically moved to Active — start date reached');
    end if;

    v_moved := v_moved + 1;
  end loop;

  return v_moved;
end;
$$;

-- Only the scheduled job (postgres) and the service role may run it.
revoke execute on function public.auto_move_sold_to_active() from public, anon, authenticated;
grant execute on function public.auto_move_sold_to_active() to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'auto-move-to-active';
select cron.schedule('auto-move-to-active', '5 6 * * *', 'select public.auto_move_sold_to_active();');

commit;

-- VERIFY after running (one row: schedule "5 6 * * *", active = true):
-- select jobname, schedule, active, command from cron.job where jobname = 'auto-move-to-active';
--
-- PREVIEW, read-only (who the next run would move, as of today in Central time):
-- select c.first_name, c.last_name, c.status as client_status, p.status as project_status, p.start_date from public.clients c join lateral (select pr.status, pr.start_date from public.projects pr where pr.client_id = c.id and pr.status <> 'completed' order by pr.created_at desc limit 1) p on true where not c.is_discarded and p.start_date <= (now() at time zone 'America/Chicago')::date and ((c.status = 'sold' and p.status in ('sold', 'active')) or (c.status = 'active' and p.status = 'sold'));
