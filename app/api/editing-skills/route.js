import {z} from 'zod'
import {OpenAIError, badRequest} from '../../../lib/openai/errors.mjs'
import {createResponse, transcribe} from '../../../lib/openai/responses.mjs'
import {json, openaiRoute} from '../../../lib/openai/route.mjs'
import {languages, specialistPrompts} from '../../../lib/editing-skills.mjs'
import {detectSilenceIfAvailable} from '../../../lib/ffmpeg-silence.mjs'
import {MIN_TRANSCRIPTION_AUDIO_BYTES} from '../../../lib/speech-audio.mjs'

export const runtime = 'nodejs'
export const maxDuration = 60

const text = z.string().trim().min(1).max(1000)
const id = z.int().nonnegative().max(10000)
const segment = z.object({id, text})
const removals = z.object({cuts: z.array(z.object({pairId: id, removeId: id, reason: z.string().min(1).max(180)})).max(100)})
const translations = z.object({segments: z.array(segment).max(40)})
const phrase = z.object({id, start: z.int().nonnegative(), end: z.int().positive(), text: z.string().trim().min(1).max(350)})
const montageDecisions = z.object({decisions: z.array(z.object({
  id, remove: z.boolean(), kind: z.enum(['keep', 'retake', 'error', 'filler']),
  keepId: id.nullable(), reason: z.string().trim().min(1).max(250),
})).max(60)})
const voiced = z.object({start: z.number().nonnegative().max(60), end: z.number().positive().max(60), text})
const input = z.discriminatedUnion('action', [
  z.object({action: z.literal('planMontage'), phrases: z.array(phrase).min(1).max(60)}),
  z.object({action: z.literal('decideRetakes'), pairs: z.array(z.object({
    id, first: segment, second: segment, replaceable: z.array(id).min(1).max(2),
    before: z.string().max(180).optional(), between: z.string().max(250), after: z.string().max(180).optional(),
  })).min(1).max(20)}),
  z.object({action: z.literal('translate'), language: z.enum(['pt', 'en', 'es', 'fr']), segments: z.array(segment).min(1).max(40)}),
])
const idSchema = {type: 'integer'}
const stringSchema = {type: 'string'}
const fields = properties => ({type: 'object', properties, required: Object.keys(properties), additionalProperties: false})
const list = items => ({type: 'array', items})
const cutSchema = fields({cuts: list(fields({pairId: idSchema, removeId: idSchema, reason: stringSchema}))})
const translatedSchema = fields({segments: list(fields({id: idSchema, text: stringSchema}))})
const montageSchema = fields({decisions: list(fields({
  id: idSchema, remove: {type: 'boolean'}, kind: {type: 'string', enum: ['keep', 'retake', 'error', 'filler']},
  keepId: {anyOf: [idSchema, {type: 'null'}]}, reason: stringSchema,
}))})

async function transcribeSegments(request, key, signal) {
  if (Number(request.headers.get('content-length')) > 2100000) {
    throw new OpenAIError({status: 413, code: 'payload_too_large', message: 'Trecho de áudio acima do limite.'})
  }
  const incoming = await request.formData()
  const file = incoming.get('audio')
  if (!(file instanceof File) || file.type !== 'audio/wav' || file.size < MIN_TRANSCRIPTION_AUDIO_BYTES || file.size > 2000000) {
    throw badRequest('O trecho de áudio precisa ter pelo menos 0,1 segundo e ser um WAV válido.')
  }
  const precise = incoming.get('precision') === 'word'
  const result = await transcribe({key, file, granularities: precise ? ['segment', 'word'] : ['segment'], signal})
  const raw = z.array(z.object({start: z.number(), end: z.number(), text: z.string(), no_speech_prob: z.number().optional()})).max(400).parse(result.segments)
  const segments = raw.filter(item => item.text.trim() && !(item.no_speech_prob > 0.75))
    .map(({start, end, text}) => ({start: Math.max(0, start), end, text: text.trim()}))
    .filter(item => item.end > item.start)
  const words = precise ? z.array(voiced.omit({text: true}).extend({word: text})).max(3000).parse(result.words) : undefined
  const silence = precise ? await detectSilenceIfAvailable(file) : undefined
  return json({segments: z.array(voiced).parse(segments), words, silence})
}

async function analyse(request, key, signal) {
  const body = input.safeParse(await request.json().catch(() => null))
  if (!body.success) throw badRequest('Dados da etapa inválidos ou acima do limite.')
  const {action} = body.data
  const translate = action === 'translate'
  const montage = action === 'planMontage'
  const {value} = await createResponse({
    key, signal, label: 'editing-skills:' + action, maxOutputTokens: montage ? 7000 : 5000, timeoutMs: 45000, retries: 1,
    instructions: specialistPrompts[action], schemaName: action,
    schema: translate ? translatedSchema : montage ? montageSchema : cutSchema,
    input: JSON.stringify(translate ? {segments: body.data.segments, language: languages[body.data.language]}
      : montage ? {phrases: body.data.phrases} : {pairs: body.data.pairs}),
  })
  return json((translate ? translations : montage ? montageDecisions : removals).parse(value))
}

export const POST = openaiRoute({bucket: 'editing-skills', limit: 90}, async ({request, key, signal}) =>
  request.headers.get('content-type')?.startsWith('multipart/form-data')
    ? transcribeSegments(request, key, signal)
    : analyse(request, key, signal))
