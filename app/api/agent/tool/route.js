import {z} from 'zod'
import {openAIKey, OpenAIAccessError} from '../../../../lib/openai-access.mjs'
import {openAIFailure} from '../../../../lib/openai-errors.mjs'
import {listSkills, readSkill, readSkillFile, runSkillScript, SkillError} from '../../../../lib/skills/registry.mjs'
import {listTemplates, readTemplate} from '../../../../lib/templates/registry.mjs'
import {validateComposition} from '../../../../lib/composition/validate.mjs'
import {CONTRACT} from '../../../../lib/composition/sandbox.mjs'
import {DEFAULT_MODEL} from '../../../../lib/agent/tools.mjs'

export const runtime = 'nodejs'
export const maxDuration = 120

const reply = (data, status = 200) => Response.json(data, {status, headers: {'Cache-Control': 'private, no-store'}})
const model = z.string().regex(/^[a-zA-Z0-9._:-]{2,60}$/).optional()
const body = z.object({
  name: z.string().max(60),
  args: z.record(z.string(), z.unknown()).default({}),
  models: z.object({coder: model, reviewer: model, planner: model}).partial().optional(),
}).strict()

const ROLE_PROMPT = {
  coder: `Você escreve composições de vídeo em JavaScript puro para canvas 2D. Contrato EXATO: ${CONTRACT}
Regras: apenas função render; sem import/require/fetch/Date/Math.random; determinística em função de t; use params para tudo que o usuário pode editar; helpers ease/lerp/clamp já existem; escale tudo por width/height (nunca pixels fixos). Responda SOMENTE com o código dentro de um bloco \`\`\`js.`,
  reviewer: 'Você é um revisor crítico de edição de vídeo e de código de composição. Aponte problemas concretos e acionáveis (sincronia, ritmo, legibilidade, contraste, bugs). Seja breve e objetivo, em português.',
  planner: 'Você decompõe tarefas de edição de vídeo em passos pequenos, verificáveis e ordenados, indicando qual ferramenta usar em cada um. Responda em português com uma lista numerada curta.',
}

async function delegate(request, args, models) {
  const role = ['coder', 'reviewer', 'planner'].includes(args.role) ? args.role : null
  if (!role || typeof args.task !== 'string') throw new SkillError('delegate exige role válido e task.')
  const apiKey = await openAIKey(request)
  const chosen = models?.[role] ?? process.env.EDITUP_OPENAI_MODEL ?? DEFAULT_MODEL
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST', signal: AbortSignal.timeout(90000), redirect: 'error', cache: 'no-store',
    headers: {Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      model: chosen, store: false, max_output_tokens: 5000, instructions: ROLE_PROMPT[role],
      input: `${String(args.task).slice(0, 8000)}${args.context ? `\n\nContexto:\n${String(args.context).slice(0, 20000)}` : ''}`,
    }),
  })
  if (!response.ok) {
    const failure = await openAIFailure(response, `agent/tool:${role}`)
    throw new SkillError(failure.body.error, failure.status)
  }
  const result = await response.json()
  const text = result.output?.find(item => item.type === 'message')?.content?.find(part => part.type === 'output_text')?.text ?? ''
  return {role, model: chosen, text}
}

export async function POST(request) {
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return reply({error: 'Requisição inválida.'}, 400)
  const {name, args, models} = parsed.data
  try {
    switch (name) {
      case 'list_skills': return reply({skills: (await listSkills()).filter(s => s.enabled).map(({name, title, description, files, scripts, source}) => ({name, title, description, source, scripts, fileCount: files.length}))})
      case 'read_skill': return reply(await readSkill(String(args.name)))
      case 'read_skill_file': return reply(await readSkillFile(String(args.name), String(args.path)))
      case 'run_skill_script': return reply(await runSkillScript(String(args.name), String(args.script), args.args ?? []))
      case 'list_templates': return reply({templates: await listTemplates(args.query), contract: CONTRACT})
      case 'read_template': return reply({...(await readTemplate(String(args.id))), contract: CONTRACT})
      case 'validate_composition': return reply(await validateComposition({code: String(args.code ?? ''), params: args.params ?? {}, duration: Number(args.duration)}))
      case 'delegate': return reply(await delegate(request, args, models))
      default: return reply({error: `Ferramenta de servidor desconhecida: ${name}`}, 404)
    }
  } catch (error) {
    if (error instanceof OpenAIAccessError) return reply({error: error.message}, error.status)
    if (error instanceof SkillError) return reply({error: error.message}, error.status)
    return reply({error: `Falha ao executar ${name}.`}, 500)
  }
}
