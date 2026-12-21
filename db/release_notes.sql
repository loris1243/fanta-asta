-- Per-user, per-release read receipts for the release notes modal.
-- Run once in the Supabase SQL editor.

create table if not exists public.user_release_reads (
  user_id uuid not null references auth.users(id) on delete cascade,
  release_id text not null,
  read_at timestamptz not null default now(),
  primary key (user_id, release_id)
);

alter table public.user_release_reads enable row level security;

drop policy if exists "Users can read their own release receipts"
  on public.user_release_reads;
create policy "Users can read their own release receipts"
  on public.user_release_reads
  for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can create their own release receipts"
  on public.user_release_reads;
create policy "Users can create their own release receipts"
  on public.user_release_reads
  for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own release receipts"
  on public.user_release_reads;
create policy "Users can update their own release receipts"
  on public.user_release_reads
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update on public.user_release_reads to authenticated;
