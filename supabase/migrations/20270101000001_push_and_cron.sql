-- Push: Jeder neue Verlaufseintrag ruft die Edge Function "notify" auf.
-- Erinnerung: täglich um 19:00 Uhr (Berlin) ruft pg_cron die Edge Function "remind" auf.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create or replace function private.call_function(p_name text, p_body jsonb)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
declare
  s private.settings;
begin
  select * into s from private.settings where id = 1;
  if s.functions_url is null or position('__PROJECT_REF__' in s.functions_url) > 0 then
    return; -- noch nicht konfiguriert (siehe 20270101000002_config.sql)
  end if;
  perform net.http_post(
    url := s.functions_url || '/' || p_name,
    body := p_body,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-secret', s.secret),
    timeout_milliseconds := 5000
  );
end
$$;
revoke execute on function private.call_function(text, jsonb) from public;

create or replace function private.on_event_insert()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  perform private.call_function('notify', jsonb_build_object('event_id', new.id));
  return null;
end
$$;
create trigger events_after_insert after insert on public.events
  for each row execute function private.on_event_insert();

-- 17:00 und 18:00 UTC = 19:00 Uhr Berlin im Sommer bzw. Winter.
-- Die Funktion prüft selbst, ob es in Berlin gerade 19 Uhr ist.
select cron.schedule(
  'betreuung-erinnerung',
  '0 17,18 * * *',
  $cron$ select private.call_function('remind', '{}'::jsonb) $cron$
);
