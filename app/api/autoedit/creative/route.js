import {createResponse} from '../../../../lib/openai/responses.mjs'
import {requireServerKey} from '../../../../lib/openai/key.mjs'
import {z} from 'zod'
import {CAPTION_STYLES} from '../../../../lib/autoedit/schema.mjs'
import {TEXT_EFFECTS, TEXT_EFFECT_IDS} from '../../../../lib/editup/text-effects.mjs'
import {errorResponse, guardRequest, json} from '../../../../lib/openai/route.mjs'
import {skillGuidance} from '../../../../lib/autoedit/skill-guidance.mjs'

export const runtime = 'nodejs'
export const maxDuration = 60

const inputSchema = z.object({
  brief: z.string().max(2000).default(''),
  model: z.string().regex(/^[a-zA-Z0-9._:-]{2,60}$/).optional(),
  style: z.string().min(1).max(40),
  features: z.record(z.string(), z.boolean()).default({}),
  textEffectMode: z.enum(['automatic', 'selected']).default('automatic'),
  textEffectIds: z.array(z.enum(TEXT_EFFECT_IDS)).max(TEXT_EFFECT_IDS.length).default([]),
  variation: z.number().int().min(0).max(3).default(0),
  previousSuggestions: z.string().max(5000).default(''),
  assets: z.array(z.object({
    id: z.string().min(1).max(80),
    name: z.string().max(200),
    words: z.array(z.object({w: z.string().min(1).max(100), s: z.number().finite().nonnegative(), e: z.number().finite().positive()})).max(6000),
  })).min(1).max(20),
  visuals: z.array(z.object({
    clipId: z.string().min(1).max(80),
    assetId: z.string().min(1).max(80),
    at: z.number().finite().nonnegative(),
    image: z.string().max(90_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/),
    subjects: z.array(z.object({kind:z.enum(['face','person','subject']),box:z.object({x:z.number().min(0).max(1),y:z.number().min(0).max(1),width:z.number().positive().max(1),height:z.number().positive().max(1)}),confidence:z.number().min(0).max(1)})).max(12).default([]),
  }).strict()).max(20).default([]),
  plan: z.object({
    captions: z.object({enabled: z.boolean(), style: z.enum(CAPTION_STYLES), emphasis: z.array(z.string()).max(100)}),
    graphics: z.array(z.object({id: z.string().min(1).max(80), template: z.string().max(80), assetId: z.string().max(80), at: z.number().finite().nonnegative(), duration: z.number().finite().positive(), trigger: z.string().max(300), reason: z.string().max(300)})).max(60),
    clips: z.array(z.object({id: z.string().min(1).max(80), assetId: z.string().min(1).max(80), from: z.number().finite().nonnegative(), to: z.number().finite().positive(), role: z.enum(['hook', 'body', 'cta', 'broll']).optional()}).strict()).min(1).max(600),
  }),
}).strict()

const textEffectDecisionSchema = z.discriminatedUnion('templateId', [
  z.object({
    templateId: z.literal('E002'), clipId: z.string().min(1).max(80), at: z.number().finite().nonnegative(), duration: z.number().finite().min(0.2).max(12), reason: z.string().max(220),
    params: z.object({text: z.string().min(1).max(240)}).strict(),
  }).strict(),
  z.object({
    templateId: z.literal('E003'), clipId: z.string().min(1).max(80), at: z.number().finite().nonnegative(), duration: z.number().finite().min(0.2).max(12), reason: z.string().max(220),
    params: z.object({blocks: z.array(z.object({small: z.string().min(1).max(90), large: z.string().min(1).max(70), white: z.boolean().optional()}).strict()).min(1).max(6)}).strict(),
  }).strict(),
  z.object({
    templateId: z.literal('E007'), clipId: z.string().min(1).max(80), at: z.number().finite().nonnegative(), duration: z.number().finite().min(0.2).max(12), reason: z.string().max(220),
    params: z.object({text: z.string().min(1).max(240)}).strict(),
  }).strict(),
])

const outputSchema = z.object({
  graphics: z.array(z.object({id: z.string().max(80), use: z.boolean(), reason: z.string().max(220)})).max(60),
  visualDecisions: z.array(z.object({clipId: z.string().max(80), useZoom: z.boolean(), reason: z.string().max(220)})).max(20),
  textEffects: z.array(textEffectDecisionSchema).max(18),
  captionStyle: z.enum(CAPTION_STYLES),
  emphasis: z.array(z.string().max(100)).max(30),
  rationale: z.string().max(240),
})

export async function POST(request) {
  const blocked = guardRequest(request, {bucket: 'autoedit-creative', limit: 12})
  if (blocked) return blocked
  try {
    const length = Number(request.headers.get('content-length') || 0)
    if (length > 4_000_000) return json({error: 'O contexto visual ultrapassa o limite permitido.'}, 413)
    const raw = await request.json()
    const input = inputSchema.parse(raw)
    const words = input.assets.flatMap(asset => asset.words.map(word => ({...word, asset: asset.name})))
    if (words.length > 12_000) return json({error: 'A transcrição ultrapassa o limite do planejamento criativo.'}, 413)
    const transcript = input.assets.map(asset => `${asset.name}\n${asset.words.map(word => `[${word.s.toFixed(2)}–${word.e.toFixed(2)}] ${word.w}`).join(' ')}`).join('\n\n')
    const frameCandidates = input.visuals.filter(sample => input.plan.clips.some(clip => clip.id === sample.clipId && clip.assetId === sample.assetId))
    const visualGuidance = await skillGuidance(['visual-safe-zones','visual-edit-planning'])
    const clipById = new Map(input.plan.clips.map(clip => [clip.id, clip]))
    const content = [{type: 'input_text', text: JSON.stringify({
      brief:input.brief, formatoJSON:z.toJSONSchema(outputSchema), style: input.style, variation: input.variation,
      previousSuggestions: input.previousSuggestions,
      features: input.features,
      textEffectMode: input.textEffectMode,
      availableTextEffects: TEXT_EFFECTS.filter(effect => input.textEffectIds.includes(effect.id)).map(({id, name, description, duration, defaultParams}) => ({id, name, description, duration, defaultParams})),
      transcript,
      clips: input.plan.clips,
      candidates: input.plan.graphics,
      frames: frameCandidates.map(sample => ({clipId: sample.clipId, asset: input.assets.find(asset => asset.id === sample.assetId)?.name, at: sample.at, segment: clipById.get(sample.clipId)})),
      captionStyleOptions: CAPTION_STYLES,
      currentCaptionStyle: input.plan.captions.style,
    })}]
    for (const sample of frameCandidates) {
      content.push({type:'input_image', image_url:sample.image, detail:'low'})
    }
    const result = await createResponse({
      key:requireServerKey(), model:input.model, signal:request.signal,
      extra:{text:{format:{type:'json_object'}}},
      instructions: `${visualGuidance}\n\nResponda em JSON conforme formatoJSON. Você é um editor profissional de vídeo. Use as caixas de faces/assuntos fornecidas para evitar posições que as cubram; uma caixa descreve somente o instante amostrado, e não garante segurança nos intervalos. Esta é a rodada alternativa ${input.variation}; quando for maior que zero, explore escolhas visuais diferentes das sugestões já disponíveis. Evite repetir os mesmos IDs ou reenquadramentos indicados em previousSuggestions quando houver outra alternativa válida, sem inventar fatos. Use a transcrição e os quadros reais anexados, associados aos IDs e tempos descritos no contexto. Não suponha que um quadro represente trechos não amostrados. Escolha reenquadramento somente para clipes cujo conteúdo visual realmente se beneficie de um punch-in; preserve planos abertos, movimento amplo e enquadramentos já equilibrados. Retorne uma decisão para cada clipId amostrado, sem criar IDs. Escolha motion graphics apenas quando ajudarem a explicar ou enfatizar a fala; não invente fatos nem contexto visual ausente. Use somente IDs de candidatos e explique brevemente cada decisão. Para efeitos de texto, selecione apenas os IDs em availableTextEffects; o modo automatic permite escolher entre todos os IDs listados e o modo selected restringe às opções marcadas. Use frases contíguas e literais da transcrição, sem inventar palavras. Para cada efeito, escolha um clipId existente e at dentro de from/to, sincronizado com a frase; mantenha duration dentro do trecho. E002 recebe texto com * nas palavras destacadas; E003 recebe blocos de linha pequena e palavra-chave, podendo definir white; E007 recebe texto com [trechos destacados]. Se nenhum efeito couber naturalmente, retorne textEffects vazio. Nunca gere ou execute código de template. Selecione destaques literalmente presentes na fala. A legenda contém somente palavras faladas. Use português brasileiro.`,
      input: [{role: 'user', content}],
      maxOutputTokens: 3200,

    })
    const output = outputSchema.parse(JSON.parse(result.text))
    const candidateIds = new Set(input.plan.graphics.map(graphic => graphic.id))
    const candidateClipIds = new Set(frameCandidates.map(sample => sample.clipId))
    const selectedClipIds = new Set(input.plan.clips.map(clip => clip.id))
    const allowedTextEffectIds = new Set(input.textEffectIds)
    const spokenWords = new Set(words.map(word => word.w.normalize('NFC').toLocaleLowerCase('pt-BR')))
    return json({
      graphics: output.graphics.filter(item => candidateIds.has(item.id)).slice(0, 60),
      visualDecisions: output.visualDecisions.filter(item => candidateClipIds.has(item.clipId)).slice(0, 20),
      textEffects: output.textEffects.filter(item => {
        const clip = input.plan.clips.find(candidate => candidate.id === item.clipId)
        return allowedTextEffectIds.has(item.templateId) && selectedClipIds.has(item.clipId) && clip && item.at >= clip.from && item.at < clip.to && item.duration <= Math.min(12, clip.to - item.at) + 0.05
      }).slice(0, 18),
      captionStyle: output.captionStyle,
      emphasis: [...new Set(output.emphasis.filter(word => spokenWords.has(word.normalize('NFC').toLocaleLowerCase('pt-BR'))))].slice(0, 30),
      rationale: output.rationale.trim().slice(0, 240),
    })
  } catch (error) {
    return errorResponse(error, 'autoedit-creative')
  }
}
