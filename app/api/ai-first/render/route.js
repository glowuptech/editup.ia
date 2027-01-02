import {authorizeCloudRequest} from '../../../../lib/ai-first/cloud-auth.mjs'
import {cloudRender} from '../../../../lib/ai-first/cloud-render.mjs'
import {validateManifest} from '../../../../lib/ai-first/manifest.mjs'
import {json} from '../../../../lib/openai/route.mjs'
export const runtime='nodejs'
export const maxDuration=300
const MAX=3_800_000
export async function POST(request){
 const blocked=await authorizeCloudRequest(request,'ai-first-render',3)
 if(blocked)return blocked
 try{
  const n=Number(request.headers.get('content-length')||0)
  if(n>MAX)return json({error:'Vídeos excedem o limite do processamento web atual (3,8 MB).'},413)
  if(!request.headers.get('content-type')?.startsWith('multipart/form-data'))return json({error:'Envie vídeos e manifesto.'},415)
  const form=await request.formData()
  const raw=form.get('manifest')
  if(typeof raw!=='string'||raw.length>200000)return json({error:'Manifesto inválido.'},400)
  const manifest=validateManifest(JSON.parse(raw))
  if(manifest.assets.some(a=>a.id==='manifest'))return json({error:'Identificador de mídia reservado.'},400)
  const files=new Map();let size=Buffer.byteLength(raw)
  for(const a of manifest.assets){
   const values=form.getAll(a.id)
   if(values.length!==1||!(values[0] instanceof File))return json({error:'Mídia ausente ou repetida.'},400)
   size+=values[0].size;files.set(a.id,values[0])
  }
  if([...form.keys()].some(k=>k!=='manifest'&&!manifest.assets.some(a=>a.id===k))||form.getAll('manifest').length!==1)return json({error:'Campos extras não permitidos.'},400)
  if(size>MAX-100000)return json({error:'Vídeos excedem o limite do processamento web atual.'},413)
  const rendered=await cloudRender({manifest,files,signal:request.signal})
  if(rendered.video.length>MAX-200000)return json({error:'O MP4 excedeu o limite de resposta da implantação web.'},413)
  const result=new FormData()
  result.set('video',new File([new Uint8Array(rendered.video)],'editup.mp4',{type:'video/mp4'}))
  result.set('timeline',JSON.stringify(rendered.timeline))
  result.set('result',JSON.stringify(rendered.result))
  return new Response(result,{headers:{'Cache-Control':'no-store'}})
 }catch(error){
  const status=[400,413,422,503].includes(error?.status)?error.status:500
  return json({error:status===503?'Renderização indisponível: Chromium não está configurado no servidor.':status===413?'Vídeo excede o limite de processamento web.':'Não foi possível renderizar este vídeo. Verifique formato, limites e dependências do servidor.'},status)
 }
}
