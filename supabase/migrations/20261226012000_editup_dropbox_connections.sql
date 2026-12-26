-- Apply after 20261226011000_editup_private_versions.sql.
begin;
create table public.editup_dropbox_connections (
  id uuid primary key,
  workspace_id uuid not null unique,
  owner_id uuid not null,
  sealed_data text not null check (char_length(sealed_data) between 40 and 32768),
  created_at timestamptz not null default now(),
  foreign key (owner_id, workspace_id)
    references public.editup_workspaces(owner_id, id) on delete cascade
);

-- No browser policies. Access is restricted to the backend, even for the owner.
alter table public.editup_dropbox_connections enable row level security;
revoke all on public.editup_dropbox_connections from public, anon, authenticated;
grant select, insert, delete, update (sealed_data) on public.editup_dropbox_connections to service_role;
commit;
