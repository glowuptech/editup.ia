import test from 'node:test'
import assert from 'node:assert/strict'
import {frameDifference,suggestCuts} from '../lib/reference-video.mjs'

test('reference analysis measures RGB change independently from alpha',()=>{
  assert.equal(frameDifference([0,0,0,255],[255,255,255,255]),1)
  assert.equal(frameDifference([0,0,0,0],[0,0,0,255]),0)
})

test('nearby peaks collapse to the strongest change and subtle changes are skipped',()=>{
  const samples=[0.1,0.25,0.05,0.4,0.35,0.1,0.12,0.7]
    .map((score,index)=>({seconds:(index+1)/8,score}))
  assert.deepEqual(suggestCuts(samples),[samples[3],samples[7]])
})
