import {listModels, textModel} from '../../../../lib/openai/responses.mjs'
import {json, openaiRoute} from '../../../../lib/openai/route.mjs'

export const runtime = 'nodejs'

const chatModel = id => /^(gpt-|o\d|chatgpt-)/.test(id) && !/(embedding|audio|realtime|tts|transcribe|image|moderation|search|instruct|whisper|dall)/.test(id)

export const GET = openaiRoute({bucket: 'agent-models', limit: 30}, async ({key, signal}) => {
  const models = (await listModels({key, signal})).filter(chatModel).sort()
  const configured = textModel()
  return json({models, default: models.includes(configured) ? configured : null})
})
