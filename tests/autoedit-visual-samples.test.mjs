import test from 'node:test'
import assert from 'node:assert/strict'
import {selectVisualCandidates} from '../lib/autoedit/client.mjs'

test('visual sampling deterministically covers every source video and spreads remaining samples', () => {
  const assets = [
    {id: 'video-a', kind: 'video'},
    {id: 'video-b', kind: 'video'},
    {id: 'audio-a', kind: 'audio'},
  ]
  const clips = [
    ...Array.from({length: 8}, (_, index) => ({id: `a-${index}`, assetId: 'video-a', from: index * 10, to: index * 10 + (index === 3 ? 8 : 4)})),
    ...Array.from({length: 5}, (_, index) => ({id: `b-${index}`, assetId: 'video-b', from: index * 7, to: index * 7 + 3})),
    {id: 'sound', assetId: 'audio-a', from: 0, to: 9},
  ]
  const samples = selectVisualCandidates({clips}, assets, 6)

  assert.equal(samples.length, 6)
  assert.ok(samples.some(sample => sample.asset.id === 'video-a'))
  assert.ok(samples.some(sample => sample.asset.id === 'video-b'))
  assert.ok(samples.every(sample => sample.asset.kind === 'video'))
  assert.equal(new Set(samples.map(sample => sample.clipId)).size, samples.length)
  assert.deepEqual(samples, selectVisualCandidates({clips}, assets, 6))
})
