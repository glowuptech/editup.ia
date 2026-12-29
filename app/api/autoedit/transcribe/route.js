import {z} from 'zod'
import {OpenAIError, badRequest} from '../../../../lib/openai/errors.mjs'
import {transcribe} from '../../../../lib/openai/responses.mjs'
import {json, openaiRoute} from '../../../../lib/openai/route.mjs'
import {MIN_TRANSCRIPTION_AUDIO_BYTES} from '../../../../lib/speech-audio.mjs'

export const runtime = 'nodejs'
export const maxDuration = 60

const words = z.array(z.object({word: z.string(), start: z.number(), end: z.number()})).max(6000)

export const POST = openaiRoute({bucket: 'autoedit-transcribe', limit: 90}, async ({request, key, signal}) => {
  if (!request.headers.get('content-type')?.startsWith('multipart/form-data')) {
    throw new OpenAIError({status: 415, code: 'bad_request', message: 'Envie o áudio como multipart/form-data.'})
  }
  if (Number(request.headers.get('content-length')) > 2100000) {
    throw new OpenAIError({status: 413, code: 'payload_too_large', message: 'Trecho de áudio acima do limite.'})
  }
  const incoming = await request.formData()
  const file = incoming.get('audio')
  if (!(file instanceof File) || file.type !== 'audio/wav' || file.size < MIN_TRANSCRIPTION_AUDIO_BYTES || file.size > 2000000) {
    throw badRequest('O trecho de áudio precisa ter pelo menos 0,1 segundo e ser um WAV válido.')
  }
  const language = String(incoming.get('language') ?? '')
  const result = await transcribe({key, file, granularities: ['word'], language: /^[a-z]{2}$/.test(language) ? language : undefined, signal})
  const list = words.parse(result.words)
    .map(item => ({w: item.word.trim(), s: Math.round(item.start * 1000) / 1000, e: Math.round(item.end * 1000) / 1000}))
    .filter(item => item.w && item.e > item.s)
  return json({language: result.language ?? null, words: list, requestId: result.requestId ?? null})
})
