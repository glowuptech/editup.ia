import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {applyOps, emptyProject} from '../lib/engine/engine.mjs'
import {findTextEffectPhrase, isTextEffectId, normalizeTextEffectParams, TEXT_EFFECT_IDS, TEXT_EFFECTS} from '../lib/editup/text-effects.mjs'
import {buildPlan} from '../lib/autoedit/planner.mjs'
import {validatePlan} from '../lib/autoedit/schema.mjs'

const words = [
  {w: 'Hoje', s: 1, e: 1.3},
  {w: 'vamos', s: 1.32, e: 1.6},
  {w: 'criar', s: 1.62, e: 1.9},
  {w: 'bons', s: 2, e: 2.25},
  {w: 'textos', s: 2.28, e: 2.7},
  {w: 'Hoje', s: 8, e: 8.3},
  {w: 'vamos', s: 8.32, e: 8.6},
  {w: 'criar', s: 8.62, e: 8.9},
]

test('Referências e Templates não incluem cards de demonstração', () => {
  const source = readFileSync(new URL('../lib/editup/mock-data.ts', import.meta.url), 'utf8')
  assert.match(source, /export const REFERENCE_ITEMS: LibraryItem\[\] = \[\]/)
  assert.match(source, /export const TEMPLATE_ITEMS: LibraryItem\[\] = \[\]/)
})

test('catálogo registra só E002, E003 e E007 sem carregar código executável', () => {
  assert.deepEqual(TEXT_EFFECT_IDS, ['E002', 'E003', 'E007'])
  assert.deepEqual(TEXT_EFFECTS.map(effect => effect.id), TEXT_EFFECT_IDS)
  for (const effect of TEXT_EFFECTS) {
    assert.equal(typeof effect.renderer, 'string')
    assert.equal('code' in effect, false)
    assert.ok(normalizeTextEffectParams(effect.id, effect.defaultParams))
    assert.equal(normalizeTextEffectParams(effect.id, effect.defaultParams).entrySpeed, 1)
    assert.equal(normalizeTextEffectParams(effect.id, {...effect.defaultParams, sourceCode: 'malicious()'}), null)
  }
})

test('parâmetros aceitam os marcadores próprios e limitam valores à faixa segura', () => {
  const word = normalizeTextEffectParams('E002', {text: 'Faça *mais', wordIntervalFrames: 0, fontScale: 1, entrySpeed: 2.5, safePosition: 'center'})
  assert.equal(word.wordIntervalFrames, 1)
  assert.equal(word.fontScale, 0.18)
  assert.equal(word.entrySpeed, 2.5)
  assert.equal(word.safePosition, 'center')
  assert.equal(normalizeTextEffectParams('E002', {text: 'Mais rápido', entrySpeed: 0}).entrySpeed, 1)
  assert.equal(normalizeTextEffectParams('E002', {text: 'Mais rápido', entrySpeed: 99}).entrySpeed, 8)
  const block = normalizeTextEffectParams('E003', {blocks: [{small: 'Linha', large: 'Chave', white: true}], entrySpeed: 2.5})
  assert.equal(block.blocks[0].white, true)
  assert.equal(block.entrySpeed, 2.5)
  assert.equal(block.textColor, '#E3E2EC')
  assert.equal(block.fontWeight, 800)
  assert.equal(normalizeTextEffectParams('E002', {text: 'Palavra'}).fontWeight, 700)
  const typewriter = normalizeTextEffectParams('E007', {text: 'Ideias [claras]', framesPerCharacter: 2, entrySpeed: 3.5})
  assert.equal(typewriter.framesPerCharacter, 2)
  assert.equal(typewriter.entrySpeed, 3.5)
  assert.equal(typewriter.fontWeight, 800)
  const customized = normalizeTextEffectParams('E002', {text: 'Linha 1\\n*Linha 2', fontFamily: 'Montserrat', fontWeight: 500, textColor: '#123abc', highlightColor: '#abcdef', gradientStart: '#112233', gradientEnd: '#445566', colorMode: 'solid', lineMode: 'manual', lineWidth: 72, maxLines: 2, backgroundOpacity: 30})
  assert.equal(customized.text, 'Linha 1\\n*Linha 2')
  assert.equal(customized.fontFamily, 'Montserrat')
  assert.equal(customized.textColor, '#123ABC')
  assert.equal(customized.maxLines, 2)
  assert.equal(normalizeTextEffectParams('E002', {...customized, onClick: 'execute'}), null)
  assert.equal(normalizeTextEffectParams('E002', {text: 123}), null)
  assert.equal(isTextEffectId('E009'), false)
})

test('estilo global é compartilhado e tamanho e peso permanecem ajustáveis por animação', () => {
  const shared = {fontFamily: 'Montserrat', textColor: '#123ABC', highlightColor: '#ABCDEF', colorMode: 'solid', gradientStart: '#112233', gradientEnd: '#445566', backgroundColor: '#010203', backgroundOpacity: 24}
  for (const [index, effect] of TEXT_EFFECTS.entries()) {
    const perEffect = {...effect.defaultParams, fontScale: 0.07 + index * 0.01, fontWeight: 400 + index * 100, ...(effect.id === 'E007' ? {cursorColor: '#654321'} : {})}
    const resolved = normalizeTextEffectParams(effect.id, {...perEffect, ...shared})
    assert.equal(resolved.fontFamily, shared.fontFamily)
    assert.equal(resolved.textColor, shared.textColor)
    assert.equal(resolved.highlightColor, shared.highlightColor)
    assert.equal(resolved.colorMode, shared.colorMode)
    assert.equal(resolved.backgroundColor, shared.backgroundColor)
    assert.equal(resolved.backgroundOpacity, shared.backgroundOpacity)
    assert.equal(resolved.fontScale, perEffect.fontScale)
    assert.equal(resolved.fontWeight, perEffect.fontWeight)
    if (effect.id === 'E007') assert.equal(resolved.cursorColor, perEffect.cursorColor)
  }
})

test('frase transcrita é validada e a ocorrência mais próxima do tempo é escolhida', () => {
  assert.deepEqual(findTextEffectPhrase('Hoje vamos criar', words, 8.1), {start: 8, end: 8.9})
  assert.equal(findTextEffectPhrase('Hoje inventamos textos', words, 1), null)
})

test('planejamento e validação respeitam o FPS da composição', () => {
  const asset = {id: 'fps-asset', name: 'cena.mp4', kind: 'video', duration: 4, words: [], silences: [{start: 1, end: 2}]}
  const plan = buildPlan({assets: [asset], style: 'profissional', features: {retakes: false}, fps: 24})
  assert.ok(plan.clips.length >= 1)
  for (const clip of plan.clips) {
    assert.ok(Math.abs(clip.from - Math.round(clip.from * 24) / 24) < 0.001)
    assert.ok(Math.abs(clip.to - Math.round(clip.to * 24) / 24) < 0.001)
  }
  assert.deepEqual(validatePlan(plan, {assets: [asset], fps: 24}).errors, [])
})

test('motor só insere templates registrados com parâmetros declarativos', () => {
  const valid = applyOps(emptyProject(), [{
    type: 'add_text_effect', templateId: 'E002', start: 1, duration: 3,
    params: {text: 'Hoje *vamos'},
  }])
  assert.equal(valid.ok, true, valid.error)
  const clip = valid.state.clips[0]
  assert.equal(clip.templateId, 'E002')
  assert.equal(clip.code, undefined)
  assert.equal(clip.params.wordIntervalFrames, 7)

  const unknown = applyOps(emptyProject(), [{type: 'add_text_effect', templateId: 'E999', start: 1, duration: 3, params: {text: 'teste'}}])
  assert.equal(unknown.ok, false)
  const executable = applyOps(emptyProject(), [{type: 'add_text_effect', templateId: 'E002', start: 1, duration: 3, params: {text: 'teste'}, code: 'fetch("https://invalid")'}])
  assert.equal(executable.ok, false)
})
