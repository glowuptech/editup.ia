import {createClient} from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
let client

export function cloudClient() {
  if (!url || !key) return null
  const endpoint = new URL(url)
  if (endpoint.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(endpoint.hostname)) return null
  client ??= createClient(url, key, {auth:{
    storageKey:'editup-auth-' + endpoint.host, detectSessionInUrl:false
  }})
  return client
}

// Scope operations to the account and workspace shown when the action started.
// Postgres also enforces ownership independently via RLS and the composite FK.
export function cloudStore(client, owner) {
  const spaces = () => client.from('editup_workspaces')
  const versions = () => client.from('editup_project_versions')
  const scoped = (query, space) => query.eq('owner_id',owner).eq('workspace_id',space)
  return {
    listSpaces: () => spaces().select('id,name').eq('owner_id',owner).order('name').throwOnError(),
    createSpace: name => spaces().insert({owner_id:owner,name}).select('id,name').single().throwOnError(),
    list: (space, page) => scoped(versions().select('id,name,created_at'),space)
      .order('created_at',{ascending:false}).order('id',{ascending:false})
      .range(page*20,page*20+20).throwOnError(),
    save: (space, snapshot) => versions().insert({
      owner_id:owner, workspace_id:space, name:snapshot.project.name, snapshot
    }).select('id').single().throwOnError(),
    load: (space, id) => scoped(versions().select('snapshot'),space).eq('id',id).single().throwOnError(),
    remove: (space, id) => scoped(versions().delete(),space).eq('id',id).select('id').single().throwOnError()
  }
}
