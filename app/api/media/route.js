import {integrationConfig} from '../../../lib/integrations.mjs'
import {createClient} from '@supabase/supabase-js'
import {BlobNotFoundError, head, issueSignedToken, presignUrl} from '@vercel/blob'
import {generateClientTokenFromReadWriteToken} from '@vercel/blob/client'
import {z} from 'zod'
import {defaultLimit, formatSize, mediaTypes} from '../../../lib/media.mjs'

export const runtime = 'nodejs'
const json = (body,status=200) => Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
const input = z.object({
  action:z.enum(['prepare','verify','read']), space:z.uuid(),
  digest:z.string().regex(/^[0-9a-f]{64}$/), size:z.int().positive(),
  type:z.string().refine(type=>mediaTypes.has(type))
}).strict()

export async function POST(request) {
  const jwt = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!jwt) return json({error:'Entre na sua conta para acessar a mídia.'},401)
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const limit = Number(process.env.EDITUP_BLOB_MAX_BYTES || defaultLimit)
  if (!url || !key || !Number.isSafeInteger(limit) || limit<1 || limit>5e12) {
    return json({error:'Configure o Vercel Blob privado e o Supabase no servidor.'},503)
  }
  const parsed = input.safeParse(await request.json().catch(()=>null))
  if (!parsed.success) return json({error:'Metadados de mídia inválidos.'},400)
  const {action,space,digest,size,type} = parsed.data
  if (action==='prepare' && size>limit) return json({error:'Limite por arquivo de '+formatSize(limit)+'.'},413)
  try {
    // Use the caller's JWT and RLS even for the workspace lookup.
    const db = createClient(url,key,{
      global:{headers:{Authorization:'Bearer '+jwt}},
      auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
    })
    const {data:{user},error} = await db.auth.getUser(jwt)
    if (error || !user || user.is_anonymous) return json({error:'Sessão inválida.'},401)
    const allowed = process.env.EDITUP_BLOB_USER_IDS?.split(',').map(s=>s.trim()).filter(Boolean)
    if (allowed?.length && !allowed.includes(user.id)) return json({error:'Conta sem acesso ao Vercel Blob.'},403)
    const {data} = await db.from('editup_workspaces').select('id').eq('owner_id',user.id)
      .eq('id',space).maybeSingle().throwOnError()
    if (!data) return json({error:'Espaço indisponível.'},403)

    const {values} = await integrationConfig('blob')
    const {token} = values.blob
    if (!token) return json({error:'Configure o Vercel Blob privado em Configurações.'},503)
    // No client-supplied URLs, pathnames or filenames. Immutable per owner and workspace.
    const pathname = 'editup/'+user.id+'/'+space+'/'+digest+'.'+mediaTypes.get(type)
    let existing
    try { existing = await head(pathname,{token}) }
    catch (e) { if (!(e instanceof BlobNotFoundError)) throw e }
    if (!existing) {
      if (action!=='prepare') return json({error:'Mídia não encontrada no Blob privado.'},404)
      const uploadToken = await generateClientTokenFromReadWriteToken({
        token,pathname,maximumSizeInBytes:size,allowedContentTypes:[type],
        addRandomSuffix:false,allowOverwrite:false,validUntil:Date.now()+4*60*60*1000
      })
      return json({pathname,uploadToken})
    }
    const address = new URL(existing.url)
    if (existing.pathname!==pathname || existing.size!==size ||
        !address.hostname.endsWith('.private.blob.vercel-storage.com') || address.protocol!=='https:') {
      return json({error:'O arquivo salvo não corresponde à mídia ou o armazenamento não é privado.'},409)
    }
    if (action!=='read') return json({ready:true})
    const signed = await issueSignedToken({token,pathname,operations:['get'],validUntil:Date.now()+15*60*1000})
    const {presignedUrl} = await presignUrl(signed,{operation:'get',pathname,access:'private'})
    return json({url:presignedUrl})
  } catch {
    return json({error:'Não foi possível acessar o armazenamento. Confira a conexão e o Blob privado.'},502)
  }
}
