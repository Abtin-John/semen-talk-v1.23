-- ==============================================================================
-- SEMEN Migration 0012: Native Android / iOS FCM Push Tokens
-- ==============================================================================
-- Stores per-device Firebase Cloud Messaging (FCM) registration tokens for the
-- Capacitor native mobile app (APK), strictly scoped to each authenticated user
-- via owner-only Row Level Security (RLS).
--
-- Dispatched server-side by the `web-push-send` Edge Function using the
-- `FCM_SERVICE_ACCOUNT_JSON` secret (FCM HTTP v1 API).
-- ==============================================================================

create table if not exists public.fcm_push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique
    check (char_length(token) between 20 and 4096),
  platform text not null default 'android'
    check (platform in ('android', 'ios')),
  device_label text not null default ''
    check (char_length(device_label) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_fcm_push_tokens_user_id
  on public.fcm_push_tokens (user_id, updated_at desc);

create or replace function public.touch_fcm_push_tokens_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_fcm_push_tokens_updated_at on public.fcm_push_tokens;
create trigger trg_fcm_push_tokens_updated_at
  before update on public.fcm_push_tokens
  for each row execute function public.touch_fcm_push_tokens_updated_at();

alter table public.fcm_push_tokens enable row level security;

drop policy if exists "fcm_push_tokens_select_own" on public.fcm_push_tokens;
create policy "fcm_push_tokens_select_own"
  on public.fcm_push_tokens
  for select
  to authenticated
  using (
    auth.uid() = user_id
    and private.is_user_active_not_suspended()
  );

drop policy if exists "fcm_push_tokens_insert_own" on public.fcm_push_tokens;
create policy "fcm_push_tokens_insert_own"
  on public.fcm_push_tokens
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and private.is_user_active_not_suspended()
  );

drop policy if exists "fcm_push_tokens_update_own" on public.fcm_push_tokens;
create policy "fcm_push_tokens_update_own"
  on public.fcm_push_tokens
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

drop policy if exists "fcm_push_tokens_delete_own" on public.fcm_push_tokens;
create policy "fcm_push_tokens_delete_own"
  on public.fcm_push_tokens
  for delete
  to authenticated
  using (auth.uid() = user_id);
