import {z} from 'zod'
import {openAIKey, OpenAIAccessError} from '../../../../lib/openai-access.mjs'
import {SYSTEM_PROMPT, toResponsesTools, DEFAULT_MODEL} from '../../../../lib/agent/tools.mjs'

export const runtime = 'nodejs'
export const maxDuration = 120

const reply = (data, status = 200) => Response.json(data, {status, headers: {'Cache-Control': 'private, no-store'}})
const input = z.object({
  model: z.string().regex(/^[a-zA-Z0-9._:-]{2,60}$/).optional(),
  input: z.array(z.record(z.string(), z.unknown())).min(1).max(400),
}).strict()

const reasoning = model => /^(o\d|gpt-5)/.test(model)

export async function POST(request) {
  try {
    const apiKey = await openAIKey(request)
    const parsed = input.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return reply({error: 'Requisição inválida para o agente.'}, 400)
    const model = parsed.data.model ?? process.env.EDITUP_OPENAI_MODEL ?? DEFAULT_MODEL
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST', signal: AbortSignal.timeout(100000), redirect: 'error', cache: 'no-store',
      headers: {Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        model, store: false, instructions: SYSTEM_PROMPT, input: parsed.data.input,
        tools: toResponsesTools(), tool_choice: 'auto', parallel_tool_calls: false, max_output_tokens: 6000,
        ...(reasoning(model) ? {include: ['reasoning.encrypted_content']} : {}),
      }),
    })
    if (response.status === 429) return reply({error: 'A OpenAI atingiu o limite de uso. Confira a cota na engrenagem.'}, 429)
    if (!response.ok) {
      const detail = await response.json().catch(() => null)
      return reply({error: `A OpenAI recusou a consulta${detail?.error?.message ? `: ${String(detail.error.message).slice(0, 240)}` : '.'}`}, 502)
    }
    const result = await response.json()
    return reply({status: result.status, output: result.output ?? [], usage: result.usage ?? null})
  } catch (error) {
    if (error instanceof OpenAIAccessError) return reply({error: error.message}, error.status)
    return reply({error: 'Não foi possível consultar o agente. Tente novamente.'}, 502)
  }
}
