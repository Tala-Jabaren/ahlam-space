-- Supports the new "weekly class digest" email (GET /api/cron/weekly-
-- class-digest), sent every Monday and Thursday to every member who
-- hasn't opted out, listing the next 7 days' upcoming classes with a
-- booking link.
--
-- REVIEW AND RUN MANUALLY in the Supabase SQL editor as postgres. Written
-- to run once; re-running is safe (IF NOT EXISTS / IF NOT EXISTS throughout).

begin;

-- =============================================================================
-- 1. profiles.reminders_enabled / profiles.reminder_token
-- =============================================================================
--
-- reminders_enabled defaults true (opt-out, not opt-in), per spec.
--
-- reminder_token is a per-member capability token embedded in the
-- unsubscribe/resubscribe email links instead of the member's user id or
-- email, so a leaked or forwarded link can only toggle that one member's
-- own reminder setting - nothing else about her account. default
-- gen_random_uuid() gives every existing row a real value immediately (so
-- the column can be NOT NULL from the start), and the unique index below
-- is what makes "look this member up by token alone, from an
-- unauthenticated request" safe (no two rows can ever share one).

alter table public.profiles
  add column if not exists reminders_enabled boolean not null default true,
  add column if not exists reminder_token uuid not null default gen_random_uuid();

create unique index if not exists profiles_reminder_token_key
  on public.profiles (reminder_token);

-- =============================================================================
-- 2. reminder_sends
-- =============================================================================
--
-- One row per successfully-claimed digest run, keyed by run_key (e.g.
-- "2026-12-08-mon" - the local Asia/Jerusalem date plus a 3-letter weekday
-- code). The cron route inserts a row here BEFORE sending anything; the
-- unique constraint on run_key is what makes a second invocation for the
-- same calendar day (the other of the two DST-offset cron entries in
-- vercel.json - see the PR description for why there are two - or a
-- manual re-trigger) a safe no-op instead of a duplicate send, with no
-- extra locking logic needed in the route itself.
--
-- RLS is enabled with ZERO policies - same deliberate deny-all as
-- admin_notification_queue (supabase/class-reminders.sql section 4): no
-- row is selectable, insertable, or updatable by anon or authenticated
-- (or even an authenticated admin) through PostgREST. Only the service
-- role can ever touch this table, which is exactly what the cron route
-- uses (createAdminClient()) - nothing about this table is ever reached
-- through a SECURITY DEFINER function, unlike admin_notification_queue,
-- since nothing other than that one server-side route ever writes to it.

create table if not exists public.reminder_sends (
  id uuid primary key default gen_random_uuid(),
  run_key text not null unique,
  sent_at timestamptz not null default now(),
  recipients_count integer not null default 0
);

alter table public.reminder_sends enable row level security;
revoke all on public.reminder_sends from anon, authenticated;

notify pgrst, 'reload schema';
commit;

-- =============================================================================
-- ROLLBACK (run manually if this needs to be undone):
-- =============================================================================
--
-- begin;
-- drop table if exists public.reminder_sends;
-- drop index if exists public.profiles_reminder_token_key;
-- alter table public.profiles drop column if exists reminders_enabled;
-- alter table public.profiles drop column if exists reminder_token;
-- notify pgrst, 'reload schema';
-- commit;
--
-- =============================================================================
-- Verification (read-only, after running the above):
-- =============================================================================
--
-- select id, reminders_enabled, reminder_token from public.profiles limit 5;
-- select * from public.reminder_sends;
