import {z} from 'zod'
import {createResponse} from '../../../../lib/openai/responses.mjs'
import {openaiRoute, json} from '../../../../lib/openai/route.mjs'
import {skillGuidance} from '../../../../lib/autoedit/skill-guidance.mjs'

export const runtime = 'nodejs'
export const maxDuration = 90
const box = z.object({x:z.number().min(0).max(1),y:z.number().min(0).max(1),width:z.number().positive().max(1),height:z.number().positive().max(1)})
const schema = z.object({
  model:z.string().regex(/^[a-zA-Z0-9._:-]{2,60}$/).optional(),
  frames:z.array(z.object({id:z.string().min(1).max(100),clipId:z.string().max(80), at:z.number().nonnegative(),
    image:z.string().max(90000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/)})).min(1).max(30)
})
const output = z.object({takes:z.array(z.object({id:z.string(),description:z.string(),samples:z.array(z.object({frameId:z.string(),description:z.string(),subjects:z.array(z.object({kind:z.enum(['face','person','subject']),box,confidence:z.number().min(0).max(1)})).max(12)})).max(6)}))})
export const POST = openaiRoute({bucket:'autoedit-observations',limit:90}, async ({request,key,signal}) => {
  if (Number(request.headers.get('content-length')) > 4000000) return json({error:'Lote visual muito grande.'},413)
  const parsed = schema.safeParse(await request.json())
  if (!parsed.success) return json({error:'Amostras visuais inválidas.'},400)
  const {frames,model} = parsed.data
  if (new Set(frames.map(frame => frame.id)).size !== frames.length) return json({error:'IDs de quadros repetidos.'},400)
  const content = frames.flatMap(frame => [{type:'input_text',text:JSON.stringify({id:frame.id,clipId:frame.clipId,seconds:frame.at})},
    {type:'input_image',image_url:frame.image,detail:'low'}])
  const guidance = await skillGuidance(['video-content-analysis','visual-safe-zones'])
  const result = await createResponse({key,model,signal,input:[{role:'user',content}],schema:z.toJSONSchema(output),
    schemaName:'observacoes',maxOutputTokens:5000,timeoutMs:60000,retries:0,
    instructions:`${guidance}\n\nDescreva em português cada take pelas imagens amostradas em ordem temporal. Devolva uma observação para cada clipId e uma amostra para cada frameId recebido, sem duplicar IDs. Inclua ação observável e enquadramento. Detecte rostos, pessoas e assuntos importantes com caixas normalizadas [0,1] e confiança; inclua apenas evidências visíveis, não invente ocupações/identidades/fala. Se não identificar assuntos com segurança, use subjects vazio. Caixas são aproximações por amostra, não garantia de localização entre quadros.`})
  const {takes} = output.parse(result.value)
  const expected = new Map()
  for (const frame of frames) expected.set(frame.id, {clipId:frame.clipId,at:frame.at})
  const takeIds = new Set(frames.map(frame => frame.clipId))
  for (const take of takes) {
    if (!takeIds.delete(take.id)) return json({error:'A IA confundiu os takes na análise visual.'},502)
    for (const sample of take.samples) {
      const expectedFrame = expected.get(sample.frameId)
      if (expectedFrame?.clipId !== take.id) return json({error:'A IA associou uma amostra ao take errado.'},502)
      sample.at = expectedFrame.at
      expected.delete(sample.frameId)
      sample.subjects = sample.subjects.filter(subject => subject.box.x + subject.box.width <= 1.001 && subject.box.y + subject.box.height <= 1.001)
    }
  }
  return takeIds.size || expected.size ? json({error:'A análise visual deixou takes ou quadros sem descrição.'},502) : json({takes})
})
