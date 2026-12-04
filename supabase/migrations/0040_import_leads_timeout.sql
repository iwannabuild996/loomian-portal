-- Large files take longer than the default time limit for signed-in API requests ("canceling
-- statement due to statement timeout"). Allow the lead importer alone up to 60 seconds; PostgREST
-- applies a function's statement_timeout to the request that calls it.
alter function import_leads(jsonb, boolean, boolean) set statement_timeout = '60s';

notify pgrst, 'reload config';
notify pgrst, 'reload schema';
