-- EditUp.IA | First installation. Fail atomically if either name is already taken.
begin;

create table public.editup_workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (owner_id, id),
  unique (owner_id, name)
);

create table public.editup_project_versions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  workspace_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  snapshot jsonb not null check (
    octet_length(snapshot::text) <= 5242880 and
    (snapshot->'schemaVersion' = '1'::jsonb and
     jsonb_typeof(snapshot->'project'->'clips') = 'array' and
     jsonb_typeof(snapshot->'assets') = 'array') is true
  ),
  created_at timestamptz not null default now(),
  foreign key (owner_id, workspace_id)
    references public.editup_workspaces(owner_id, id) on delete cascade
);

create index editup_versions_by_workspace
  on public.editup_project_versions (owner_id, workspace_id, created_at desc, id desc);

alter table public.editup_workspaces enable row level security;
alter table public.editup_project_versions enable row level security;

-- Supabase default grants can include UPDATE and TRUNCATE. Start with none.
revoke all on public.editup_workspaces, public.editup_project_versions from public, anon, authenticated;
grant select, insert (owner_id, name) on public.editup_workspaces to authenticated;
grant select, insert (owner_id, workspace_id, name, snapshot), delete
  on public.editup_project_versions to authenticated;

create policy editup_workspace_read on public.editup_workspaces
  for select to authenticated using (owner_id = (select auth.uid()));
create policy editup_workspace_create on public.editup_workspaces
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy editup_version_read on public.editup_project_versions
  for select to authenticated using (owner_id = (select auth.uid()));
create policy editup_version_create on public.editup_project_versions
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy editup_version_delete on public.editup_project_versions
  for delete to authenticated using (owner_id = (select auth.uid()));

commit;
