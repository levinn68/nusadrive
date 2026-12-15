-- NUSADRIVE migration: harden SECURITY DEFINER trigger, optimize RLS initplan, add missing FK index and anon public-route policy

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create index if not exists simulation_sessions_saved_route_idx
  on public.simulation_sessions (saved_route_id);

-- Optimize profiles RLS policies
drop policy if exists "Profiles are viewable by their owner" on public.profiles;
create policy "Profiles are viewable by their owner"
on public.profiles
for select
to authenticated
using ((select auth.uid()) = id);

drop policy if exists "Profiles are editable by their owner" on public.profiles;
create policy "Profiles are editable by their owner"
on public.profiles
for update
to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

drop policy if exists "Profiles are insertable by their owner" on public.profiles;
create policy "Profiles are insertable by their owner"
on public.profiles
for insert
to authenticated
with check ((select auth.uid()) = id);

-- Optimize user_preferences RLS policy
drop policy if exists "Preferences are manageable by their owner" on public.user_preferences;
create policy "Preferences are manageable by their owner"
on public.user_preferences
for all
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

-- Optimize saved_routes RLS policies and enable anon select for explicitly public routes
drop policy if exists "Users can view their own routes and public routes" on public.saved_routes;
create policy "Users can view their own routes and public routes"
on public.saved_routes
for select
to authenticated
using ((select auth.uid()) = user_id or is_public = true);

drop policy if exists "Public routes are viewable by everyone" on public.saved_routes;
create policy "Public routes are viewable by everyone"
on public.saved_routes
for select
to anon
using (is_public = true);

drop policy if exists "Users can create their own routes" on public.saved_routes;
create policy "Users can create their own routes"
on public.saved_routes
for insert
to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own routes" on public.saved_routes;
create policy "Users can update their own routes"
on public.saved_routes
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own routes" on public.saved_routes;
create policy "Users can delete their own routes"
on public.saved_routes
for delete
to authenticated
using ((select auth.uid()) = user_id);

-- Optimize simulation_sessions RLS policy
drop policy if exists "Users can manage their own simulation sessions" on public.simulation_sessions;
create policy "Users can manage their own simulation sessions"
on public.simulation_sessions
for all
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

-- Optimize recent_searches RLS policy
drop policy if exists "Users can manage their own recent searches" on public.recent_searches;
create policy "Users can manage their own recent searches"
on public.recent_searches
for all
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
