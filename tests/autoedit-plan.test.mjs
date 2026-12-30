import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {applyOps, emptyProject, analyzeProject} from '../lib/engine/engine.mjs'
import {buildPlan, parseNumber, timelineMap, toTimeline} from '../lib/autoedit/planner.mjs'
import {applyPlan, captionChunks, overlayOps} from '../lib/autoedit/compose.mjs'
import {validatePlan} from '../lib/autoedit/schema.mjs'

const speak = (text, start, step = 0.32) => text.split(' ').map((w, i) => ({w, s: +(start + i * step).toFixed(2), e: +(start + i * step + step - 0.05).toFixed(2)}))

const words = [
  ...speak('Olá pessoal hoje eu vou falar sobre vendas', 0.2),
  ...speak('Hoje eu vou falar sobre vendas online', 6),
  ...speak('Nossas vendas cresceram 30% neste ano', 9),
  ...speak('Inscreva-se no canal agora', 12.5),
]
const media = {id: 'asset_1', name: 'entrevista.mp4', kind: 'video', duration: 16, hasAudio: true, width: 1920, height: 1080}
const asset = {...media, words, silences: [{start: 3.1, end: 5.9}, {start: 8.4, end: 8.95}]}

async function templates() {
  const read = async id => ({id, code: await readFile(new URL(`../templates/${id}/composition.js`, import.meta.url), 'utf8')})
  const list = await Promise.all(['caption', 'stat-counter', 'cta-banner', 'lower-third'].map(read))
  return {list, byId: Object.fromEntries(list.map(t => [t.id, t]))}
}

function editor(project) {
  let state = project
  return {
    getProject: () => state,
    applyEngineOps(ops) {
      const out = applyOps(state, ops)
      if (out.ok) state = out.state
      return out
    },
  }
}

test('parseNumber entende formatos pt-BR', () => {
  assert.equal(parseNumber('1.200,5'), 1200.5)
  assert.equal(parseNumber('R$ 49,90'), 49.9)
  assert.equal(parseNumber('30'), 30)
  assert.equal(parseNumber('2.500'), 2500)
  assert.equal(parseNumber('sem número'), null)
})

test('buildPlan remove silêncios e retake, mantém trechos sem cortar palavras', async () => {
  const {list} = await templates()
  const plan = buildPlan({assets: [asset], style: 'dinamico', templates: list, sounds: [{id: 'pop'}, {id: 'ding'}, {id: 'swipe'}, {id: 'whoosh-fast'}, {id: 'whoosh-soft'}]})
  assert.ok(plan.clips.length >= 2, 'deve gerar ao menos dois trechos')
  assert.ok(plan.removed.some(r => r.reason === 'silêncio'))
  for (const clip of plan.clips) {
    assert.equal(Math.round(clip.from * 30), clip.from * 30, 'início deve cair em um frame inteiro')
    assert.equal(Math.round(clip.to * 30), clip.to * 30, 'fim deve cair em um frame inteiro')
    assert.ok(clip.to - clip.from >= 0.26)
    const cut = words.find(w => clip.from > w.s + 0.02 && clip.from < w.e - 0.02) ?? words.find(w => clip.to > w.s + 0.02 && clip.to < w.e - 0.02)
    assert.equal(cut, undefined, 'não pode cortar no meio de uma palavra')
  }
  const stat = plan.graphics.find(g => g.template === 'stat-counter')
  assert.ok(stat, 'deve criar contador para 30%')
  assert.equal(stat.params.value, 30)
  assert.equal(stat.params.suffix, '%')
  assert.equal(plan.aspect, '16:9')
  const validation = validatePlan(plan, {assets: [asset], templates: list, sounds: [{id: 'pop'}, {id: 'ding'}, {id: 'swipe'}, {id: 'whoosh-fast'}, {id: 'whoosh-soft'}]})
  assert.deepEqual(validation.errors ?? [], [])
})

test('timelineMap converte tempo de origem para a timeline e ignora trechos cortados', () => {
  const clips = [{id: 'a', assetId: 'x', from: 1, to: 3}, {id: 'b', assetId: 'x', from: 10, to: 12}]
  const map = timelineMap(clips)
  assert.equal(toTimeline(map, 'x', 2), 1)
  assert.equal(toTimeline(map, 'x', 11), 3)
  assert.equal(toTimeline(map, 'x', 6), null)
})

test('legendas não repetem a frase exibida por um motion simultâneo', () => {
  const plan = {
    clips: [{id: 'clip-a', assetId: 'asset-a', from: 0, to: 5}],
    captions: {enabled: true, maxWords: 5}, graphics: [],
    textEffects: [{assetId: 'asset-a', at: 1, duration: 1, params: {text: 'Nós *crescemos'}}],
  }
  const transcript = [
    {w: 'Nós', s: 1, e: 1.2}, {w: 'crescemos', s: 1.25, e: 1.7},
    {w: 'muito', s: 2.2, e: 2.5}, {w: 'hoje', s: 2.55, e: 2.9},
  ]
  const chunks = captionChunks(plan, new Map([['asset-a', transcript]]), timelineMap(plan.clips))
  const visibleWords = chunks.flat().map(word => word.w)
  assert.deepEqual(visibleWords, ['muito', 'hoje'])
})

test('zoom automático altera somente o clipe de vídeo, não a faixa de áudio', () => {
  const plan = {clips: [{id: 'clip-a', assetId: 'asset-a', from: 0, to: 4, zoom: 1.08}], audio: {normalize: false}}
  const result = overlayOps(plan, {
    mapping: [{planId: 'clip-a', picture: 'video-clip', audio: 'linked-audio', isAudioOnly: false}],
    words: new Map(), templates: {},
  })
  const zoomOperation = result.ops.find(operation => operation.type === 'set_props' && operation.props.scale)
  assert.deepEqual(zoomOperation.ids, ['video-clip'])
  assert.equal(result.ops.some(operation => operation.ids?.includes('linked-audio')), false)
})

test('applyPlan monta a timeline, legendas, gráficos e sons em um único run', async () => {
  const {list, byId} = await templates()
  const sounds = ['pop', 'ding', 'swipe', 'whoosh-fast', 'whoosh-soft']
  const project = {...emptyProject(), media: [
    {id: 'asset_1', name: media.name, kind: 'video', duration: 16, hasAudio: true},
    ...sounds.map(id => ({id: `sfx_${id}`, name: `${id}.wav`, kind: 'audio', duration: 0.6, hasAudio: true})),
  ]}
  const ed = editor(project)
  const plan = buildPlan({assets: [asset], style: 'dinamico', templates: list, sounds: sounds.map(id => ({id}))})
  const result = applyPlan({plan, ed, runId: 'run_test', words: new Map([[asset.id, words]]), templates: byId, sfxMedia: Object.fromEntries(sounds.map(id => [id, `sfx_${id}`]))})
  assert.equal(result.ok, true, result.error)
  const state = ed.getProject()
  assert.ok(state.clips.some(c => c.kind === 'video'))
  assert.ok(state.clips.some(c => c.templateId === 'caption'), 'deve criar legendas')
  assert.ok(state.clips.some(c => c.templateId === 'stat-counter'), 'deve criar o contador')
  assert.ok(state.clips.filter(c => c.kind === 'audio' && c.name.startsWith('SFX')).length >= 1, 'deve criar efeitos sonoros')
  const errors = analyzeProject(state).issues?.filter?.(i => i.severity === 'error') ?? analyzeProject(state).filter?.(i => i.severity === 'error') ?? []
  assert.deepEqual(errors, [])
  const video = state.clips.filter(c => c.kind === 'video').sort((a, b) => a.start - b.start)
  for (let i = 1; i < video.length; i++) assert.ok(Math.abs(video[i].start - (video[i - 1].start + video[i - 1].duration)) < 0.01, 'sem lacunas entre os cortes')
})

test('efeitos de texto do plano são materializados como clipes Remotion na timeline', async () => {
  const {list, byId} = await templates()
  const project = {...emptyProject(), media: [{id: media.id, name: media.name, kind: 'video', duration: media.duration, hasAudio: true}]}
  const ed = editor(project)
  const plan = buildPlan({assets: [asset], style: 'profissional', templates: list, sounds: []})
  const source = plan.clips.find(clip => words.filter(word => word.s >= clip.from && word.e <= clip.to).length >= 2)
  assert.ok(source, 'fixture precisa de um trecho com fala')
  const phrase = words.filter(word => word.s >= source.from && word.e <= source.to).slice(0, 3)
  const at = phrase[0].s
  plan.textEffects = [{
    id: 'te1', clipId: source.id, templateId: 'E002', assetId: source.assetId,
    at, duration: Math.min(1.2, source.to - at),
    params: {text: `${phrase[0].w} *${phrase[1].w}`},
  }]

  const result = applyPlan({plan, ed, runId: 'run_text_effect', words: new Map([[asset.id, words]]), templates: byId})
  assert.equal(result.ok, true, result.error)
  assert.equal(result.textEffects, 1)
  assert.ok(ed.getProject().clips.some(clip => clip.kind === 'motion' && clip.templateId === 'E002'))
})

test('plano sem transcrição ainda corta silêncios e avisa o que não foi aplicado', () => {
  const plan = buildPlan({assets: [{...asset, words: []}], style: 'profissional'})
  assert.ok(plan.clips.length >= 1)
  assert.equal(plan.captions.enabled, false)
  assert.ok(plan.notes.length >= 1)
})
