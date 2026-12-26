-- Independent of user workspaces. Only the server may read the encrypted values.
begin;
create table public.editup_integrations (
  scope text not null check (char_length(scope) between 1 and 160),
  provider text not null check (provider in ('openai','blob','dropbox','reports')),
  sealed_data text not null check (char_length(sealed_data) between 40 and 32768),
  updated_at timestamptz not null default now(),
  primary key (scope, provider)
);
alter table public.editup_integrations enable row level security;
revoke all on public.editup_integrations from public, anon, authenticated;
grant select, insert, update, delete on public.editup_integrations to service_role;
commit;
