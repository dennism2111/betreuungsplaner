-- Ordnet die in Supabase angelegten Nutzer (Authentication → Users) Namen und Rollen zu.
-- Kopie als members.local.sql anlegen (wird nicht ins Git übernommen), E-Mail-Adressen eintragen
-- und im Supabase-Dashboard im SQL Editor ausführen.

insert into public.profiles (id, name, role)
select u.id, m.name, m.role
from auth.users u
join (values
  ('elternteil1@example.com', 'Vorname', 'parent'),
  ('elternteil2@example.com', 'Vorname', 'parent'),
  ('grosselternteil1@example.com', 'Vorname', 'grandparent'),
  ('grosselternteil2@example.com', 'Vorname', 'grandparent')
) as m(email, name, role) on lower(u.email) = lower(m.email)
on conflict (id) do update set name = excluded.name, role = excluded.role;

-- Kontrolle: sollte 4 Zeilen zeigen
select p.name, p.role, u.email from public.profiles p join auth.users u on u.id = p.id order by p.role, p.name;
