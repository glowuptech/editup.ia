import test from 'node:test'
import assert from 'node:assert/strict'
import {applyOp, applyOps, analyzeProject, describeProject, emptyProject, EngineError} from '../lib/engine/engine.mjs'

let n = 0
const id = prefix => `${prefix}${++n}`
const options = {id}

function project() {
  return {
    ...emptyProject(),
    tracks: [
      {id: 'v1', name: 'Vídeo 1', short: 'V1', kind: 'video', locked: false, hidden: false, muted: false, solo: false},
      {id: 'a1', name: 'Áudio 1', short: 'A1', kind: 'audio', locked: false, hidden: false, muted: false, solo: false},
      {id: 's1', name: 'Legendas 1', short: 'S1', kind: 'subtitle', locked: false, hidden: false, muted: false, solo: false},
      {id: 'm1', name: 'Motion 1', short: 'M1', kind: 'motion', locked: false, hidden: false, muted: false, solo: false},
    ],
    media: [
      {id: 'clipA', name: 'A.mp4', kind: 'video', duration: 20, hasAudio: true},
      {id: 'mute', name: 'mudo.mp4', kind: 'video', duration: 10, hasAudio: false},
    ],
  }
}

test('assemble cria sequência contígua com áudio vinculado e sincronizado', () => {
  const out = applyOps(project(), [{type: 'assemble', segments: [
    {mediaId: 'clipA', from: 2, to: 6}, {mediaId: 'clipA', from: 10, to: 13},
  ]}], options)
  assert.equal(out.ok, true)
  const video = out.state.clips.filter(c => c.kind === 'video')
  const audio = out.state.clips.filter(c => c.kind === 'audio')
  assert.equal(video.length, 2)
  assert.equal(audio.length, 2)
  assert.equal(video[1].start, 4)
  assert.equal(video[1].offset, 10)
  for (const v of video) {
    const a = audio.find(item => item.linkId === v.linkId)
    assert.ok(a, 'cada vídeo tem áudio vinculado')
    assert.equal(a.start, v.start)
    assert.equal(a.duration, v.duration)
    assert.equal(a.offset, v.offset)
  }
  assert.equal(analyzeProject(out.state).ok, true)
})

test('assemble rejeita trecho além da mídia e preserva o estado original', () => {
  const base = project()
  const out = applyOps(base, [{type: 'assemble', segments: [{mediaId: 'clipA', from: 5, to: 40}]}], options)
  assert.equal(out.ok, false)
  assert.match(out.error, /ultrapassa a mídia/)
  assert.equal(out.state, base)
})

test('lote é atômico: falha na segunda operação não aplica a primeira', () => {
  const base = project()
  const out = applyOps(base, [
    {type: 'add_media_clip', mediaId: 'clipA'},
    {type: 'add_media_clip', mediaId: 'inexistente'},
  ], options)
  assert.equal(out.ok, false)
  assert.equal(out.failedAt, 1)
  assert.equal(out.state.clips.length, 0)
  assert.deepEqual(out.state, base)
  assert.equal(base.clips.length, 0, 'a falha não altera o snapshot original')
})

test('split divide vídeo e áudio vinculados mantendo o vínculo por par', () => {
  let state = applyOp(project(), {type: 'add_media_clip', mediaId: 'clipA', duration: 10}, options).state
  state = applyOp(state, {type: 'split', at: 4}, options).state
  assert.equal(state.clips.length, 4)
  const second = state.clips.filter(c => c.start === 4)
  assert.equal(second.length, 2)
  assert.equal(second[0].linkId, second[1].linkId)
  assert.notEqual(second[0].linkId, state.clips.find(c => c.start === 0).linkId)
  assert.equal(second[0].offset, 4)
  assert.equal(analyzeProject(state).counts.error ?? 0, 0)
})

test('trim aplica ao par vinculado e ajusta o ponto de entrada da mídia', () => {
  let state = applyOp(project(), {type: 'add_media_clip', mediaId: 'clipA', duration: 10}, options).state
  const video = state.clips.find(c => c.kind === 'video')
  state = applyOp(state, {type: 'trim', id: video.id, from: 2, to: 8}, options).state
  for (const clip of state.clips) {
    assert.equal(clip.start, 2)
    assert.equal(clip.duration, 6)
    assert.equal(clip.offset, 2)
  }
  assert.equal(analyzeProject(state).ok, true)
})

test('delete com ripple fecha o buraco em todas as faixas', () => {
  let state = applyOp(project(), {type: 'assemble', segments: [
    {mediaId: 'clipA', from: 0, to: 3}, {mediaId: 'clipA', from: 5, to: 8}, {mediaId: 'clipA', from: 10, to: 13},
  ]}, options).state
  const middle = state.clips.find(c => c.kind === 'video' && c.start === 3)
  state = applyOp(state, {type: 'delete', ids: [middle.id], ripple: true}, options).state
  const video = state.clips.filter(c => c.kind === 'video').sort((a, b) => a.start - b.start)
  const audio = state.clips.filter(c => c.kind === 'audio').sort((a, b) => a.start - b.start)
  assert.deepEqual(video.map(c => c.start), [0, 3])
  assert.deepEqual(audio.map(c => c.start), [0, 3])
  assert.equal(analyzeProject(state).ok, true)
})

test('move recusa sobreposição na mesma faixa', () => {
  let state = applyOp(project(), {type: 'assemble', segments: [{mediaId: 'mute', from: 0, to: 3}, {mediaId: 'mute', from: 4, to: 7}]}, options).state
  const first = state.clips[0]
  const out = applyOps(state, [{type: 'move', id: first.id, start: 2}], options)
  assert.equal(out.ok, false)
  assert.match(out.error, /sobrepõe/)
})

test('set_props valida chave e tipo', () => {
  let state = applyOp(project(), {type: 'add_media_clip', mediaId: 'mute', duration: 4}, options).state
  const clip = state.clips[0]
  assert.equal(applyOps(state, [{type: 'set_props', ids: [clip.id], props: {opacity: 50, scale: 120}}], options).ok, true)
  assert.match(applyOps(state, [{type: 'set_props', ids: [clip.id], props: {inexistente: 1}}], options).error, /desconhecida/)
  assert.match(applyOps(state, [{type: 'set_props', ids: [clip.id], props: {opacity: 'x'}}], options).error, /espera number/)
})

test('add_text e add_composition criam clipes editáveis em faixas apropriadas', () => {
  let state = project()
  state = applyOp(state, {type: 'add_text', kind: 'subtitle', text: 'Olá mundo', start: 1, duration: 2}, options).state
  state = applyOp(state, {type: 'add_composition', name: 'Título', code: 'export default () => {}', start: 0, duration: 3, params: {title: 'x'}}, options).state
  const text = state.clips.find(c => c.kind === 'subtitle')
  const composition = state.clips.find(c => c.code)
  assert.equal(text.trackId, 's1')
  assert.equal(composition.trackId, 'm1')
  assert.deepEqual(composition.params, {title: 'x'})
  assert.equal(describeProject(state).tracks.find(t => t.id === 'm1').clips[0].composition, `${'export default () => {}'.length} caracteres de código`)
})

test('analyze detecta lacuna, dessincronia de áudio e legenda vazia', () => {
  let state = applyOp(project(), {type: 'assemble', segments: [{mediaId: 'clipA', from: 0, to: 3}, {mediaId: 'clipA', from: 5, to: 8}]}, options).state
  const second = state.clips.find(c => c.kind === 'video' && c.start === 3)
  state = applyOp(state, {type: 'move', id: second.id, start: 4}, options).state
  state = {...state, clips: state.clips.map(c => c.kind === 'audio' && c.start === 4 ? {...c, start: 4.5} : c)}
  state = applyOp(state, {type: 'add_text', kind: 'subtitle', text: ' ', start: 0, duration: 1}, options).state
  const report = analyzeProject(state)
  const codes = report.issues.map(i => i.code)
  assert.ok(codes.includes('gap'))
  assert.ok(codes.includes('av_desync'))
  assert.ok(codes.includes('empty_text'))
  assert.equal(report.ok, false)
})

test('close_gaps junta clipes da faixa de vídeo e preserva sincronismo do áudio', () => {
  let state = applyOp(project(), {type: 'assemble', segments: [{mediaId: 'clipA', from: 0, to: 3}, {mediaId: 'clipA', from: 5, to: 8}]}, options).state
  const second = state.clips.find(c => c.kind === 'video' && c.start === 3)
  state = applyOp(state, {type: 'move', id: second.id, start: 6}, options).state
  state = applyOp(state, {type: 'close_gaps', trackId: 'v1'}, options).state
  assert.equal(state.clips.find(c => c.id === second.id).start, 3)
  assert.equal(analyzeProject(state).ok, true)
})

test('faixa travada bloqueia a edição', () => {
  let state = applyOp(project(), {type: 'add_media_clip', mediaId: 'mute', duration: 4}, options).state
  state = applyOp(state, {type: 'set_track', id: 'v1', patch: {locked: true}}, options).state
  assert.throws(() => applyOp(state, {type: 'delete', ids: [state.clips[0].id]}, options), EngineError)
})

test('operação desconhecida lista as válidas', () => {
  assert.throws(() => applyOp(project(), {type: 'xyz'}, options), /Operações:/)
})
