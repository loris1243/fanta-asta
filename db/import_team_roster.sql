-- Atomic replacement of a league team's roster and remaining budget.
-- Run once in the Supabase SQL editor after the base schema is installed.

create or replace function public.replace_league_team_roster(
  p_team_id uuid,
  p_players jsonb,
  p_remaining_budget integer
) returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if p_remaining_budget is null or p_remaining_budget < 0 then
    raise exception 'Il budget residuo non può essere negativo.';
  end if;

  if jsonb_typeof(p_players) is distinct from 'array' then
    raise exception 'I giocatori da importare devono essere un array JSON.';
  end if;

  if jsonb_array_length(p_players) = 0 then
    raise exception 'La rosa da importare non può essere vuota.';
  end if;

  perform 1
  from public.league_teams
  where id = p_team_id
  for update;

  if not found then
    raise exception 'Squadra della lega non trovata.';
  end if;

  if exists (
    select incoming.player_id
    from jsonb_to_recordset(p_players) as incoming(player_id integer)
    group by incoming.player_id
    having count(*) > 1
  ) then
    raise exception 'Il CSV contiene giocatori duplicati.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_players) as incoming(player_id integer)
    join public.league_team_players assigned
      on assigned.player_id = incoming.player_id
    where assigned.team_id <> p_team_id
  ) then
    raise exception 'Uno o più giocatori sono già assegnati a un’altra squadra.';
  end if;

  delete from public.league_team_players
  where team_id = p_team_id;

  insert into public.league_team_players
    (team_id, player_id, price, player_name, role, to_release)
  select
    p_team_id,
    incoming.player_id,
    incoming.price,
    incoming.player_name,
    incoming.role,
    false
  from jsonb_to_recordset(p_players) as incoming(
    player_id integer,
    price integer,
    player_name text,
    role text
  );

  update public.league_teams
  set budget = p_remaining_budget
  where id = p_team_id;
end;
$$;

revoke all on function public.replace_league_team_roster(uuid, jsonb, integer)
  from public, anon, authenticated;
grant execute on function public.replace_league_team_roster(uuid, jsonb, integer)
  to service_role;

notify pgrst, 'reload schema';
