import {generateText, Output} from 'ai'
import {z} from 'zod'
import {CAPTION_STYLES} from '../../../../lib/autoedit/schema.mjs'
import {errorResponse, guardRequest, json} from '../../../../lib/openai/route.mjs'

export const runtime = 'nodejs'
export const maxDuration = 60

const inputSchema = z.object({
  style: z.string().min(1).max(40),
  features: z.record(z.string(), z.boolean()).default({}),
  assets: z.array(z.object({
    id: z.string().min(1).max(80),
    name: z.string().max(200),
    words: z.array(z.object({w: z.string().min(1).max(100), s: z.number().finite().nonnegative(), e: z.number().finite().positive()})).max(6000),
  })).min(1).max(20),
  plan: z.object({
    captions: z.object({enabled: z.boolean(), style: z.enum(CAPTION_STYLES), emphasis: z.array(z.string()).max(100)}),
    graphics: z.array(z.object({id: z.string().min(1).max(80), template: z.string().max(80), assetId: z.string().max(80), at: z.number().finite().nonnegative(), duration: z.number().finite().positive(), trigger: z.string().max(300), reason: z.string().max(300)})).max(60),
  }),
}).strict()

const outputSchema = z.object({
  graphics: z.array(z.object({id: z.string().max(80), use: z.boolean(), reason: z.string().max(220)})).max(60),
  captionStyle: z.enum(CAPTION_STYLES),
  emphasis: z.array(z.string().max(100)).max(30),
  rationale: z.string().max(240),
})

export async function POST(request) {
  const blocked = guardRequest(request, {bucket: 'autoedit-creative', limit: 12})
  if (blocked) return blocked
  try {
    const length = Number(request.headers.get('content-length') || 0)
    if (length > 256_000) return json({error: 'O contexto de edição ultrapassa o limite permitido.'}, 413)
    const raw = await request.json()
    const input = inputSchema.parse(raw)
    const words = input.assets.flatMap(asset => asset.words.map(word => ({...word, asset: asset.name})))
    if (words.length > 12_000) return json({error: 'A transcrição ultrapassa o limite do planejamento criativo.'}, 413)
    const transcript = input.assets.map(asset => `${asset.name}\n${asset.words.map(word => `[${word.s.toFixed(2)}–${word.e.toFixed(2)}] ${word.w}`).join(' ')}`).join('\n\n')
    const {output} = await generateText({
      model: 'openai/gpt-6.3-astra',
      output: Output.object({name: 'EditUpCreativeDirection', schema: outputSchema}),
      system: 'Você é um editor profissional de vídeos curtos. Decida com parcimônia, usando somente fatos e frases realmente presentes na transcrição. Escolha motion graphics apenas quando ajudarem a explicar ou enfatizar a fala; não invente dados, nomes, ofertas nem contexto visual ausente. Não force animação em todos os trechos. Para cada gráfico, mantenha apenas IDs fornecidos e explique brevemente a intenção. Selecione palavras de destaque que apareçam literalmente na transcrição. A legenda deve conter somente palavras faladas, sem prefixos, rótulos ou instruções. Use português brasileiro.',
      prompt: JSON.stringify({style: input.style, features: input.features, transcript, candidates: input.plan.graphics, captionStyleOptions: CAPTION_STYLES, currentCaptionStyle: input.plan.captions.style}),
      maxOutputTokens: 1600,
      abortSignal: request.signal,
    })
    const candidateIds = new Set(input.plan.graphics.map(graphic => graphic.id))
    const spokenWords = new Set(words.map(word => word.w.normalize('NFC').toLocaleLowerCase('pt-BR')))
    return json({
      graphics: output.graphics.filter(item => candidateIds.has(item.id)).slice(0, 60),
      captionStyle: output.captionStyle,
      emphasis: [...new Set(output.emphasis.filter(word => spokenWords.has(word.normalize('NFC').toLocaleLowerCase('pt-BR'))))].slice(0, 30),
      rationale: output.rationale.trim().slice(0, 240),
    })
  } catch (error) {
    return errorResponse(error, 'autoedit-creative')
  }
}
