import test from 'node:test'
import assert from 'node:assert/strict'
import {orderVisualClips, resolveClipPropsAtTime, resolveOverlayText} from '../lib/editup/render-model.mjs'

test('Remotion draws video first and subtitle/motion tracks above it', () => {
  const tracks = [
    {id: 'motion', hidden: false},
    {id: 'subtitle', hidden: false},
    {id: 'video', hidden: false},
  ]
  const clips = [
    {id: 'caption', trackId: 'subtitle', kind: 'subtitle', start: 0},
    {id: 'motion-clip', trackId: 'motion', kind: 'motion', start: 0},
    {id: 'picture', trackId: 'video', kind: 'video', start: 0},
  ]
  assert.deepEqual(orderVisualClips(clips, tracks).map(clip => clip.id), ['picture', 'caption', 'motion-clip'])
})

test('hidden visual tracks are excluded from the composition', () => {
  const tracks = [{id: 'video', hidden: false}, {id: 'motion', hidden: true}]
  const clips = [
    {id: 'picture', trackId: 'video', kind: 'video', start: 0},
    {id: 'motion-clip', trackId: 'motion', kind: 'motion', start: 0},
  ]
  assert.deepEqual(orderVisualClips(clips, tracks).map(clip => clip.id), ['picture'])
})

test('clip keyframes interpolate numeric properties at the same relative time as preview', () => {
  const clip = {
    start: 8,
    props: {exposure: 0, speed: 1},
    keyframes: [
      {prop: 'exposure', t: 0, value: 0},
      {prop: 'exposure', t: 2, value: 100},
    ],
  }
  assert.equal(resolveClipPropsAtTime(clip, 0.5).exposure, 25)
  assert.equal(resolveClipPropsAtTime(clip, 3).exposure, 100)
  assert.equal(resolveClipPropsAtTime(clip, 0.5).speed, 1)
})

test('overlay text resolves current and legacy subtitle storage', () => {
  assert.equal(resolveOverlayText({text: 'Legenda real', props: {}, name: 'Legenda 1'}), 'Legenda real')
  assert.equal(resolveOverlayText({props: {text: 'Texto legado'}, name: 'Legenda 1'}), 'Texto legado')
  assert.equal(resolveOverlayText({props: {}, name: 'Título'}), 'Título')
})
