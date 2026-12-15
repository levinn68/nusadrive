-- NUSADRIVE initial geospatial application schema
create extension if not exists postgis with schema extensions;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  preferred_transport text not null default 'car' check (preferred_transport in ('car','motorcycle','bus','walking','cycling')),
  preferred_camera text not null default 'follow' check (preferred_camera in ('follow','chase','aerial')),
  preferred_imagery text not null default 'auto' check (preferred_imagery in ('auto','photorealistic-3d','street-level')),
  playback_rate numeric(3,1) not null default 1.0 check (playback_rate in (0.5,1.0,2.0,4.0)),
  units text not null default 'metric' check (units in ('metric','imperial')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.saved_routes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  origin_name text not null,
  origin_location extensions.geography(point, 4326) not null,
  destination_name text not null,
  destination_location extensions.geography(point, 4326) not null,
  travel_mode text not null default 'car' check (travel_mode in ('car','motorcycle','bus','walking','cycling')),
  distance_meters double precision check (distance_meters is null or distance_meters >= 0),
  duration_seconds double precision check (duration_seconds is null or duration_seconds >= 0),
  route_geojson jsonb,
  provider text,
  attribution text,
  is_public boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists saved_routes_user_created_idx on public.saved_routes(user_id, created_at desc);
create index if not exists saved_routes_origin_gix on public.saved_routes using gist(origin_location);
create index if not exists saved_routes_destination_gix on public.saved_routes using gist(destination_location);
create index if not exists saved_routes_public_idx on public.saved_routes(is_public, created_at desc) where is_public = true;

create table if not exists public.simulation_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  saved_route_id uuid references public.saved_routes(id) on delete set null,
  status text not null default 'started' check (status in ('started','paused','completed','abandoned')),
  progress numeric(6,5) not null default 0 check (progress between 0 and 1),
  elapsed_seconds double precision not null default 0 check (elapsed_seconds >= 0),
  camera_mode text not null default 'follow' check (camera_mode in ('follow','chase','aerial')),
  imagery_mode text not null default 'fallback' check (imagery_mode in ('photorealistic-3d','street-level','fallback')),
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists simulation_sessions_user_started_idx on public.simulation_sessions(user_id, started_at desc);

create table if not exists public.recent_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  query text not null,
  place_name text,
  formatted_address text,
  location extensions.geography(point, 4326),
  created_at timestamptz not null default now()
);
create index if not exists recent_searches_user_created_idx on public.recent_searches(user_id, created_at desc);
create index if not exists recent_searches_location_gix on public.recent_searches using gist(location);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), new.raw_user_meta_data ->> 'avatar_url')
  on conflict (id) do nothing;
  insert into public.user_preferences (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created_nusadrive on auth.users;
create trigger on_auth_user_created_nusadrive after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at = now(); return new; end; $$;
drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles for each row execute procedure public.set_updated_at();
drop trigger if exists preferences_set_updated_at on public.user_preferences;
create trigger preferences_set_updated_at before update on public.user_preferences for each row execute procedure public.set_updated_at();
drop trigger if exists saved_routes_set_updated_at on public.saved_routes;
create trigger saved_routes_set_updated_at before update on public.saved_routes for each row execute procedure public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.saved_routes enable row level security;
alter table public.simulation_sessions enable row level security;
alter table public.recent_searches enable row level security;

create policy "Profiles are viewable by their owner" on public.profiles for select to authenticated using (auth.uid() = id);
create policy "Profiles are editable by their owner" on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create policy "Preferences are manageable by their owner" on public.user_preferences for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can view their own routes and public routes" on public.saved_routes for select to authenticated using (auth.uid() = user_id or is_public = true);
create policy "Users can create their own routes" on public.saved_routes for insert to authenticated with check (auth.uid() = user_id);
create policy "Users can update their own routes" on public.saved_routes for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete their own routes" on public.saved_routes for delete to authenticated using (auth.uid() = user_id);
create policy "Users can manage their own simulation sessions" on public.simulation_sessions for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can manage their own recent searches" on public.recent_searches for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant usage on schema public to anon, authenticated;
grant select on public.saved_routes to anon;
grant select, insert, update, delete on public.profiles, public.user_preferences, public.saved_routes, public.simulation_sessions, public.recent_searches to authenticated;
