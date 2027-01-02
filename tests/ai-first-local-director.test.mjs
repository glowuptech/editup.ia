import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareLocalBrief} from '../lib/ai-first/local-director.mjs'
test('local preparation rejects malformed input before invoking Whisper',async()=>{
 await assert.rejects(prepareLocalBrief({root:'.',request:{projectId:'x',assets:[]}}),/mídias/)
 await assert.rejects(prepareLocalBrief({root:'.',request:{projectId:'x',revision:1,assets:[{id:'v',path:'../private.mp4'}],format:{fps:30,width:160,height:90,fit:'cover'}}}),/Caminho/)
})
