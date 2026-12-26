// Node only. The browser receives presence and source indicators, never stored values.
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {createClient} from '@supabase/supabase-js'
import {z} from 'zod'

const secret = z.string().trim().min(8).max(4096).regex(/^\S+$/)
export const schemas = {
  blob:z.object({token:secret.regex(/^vercel_blob_rw_/)}).strict(),
  openai:z.object({key:secret.regex(/^sk-(?!admin-)/)}).strict(),
  dropbox:z.object({appKey:secret,appSecret:secret,redirect:z.string().url().max(512)}).strict(),
  reports:z.object({key:secret.regex(/^sk-admin-/),project:z.string().trim().regex(/^proj_[a-zA-Z0-9_-]{1,140}$/)}).strict()
}
export const providers=Object.keys(schemas)

function defaults() {
  return {
    openai:{key:process.env.OPENAI_API_KEY},
    blob:{token:process.env.BLOB_READ_WRITE_TOKEN},
    dropbox:{appKey:process.env.DROPBOX_APP_KEY,appSecret:process.env.DROPBOX_APP_SECRET,redirect:process.env.DROPBOX_REDIRECT_URI},
    reports:{key:process.env.OPENAI_ADMIN_KEY,project:process.env.EDITUP_OPENAI_PROJECT_ID}
  }
}

function vault() {
  const key = process.env.EDITUP_SETTINGS_ENCRYPTION_KEY
  const token = process.env.SUPABASE_SECRET_KEY
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!/^[a-f0-9]{64}$/i.test(key) || !token?.startsWith('sb_secret_') || !url) return null
  const endpoint = new URL(url)
  if (endpoint.protocol!=='https:' && !['localhost','127.0.0.1'].includes(endpoint.hostname)) return null
  const db = createClient(url,token,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
  const scope = process.env.EDITUP_SETTINGS_SCOPE ||
    [process.env.VERCEL_PROJECT_ID || 'editup',process.env.VERCEL_ENV || 'local'].join(':')
  const table = () => db.from('editup_integrations')
  const aad = provider=>Buffer.from(JSON.stringify(['editup-v1',scope,provider]))
  return {
    async read(provider) {
      let query = table().select('provider,sealed_data').eq('scope',scope)
      if (provider) query=query.eq('provider',provider)
      const {data} = await query.throwOnError()
      return Object.fromEntries(data.map(row=>{
        const buf=Buffer.from(row.sealed_data,'base64')
        const decipher=createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),buf.subarray(0,12))
        decipher.setAAD(aad(row.provider))
        decipher.setAuthTag(buf.subarray(-16))
        const raw=Buffer.concat([decipher.update(buf.subarray(12,-16)),decipher.final()])
        return [row.provider,schemas[row.provider].parse(JSON.parse(raw.toString()))]
      }))
    },
    async write(provider,value) {
      if (value===null) {
        await table().delete().eq('scope',scope).eq('provider',provider).throwOnError()
        return
      }
      const iv=randomBytes(12)
      const cipher=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv)
      cipher.setAAD(aad(provider))
      const sealed_data=Buffer.concat([iv,cipher.update(JSON.stringify(value)),cipher.final(),cipher.getAuthTag()]).toString('base64')
      await table().upsert({scope,provider,sealed_data,updated_at:new Date().toISOString()},
        {onConflict:'scope,provider'}).throwOnError()
    }
  }
}

export async function integrationConfig(provider) {
  const store=vault()
  const stored=store ? await store.read(provider) : {}
  const env=defaults()
  return {
    values:{...env,...stored}, write:store?.write,
    sources:Object.fromEntries(providers.map(id=>[id,
      stored[id]?'panel':Object.values(env[id]).every(Boolean)?'server':'missing']))
  }
}
