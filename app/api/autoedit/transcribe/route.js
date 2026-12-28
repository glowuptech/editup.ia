import {z} from 'zod'
import {openAIKey, OpenAIAccessError} from '../../../../lib/openai-access.mjs'
import {openAIFailure} from '../../../../lib/openai-errors.mjs'
import {MIN_TRANSCRIPTION_AUDIO_BYTES} from '../../../../lib/speech-audio.mjs'

export const runtime = 'nodejs'
export const maxDuration = 60

const reply = (data, status = 200) => Response.json(data, {status, headers: {'Cache-Control': 'private, no-store'}})
const result = z.object({
  language: z.string().optional(),
  words: z.array(z.object({word: z.string(), start: z.number(), end: z.number()})).max(6000).optional(),
})

export async function POST(request) {
  try {
    const key = await openAIKey(request)
    if (!request.headers.get('content-type')?.startsWith('multipart/form-data')) return reply({error: 'Envie o áudio como multipart/form-data.'}, 415)
    if (Number(request.headers.get('content-length')) > 2100000) return reply({error: 'Trecho de áudio acima do limite.'}, 413)
    const incoming = await request.formData()
    const file = incoming.get('audio')
    if (!(file instanceof File) || file.type !== 'audio/wav' || file.size < MIN_TRANSCRIPTION_AUDIO_BYTES || file.size > 2000000) {
      return reply({error: 'O trecho de áudio precisa ter pelo menos 0,1 segundo e ser um WAV válido.'}, 400)
    }
    const language = String(incoming.get('language') ?? '')
    const form = new FormData()
    form.set('file', file, 'fala.wav')
    form.set('model', 'whisper-1')
    form.set('response_format', 'verbose_json')
    form.append('timestamp_granularities[]', 'word')
    if (/^[a-z]{2}$/.test(language)) form.set('language', language)
    const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST', body: form, signal: AbortSignal.timeout(50000), redirect: 'error', cache: 'no-store',
      headers: {Authorization: 'Bearer ' + key},
    })
    if (!response.ok) {
      const failure = await openAIFailure(response, 'autoedit:transcribe')
      return reply({error: failure.body.error}, failure.status)
    }
    const parsed = result.parse(await response.json())
    const words = (parsed.words ?? [])
      .map(w => ({w: w.word.trim(), s: Math.round(w.start * 1000) / 1000, e: Math.round(w.end * 1000) / 1000}))
      .filter(w => w.w && w.e > w.s)
    return reply({language: parsed.language ?? null, words})
  } catch (error) {
    if (error instanceof OpenAIAccessError) return reply({error: error.message}, error.status)
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return reply({error: 'A transcrição excedeu o tempo de resposta. Tente novamente.'}, 504)
    if (error instanceof z.ZodError) return reply({error: 'Resposta de transcrição inesperada.'}, 502)
    console.error('[autoedit/transcribe] falha', error?.name, String(error?.message ?? '').replace(/\bsk-[^\s"']+/g, '[redacted]').slice(0, 180))
    return reply({error: 'Não foi possível transcrever o áudio.'}, 500)
  }
}
