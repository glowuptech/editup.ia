import {openAIKey, OpenAIAccessError} from '../../../../lib/openai-access.mjs'
import {openAIFailure} from '../../../../lib/openai-errors.mjs'
import {DEFAULT_MODEL} from '../../../../lib/agent/tools.mjs'

export const runtime = 'nodejs'
const reply = (data, status = 200) => Response.json(data, {status, headers: {'Cache-Control': 'private, no-store'}})

const chatModel = id => /^(gpt-|o\d|chatgpt-)/.test(id) && !/(embedding|audio|realtime|tts|transcribe|image|moderation|search|instruct|whisper|dall)/.test(id)

export async function GET(request) {
  try {
    const apiKey = await openAIKey(request)
    const response = await fetch('https://api.openai.com/v1/models', {headers: {Authorization: 'Bearer ' + apiKey}, signal: AbortSignal.timeout(15000), cache: 'no-store', redirect: 'error'})
    if (!response.ok) {
      const failure = await openAIFailure(response, 'agent/models')
      return reply(failure.body, failure.status)
    }
    const data = await response.json()
    const models = (data.data ?? []).map(m => m.id).filter(chatModel).sort()
    return reply({models: models.includes(DEFAULT_MODEL) ? models : [DEFAULT_MODEL, ...models], default: DEFAULT_MODEL})
  } catch (error) {
    if (error instanceof OpenAIAccessError) return reply({error: error.message}, error.status)
    return reply({models: [DEFAULT_MODEL], default: DEFAULT_MODEL, warning: 'Lista de modelos indisponível.'})
  }
}
