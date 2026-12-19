-- Neue Supabase-Projekte geben Tabellen in "public" nicht mehr automatisch für die API frei.
-- Deshalb hier ausdrücklich nur die Rechte, die App und Edge Functions wirklich brauchen.
-- Welche Zeilen jemand sieht oder ändert, regeln weiterhin die RLS-Policies.

-- Angemeldete Familienmitglieder (Web-App)
grant usage on schema public to anon, authenticated, service_role;
grant select on public.profiles to authenticated; -- Änderbare Spalten: siehe schema.sql
grant select, insert, update, delete on public.slots to authenticated;
grant select on public.events to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

grant execute on function public.my_role() to authenticated;
grant execute on function public.take_slot(uuid) to authenticated;
grant execute on function public.release_slot(uuid) to authenticated;

-- Edge Functions "notify" und "remind"
grant select on public.profiles, public.slots to service_role;
grant select, insert on public.events to service_role;
grant select, delete on public.push_subscriptions to service_role;
