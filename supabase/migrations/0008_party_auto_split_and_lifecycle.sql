-- ==============================================================================
-- SEMEN Migration 0008: Auto-include late-RSVPing attendees in equal-split party expenses
-- ==============================================================================
-- When a member sets their party RSVP status to 'coming' or 'late' after one or
-- more equal-split expenses have already been created for that party, automatically
-- add them to each equal-split expense (amount > 0) and recalculate every
-- participant's equal share accurately to the cent.
-- Individual/custom split expenses are intentionally left untouched.

create or replace function public.sync_party_equal_expenses_for_attendee(
  p_party_id uuid,
  p_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_exp record;
  v_share record;
  v_participant_count integer;
  v_total_cents bigint;
  v_base_cents bigint;
  v_remainder_cents bigint;
  v_idx integer;
  v_new_owed numeric(14,2);
  v_is_payer boolean;
  v_is_settled boolean;
  v_new_paid numeric(14,2);
begin
  -- Guard direct RPC calls so authenticated callers can only sync themselves (or staff can sync anyone).
  -- Trigger invocations run inside the same authenticated session or service context.
  if v_caller is not null
     and v_caller <> p_user_id
     and not private.is_admin_or_owner() then
    raise exception 'Not authorized to sync expense shares for another user.';
  end if;

  -- Confirm the target user is actually attending ('coming' or 'late')
  if not exists (
    select 1
    from public.party_rsvps pr
    where pr.party_id = p_party_id
      and pr.user_id = p_user_id
      and pr.status in ('coming', 'late')
  ) then
    return;
  end if;

  for v_exp in
    select id, payer_id, amount
    from public.party_expenses
    where party_id = p_party_id
      and split_mode = 'shared'
      and amount > 0
    for update
  loop
    -- Skip if attendee is already included in this expense
    if exists (
      select 1
      from public.party_expense_shares pes
      where pes.expense_id = v_exp.id
        and pes.user_id = p_user_id
    ) then
      continue;
    end if;

    -- Insert new attendee share row first
    insert into public.party_expense_shares (expense_id, user_id, amount_owed, amount_paid, is_settled)
    values (
      v_exp.id,
      p_user_id,
      0,
      0,
      (p_user_id = v_exp.payer_id)
    )
    on conflict (expense_id, user_id) do nothing;

    select count(*)::integer
    into v_participant_count
    from public.party_expense_shares
    where expense_id = v_exp.id;

    if v_participant_count <= 0 then
      continue;
    end if;

    v_total_cents := round(v_exp.amount * 100)::bigint;
    v_base_cents := floor(v_total_cents::numeric / v_participant_count)::bigint;
    v_remainder_cents := v_total_cents - (v_base_cents * v_participant_count);
    v_idx := 0;

    for v_share in
      select user_id, amount_paid, is_settled
      from public.party_expense_shares
      where expense_id = v_exp.id
      order by (user_id = v_exp.payer_id) desc, user_id asc
    loop
      v_new_owed := round(((v_base_cents + case when v_idx < v_remainder_cents then 1 else 0 end)::numeric / 100), 2);
      v_is_payer := (v_share.user_id = v_exp.payer_id);
      v_is_settled := v_is_payer or v_share.is_settled;
      v_new_paid := case
        when v_is_settled then v_new_owed
        else least(v_share.amount_paid, v_new_owed)
      end;

      update public.party_expense_shares
      set amount_owed = v_new_owed,
          amount_paid = v_new_paid,
          is_settled = v_is_settled
      where expense_id = v_exp.id
        and user_id = v_share.user_id;

      v_idx := v_idx + 1;
    end loop;
  end loop;
end;
$$;

revoke all on function public.sync_party_equal_expenses_for_attendee(uuid, uuid) from public;
grant execute on function public.sync_party_equal_expenses_for_attendee(uuid, uuid) to authenticated;

create or replace function public.trg_fn_party_rsvp_auto_equal_split()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status in ('coming', 'late') then
    perform public.sync_party_equal_expenses_for_attendee(new.party_id, new.user_id);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_party_rsvp_auto_equal_split on public.party_rsvps;
create trigger trg_party_rsvp_auto_equal_split
  after insert or update of status on public.party_rsvps
  for each row
  execute function public.trg_fn_party_rsvp_auto_equal_split();
