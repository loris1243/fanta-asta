-- PGv: partite giocate a voto, imported from the official listone.
-- Run once in the Supabase SQL editor.

alter table public.players
  add column if not exists pgv integer not null default 0;
