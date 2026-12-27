-- ==============================================================================
-- SEMEN Migration 0010: Web Push Subscriptions (PushManager + Supabase Edge)
-- ==============================================================================
-- Stores per-device Web Push subscriptions strictly scoped to each authenticated
-- user via owner-only Row Level Security (RLS).
--
-- Webhook integration (configure once in Supabase Dashboard -> Database -> Webhooks):
--   - Name:        semen-web-push-notifications
--   - Table:       public.notifications
--   - Events:      INSERT
--   - Type:        Supabase Edge Function -> web-push-send
--   - HTTP Header: x-webhook-secret: <same value as WEB_PUSH_WEBHOOK_SECRET secret>
-- ==============================================================================

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique
    check (endpoint ~ '^https://' and char_length(endpoint) <= 2048),
  p256dh text not null
    check (char_length(p256dh) between 16 and 512),
  auth text not null
    check (char_length(auth) between 8 and 256),
  user_agent text not null default ''
    check (char_length(user_agent) <= 512),
  device_label text not null default ''
    check (char_length(device_label) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_subscriptions_user_id
  on public.push_subscriptions (user_id, updated_at desc);

create or replace function public.touch_push_subscriptions_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_push_subscriptions_updated_at on public.push_subscriptions;
create trigger trg_push_subscriptions_updated_at
  before update on public.push_subscriptions
  for each row execute function public.touch_push_subscriptions_updated_at();

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own"
  on public.push_subscriptions
  for select
  to authenticated
  using (
    auth.uid() = user_id
    and private.is_user_active_not_suspended()
  );

drop policy if exists "push_subscriptions_insert_own" on public.push_subscriptions;
create policy "push_subscriptions_insert_own"
  on public.push_subscriptions
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and private.is_user_active_not_suspended()
  );

drop policy if exists "push_subscriptions_update_own" on public.push_subscriptions;
create policy "push_subscriptions_update_own"
  on public.push_subscriptions
  for update
  to authenticated
  using (
    auth.uid() = user_id
    and private.is_user_active_not_suspended()
  )
  with check (
    auth.uid() = user_id
    and private.is_user_active_not_suspended()
  );

drop policy if exists "push_subscriptions_delete_own" on public.push_subscriptions;
create policy "push_subscriptions_delete_own"
  on public.push_subscriptions
  for delete
  to authenticated
  using (auth.uid() = user_id);
