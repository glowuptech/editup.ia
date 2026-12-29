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

test('invalid caption styles and emphasis not present in speech are rejected', () => {
  const plan = {graphics: [], captions: {enabled: true, style: 'clean-bar', emphasis: ['base']}, notes: []}
  const result = applyCreativeDecisions(plan, {graphics: [], captionStyle: 'made-up', emphasis: ['fake'], rationale: ''}, ['real'])
  assert.equal(result.captions.style, 'clean-bar')
  assert.deepEqual(result.captions.emphasis, ['base'])
})
