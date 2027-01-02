import {z} from 'zod'
import {badRequest} from '../../../../lib/openai/errors.mjs'
import {createResponse} from '../../../../lib/openai/responses.mjs'
import {json, openaiRoute} from '../../../../lib/openai/route.mjs'
import {SYSTEM_PROMPT, toResponsesTools, DEFAULT_MODEL} from '../../../../lib/agent/tools.mjs'

export const runtime = 'nodejs'
export const maxDuration = 120

const input = z.object({
  model: z.string().regex(/^[a-zA-Z0-9._:-]{2,60}$/).optional(),
  input: z.array(z.record(z.string(), z.unknown())).min(1).max(400),
}).strict()

const reasoning = model => model !== 'gpt-6-luna' && /^(o\d|gpt-5|gpt-6)/.test(model)

export const POST = openaiRoute({bucket: 'agent-step', limit: 60}, async ({request, key, signal}) => {
  const parsed = input.safeParse(await request.json().catch(() => null))
  if (!parsed.success) throw badRequest('Requisição inválida para o agente.')
  const model = parsed.data.model ?? process.env.EDITUP_OPENAI_MODEL ?? DEFAULT_MODEL
  const {raw} = await createResponse({
    key, signal, model, label: 'agent-step', requireText: false, maxOutputTokens: 6000, timeoutMs: 100000, retries: 1,
    instructions: SYSTEM_PROMPT, input: parsed.data.input,
    extra: {
      tools: toResponsesTools(), tool_choice: 'auto', parallel_tool_calls: false,
      ...(reasoning(model) ? {include: ['reasoning.encrypted_content']} : {}),
    },
  })
  return json({status: raw.status, output: raw.output ?? [], usage: raw.usage ?? null})
})
