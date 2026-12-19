-- Adresse der Edge Functions. Claude Code ersetzt __PROJECT_REF__ vor "supabase db push"
-- durch die Projekt-ID (z. B. abcdefghijklmnop). Die Adresse ist nicht geheim.
update private.settings
   set functions_url = 'https://xmdhmvvyrpwdffrieolr.supabase.co/functions/v1'
 where id = 1;
