import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'

const migration = new URL('../supabase/migrations/20261226011000_editup_private_versions.sql',import.meta.url)

test('shared Postgres preserves existing data and isolates EditUp.IA users and workspaces', async t=>{
  const pg = new PGlite()
  t.after(()=>pg.close())
  const a = '00000000-0000-4000-8000-000000000001'
  const b = '00000000-0000-4000-8000-000000000002'
  await pg.exec(`
    create role service_role bypassrls;
    create role authenticated;
    create role anon;
    create schema auth;
    create table auth.users(id uuid primary key);
    insert into auth.users values ('${a}'), ('${b}');
    create function auth.uid() returns uuid language sql stable
      as $$ select current_setting('request.jwt.claim.sub',true)::uuid $$;
    grant usage on schema auth to authenticated;
    create table public.projects(name text);
    insert into public.projects values ('preserve');
    alter default privileges in schema public grant all on tables to anon, authenticated;
  `)
  await pg.exec(await readFile(migration,'utf8'))
  const dropbox = new URL('../supabase/migrations/20261226012000_editup_dropbox_connections.sql',import.meta.url)
  await pg.exec(await readFile(dropbox,'utf8'))
  const integrations = 'public.editup_integrations'
  await pg.exec(await readFile(new URL('../supabase/migrations/20261226033000_editup_integrations.sql',import.meta.url),'utf8'))
  const connections = 'public.editup_dropbox_connections'
  assert.deepEqual((await pg.query('select * from public.projects')).rows,[{name:'preserve'}])
  const spaces = 'public.editup_workspaces'
  const versions = 'public.editup_project_versions'
  const denied = {code:'42501'}
  await pg.exec('set role anon')
  await assert.rejects(pg.query('select * from '+integrations),denied)
  await assert.rejects(pg.query('select * from '+connections),denied)
  await assert.rejects(pg.query('select * from '+spaces),denied)
  await assert.rejects(pg.query('select * from '+versions),denied)
  await pg.exec("set role authenticated; set request.jwt.claim.sub = '"+a+"'")
  const newSpace = owner => pg.query("insert into "+spaces+" (owner_id,name) values ($1,'Studio') returning id",[owner])
  const save = (owner, space, data={schemaVersion:1,project:{clips:[]},assets:[]}) =>
    pg.query("insert into "+versions+" (owner_id,workspace_id,name,snapshot) values ($1,$2,'Corte',$3) returning id",[owner,space,data])
  await assert.rejects(newSpace(b),denied)
  const sa = (await newSpace(a)).rows[0].id
  await assert.rejects(save(a,sa,{}),{code:'23514'})
  await save(a,sa)
  await assert.rejects(pg.query('select * from '+connections),denied)
  await assert.rejects(pg.query('delete from '+connections),denied)
  await assert.rejects(pg.query('select * from '+integrations),denied)
  await pg.exec('set role service_role')
  await pg.query('insert into '+integrations+' (scope,provider,sealed_data) values ($1,$2,$3)', ['test','openai','x'.repeat(80)])
  assert.equal((await pg.query('select scope from '+integrations)).rows[0].scope,'test')
  const connect = owner => pg.query('insert into '+connections+
    ' (id,owner_id,workspace_id,sealed_data) values (gen_random_uuid(),$1,$2,$3)', [owner,sa,'x'.repeat(80)])
  await assert.rejects(connect(b),{code:'23503'})
  await connect(a)
  await assert.rejects(connect(a),{code:'23505'})
  await pg.exec('set role authenticated')
  await assert.rejects(connect(a),denied)
  await assert.rejects(pg.query("update "+versions+" set name='outro'"),denied)
  await assert.rejects(pg.query('truncate '+versions),denied)
  await pg.exec("set request.jwt.claim.sub = '"+b+"'")
  assert.equal((await pg.query('select * from '+spaces)).rows.length,0)
  assert.equal((await pg.query('select * from '+versions)).rows.length,0)
  assert.equal((await pg.query('delete from '+versions+' returning id')).rows.length,0)
  await assert.rejects(save(a,sa),denied)
  await assert.rejects(save(b,sa),{code:'23503'})
  const sb = (await newSpace(b)).rows[0].id
  await save(b,sb)
  assert.equal((await pg.query('delete from '+versions+' returning id')).rows.length,1)
  await pg.exec("set request.jwt.claim.sub = '"+a+"'")
  assert.equal((await pg.query('select * from '+versions)).rows.length,1)
})
