-- Atomic bid placement: lock, cooldown, stale-bid check and writes in one transaction.
-- Run in the Supabase SQL editor (after db/demo_mode.sql).

create or replace function public.place_bid(
  p_nomination_id public.auction_nominations.id%type,
  p_team_id public.league_teams.id%type,
  p_amount integer,
  p_expected_bid integer,
  p_cooldown_ms integer default 3000
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nomination public.auction_nominations%rowtype;
  v_team public.league_teams%rowtype;
  v_last_bid_at timestamptz;
  v_elapsed_ms numeric;
  v_budget integer;
  v_is_demo boolean := false;
  v_bid public.auction_bids%rowtype;
begin
  select * into v_team from public.league_teams where id = p_team_id;
  if not found or v_team.user_id is distinct from auth.uid() then
    return jsonb_build_object('status', 'forbidden');
  end if;

  -- Row lock: concurrent bids on the same nomination are processed one at a time
  select * into v_nomination
  from public.auction_nominations
  where id = p_nomination_id
  for update;

  if not found or v_nomination.status <> 'in_corso' then
    return jsonb_build_object('status', 'closed');
  end if;

  if exists (
    select 1 from public.auction_withdrawals
    where nomination_id = p_nomination_id and team_id = p_team_id
  ) then
    return jsonb_build_object('status', 'withdrawn');
  end if;

  if v_nomination.highest_bidder_team_id is not distinct from p_team_id then
    return jsonb_build_object('status', 'already_leading');
  end if;

  select max(created_at) into v_last_bid_at
  from public.auction_bids
  where nomination_id = p_nomination_id;

  if v_last_bid_at is not null then
    v_elapsed_ms := extract(epoch from (clock_timestamp() - v_last_bid_at)) * 1000;
    if v_elapsed_ms < p_cooldown_ms then
      return jsonb_build_object(
        'status', 'cooldown',
        'retry_after_ms', ceil(p_cooldown_ms - v_elapsed_ms)
      );
    end if;
  end if;

  if coalesce(v_nomination.current_bid, v_nomination.base_price, 1)
       is distinct from p_expected_bid then
    return jsonb_build_object(
      'status', 'outdated',
      'current_bid', coalesce(v_nomination.current_bid, v_nomination.base_price, 1)
    );
  end if;

  if p_amount <= p_expected_bid then
    return jsonb_build_object('status', 'too_low');
  end if;

  v_budget := coalesce(v_team.budget, 0);

  select coalesce(a.is_demo, false) into v_is_demo
  from public.auctions a where a.id = v_nomination.auction_id;

  if v_is_demo then
    v_budget := v_budget - coalesce((
      select sum(price) from public.demo_team_players
      where auction_id = v_nomination.auction_id and team_id = p_team_id
    ), 0);
  end if;

  if p_amount > v_budget then
    return jsonb_build_object('status', 'insufficient_budget');
  end if;

  insert into public.auction_bids (auction_id, nomination_id, team_id, amount)
  values (v_nomination.auction_id, p_nomination_id, p_team_id, p_amount)
  returning * into v_bid;

  update public.auction_nominations
  set current_bid = p_amount, highest_bidder_team_id = p_team_id
  where id = p_nomination_id;

  return jsonb_build_object(
    'status', 'ok',
    'bid', jsonb_build_object(
      'id', v_bid.id,
      'team_id', v_bid.team_id,
      'amount', v_bid.amount,
      'created_at', v_bid.created_at
    )
  );
end;
$$;

-- EXECUTE is granted to PUBLIC by default; the function itself checks auth.uid().
