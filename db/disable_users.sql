-- Disabled users: they cannot log in and don't count towards max_participants.
-- Run once in the Supabase SQL editor.

alter table public.profiles
  add column if not exists is_disabled boolean not null default false;
