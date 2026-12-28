import {z} from 'zod'
import {openAIKey,OpenAIAccessError} from '../../../lib/openai-access.mjs'
import {openAIFailure} from '../../../lib/openai-errors.mjs'
import {languages,specialistPrompts} from '../../../lib/editing-skills.mjs'
import {detectSilence,detectSilenceIfAvailable} from '../../../lib/ffmpeg-silence.mjs'
import {MIN_TRANSCRIPTION_AUDIO_BYTES} from '../../../lib/speech-audio.mjs'

export const runtime='nodejs'
export const maxDuration=60
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
const text=z.string().trim().min(1).max(1000)
const id=z.int().nonnegative().max(10000)
const segment=z.object({id,text})
const removals=z.object({cuts:z.array(z.object({pairId:id,removeId:id,reason:z.string().min(1).max(180)})).max(100)})
const translations=z.object({segments:z.array(segment).max(40)})
const phrase=z.object({id,start:z.int().nonnegative(),end:z.int().positive(),text:z.string().trim().min(1).max(350)})
const montageDecisions=z.object({decisions:z.array(z.object({
  id,remove:z.boolean(),kind:z.enum(['keep','retake','error','filler']),
  keepId:id.nullable(),reason:z.string().trim().min(1).max(250)
})).max(60)})
const voiced=z.object({start:z.number().nonnegative().max(60),end:z.number().positive().max(60),text})
const input=z.discriminatedUnion('action',[
  z.object({action:z.literal('planMontage'),phrases:z.array(phrase).min(1).max(60)}),
  z.object({action:z.literal('decideRetakes'),pairs:z.array(z.object({
    id,first:segment,second:segment,replaceable:z.array(id).min(1).max(2),
    before:z.string().max(180).optional(),between:z.string().max(250),after:z.string().max(180).optional()
  })).min(1).max(20)}),
  z.object({action:z.literal('translate'),language:z.enum(['pt','en','es','fr']),segments:z.array(segment).min(1).max(40)})
])
const idSchema={type:'integer'}
const stringSchema={type:'string'}
const fields=(properties)=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const list=(items)=>({type:'array',items})
const cutSchema=fields({cuts:list(fields({pairId:idSchema,removeId:idSchema,reason:stringSchema}))})
const translatedSchema=fields({segments:list(fields({id:idSchema,text:stringSchema}))})
const montageSchema=fields({decisions:list(fields({id:idSchema,remove:{type:'boolean'},
  kind:{type:'string',enum:['keep','retake','error','filler']},keepId:{anyOf:[idSchema,{type:'null'}]},reason:stringSchema}))})

async function ask(key,path,params) {
  const response=await fetch('https://api.openai.com/v1/'+path,{
    method:'POST',signal:AbortSignal.timeout(45000),redirect:'error',cache:'no-store',
    ...params,headers:{Authorization:'Bearer '+key,...params.headers}
  })
  if (!response.ok) {
    const failure=await openAIFailure(response,'editing-skills:'+path)
    throw new OpenAIAccessError(failure.status,failure.body.error)
  }
  return response.json()
}

export async function POST(request) {
  let stage='credential lookup'
  try {
    const key=await openAIKey(request)
    if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
      stage='audio transcription'
      if (Number(request.headers.get('content-length'))>2100000) return reply({error:'Trecho de áudio acima do limite.'},413)
      const incoming=await request.formData()
      const file=incoming.get('audio')
      const precision=incoming.get('precision')
      if (!(file instanceof File) || file.type!=='audio/wav' || file.size<MIN_TRANSCRIPTION_AUDIO_BYTES || file.size>2000000) {
        return reply({error:'O trecho de áudio precisa ter pelo menos 0,1 segundo e ser um WAV válido.'},400)
      }
      const form=new FormData()
      form.set('file',file,'fala.wav')
      form.set('model','whisper-1')
      form.set('response_format','verbose_json')
      form.append('timestamp_granularities[]','segment')
      const precise=precision==='word'
      if(precise)form.append('timestamp_granularities[]','word')
      const result=await ask(key,'audio/transcriptions',{body:form})
      const raw=z.array(z.object({start:z.number(),end:z.number(),text:z.string(),no_speech_prob:z.number().optional()})).max(400)
        .parse(result.segments)
      const segments=raw.filter(item=>item.text.trim() && !(item.no_speech_prob>0.75))
        .map(({start,end,text})=>({start:Math.max(0,start),end,text:text.trim()}))
        .filter(item=>item.end>item.start)
      const words=precise?z.array(voiced.omit({text:true}).extend({word:text})).max(3000).parse(result.words ?? []):undefined
      const silence=precise?await detectSilenceIfAvailable(file):undefined
      return reply({segments:z.array(voiced).parse(segments),words,silence})
    }

    const body=input.safeParse(await request.json().catch(()=>null))
    if (!body.success) return reply({error:'Dados da etapa inválidos ou acima do limite.'},400)
    const {action}=body.data
    const translate=action==='translate'
    const montage=action==='planMontage'
    stage=translate?'translation':montage?'montage analysis':'retake analysis'
    const result=await ask(key,'responses',{
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({
        model:process.env.EDITUP_OPENAI_MODEL||'gpt-4.1-mini',
        instructions:specialistPrompts[action],
        input:JSON.stringify(translate?{segments:body.data.segments,language:languages[body.data.language]}:
          montage?{phrases:body.data.phrases}:{pairs:body.data.pairs}),
        store:false,max_output_tokens:montage?7000:5000,
        text:{format:{type:'json_schema',name:action,strict:true,schema:translate?translatedSchema:montage?montageSchema:cutSchema}}
      })
    })
    const outputText=result.output?.find(item=>item.type==='message')?.content?.find(part=>part.type==='output_text')?.text
    if (result.status!=='completed'||!outputText) throw Error('Relatório incompleto')
    return reply((translate?translations:montage?montageDecisions:removals).parse(JSON.parse(outputText)))
  } catch(error) {
    const message=typeof error?.message==='string'
      ?error.message.replace(/\bsk-[^\s"']+/g,'[redacted]').slice(0,180):'Unknown error'
    if (!(error instanceof OpenAIAccessError) && error?.name!=='TimeoutError' && error?.name!=='AbortError' && !(error instanceof z.ZodError)) {
      console.error('[editing-skills] request failed',{stage,name:error?.name||'Error',message,
        status:Number.isInteger(error?.status)?error.status:undefined})
    }
    if (error instanceof OpenAIAccessError) return reply({error:error.message},error.status)
    if (error?.name==='TimeoutError' || error?.name==='AbortError') return reply({error:'A análise excedeu o tempo de resposta. Tente novamente.'},504)
    if (error instanceof z.ZodError) return reply({error:'A OpenAI retornou tempos ou dados de fala inválidos. Tente analisar novamente.'},502)
    return reply({error:'Não foi possível concluir a análise de fala. Nenhuma edição foi aplicada.'},502)
  }
}
