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

test('invalid caption styles and emphasis not present in speech are rejected', () => {
  const plan = {graphics: [], captions: {enabled: true, style: 'clean-bar', emphasis: ['base']}, notes: []}
  const result = applyCreativeDecisions(plan, {graphics: [], captionStyle: 'made-up', emphasis: ['fake'], rationale: ''}, ['real'])
  assert.equal(result.captions.style, 'clean-bar')
  assert.deepEqual(result.captions.emphasis, ['base'])
})
