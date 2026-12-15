-- Inbound lead webhooks (Housing.com, 99acres, ...). The lead-webhook Edge Function stores every
-- request exactly as received; turning payloads into leads is done later.

-- One row per portal. The token is the secret part of the URL we hand to the portal.
create table webhook_sources (
  source text primary key check (source ~ '^[a-z0-9_-]+$'),
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
alter table webhook_sources enable row level security;
create policy "admin read webhook_sources" on webhook_sources for select to authenticated
  using (current_role_is('admin'));

insert into webhook_sources (source) values ('housing'), ('acres99');

-- Every request received, untouched.
create table webhook_leads (
  id bigint generated always as identity primary key,
  source text not null references webhook_sources on update cascade,
  payload jsonb,          -- the body when it is JSON (or form fields)
  raw_body text,          -- the body as text, always
  content_type text,
  headers jsonb,          -- request headers, minus credentials
  query jsonb,            -- query string parameters
  received_at timestamptz not null default now(),
  processed_at timestamptz -- set once the later parsing step has handled it
);
create index on webhook_leads (source, received_at desc);
create index on webhook_leads (received_at desc) where processed_at is null;

alter table webhook_leads enable row level security;
create policy "staff read webhook_leads" on webhook_leads for select to authenticated
  using (current_role_is('admin', 'editor'));

notify pgrst, 'reload schema';
