-- Betreuungsplaner: Tabellen, Rechte, Funktionen
-- Rollen: 'parent' legt Slots an, 'grandparent' übernimmt Slots.

-- ---------------------------------------------------------------
-- Tabellen
-- ---------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  role text not null check (role in ('parent', 'grandparent')),
  notify boolean not null default true,          -- Push-Benachrichtigungen
  remind_evening boolean not null default true,  -- Erinnerung am Vorabend
  created_at timestamptz not null default now()
);

create table public.slots (
  id uuid primary key default gen_random_uuid(),
  slot_date date not null,
  start_time time not null,
  end_time time not null,
  category text not null default 'Sonstiges',
  note text,
  taken_by uuid references public.profiles(id) on delete set null,
  series_id uuid,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint slot_time_order check (end_time > start_time),
  constraint slot_note_length check (note is null or char_length(note) <= 500),
  constraint slot_category_length check (char_length(category) <= 60)
);
create index slots_date_idx on public.slots (slot_date, start_time);
create index slots_taken_idx on public.slots (taken_by);

-- Verlauf für "Neuigkeiten" und Push. Wird nur von Triggern geschrieben.
create table public.events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('created', 'created_series', 'updated', 'deleted', 'taken', 'released', 'open_tomorrow')),
  actor uuid references public.profiles(id) on delete set null,
  affected uuid references public.profiles(id) on delete set null,
  slot_id uuid,
  slot_date date,
  start_time time,
  end_time time,
  category text,
  count int not null default 1
);
create index events_created_idx on public.events (created_at desc);

create table public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index push_user_idx on public.push_subscriptions (user_id);

-- ---------------------------------------------------------------
-- Hilfsfunktion: Rolle des angemeldeten Nutzers
-- ---------------------------------------------------------------
create or replace function public.my_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid()
$$;

-- ---------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.slots enable row level security;
alter table public.events enable row level security;
alter table public.push_subscriptions enable row level security;

-- Anonyme Besucher sehen nichts.
revoke all on public.profiles, public.slots, public.events, public.push_subscriptions from anon;

-- profiles: alle Familienmitglieder sehen sich gegenseitig; jeder ändert nur
-- seine eigenen Benachrichtigungs-Einstellungen.
create policy profiles_select on public.profiles
  for select to authenticated
  using (public.my_role() is not null);
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());
revoke insert, update, delete on public.profiles from authenticated;
grant update (notify, remind_evening) on public.profiles to authenticated;

-- slots: alle lesen, nur Eltern schreiben. Großeltern übernehmen über take_slot/release_slot.
create policy slots_select on public.slots
  for select to authenticated
  using (public.my_role() is not null);
create policy slots_insert_parent on public.slots
  for insert to authenticated
  with check (public.my_role() = 'parent');
create policy slots_update_parent on public.slots
  for update to authenticated
  using (public.my_role() = 'parent')
  with check (public.my_role() = 'parent');
create policy slots_delete_parent on public.slots
  for delete to authenticated
  using (public.my_role() = 'parent');

-- events: alle lesen, niemand schreibt direkt.
create policy events_select on public.events
  for select to authenticated
  using (public.my_role() is not null);
revoke insert, update, delete on public.events from authenticated;

-- push_subscriptions: jeder verwaltet nur seine eigenen Geräte.
create policy push_own on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.my_role() is not null);

-- ---------------------------------------------------------------
-- Slot übernehmen / austragen (Großeltern)
-- ---------------------------------------------------------------
create or replace function public.take_slot(p_id uuid)
returns public.slots
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.slots;
begin
  if public.my_role() is distinct from 'grandparent' then
    raise exception 'Nur Großeltern können Slots übernehmen.';
  end if;
  update public.slots
     set taken_by = auth.uid()
   where id = p_id
     and taken_by is null
     and slot_date >= (now() at time zone 'Europe/Berlin')::date
  returning * into r;
  if r.id is null then
    raise exception 'Dieser Slot ist leider nicht mehr frei.';
  end if;
  return r;
end
$$;

create or replace function public.release_slot(p_id uuid)
returns public.slots
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.slots;
begin
  update public.slots
     set taken_by = null
   where id = p_id
     and taken_by = auth.uid()
  returning * into r;
  if r.id is null then
    raise exception 'Dieser Slot ist nicht für dich eingetragen.';
  end if;
  return r;
end
$$;

revoke execute on function public.take_slot(uuid) from anon;
revoke execute on function public.release_slot(uuid) from anon;

-- Für den täglichen Keep-alive-Aufruf (hält das kostenlose Projekt wach).
create or replace function public.ping()
returns text
language sql
stable
as $$ select 'ok'::text $$;
grant execute on function public.ping() to anon;

-- ---------------------------------------------------------------
-- Private Einstellungen (nicht über die API erreichbar)
-- ---------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.settings (
  id int primary key default 1 check (id = 1),
  functions_url text,
  secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
insert into private.settings (id) values (1);

-- Die Edge Functions holen sich damit das gemeinsame Geheimnis (nur mit Service-Schlüssel).
create or replace function public.internal_secret()
returns text
language sql
stable
security definer
set search_path = private
as $$ select secret from private.settings where id = 1 $$;
revoke execute on function public.internal_secret() from public, anon, authenticated;
grant execute on function public.internal_secret() to service_role;

-- ---------------------------------------------------------------
-- Trigger: updated_at und Verlauf (events)
-- ---------------------------------------------------------------
create or replace function private.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end
$$;
create trigger slots_touch before update on public.slots
  for each row execute function private.touch_updated_at();

-- Neue Slots: ein Eintrag pro Speichervorgang (eine Serie = eine Nachricht).
create or replace function private.on_slots_insert()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  n int;
  f record;
begin
  select count(*) into n from new_rows;
  if n = 0 then
    return null;
  end if;
  select * into f from new_rows order by slot_date, start_time limit 1;
  insert into public.events (kind, actor, slot_id, slot_date, start_time, end_time, category, count)
  values (case when n > 1 then 'created_series' else 'created' end,
          coalesce(auth.uid(), f.created_by), f.id, f.slot_date, f.start_time, f.end_time, f.category, n);
  return null;
end
$$;
create trigger slots_after_insert after insert on public.slots
  referencing new table as new_rows
  for each statement execute function private.on_slots_insert();

create or replace function private.on_slots_update()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if old.taken_by is distinct from new.taken_by then
    insert into public.events (kind, actor, affected, slot_id, slot_date, start_time, end_time, category)
    values (case when new.taken_by is not null then 'taken' else 'released' end,
            coalesce(auth.uid(), new.taken_by, old.taken_by),
            coalesce(new.taken_by, old.taken_by),
            new.id, new.slot_date, new.start_time, new.end_time, new.category);
  elsif (old.slot_date, old.start_time, old.end_time, old.category, coalesce(old.note, ''))
        is distinct from
        (new.slot_date, new.start_time, new.end_time, new.category, coalesce(new.note, '')) then
    insert into public.events (kind, actor, affected, slot_id, slot_date, start_time, end_time, category)
    values ('updated', auth.uid(), new.taken_by,
            new.id, new.slot_date, new.start_time, new.end_time, new.category);
  end if;
  return null;
end
$$;
create trigger slots_after_update after update on public.slots
  for each row execute function private.on_slots_update();

create or replace function private.on_slots_delete()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  insert into public.events (kind, actor, affected, slot_id, slot_date, start_time, end_time, category)
  values ('deleted', auth.uid(), old.taken_by,
          old.id, old.slot_date, old.start_time, old.end_time, old.category);
  return null;
end
$$;
create trigger slots_after_delete after delete on public.slots
  for each row execute function private.on_slots_delete();
