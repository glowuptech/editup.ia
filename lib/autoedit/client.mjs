// Orquestrador no navegador: análise real do áudio, transcrição por palavra, plano, montagem pelo motor e revisão.
import {speechAudio} from '../speech-audio.mjs'
import {FPS} from '../timeline.mjs'
import {buildPlan} from './planner.mjs'
import {applyCreativeDecisions} from './creative.mjs'
import {cachedAnalysis} from './cache.mjs'
import {takeInventory, resolveSequence} from './editorial.mjs'
import {applyPlan} from './compose.mjs'
import {reviewAndFix} from './review.mjs'
import {validatePlan} from './schema.mjs'
import {musicFor} from './sfx-library.mjs'
import {TEXT_EFFECT_IDS} from '../editup/text-effects.mjs'
import {applySafePositions, samplesByAsset} from './visual-safety.mjs'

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

function waitForVideoEvent(video, eventName, signal) {
  return new Promise((resolve, reject) => {
    const finish = error => {
      clearTimeout(timer)
      video.removeEventListener(eventName, onReady)
      video.removeEventListener('error', onError)
      signal.removeEventListener('abort', onAbort)
      error ? reject(error) : resolve()
    }
    const onReady = () => finish()
    const onError = () => finish(new Error('Não foi possível decodificar um quadro do vídeo.'))
    const onAbort = () => finish(new DOMException('Análise cancelada.', 'AbortError'))
    const timer = setTimeout(() => finish(new Error('Tempo limite ao amostrar o vídeo.')), 12000)
    video.addEventListener(eventName, onReady, {once: true})
    video.addEventListener('error', onError, {once: true})
    signal.addEventListener('abort', onAbort, {once: true})
  })
}

async function captureVideoFrame(asset, time, signal) {
  const video = document.createElement('video')
  video.preload = 'auto'
  video.muted = true
  video.playsInline = true
  try {
    const metadata = waitForVideoEvent(video, 'loadedmetadata', signal)
    video.src = asset.url
    await metadata
    const at = Math.max(0, Math.min(time, video.duration - 0.04))
    if (Math.abs(video.currentTime - at) > 0.01) {
      const seeked = waitForVideoEvent(video, 'seeked', signal)
      video.currentTime = at
      await seeked
    }
    const width = Math.max(1, Math.round(video.videoWidth * Math.min(1, 384 / Math.max(video.videoWidth, video.videoHeight))))
    const height = Math.max(1, Math.round(video.videoHeight * width / video.videoWidth))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas indisponível para análise visual.')
    context.drawImage(video, 0, 0, width, height)
    return canvas.toDataURL('image/jpeg', 0.48)
  } finally {
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
}

export function selectVisualCandidates(plan, assets, limit = 20) {
  const videos = assets.filter(asset => asset.kind === 'video')
  const groups = videos.map(asset => ({asset, clips: plan.clips.filter(clip => clip.assetId === asset.id)})).filter(group => group.clips.length)
  const selected = groups.map(({asset, clips}) => ({asset, clip: [...clips].sort((a, b) => (b.to - b.from) - (a.to - a.from))[0]}))
  const selectedIds = new Set(selected.map(item => item.clip.id))
  const remaining = groups.flatMap(({asset, clips}) => clips.filter(clip => !selectedIds.has(clip.id)).map(clip => ({asset, clip})))
  const slots = Math.min(Math.max(0, limit - selected.length), remaining.length)
  for (let index = 0; index < slots; index++) {
    selected.push(remaining[Math.floor((index + 0.5) * remaining.length / slots)])
  }
  return selected.slice(0, limit).map(({asset, clip}) => ({clipId: clip.id, asset, at: (clip.from + clip.to) / 2}))
}

async function sampleVisualFrames(plan, assets, signal) {
  const candidates = selectVisualCandidates(plan, assets)
  const samples = []
  let cursor = 0
  const workers = Array.from({length: Math.min(3, candidates.length)}, async () => {
    while (cursor < candidates.length) {
      const candidate = candidates[cursor++]
      signal.throwIfAborted()
      try {
        samples.push({clipId: candidate.clipId, assetId: candidate.asset.id, at: candidate.at, image: await captureVideoFrame(candidate.asset, candidate.at, signal)})
      } catch (error) {
        if (signal.aborted) throw error
      }
    }
  })
  await Promise.all(workers)
  return samples
}

async function describeInventory(takes, sources, model, signal, onBatch) {
  const videoById = new Map(sources.filter(s => s.kind === 'video').map(s => [s.id, s]))
  const videoTakes = takes.filter(t => videoById.has(t.assetId))
  let frameCount = 0
  for (let start = 0; start < videoTakes.length; start += 10) {
    const batch = videoTakes.slice(start, start + 10)
    onBatch(start + batch.length, videoTakes.length)
    const key = JSON.stringify([model, batch.map(t => {
      const file = videoById.get(t.assetId).file
      return [t.id, t.assetId, file.lastModified, file.size, t.from, t.to]
    })])
    const observations = await cachedAnalysis('visual-v2:' + key, async () => {
      const frames = []
      for (const take of batch) {
        for (const fraction of [0.15, 0.5, 0.85]) {
          signal.throwIfAborted()
          const at = take.from + (take.to - take.from) * fraction
          const image = await captureVideoFrame(videoById.get(take.assetId), at, signal)
          frames.push({id:`${take.id}@${fraction}`,clipId:take.id, at, image})
        }
      }
      const response = await fetch('/api/autoedit/observations', {method:'POST', headers:{'Content-Type':'application/json'},
        signal, body:JSON.stringify({model,frames})})
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new AutoEditError(data.error ?? 'Falha na análise dos quadros.', 'planejamento')
      return data.takes
    }, signal)
    for (const take of batch) {
      const observed = observations.find(item => item.id === take.id)
      if (!observed) throw new AutoEditError('A análise visual não retornou todos os takes.', 'planejamento')
      take.visual = observed.description
      take.visualSamples = observed.samples.map(({frameId, ...sample}) => sample).filter(sample => Number.isFinite(sample.at))
    }
    frameCount += batch.length * 3
  }
  return frameCount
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
  if (asset.kind === 'audio' || (asset.hasAudio && asset.kind === 'video')) {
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
 * @param {{ed: any, style: string, features: Record<string, boolean>, brief?: string, model?: string, target?: number|null, language?: string, replace?: boolean, textEffectMode?: 'automatic'|'selected', textEffectIds?: string[], textEffectParams?: Record<string, object>, signal: AbortSignal, onStage: (stage: string, state: 'running'|'done'|'error'|'skipped', detail?: string) => void, onPlan?: (proposal: {plan: any, requestMore: () => Promise<any>}) => Promise<any>}} input
 */
export async function runAutoEdit({ed, style, features, brief = '', model, target = null, language = 'auto', replace = true, textEffectMode = 'automatic', textEffectIds = [], textEffectParams = {}, signal, onStage, onPlan}) {
  const initial = ed.getProject()
  const stage = (name, state, detail) => onStage(name, state, detail)
  const sources = ed.media.filter(m => m.kind !== 'image' && !m.name.startsWith('sfx-') && !m.name.startsWith('music-'))
  const allowedTextEffectIds = [...new Set(textEffectIds)].filter(id => TEXT_EFFECT_IDS.includes(id))
  const selectionMode = textEffectMode === 'selected' ? 'selected' : 'automatic'
  if (!sources.length) throw new AutoEditError('Importe ao menos um vídeo ou áudio na biblioteca antes de editar.', 'analise')

  stage('analise', 'running', `${sources.length} arquivo(s)`)
  const resources = await loadResources()
  const assets = []
  for (const [index, source] of sources.entries()) {
    signal.throwIfAborted()
    stage('transcricao', 'running', `${source.name} (${index + 1}/${sources.length})`)
    const key = ['fala',source.id,source.file.size,source.file.lastModified,language].join(':')
    assets.push(await cachedAnalysis(key, () => analyzeAsset(source, {language, signal, onProgress: fraction => stage('transcricao', 'running', `${source.name} · ${Math.round(fraction * 100)}%`)}), signal))
  }
  const wordCount = assets.reduce((sum, a) => sum + a.words.length, 0)
  stage('analise', 'done', `${assets.length} arquivo(s), ${assets.reduce((sum, a) => sum + a.silences.length, 0)} silêncio(s)`)
  stage('transcricao', wordCount ? 'done' : 'skipped', wordCount ? `${wordCount} palavras com tempo preciso` : 'Nenhuma fala detectada')

  stage('planejamento', 'running')
  const projectFps = Number.isFinite(ed.getProject().fps) && ed.getProject().fps > 0 ? ed.getProject().fps : FPS
  const takes = takeInventory(assets, projectFps)
  if (takes.length > 600) throw new AutoEditError('A edição excede o limite de 600 trechos por projeto.', 'planejamento')
  const visualSafety = samplesByAsset(takes)
  const frameCount = await describeInventory(takes, sources, model, signal, (n,total) =>
    stage('planejamento','running', 'Analisando imagens dos takes ' + n + '/' + total))
  const allowOmissions = features.retakes !== false
  const response = await fetch('/api/autoedit/sequence', {method:'POST', headers:{'Content-Type':'application/json'}, signal,
    body:JSON.stringify({takes, style, brief, model, target, allowOmissions})})
  const editorial = await response.json().catch(() => ({}))
  if (!response.ok) throw new AutoEditError(editorial.error ?? 'Falha ao escolher os takes.', 'planejamento')
  const sequence = resolveSequence(takes, editorial.sequence, allowOmissions)
  let plan = buildPlan({assets, style, features, sequence, overrides:{maxDuration:target}, templates: resources.templates, sounds: resources.sounds, fps: projectFps})
  const creativeBasePlan = plan
  if (!plan.clips.length) throw new AutoEditError('Nenhum trecho completo cabe na duração escolhida.', 'planejamento')
  plan.notes.push('Montagem por ' + editorial.model + ' · ' + frameCount + ' quadros de origem.')
  for (const take of sequence) plan.notes.push(take.name + ' (' + take.from.toFixed(1) + 's): ' + take.reason)

  let visualFrameCount = 0
  let visualSamples = []
  if (wordCount && (features.graphics !== false || features.captions !== false || features.reframe !== false || allowedTextEffectIds.length > 0)) {
    try {
      stage('planejamento', 'running', 'Amostrando quadros dos vídeos para a direção visual')
      const visuals = await sampleVisualFrames(plan, sources, signal)
      for (const visual of visuals) {
        visual.subjects = (visualSafety.get(visual.assetId) ?? []).filter(sample => Math.abs(sample.at - visual.at) <= 2.5)
          .flatMap(sample => sample.subjects ?? []).slice(0, 12)
      }
      visualSamples = visuals
      visualFrameCount = visuals.length
      const response = await fetch('/api/autoedit/creative', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        signal,
        body: JSON.stringify({
          style, brief, model,
          features,
          textEffectMode: selectionMode,
          textEffectIds: allowedTextEffectIds,
          assets: assets.map(asset => ({id: asset.id, name: asset.name, words: asset.words})),
          visuals,
          plan: {
            captions: plan.captions,
            graphics: plan.graphics,
            clips: plan.clips.map(({id, assetId, from, to, role}) => ({id, assetId, from, to, role})),
          },
        }),
      })
      const direction = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(direction.error ?? 'A IA não conseguiu analisar a direção visual.')
      plan = applyCreativeDecisions(plan, direction, assets.flatMap(asset => asset.words.map(word => word.w)), {
        allowReframe: features.reframe !== false,
        allowedTextEffectIds,
        requiredTextEffectIds: selectionMode === 'selected' ? allowedTextEffectIds : [],
        wordsByAsset: new Map(assets.map(asset => [asset.id, asset.words])),
        textEffectParams,
      })
      if (!visuals.length) plan.notes = [...(plan.notes ?? []), 'Nenhum quadro de vídeo pôde ser decodificado; o enquadramento permaneceu no modo determinístico.']
    } catch (error) {
      if (signal.aborted) throw error
      if (selectionMode === 'selected' && allowedTextEffectIds.length) {
        plan = applyCreativeDecisions(plan, {
          graphics: plan.graphics.map(graphic => ({id: graphic.id, use: true})),
          visualDecisions: [], captionStyle: plan.captions.style, emphasis: plan.captions.emphasis, rationale: '',
        }, assets.flatMap(asset => asset.words.map(word => word.w)), {
          allowReframe: false,
          allowedTextEffectIds,
          requiredTextEffectIds: allowedTextEffectIds,
          wordsByAsset: new Map(assets.map(asset => [asset.id, asset.words])),
          textEffectParams,
        })
        plan.notes = [...(plan.notes ?? []), 'A análise criativa da IA falhou; as animações selecionadas foram posicionadas localmente quando havia frases transcritas compatíveis.']
      } else {
        plan.notes = [...(plan.notes ?? []), 'A análise criativa da IA não respondeu; nenhum template de texto da IA foi inserido e a sequência editorial foi mantida.']
      }
    }
  } else if (selectionMode === 'selected' && allowedTextEffectIds.length) {
    plan.notes = [...(plan.notes ?? []), `Animações selecionadas não inseridas: ${allowedTextEffectIds.join(', ')}. Nenhuma fala foi transcrita para criar texto fiel ao vídeo.`]
  }
  const safetyPlacement = applySafePositions(plan, visualSafety)
  plan = safetyPlacement.plan
  if (safetyPlacement.positioned) plan.notes.push(`${safetyPlacement.positioned} elemento(s) tiveram a posição estimada usando rostos/assuntos detectados em quadros próximos.`)
  if (safetyPlacement.uncertain) plan.notes.push(`${safetyPlacement.uncertain} elemento(s) não tinham uma zona claramente livre entre as posições avaliadas; confira a prévia.`)
  if (safetyPlacement.unverified) plan.notes.push(`${safetyPlacement.unverified} elemento(s) não tinham evidência visual detectável para confirmar uma zona; confira a prévia.`)
  const validation = validatePlan(plan, {assets, templates: resources.templates, sounds: resources.sounds, fps: projectFps})
  if (validation.errors?.length) throw new AutoEditError(`O plano gerado é inválido: ${validation.errors[0]}`, 'planejamento')
  const visualDirection = plan.notes?.find(note => note.startsWith('Direção visual da IA:'))
  const directionSummary = visualDirection ?? plan.summary
  stage('planejamento', 'done', `${directionSummary}${visualFrameCount ? ` (${visualFrameCount} quadro(s) analisado(s))` : ''}`)

  if (onPlan) {
    const deterministicPlan = creativeBasePlan
    let suggestionRound = 0
    const requestMore = async () => {
      signal.throwIfAborted()
      const response = await fetch('/api/autoedit/creative', {
        method: 'POST', headers: {'Content-Type': 'application/json'}, signal,
        body: JSON.stringify({
          style, brief, model, features, variation: ++suggestionRound,
          previousSuggestions: JSON.stringify({graphics: plan.graphics, textEffects: plan.textEffects, zooms: plan.clips.filter(clip => clip.zoom).map(clip => clip.id)}).slice(0, 5000),
          textEffectMode: selectionMode, textEffectIds: allowedTextEffectIds,
          assets: assets.map(asset => ({id: asset.id, name: asset.name, words: asset.words})),
          visuals: visualSamples,
          plan: {
            captions: deterministicPlan.captions,
            graphics: deterministicPlan.graphics,
            clips: deterministicPlan.clips.map(({id, assetId, from, to, role}) => ({id, assetId, from, to, role})),
          },
        }),
      })
      const direction = await response.json().catch(() => ({}))
      if (!response.ok) throw new AutoEditError(direction.error ?? 'Não foi possível buscar outras sugestões.', 'planejamento')
      const revised = applySafePositions(applyCreativeDecisions(deterministicPlan, direction, assets.flatMap(asset => asset.words.map(word => word.w)), {
        allowReframe: features.reframe !== false, allowedTextEffectIds,
        requiredTextEffectIds: selectionMode === 'selected' ? allowedTextEffectIds : [],
        wordsByAsset: new Map(assets.map(asset => [asset.id, asset.words])), textEffectParams,
      }), visualSafety).plan
      const revisionValidation = validatePlan(revised, {assets, templates: resources.templates, sounds: resources.sounds, fps: projectFps})
      if (revisionValidation.errors?.length) throw new AutoEditError(`A nova sugestão é inválida: ${revisionValidation.errors[0]}`, 'planejamento')
      plan = revised
      return revised
    }
    plan = await onPlan({plan, requestMore})
    if (!plan) throw new AutoEditError('A aprovação do plano foi interrompida.', 'planejamento')
    const approvedValidation = validatePlan(plan, {assets, templates: resources.templates, sounds: resources.sounds, fps: projectFps})
    if (approvedValidation.errors?.length) throw new AutoEditError(`O plano aprovado é inválido: ${approvedValidation.errors[0]}`, 'planejamento')
  }

  signal.throwIfAborted()
  const runId = `autoedit_${crypto.randomUUID()}`
  const sfxMedia = {}
  if (features.sfx !== false) {
    for (const sound of new Set(plan.sfx.map(s => s.sound))) {
      const id = await importSound(ed, `sfx-${sound}.wav`, `/sfx/${sound}.wav`)
      if (id) sfxMedia[sound] = id
    }
  }
  const musicMedia = plan.audio.music.enabled ? await importSound(ed, `music-${plan.audio.music.track}.wav`, `/sfx/music-${plan.audio.music.track}.wav`) : undefined

  signal.throwIfAborted()
  try {
    const assertCurrent = () => {
      const current = ed.getProject()
      if (current.clips !== initial.clips || current.tracks !== initial.tracks || current.markers !== initial.markers || current.aspect !== initial.aspect)
        throw new AutoEditError('O projeto mudou durante a análise. Execute novamente sobre a versão atual.', 'montagem')
    }
    assertCurrent()
    const existing = initial.clips
    if (existing.length) {
      if (!replace) throw new AutoEditError('A timeline já tem clipes. Ative "Substituir a timeline atual" para continuar.', 'montagem')
      await ed.saveAutoEditVersion()
      signal.throwIfAborted()
      assertCurrent()
      const cleared = ed.applyEngineOps([{type: 'delete', ids: existing.map(c => c.id)}], {runId})
      if (!cleared.ok) throw new AutoEditError(`Não foi possível limpar a timeline: ${cleared.error}`, 'montagem')
    }
    if (ed.getProject().aspect !== plan.aspect) {
      const changed = ed.applyEngineOps([{type:'set_aspect', value:plan.aspect}], {runId})
      if (!changed.ok) throw new AutoEditError(changed.error, 'montagem')
    }

    const templates = Object.fromEntries(resources.templates.map(t => [t.id, t]))
    const wordMap = new Map(assets.map(a => [a.id, a.words]))
    const applied = applyPlan({plan, ed, runId, words: wordMap, templates, sfxMedia, musicMedia, visualSafety, onStage: stage})
    if (!applied.ok) {
      throw new AutoEditError(`A montagem falhou e foi desfeita: ${applied.error}`, 'montagem')
    }
    stage('motion', 'done', applied.skipped?.length ? `${applied.skipped.length} item(ns) ignorado(s) por conflito` : undefined)

    stage('revisao', 'running')
    const review = reviewAndFix(ed, plan, runId, {words: wordMap, coverTrack:applied.coverTrack})
    stage('revisao', review.ok ? 'done' : 'error', review.ok ? (review.fixed.length ? `${review.fixed.length} problema(s) corrigido(s)` : 'Nenhum problema encontrado') : `${review.issues.filter(i => i.severity === 'error').length} erro(s)`)
    if (!review.ok) throw new AutoEditError(review.issues.filter(i => i.severity === 'error').map(i => i.message).join(' '), 'revisao')
    return {runId, plan, applied, review, musicTrack: musicFor(style)}
  } catch (error) {
    ed.revertRun(runId)
    throw error
  }
}
