import {z} from 'zod'
import {createResponse} from '../../../../lib/openai/responses.mjs'
import {openaiRoute, json} from '../../../../lib/openai/route.mjs'

export const runtime = 'nodejs'
export const maxDuration = 90
const schema = z.object({
  model:z.string().regex(/^[a-zA-Z0-9._:-]{2,60}$/).optional(),
  frames:z.array(z.object({clipId:z.string().max(80), at:z.number().nonnegative(),
    image:z.string().max(90000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/)})).min(1).max(20)
})
const output = z.object({takes:z.array(z.object({id:z.string(), description:z.string()}))})
export const POST = openaiRoute({bucket:'autoedit-observations',limit:90}, async ({request,key,signal}) => {
  if (Number(request.headers.get('content-length')) > 2500000) return json({error:'Lote visual muito grande.'},413)
  const parsed = schema.safeParse(await request.json())
  if (!parsed.success) return json({error:'Amostras visuais inválidas.'},400)
  const {frames,model} = parsed.data
  const content = frames.flatMap(f => [{type:'input_text',text:JSON.stringify({id:f.clipId,seconds:f.at})},
    {type:'input_image',image_url:f.image,detail:'low'}])
  const result = await createResponse({key,model,signal,input:[{role:'user',content}],schema:z.toJSONSchema(output),
    schemaName:'observacoes',maxOutputTokens:2500,timeoutMs:60000,retries:0,
    instructions:'Descreva em português cada take pelas imagens amostradas em ordem temporal. Inclua ação observável, enquadramento, continuidade e exposição. Uma descrição curta por ID. Não deduza fala nem conteúdo entre quadros.'})
  const {takes} = output.parse(result.value)
  const ids = new Set(frames.map(f => f.clipId))
  for (const take of takes) if (!ids.delete(take.id)) return json({error:'A IA confundiu os takes na análise visual.'},502)
  return ids.size ? json({error:'A IA deixou takes sem descrição.'},502) : json({takes})
})
