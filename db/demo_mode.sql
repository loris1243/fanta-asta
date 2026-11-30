-- Demo mode: test auctions that never touch real budgets or rosters.
-- Run once in the Supabase SQL editor.

alter table public.auctions
  add column if not exists is_demo boolean not null default false;

-- Demo purchases live in their own tables, so league_team_players,
-- auction_transactions and league_teams.budget are never modified by a demo auction.
create table if not exists public.demo_team_players
  (like public.league_team_players including defaults including identity);

create table if not exists public.demo_auction_transactions
  (like public.auction_transactions including defaults including identity);

alter table public.demo_team_players enable row level security;
alter table public.demo_auction_transactions enable row level security;

drop policy if exists "demo_team_players_all" on public.demo_team_players;
create policy "demo_team_players_all" on public.demo_team_players
  for all to authenticated using (true) with check (true);

drop policy if exists "demo_auction_transactions_all" on public.demo_auction_transactions;
create policy "demo_auction_transactions_all" on public.demo_auction_transactions
  for all to authenticated using (true) with check (true);
