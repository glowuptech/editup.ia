import test from 'node:test'
import assert from 'node:assert/strict'
import {applyCreativeDecisions} from '../lib/autoedit/creative.mjs'

test('creative choices only retain existing motion candidates and spoken emphasis', () => {
  const plan = {
    graphics: [
      {id: 'g1', template: 'stat-counter', reason: 'candidate one'},
      {id: 'g2', template: 'callout', reason: 'candidate two'},
    ],
    summary: '2 gráfico(s)',
    captions: {enabled: true, style: 'clean-bar', emphasis: ['base']},
    notes: [],
  }
  const result = applyCreativeDecisions(plan, {
    graphics: [
      {id: 'g1', use: true, reason: 'Destaque o número dito'},
      {id: 'unknown', use: true, reason: 'invalid candidate'},
    ],
    captionStyle: 'kinetic',
    emphasis: ['crescimento', 'invenção'],
    rationale: 'Priorizar apenas o dado citado.',
  }, ['crescimento'])

  assert.deepEqual(result.graphics.map(item => item.id), ['g1'])
  assert.equal(result.graphics[0].reason, 'Destaque o número dito')
  assert.equal(result.summary, '1 gráfico(s)')
  assert.equal(result.captions.style, 'kinetic')
  assert.deepEqual(result.captions.emphasis, ['crescimento'])
  assert.equal(result.notes[0], 'Direção criativa da IA: Priorizar apenas o dado citado.')
  assert.equal(plan.graphics.length, 2)
})

test('visual decisions use the sampled clip content to override fixed zoom cadence', () => {
  const plan = {
    clips: [{id: 'clip-a', zoom: 1.12}, {id: 'clip-b'}],
    graphics: [],
    captions: {enabled: true, style: 'clean-bar', emphasis: []},
    notes: [],
  }
  const result = applyCreativeDecisions(plan, {
    graphics: [],
    visualDecisions: [
      {clipId: 'clip-a', useZoom: false, reason: 'Plano amplo deve permanecer aberto.'},
      {clipId: 'clip-b', useZoom: true, reason: 'O detalhe do produto merece destaque.'},
      {clipId: 'unknown', useZoom: true, reason: 'Ignorado.'},
    ],
    captionStyle: 'clean-bar',
    emphasis: [],
    rationale: '',
  }, [], {allowReframe: true})

  assert.equal('zoom' in result.clips[0], false)
  assert.equal(result.clips[1].zoom, 1.06)
  assert.match(result.notes[0], /analisou 2 quadro\(s\)/)
})

test('reframe feature disabled does not apply visual zoom decisions', () => {
  const plan = {clips: [{id: 'clip-a'}], graphics: [], captions: {enabled: true, style: 'clean-bar', emphasis: []}, notes: []}
  const result = applyCreativeDecisions(plan, {graphics: [], visualDecisions: [{clipId: 'clip-a', useZoom: true}], captionStyle: 'clean-bar', emphasis: [], rationale: ''}, [], {allowReframe: false})
  assert.equal(result.clips[0].zoom, undefined)
})

test('explicitly selected text effects are inserted from contiguous transcript phrases when AI returns none', () => {
  const plan = {
    clips: [{id: 'clip-1', assetId: 'asset-1', from: 0, to: 16}],
    graphics: [], textEffects: [], summary: '1 trecho(s)',
    captions: {enabled: true, style: 'clean-bar', emphasis: []}, notes: [],
  }
  const transcript = [
    ...['Hoje', 'vamos', 'criar', 'ideias'].map((w, i) => ({w, s: 1 + i * 0.3, e: 1.2 + i * 0.3})),
    ...['Agora', 'vamos', 'falar', 'claro'].map((w, i) => ({w, s: 5 + i * 0.3, e: 5.2 + i * 0.3})),
    ...['Juntos', 'vamos', 'seguir', 'em', 'frente'].map((w, i) => ({w, s: 9 + i * 0.3, e: 9.2 + i * 0.3})),
  ]
  const selected = ['E002', 'E003', 'E007']
  const result = applyCreativeDecisions(plan, {graphics: [], textEffects: [], captionStyle: 'clean-bar', emphasis: [], rationale: ''}, [], {
    allowedTextEffectIds: selected,
    requiredTextEffectIds: selected,
    wordsByAsset: new Map([['asset-1', transcript]]),
  })

  assert.deepEqual(result.textEffects.map(effect => effect.templateId), selected)
  assert.deepEqual(result.textEffects.map(effect => effect.at), [1, 5, 9])
  assert.ok(result.textEffects.every(effect => effect.duration >= 0.2 && effect.duration <= 12))
  assert.match(result.notes.join(' '), /Animações selecionadas inseridas na timeline: E002, E003, E007/)
})

test('explicit selection reports effects that lack a matching spoken phrase', () => {
  const plan = {clips: [{id: 'clip-1', assetId: 'asset-1', from: 0, to: 4}], graphics: [], captions: {enabled: true, style: 'clean-bar', emphasis: []}, notes: []}
  const result = applyCreativeDecisions(plan, {graphics: [], textEffects: [], captionStyle: 'clean-bar', emphasis: [], rationale: ''}, [], {
    allowedTextEffectIds: ['E002'], requiredTextEffectIds: ['E002'], wordsByAsset: new Map([['asset-1', [{w: 'Oi', s: 1, e: 1.2}]]]),
  })
  assert.equal(result.textEffects.length, 0)
  assert.match(result.notes.join(' '), /Não foi possível inserir E002/)
})

test('invalid caption styles and emphasis not present in speech are rejected', () => {
  const plan = {graphics: [], captions: {enabled: true, style: 'clean-bar', emphasis: ['base']}, notes: []}
  const result = applyCreativeDecisions(plan, {graphics: [], captionStyle: 'made-up', emphasis: ['fake'], rationale: ''}, ['real'])
  assert.equal(result.captions.style, 'clean-bar')
  assert.deepEqual(result.captions.emphasis, ['base'])
})

test('text effects use only selected registered templates and exact spoken phrases', () => {
  const plan = {
    clips: [{id: 'clip-1', assetId: 'asset-1', from: 0, to: 5}],
    graphics: [], textEffects: [], summary: '1 trecho(s), 0 corte(s), 0 gráfico(s), 0 efeito(s) sonoro(s).',
    captions: {enabled: true, style: 'clean-bar', emphasis: []}, notes: [],
  }
  const transcript = [
    {w: 'Hoje', s: 1, e: 1.2}, {w: 'vamos', s: 1.25, e: 1.5},
    {w: 'criar', s: 1.55, e: 1.8}, {w: 'bons', s: 2, e: 2.2},
    {w: 'textos', s: 2.25, e: 2.6},
  ]
  const result = applyCreativeDecisions(plan, {
    graphics: [],
    textEffects: [
      {templateId: 'E002', clipId: 'clip-1', at: 1, duration: 2, params: {text: 'Hoje *vamos'}, reason: 'Abertura curta.'},
      {templateId: 'E003', clipId: 'clip-1', at: 2, duration: 2, params: {blocks: [{small: 'bons', large: 'textos'}]}, reason: 'Destacar o assunto.'},
      {templateId: 'E007', clipId: 'clip-1', at: 1, duration: 2, params: {text: 'Hoje [inventamos]'}, reason: 'Texto não falado.'},
    ],
    captionStyle: 'clean-bar', emphasis: [], rationale: '',
  }, transcript.map(word => word.w), {allowedTextEffectIds: ['E002', 'E003'], wordsByAsset: new Map([['asset-1', transcript]]), textEffectParams: {E002: {fontFamily: 'Montserrat', fontWeight: 500, textColor: '#112233', colorMode: 'solid', lineMode: 'manual', lineWidth: 70, maxLines: 2}}})

  assert.deepEqual(result.textEffects.map(effect => effect.templateId), ['E002', 'E003'])
  assert.equal(result.textEffects[0].params.text, 'Hoje *vamos')
  assert.equal(result.textEffects[0].params.fontFamily, 'Montserrat')
  assert.equal(result.textEffects[0].params.textColor, '#112233')
  assert.equal(result.textEffects[0].params.colorMode, 'solid')
  assert.equal(result.textEffects[0].params.lineMode, 'manual')
  assert.equal(result.textEffects[0].at, 1)
  assert.equal(result.textEffects[1].at, 2)
  assert.match(result.summary, /2 efeito\(s\) de texto/)
  assert.match(result.notes.at(-1), /posicionou 2 template/)
})
