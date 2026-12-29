// Orquestrador no navegador: análise real do áudio, transcrição por palavra, plano, montagem pelo motor e revisão.
import {speechAudio} from '../speech-audio.mjs'
import {FPS} from '../timeline.mjs'
import {buildPlan} from './planner.mjs'
import {applyCreativeDecisions} from './creative.mjs'
import {applyPlan} from './compose.mjs'
import {reviewAndFix} from './review.mjs'
import {validatePlan} from './schema.mjs'
import {musicFor} from './sfx-library.mjs'

const MIN_CHUNK_SECONDS = 0.3
const analysisCache = new Map()
let resourcesPromise

export class AutoEditError extends Error {
  constructor(message, stage) {
    super(message)
    this.name = 'AutoEditError'
    this.stage = stage
  }
}

export function loadResources() {
  resourcesPromise ??= fetch('/api/autoedit/resources', {cache: 'no-store'}).then(response => {
    if (!response.ok) throw new AutoEditError('Não foi possível carregar os modelos e efeitos do AutoEdit.', 'analise')
    return response.json()
  }).catch(error => {resourcesPromise = undefined; throw error})
  return resourcesPromise
}

function probeDimensions(asset) {
  if (asset.kind !== 'video') return Promise.resolve({})
  return new Promise(resolve => {
    const video = document.createElement('video')
    const done = value => {video.removeAttribute('src'); video.load(); resolve(value)}
    video.preload = 'metadata'
    video.muted = true
    video.onloadedmetadata = () => done({width: video.videoWidth, height: video.videoHeight})
    video.onerror = () => done({})
    video.src = asset.url
  })
}

async function transcribeChunk(audio, language, signal) {
  const form = new FormData()
  form.set('audio', audio, 'fala.wav')
  if (language && language !== 'auto') form.set('language', language)
  const response = await fetch('/api/autoedit/transcribe', {method: 'POST', body: form, signal})
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new AutoEditError(data.error ?? 'Falha na transcrição.', 'transcricao')
  return data
}

async function analyzeAsset(asset, {language, signal, onProgress}) {
  const key = `${asset.id}:${asset.file.size}:${asset.file.lastModified}:${language}`
  if (analysisCache.has(key)) return analysisCache.get(key)
  const dimensions = await probeDimensions(asset)
  const words = []
  const silences = []
  if (asset.hasAudio && asset.kind !== 'image') {
    const clip = {sourceIn: 0, length: Math.ceil(asset.duration * FPS), start: 0}
    for await (const chunk of speechAudio({clip, asset}, signal)) {
      const base = chunk.start / FPS
      for (const range of chunk.silence) silences.push({start: base + range.start, end: base + range.end})
      if (chunk.duration < MIN_CHUNK_SECONDS) continue
      onProgress?.(Math.min(1, (base + chunk.duration) / asset.duration))
      const result = await transcribeChunk(chunk.audio, language, signal)
      for (const word of result.words) words.push({w: word.w, s: base + word.s, e: base + word.e})
    }
  }
  const merged = []
  for (const silence of silences.sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1)
    if (last && silence.start - last.end < 0.2) last.end = Math.max(last.end, silence.end)
    else merged.push({...silence})
  }
  const analysis = {id: asset.id, name: asset.name, kind: asset.kind, duration: asset.duration, hasAudio: asset.hasAudio, ...dimensions, words, silences: merged}
  analysisCache.set(key, analysis)
  return analysis
}

async function importSound(ed, fileName, url) {
  const existing = ed.media.find(m => m.name === fileName)
  if (existing) return existing.id
  const response = await fetch(url)
  if (!response.ok) return undefined
  const blob = await response.blob()
  const [asset] = await ed.importFiles([new File([blob], fileName, {type: 'audio/wav'})])
  return asset?.id
}

/**
 * @param {{ed: any, style: string, features: Record<string, boolean>, language?: string, replace?: boolean, signal: AbortSignal, onStage: (stage: string, state: 'running'|'done'|'error'|'skipped', detail?: string) => void}} input
 */
export async function runAutoEdit({ed, style, features, language = 'auto', replace = true, signal, onStage}) {
  const stage = (name, state, detail) => onStage(name, state, detail)
  const sources = ed.media.filter(m => m.kind !== 'image' && !m.name.startsWith('sfx-') && !m.name.startsWith('music-'))
  if (!sources.length) throw new AutoEditError('Importe ao menos um vídeo ou áudio na biblioteca antes de editar.', 'analise')

  stage('analise', 'running', `${sources.length} arquivo(s)`)
  const resources = await loadResources()
  const assets = []
  for (const [index, source] of sources.entries()) {
    signal.throwIfAborted()
    stage('transcricao', 'running', `${source.name} (${index + 1}/${sources.length})`)
    assets.push(await analyzeAsset(source, {language, signal, onProgress: fraction => stage('transcricao', 'running', `${source.name} · ${Math.round(fraction * 100)}%`)}))
  }
  const wordCount = assets.reduce((sum, a) => sum + a.words.length, 0)
  stage('analise', 'done', `${assets.length} arquivo(s), ${assets.reduce((sum, a) => sum + a.silences.length, 0)} silêncio(s)`)
  stage('transcricao', wordCount ? 'done' : 'skipped', wordCount ? `${wordCount} palavras com tempo preciso` : 'Nenhuma fala detectada')

  stage('planejamento', 'running')
  let plan = buildPlan({assets, style, features, templates: resources.templates, sounds: resources.sounds})
  if (wordCount && (features.graphics !== false || features.captions !== false)) {
    try {
      const response = await fetch('/api/autoedit/creative', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        signal,
        body: JSON.stringify({
          style,
          features,
          assets: assets.map(asset => ({id: asset.id, name: asset.name, words: asset.words})),
          plan: {captions: plan.captions, graphics: plan.graphics},
        }),
      })
      const direction = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(direction.error ?? 'A IA não conseguiu analisar a direção visual.')
      plan = applyCreativeDecisions(plan, direction, assets.flatMap(asset => asset.words.map(word => word.w)))
    } catch (error) {
      if (signal.aborted) throw error
      plan.notes = [...(plan.notes ?? []), 'A análise criativa da IA não respondeu; foi mantido o plano determinístico.']
    }
  }
  const validation = validatePlan(plan, {assets, templates: resources.templates, sounds: resources.sounds})
  if (validation.errors?.length) throw new AutoEditError(`O plano gerado é inválido: ${validation.errors[0]}`, 'planejamento')
  stage('planejamento', 'done', plan.notes?.some(note => note.startsWith('Direção criativa da IA:')) ? 'A IA selecionou o estilo das legendas e os motions que melhor correspondem à fala.' : plan.summary)

  signal.throwIfAborted()
  const runId = `autoedit_${Date.now()}`
  const existing = ed.getProject().clips
  if (existing.length) {
    if (!replace) throw new AutoEditError('A timeline já tem clipes. Ative "Substituir a timeline atual" para continuar.', 'montagem')
    const cleared = ed.applyEngineOps([{type: 'delete', ids: existing.map(c => c.id)}], {runId})
    if (!cleared.ok) throw new AutoEditError(`Não foi possível limpar a timeline: ${cleared.error}`, 'montagem')
  }
  if (ed.getProject().aspect !== plan.aspect) ed.applyEngineOps([{type: 'set_aspect', value: plan.aspect}], {runId})

  const sfxMedia = {}
  if (features.sfx !== false) {
    for (const sound of new Set(plan.sfx.map(s => s.sound))) {
      const id = await importSound(ed, `sfx-${sound}.wav`, `/sfx/${sound}.wav`)
      if (id) sfxMedia[sound] = id
    }
  }
  const musicMedia = plan.audio.music.enabled ? await importSound(ed, `music-${plan.audio.music.track}.wav`, `/sfx/music-${plan.audio.music.track}.wav`) : undefined

  const templates = Object.fromEntries(resources.templates.map(t => [t.id, t]))
  const wordMap = new Map(assets.map(a => [a.id, a.words]))
  const applied = applyPlan({plan, ed, runId, words: wordMap, templates, sfxMedia, musicMedia, onStage: stage})
  if (!applied.ok) {
    ed.revertRun(runId)
    throw new AutoEditError(`A montagem falhou e foi desfeita: ${applied.error}`, 'montagem')
  }
  stage('motion', 'done', applied.skipped?.length ? `${applied.skipped.length} item(ns) ignorado(s) por conflito` : undefined)

  stage('revisao', 'running')
  const review = reviewAndFix(ed, plan, runId, {words: wordMap})
  stage('revisao', review.ok ? 'done' : 'error', review.ok ? (review.fixed.length ? `${review.fixed.length} problema(s) corrigido(s)` : 'Nenhum problema encontrado') : `${review.issues.filter(i => i.severity === 'error').length} erro(s)`)
  return {runId, plan, applied, review, musicTrack: musicFor(style)}
}
