-- Apply in the Supabase SQL editor before using the new release rules.
begin;

alter table public.league_settings
  add column if not exists release_in_list_percentage integer not null default 50 check (release_in_list_percentage between 0 and 100),
  add column if not exists release_in_list_rounding text not null default 'floor' check (release_in_list_rounding in ('floor', 'ceil', 'nearest')),
  add column if not exists release_in_list_minimum integer not null default 1 check (release_in_list_minimum >= 0),
  add column if not exists release_out_list_percentage integer not null default 50 check (release_out_list_percentage between 0 and 100),
  add column if not exists release_out_list_rounding text not null default 'floor' check (release_out_list_rounding in ('floor', 'ceil', 'nearest')),
  add column if not exists release_out_list_minimum integer not null default 1 check (release_out_list_minimum >= 0);

create or replace function public.release_league_player(
  p_team_player_id text,
  p_release_type text,
  p_replacement_id text default null
) returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_roster public.league_team_players%rowtype;
  v_player public.players%rowtype;
  v_replacement public.players%rowtype;
  v_settings public.league_settings%rowtype;
  v_percentage integer;
  v_rounding text;
  v_minimum integer;
  v_amount numeric;
  v_refund integer := 0;
begin
  if p_release_type is null or p_release_type not in ('ordinary', 'repair') then
    raise exception 'Seleziona un tipo di svincolo valido.';
  end if;
  if p_release_type = 'ordinary' and (p_replacement_id is null or p_replacement_id = '') then
    raise exception 'Il rimpiazzo è obbligatorio per lo svincolo ordinario.';
  end if;
  if p_release_type = 'repair' and p_replacement_id is not null then
    raise exception 'Il rimpiazzo durante la riparazione va acquistato all’asta.';
  end if;

  select * into v_roster from public.league_team_players
  where id::text = p_team_player_id for update;
  if not found then
    raise exception 'Giocatore in rosa non trovato.';
  end if;
  if v_roster.price is null or v_roster.price < 0 then
    raise exception 'Costo d’acquisto del giocatore non valido.';
  end if;

  select * into v_player from public.players where id = v_roster.player_id;
  if not found then
    raise exception 'Giocatore non trovato nel listone.';
  end if;
  perform 1 from public.league_teams where id = v_roster.team_id for update;
  if not found then
    raise exception 'Squadra della lega non trovata.';
  end if;

  if p_release_type = 'ordinary' then
    select * into v_replacement from public.players
    where id::text = p_replacement_id for update;
    if not found then
      raise exception 'Giocatore di rimpiazzo non trovato.';
    end if;
    if coalesce(v_replacement.is_out, false) then
      raise exception 'Il rimpiazzo deve essere presente nel listone.';
    end if;
    if v_player.role is null or v_replacement.role is null or
       lower(v_player.role) <> lower(v_replacement.role) then
      raise exception 'Il rimpiazzo deve avere lo stesso ruolo del giocatore svincolato.';
    end if;
    if exists (select 1 from public.league_team_players where player_id = v_replacement.id) then
      raise exception 'Il giocatore di rimpiazzo è già assegnato a una squadra.';
    end if;
    delete from public.league_team_players where id = v_roster.id;
    insert into public.league_team_players (team_id, player_id, price, player_name, role)
    values (v_roster.team_id, v_replacement.id, v_roster.price, v_replacement.name, v_replacement.role);
  else
    select * into v_settings from public.league_settings where id = 1;
    if not found then
      raise exception 'Impostazioni della lega non trovate.';
    end if;
    if coalesce(v_player.is_out, false) then
      v_percentage := v_settings.release_out_list_percentage;
      v_rounding := v_settings.release_out_list_rounding;
      v_minimum := v_settings.release_out_list_minimum;
    else
      v_percentage := v_settings.release_in_list_percentage;
      v_rounding := v_settings.release_in_list_rounding;
      v_minimum := v_settings.release_in_list_minimum;
    end if;
    if v_percentage is null or v_percentage not between 0 and 100 or
       v_minimum is null or v_minimum < 0 or
       v_rounding is null or v_rounding not in ('floor', 'ceil', 'nearest') then
      raise exception 'Impostazioni rimborso svincoli non valide.';
    end if;
    v_amount := v_roster.price::numeric * v_percentage / 100;
    v_refund := greatest(v_minimum, case v_rounding
      when 'floor' then floor(v_amount)
      when 'ceil' then ceil(v_amount)
      else round(v_amount)
    end)::integer;
    delete from public.league_team_players where id = v_roster.id;
    update public.league_teams set budget = budget + v_refund
    where id = v_roster.team_id and budget is not null;
    if not found then
      raise exception 'Budget della squadra non disponibile.';
    end if;
  end if;
  return jsonb_build_object('refundAmount', v_refund);
end;
$$;

revoke all on function public.release_league_player(text, text, text)
  from public, anon, authenticated;
grant execute on function public.release_league_player(text, text, text)
  to service_role;
notify pgrst, 'reload schema';
commit;
