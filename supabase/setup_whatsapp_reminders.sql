-- Run this ONCE in Supabase Dashboard -> SQL Editor (after deploying both Edge Functions).
-- Replace <YOUR_SUPABASE_ANON_KEY> with VITE_SUPABASE_ANON_KEY from .env before running.

-- 1. Enable extensions required for scheduled HTTP calls
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- 2. Track the last reminder run timestamp (replaces wa-reminders.state)
create table if not exists public.wa_reminder_state (
  id integer primary key default 1 check (id = 1),
  last_run_at timestamptz not null default now()
);

alter table public.wa_reminder_state enable row level security;

insert into public.wa_reminder_state (id, last_run_at)
values (1, now())
on conflict (id) do nothing;

-- 3. Remove any previous job with the same name, then schedule every 5 minutes
select cron.unschedule(jobid)
from cron.job
where jobname = 'whatsapp-task-reminders';

select cron.schedule(
  'whatsapp-task-reminders',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://fekrswxjqpqnhuvkezxv.supabase.co/functions/v1/whatsapp-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <YOUR_SUPABASE_ANON_KEY>'
    ),
    body := '{}'::jsonb
  );
  $$
);
