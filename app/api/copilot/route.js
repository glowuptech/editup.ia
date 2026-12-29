import {z} from 'zod'
import {badRequest} from '../../../lib/openai/errors.mjs'
import {createResponse} from '../../../lib/openai/responses.mjs'
import {json, openaiRoute} from '../../../lib/openai/route.mjs'
import {actions} from '../../../lib/copilot.mjs'

export const runtime = 'nodejs'
export const maxDuration = 30

const input = z.union([
  z.object({prompt: z.string().trim().min(1).max(1200)}).strict(),
  z.object({focus: z.array(z.string().max(200000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/)).min(1).max(3)}).strict(),
])
const focusOutput = z.object({found: z.boolean(), x: z.number().min(0).max(1), y: z.number().min(0).max(1)}).strict()
const actionOutput = z.object({action: z.enum(actions)}).strict()
const actionSchema = {type: 'object', properties: {action: {type: 'string', enum: actions}}, required: ['action'], additionalProperties: false}
const focusSchema = {type: 'object', properties: {found: {type: 'boolean'}, x: {type: 'number'}, y: {type: 'number'}}, required: ['found', 'x', 'y'], additionalProperties: false}

const CLASSIFY = 'Classifique o pedido de edição como uma única ação. vertical = 9:16, horizontal = 16:9, square = 1:1, split = dividir a seleção no cursor, remove = excluir a seleção da sequência, montage = iniciar análise da fala para cortar pausas, erros ou repetições, captions = gerar legendas a partir da fala. Use unsupported para pedidos ambíguos, múltiplos, condicionais, que mencionem outro alvo ou requeiram análise diferente das etapas de fala disponíveis. Enquadrar ou centralizar o foco ao mudar o formato faz parte da mesma ação de proporção.'
const FOCUS = 'Analise os quadros do mesmo clipe e encontre o foco visual principal estável, como o rosto da pessoa que fala, o produto demonstrado ou o elemento gráfico central. Ignore legendas, marcas e fundos quando forem secundários. Retorne found=false quando o foco for ambíguo ou mudar demais entre os quadros. Se houver foco, retorne o centro normalizado x,y entre 0 e 1, com origem no canto superior esquerdo.'

export const POST = openaiRoute({bucket: 'copilot', limit: 40}, async ({request, key, signal}) => {
  const parsed = input.safeParse(await request.json().catch(() => null))
  if (!parsed.success) throw badRequest('Informe um pedido entre 1 e 1.200 caracteres.')
  const images = parsed.data.focus
  const {value} = await createResponse({
    key, signal, label: 'copilot', maxOutputTokens: 100, timeoutMs: 15000, retries: 1,
    instructions: images ? FOCUS : CLASSIFY,
    input: images ? [{role: 'user', content: images.map(image_url => ({type: 'input_image', image_url, detail: 'low'}))}] : parsed.data.prompt,
    schema: images ? focusSchema : actionSchema, schemaName: images ? 'editup_focus' : 'editup_proposal',
  })
  return json((images ? focusOutput : actionOutput).parse(value))
})
