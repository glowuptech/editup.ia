// Formato estruturado e validável do plano de edição. A IA decide; o motor executa e confere.
import {isTextEffectId, normalizeTextEffectParams} from '../editup/text-effects.mjs'

export const PLAN_VERSION = 1
export const TRANSITIONS = ['cut', 'whip', 'flash', 'dip', 'zoom']
export const CAPTION_STYLES = ['karaoke-pop', 'clean-bar', 'bold-yellow', 'cinema', 'documentary', 'highlight-box', 'kinetic']
export const ASPECTS = ['16:9', '9:16', '1:1', '4:5']

const num = {type: 'number'}
const str = {type: 'string'}

/** JSON Schema do plano completo (intervalos de origem em segundos; a ordem do array é a ordem narrativa). */
export const PLAN_JSON_SCHEMA = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'AutoEditPlan',
  type: 'object',
  required: ['version', 'style', 'aspect', 'clips', 'captions', 'graphics', 'sfx', 'audio'],
  additionalProperties: false,
  properties: {
    version: {const: PLAN_VERSION},
    style: str, title: str, summary: str,
    aspect: {enum: ASPECTS},
    clips: {
      type: 'array', minItems: 1, maxItems: 600,
      items: {
        type: 'object', required: ['id', 'assetId', 'from', 'to'], additionalProperties: false,
        properties: {
          id: str, assetId: str, from: num, to: num,
          takeId:str, temperature: {type:'number', minimum:-10, maximum:10}, exposure: {type:'number', minimum:-12, maximum:12}, role: {enum: ['hook', 'body', 'cta', 'broll']}, reason: str,
          zoom: {type: 'number', minimum: 1, maximum: 1.5}, focusX: {type: 'number', minimum: 0, maximum: 1}, focusY: {type: 'number', minimum: 0, maximum: 1},
          transitionIn: {enum: TRANSITIONS},
        },
      },
    },
    covers: {type:'array',items:{type:'object',required:['assetId','from','start','duration'],properties:{assetId:str,from:num,start:num,duration:num,reason:str}}},
    removed: {type: 'array', items: {type: 'object', required: ['assetId', 'from', 'to', 'reason'], properties: {assetId: str, from: num, to: num, reason: str}}},
    captions: {
      type: 'object', required: ['enabled'], additionalProperties: false,
      properties: {enabled: {type: 'boolean'}, style: {enum: CAPTION_STYLES}, maxWords: {type: 'integer', minimum: 1, maximum: 10}, position: {enum: ['lower', 'center', 'upper']}, emphasis: {type: 'array', items: str}, color: str, accent: str, fontFamily: str},
    },
    graphics: {
      type: 'array', maxItems: 60,
      items: {
        type: 'object', required: ['id', 'template', 'assetId', 'at', 'duration', 'params'], additionalProperties: false,
        properties: {id: str, template: str, assetId: str, at: num, duration: {type: 'number', minimum: 0.8, maximum: 12}, params: {type: 'object'}, reason: str, trigger: str},
      },
    },
    textEffects: {
      type: 'array', maxItems: 18,
      items: {
        type: 'object', required: ['id', 'clipId', 'templateId', 'assetId', 'at', 'duration', 'params'], additionalProperties: false,
        properties: {id: str, clipId: str, templateId: {enum: ['E002', 'E003', 'E007']}, assetId: str, at: num, duration: {type: 'number', minimum: 0.2, maximum: 12}, params: {type: 'object'}, reason: str},
      },
    },
    sfx: {
      type: 'array', maxItems: 120,
      items: {type: 'object', required: ['id', 'sound', 'at'], additionalProperties: false, properties: {id: str, sound: str, assetId: str, at: num, atTimeline: {type: 'boolean'}, volume: {type: 'number', minimum: 0, maximum: 1}, reason: str}},
    },
    audio: {
      type: 'object', required: ['normalize'], additionalProperties: false,
      properties: {normalize: {type: 'boolean'}, targetLufs: {type: 'number', minimum: -24, maximum: -9}, denoise: {type: 'boolean'}, music: {type: 'object', properties: {enabled: {type: 'boolean'}, track: str, volumeDb: num}}, ducking: {type: 'boolean'}, fadeMs: num},
    },
    notes: {type: 'array', items: str},
  },
}

const isNum = v => typeof v === 'number' && Number.isFinite(v)

/**
 * Valida o plano contra os dados reais (duração dos arquivos, templates e sons existentes).
 * Retorna `errors` (impedem a execução) e `warnings`.
 */
export function validatePlan(plan, {assets = [], templates = [], sounds = [], fps = 30} = {}) {
  const frame = 1 / (Number.isFinite(fps) && fps > 0 ? fps : 30)
  const errors = [], warnings = []
  const err = message => errors.push(message)
  if (!plan || typeof plan !== 'object') return {ok: false, errors: ['O plano precisa ser um objeto.'], warnings}
  if (plan.version !== PLAN_VERSION) err(`version deve ser ${PLAN_VERSION}.`)
  if (!ASPECTS.includes(plan.aspect)) err(`aspect inválido: ${plan.aspect}.`)
  const byId = new Map(assets.map(a => [a.id, a]))
  const ids = new Set()
  if (!Array.isArray(plan.clips) || !plan.clips.length) err('O plano precisa de pelo menos um clipe.')
  for (const clip of plan.clips ?? []) {
    const tag = `clipe ${clip?.id}`
    if (!clip?.id || ids.has(clip.id)) err(`${tag}: id ausente ou repetido.`)
    ids.add(clip.id)
    const asset = byId.get(clip?.assetId)
    if (!asset) {err(`${tag}: mídia "${clip?.assetId}" não existe.`); continue}
    if (!isNum(clip.from) || !isNum(clip.to)) {err(`${tag}: from/to precisam ser números.`); continue}
    if (clip.from < -1e-6) err(`${tag}: início negativo (${clip.from}).`)
    if (clip.to > asset.duration + frame) err(`${tag}: fim (${clip.to}s) passa da duração do arquivo (${asset.duration.toFixed(2)}s).`)
    if (clip.to - clip.from < 0.1) err(`${tag}: duração menor que 0,1s.`)
    if (clip.transitionIn && !TRANSITIONS.includes(clip.transitionIn)) err(`${tag}: transição "${clip.transitionIn}" inválida.`)
  }
  const sequenceDuration = (plan.clips ?? []).reduce((sum,c) => sum + c.to - c.from,0)
  let previousEnd = 0
  for (const cover of [...(plan.covers ?? [])].sort((a,b) => a.start - b.start)) {
    const asset = byId.get(cover.assetId)
    if (asset?.kind !== 'video' || ![cover.from, cover.duration, cover.start].every(isNum) ||
        cover.from < 0 || cover.start < previousEnd - frame || cover.duration < 0.1 ||
        cover.from + cover.duration > asset.duration + frame || cover.start + cover.duration > sequenceDuration + frame)
      err('Cobertura fora dos limites do vídeo ou da montagem.')
    previousEnd = cover.start + cover.duration
  }
  const templateIds = new Set(templates.map(t => t.id))
  for (const graphic of plan.graphics ?? []) {
    if (!templateIds.has(graphic.template)) err(`gráfico ${graphic.id}: template "${graphic.template}" não existe.`)
    if (!byId.has(graphic.assetId)) err(`gráfico ${graphic.id}: mídia "${graphic.assetId}" não existe.`)
    if (!isNum(graphic.at) || !isNum(graphic.duration) || graphic.duration <= 0) err(`gráfico ${graphic.id}: tempo ou duração inválidos.`)
    const meta = templates.find(t => t.id === graphic.template)
    for (const key of Object.keys(graphic.params ?? {})) if (meta?.params && !(key in meta.params)) warnings.push(`gráfico ${graphic.id}: parâmetro "${key}" não faz parte do template ${graphic.template}.`)
  }
  const clipsById = new Map((plan.clips ?? []).map(clip => [clip.id, clip]))
  for (const effect of plan.textEffects ?? []) {
    const clip = clipsById.get(effect.clipId)
    const tag = `efeito de texto ${effect.id}`
    if (!isTextEffectId(effect.templateId)) err(`${tag}: template "${effect.templateId}" não está registrado.`)
    if (!clip || clip.assetId !== effect.assetId) err(`${tag}: clipe de origem inválido.`)
    if (!isNum(effect.at) || !clip || effect.at < clip.from - frame || effect.at >= clip.to) err(`${tag}: instante fora do trecho mantido.`)
    if (!isNum(effect.duration) || effect.duration < 0.2 || effect.duration > 12 || (clip && isNum(effect.at) && effect.duration > clip.to - effect.at + frame)) err(`${tag}: duração fora dos limites do trecho.`)
    if (!normalizeTextEffectParams(effect.templateId, effect.params)) err(`${tag}: parâmetros incompatíveis com o template.`)
  }
  const soundIds = new Set(sounds.map(s => s.id))
  for (const fx of plan.sfx ?? []) {
    if (!soundIds.has(fx.sound)) err(`sfx ${fx.id}: som "${fx.sound}" não existe na biblioteca.`)
    if (!isNum(fx.at) || fx.at < 0) err(`sfx ${fx.id}: instante inválido.`)
    if (!fx.atTimeline && !byId.has(fx.assetId)) err(`sfx ${fx.id}: mídia "${fx.assetId}" não existe.`)
  }
  if (plan.captions?.style && !CAPTION_STYLES.includes(plan.captions.style)) err(`estilo de legenda "${plan.captions.style}" inválido.`)
  const nonCut = (plan.clips ?? []).filter(c => c.transitionIn && c.transitionIn !== 'cut').length
  if ((plan.clips?.length ?? 0) > 3 && nonCut > plan.clips.length * 0.7) warnings.push('Transições em excesso: mais de 70% dos cortes têm transição.')
  return {ok: errors.length === 0, errors, warnings}
}
