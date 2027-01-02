import {authorizeCloudRequest} from '../../../../lib/ai-first/cloud-auth.mjs'
import {planCloudDirector,describeCloudDirector} from '../../../../lib/ai-first/cloud-director.mjs'
import {json} from '../../../../lib/openai/route.mjs'
export const runtime='nodejs'
export const maxDuration=120
export async function GET(request){
  const blocked=await authorizeCloudRequest(request,'ai-first-plan-info',30)
  if(blocked)return blocked
  try{return json(describeCloudDirector())}catch{return json({error:'Provedor do diretor indisponível.'},503)}
}
export async function POST(request){
  const blocked=await authorizeCloudRequest(request,'ai-first-plan',8)
  if(blocked)return blocked
  try{
    if(Number(request.headers.get('content-length')||0)>256000)return json({error:'Pedido muito grande.'},413)
    const text=await request.text()
    if(Buffer.byteLength(text)>256000)return json({error:'Pedido muito grande.'},413)
    const input=JSON.parse(text)
    const result=await planCloudDirector({...input,signal:request.signal})
    return json(result)
  }catch(error){
    if(error?.name==='SyntaxError')return json({error:'JSON inválido.'},400)
    return json({error:'Não foi possível planejar a edição. Confira o pedido e a configuração do provedor.',code:error?.code||'planning_failed'},error?.status||400)
  }
}
