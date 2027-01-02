import test from 'node:test'
import assert from 'node:assert/strict'
import {planFromBrief} from '../lib/ai-first/director.mjs'
import {TIMEBASE} from '../lib/ai-first/manifest.mjs'
const manifest={version:1,timebase:TIMEBASE,projectId:'director',revision:1,format:{fps:30,width:160,height:90,fit:'cover'},
 assets:[{id:'asset',path:'private/customer.mp4'}],cuts:[{id:'a',assetId:'asset',inTick:0,outTick:90000},{id:'b',assetId:'asset',inTick:90000,outTick:180000}]}
const input={brief:'Manter somente a resposta útil',manifest,segments:[{id:'a',text:'Olá'},{id:'b',text:'A resposta'}],maxDurationTicks:90000}
test('director only sends transcript and IDs, follows returned order, leaves original immutable',async()=>{
 const router={run:async r=>{assert.equal(r.role,'director');assert.ok(!r.input.includes('customer.mp4'));return {value:{cutIds:['b']},model:'test-provider'}}}
 const result=await planFromBrief({...input,router})
 assert.deepEqual(result.manifest.cuts,[manifest.cuts[1]]);assert.equal(manifest.cuts.length,2)
})
test('invalid IDs, duplicate cuts and excessive duration fail closed',async()=>{
 for(const ids of [['fake'],['a','a'],['a','b'],[]]){
  await assert.rejects(planFromBrief({...input,router:{run:async()=>({value:{cutIds:ids}})}}),/Diretor/)
 }
})
