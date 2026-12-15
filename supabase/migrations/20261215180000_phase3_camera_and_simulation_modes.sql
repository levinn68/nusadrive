-- NUSADRIVE Phase 3 additive migration:
-- 1. Expand camera mode check constraints to support all 5 camera presets:
--    cockpit, chase, follow, aerial, free.
-- 2. Add simulation_mode column ('kinematic' | 'linear') to user_preferences and simulation_sessions.

do $$
declare
  pref_constraint text;
  sess_constraint text;
begin
  select conname into pref_constraint
  from pg_constraint
  where conrelid = 'public.user_preferences'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) ilike '%preferred_camera%';

  if pref_constraint is not null then
    execute format('alter table public.user_preferences drop constraint %I', pref_constraint);
  end if;

  alter table public.user_preferences
    add constraint user_preferences_preferred_camera_check
    check (preferred_camera in ('cockpit', 'chase', 'follow', 'aerial', 'free'));

  select conname into sess_constraint
  from pg_constraint
  where conrelid = 'public.simulation_sessions'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) ilike '%camera_mode%';

  if sess_constraint is not null then
    execute format('alter table public.simulation_sessions drop constraint %I', sess_constraint);
  end if;

  alter table public.simulation_sessions
    add constraint simulation_sessions_camera_mode_check
    check (camera_mode in ('cockpit', 'chase', 'follow', 'aerial', 'free'));
end $$;

alter table public.user_preferences
  add column if not exists simulation_mode text not null default 'kinematic'
  check (simulation_mode in ('kinematic', 'linear'));

alter table public.simulation_sessions
  add column if not exists simulation_mode text not null default 'kinematic'
  check (simulation_mode in ('kinematic', 'linear'));
