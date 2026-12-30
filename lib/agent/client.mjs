import {describeProject, analyzeProject} from '../engine/engine.mjs'
import {TOOL_BY_NAME} from './tools.mjs'
import {sampleMediaFrames, renderTimelineFrames} from './frames.mjs'

const MAX_STEPS = 40
const MAX_OUTPUT = 28000
const FPS = 30

const ASPECTS = {'16:9': {w: 1920, h: 1080}, '9:16': {w: 1080, h: 1920}, '1:1': {w: 1080, h: 1080}, '4:5': {w: 1080, h: 1350}, '4:3': {w: 1440, h: 1080}, '21:9': {w: 2520, h: 1080}}

const clip = value => {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}… [resultado truncado: ${text.length - MAX_OUTPUT} caracteres omitidos; peça um recorte menor]` : text
}

async function postJson(url, body, signal) {
  const response = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal})
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new Error(data?.error || `Falha na requisição (${response.status}).`)
  return data
}

async function transcribe(asset, signal, cache) {
  if (cache.has(asset.id)) return cache.get(asset.id)
  if (!asset.file) throw new Error(`A mídia ${asset.name} não tem arquivo local para transcrever.`)
  if (asset.hasAudio === false) throw new Error(`A mídia ${asset.name} não tem áudio.`)
  const {speechAudio} = await import('../speech-audio.mjs')
  const segments = []
  const silence = []
  const source = {clip: {sourceIn: 0, length: Math.round(asset.duration * FPS), start: 0}, asset}
  for await (const chunk of speechAudio(source, signal)) {
    const form = new FormData()
    form.set('audio', chunk.audio, 'fala.wav')
    const response = await fetch('/api/editing-skills', {method: 'POST', body: form, signal})
    const data = await response.json().catch(() => null)
    if (!response.ok || !data) throw new Error(data?.error || 'A transcrição não foi concluída.')
    const base = chunk.start / FPS
    for (const item of data.segments) segments.push({start: +(base + item.start).toFixed(2), end: +(base + item.end).toFixed(2), text: item.text})
    for (const item of chunk.silence ?? []) silence.push({start: +(base + item.start).toFixed(2), end: +(base + item.end).toFixed(2)})
  }
  const result = {mediaId: asset.id, name: asset.name, segments, silences: silence, note: 'Tempos em segundos da MÍDIA de origem (use em assemble/trim como from/to).'}
  cache.set(asset.id, result)
  return result
}

/** Revisão local de acabamento. As operações seguem pelo mesmo motor com undo. */
export function scopeFinishingOps(ops, selected) {
  if (!selected) return ops
  return ops.map(op => {
    const ids = op.type === 'add_keyframe' ? [op.id] : op.ids
    if (!['set_props','set_clip','add_keyframe'].includes(op.type) || !Array.isArray(ids) ||
        !ids.length || ids.some(id => !selected.includes(id)))
      throw Error('O acabamento local permite alterar apenas propriedades, texto, transições e keyframes da seleção.')
    return op.type === 'set_props' ? {...op, link:false} : op
  })
}

/**
 * Executa o laço do agente: modelo → ferramentas → modelo, até a resposta final.
 * `ed` é a API do editor (getProject, applyEngineOps, media). Nada aqui escreve no projeto sem passar pelo motor.
 */
/**
 * @param {{
 *   prompt: string,
 *   history?: {role: string, content: string}[],
 *   selection?: string[],
 *   model?: string,
 *   models?: Record<string, string>,
 *   ed: any,
 *   runId: string,
 *   signal?: AbortSignal,
 *   onEvent?: (event: {type: string, id?: string, name?: string, ok?: boolean, summary?: string}) => void,
 * }} options
 * @returns {Promise<{text: string}>}
 */
export async function runAgent({prompt, history = [], model, models, ed, runId, selection, signal, onEvent = () => {}}) {
  const input = [...history, {role: 'user', content: selection ? prompt + "\nAcabamento local. Aplique set_props, set_clip ou add_keyframe apenas aos IDs " + JSON.stringify(selection) : prompt}]
  const transcripts = new Map()
  const usage = {input: 0, output: 0}
  let appliedBatches = 0

  const clientTools = {
    get_timeline: args => describeProject(ed.getProject(), {includeCode: !!args.includeCode}),
    list_media: () => ed.media.map(m => ({id: m.id, name: m.name, kind: m.kind, duration: +m.duration.toFixed(2), hasAudio: m.hasAudio, transcribed: transcripts.has(m.id)})),
    apply_ops: args => {
      if (!Array.isArray(args.ops) || !args.ops.length) throw new Error('apply_ops exige uma lista `ops` não vazia.')
      const result = ed.applyEngineOps(scopeFinishingOps(args.ops, selection), {runId, label: args.label})
      if (result.ok) appliedBatches++
      return result.ok ? {ok: true, results: result.results} : {ok: false, error: result.error, failedAt: result.failedAt, note: 'Nenhuma operação do lote foi aplicada.'}
    },
    analyze_timeline: () => analyzeProject(ed.getProject()),
    transcribe_media: async args => {
      const asset = ed.media.find(m => m.id === args.mediaId)
      if (!asset) throw new Error(`Mídia não encontrada: ${args.mediaId}. Use list_media.`)
      return transcribe(asset, signal, transcripts)
    },
  }
  const imageTools = {
    sample_frames: async args => {
      const asset = ed.media.find(m => m.id === args.mediaId)
      if (!asset) throw new Error(`Mídia não encontrada: ${args.mediaId}. Use list_media.`)
      const times = (args.times ?? []).map(Number).filter(Number.isFinite)
      if (!times.length) throw new Error('Informe ao menos um tempo em `times`.')
      const frames = await sampleMediaFrames(asset, times)
      return {text: {mediaId: asset.id, frames: frames.map(f => f.t)}, images: frames.map(f => ({label: `${asset.name} @ ${f.t}s`, url: f.image}))}
    },
    preview_timeline_frames: async args => {
      const project = ed.getProject()
      const times = (args.times ?? []).map(Number).filter(Number.isFinite)
      if (!times.length) throw new Error('Informe ao menos um tempo em `times`.')
      const dims = ASPECTS[project.aspect] ?? ASPECTS['16:9']
      const {frames, errors} = await renderTimelineFrames(project, ed.media, times, dims)
      return {text: {times: frames.map(f => f.t), renderErrors: errors}, images: frames.map(f => ({label: `Timeline @ ${f.t}s`, url: f.image}))}
    },
  }

  async function execute(call) {
    const def = TOOL_BY_NAME[call.name]
    if (!def) throw new Error(`Ferramenta desconhecida: ${call.name}`)
    let args
    try {args = call.arguments ? JSON.parse(call.arguments) : {}} catch {throw new Error('Os argumentos da ferramenta não são JSON válido.')}
    if (imageTools[call.name]) return imageTools[call.name](args)
    if (clientTools[call.name]) return {text: await clientTools[call.name](args)}
    return {text: await postJson('/api/agent/tool', {name: call.name, args, models}, signal)}
  }

  for (let step = 0; step < MAX_STEPS; step++) {
    signal?.throwIfAborted()
    onEvent({type: 'thinking', step})
    const turn = await postJson('/api/agent/step', {model, input}, signal)
    usage.input += turn.usage?.input_tokens ?? 0
    usage.output += turn.usage?.output_tokens ?? 0
    input.push(...turn.output)

    const calls = turn.output.filter(item => item.type === 'function_call')
    if (!calls.length) {
      const text = turn.output.filter(item => item.type === 'message').flatMap(item => item.content ?? []).map(part => part.text ?? part.refusal ?? '').join('\n').trim()
      if (turn.status === 'incomplete') throw new Error('O modelo parou antes de concluir (limite de saída). Peça um escopo menor.')
      return {text: text || 'Concluído.', usage, appliedBatches, steps: step + 1}
    }

    const pictures = []
    for (const call of calls) {
      signal?.throwIfAborted()
      onEvent({type: 'tool_start', id: call.call_id, name: call.name, arguments: call.arguments})
      let output
      try {
        const result = await execute(call)
        output = clip(result.text)
        if (result.images?.length) pictures.push(...result.images)
        onEvent({type: 'tool_end', id: call.call_id, name: call.name, ok: true, summary: summarize(call.name, result.text)})
      } catch (error) {
        if (signal?.aborted) throw error
        output = clip({error: error instanceof Error ? error.message : String(error)})
        onEvent({type: 'tool_end', id: call.call_id, name: call.name, ok: false, summary: error instanceof Error ? error.message : String(error)})
      }
      input.push({type: 'function_call_output', call_id: call.call_id, output})
    }
    if (pictures.length) {
      input.push({role: 'user', content: pictures.flatMap(p => [{type: 'input_text', text: p.label}, {type: 'input_image', image_url: p.url}])})
    }
  }
  throw new Error(`O agente atingiu o limite de ${MAX_STEPS} passos sem concluir. O que já foi aplicado continua na timeline e pode ser revertido.`)
}

function summarize(name, result) {
  if (!result || typeof result !== 'object') return ''
  if (name === 'apply_ops') return result.ok ? `${result.results?.length ?? 0} operação(ões) aplicada(s)` : `erro: ${result.error}`
  if (name === 'analyze_timeline') {
    const issues = Array.isArray(result) ? result : result.issues ?? []
    const errors = issues.filter(i => i.severity === 'error').length
    return issues.length ? `${errors} erro(s), ${issues.length - errors} aviso(s)` : 'sem problemas'
  }
  if (name === 'get_timeline') return `${result.tracks?.reduce((n, t) => n + t.clips.length, 0) ?? 0} clipe(s), ${result.duration}s`
  if (name === 'transcribe_media') return `${result.segments?.length ?? 0} trecho(s) de fala`
  if (name === 'validate_composition') return result.ok ? 'composição válida' : `falhou: ${(result.errors ?? []).join('; ').slice(0, 120)}`
  if (name === 'list_skills') return `${result.skills?.length ?? 0} skill(s)`
  return ''
}
