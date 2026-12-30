import test from 'node:test'
import assert from 'node:assert/strict'
import {takeInventory,resolveSequence} from '../lib/autoedit/editorial.mjs'
import {buildPlan} from '../lib/autoedit/planner.mjs'
import {POST} from '../app/api/autoedit/sequence/route.js'
import {expectOpenAI,jsonRequest,responsesReply,useServerKey} from './openai-helpers.mjs'

const speech = {id:'a',name:'introducao',kind:'video',duration:3,words:[{w:'Primeiro.',s:0.2,e:2.8}]}
const demonstration = {id:'b',name:'resultado',kind:'video',duration:12,words:[]}
const assets = [speech,demonstration]
const takes = takeInventory(assets,30)
const pick = (id, role) => ({id, role, reason:'Resultado antes da explicação', exposure:0, temperature:0, coverOn:null, transition:'cut', preservePause:false})
test('seleciona uma abertura silenciosa no fim do último arquivo e remapeia a fala', async t => {
  useServerKey(t)
  const sequence = [pick(takes.at(-1).id,'hook'),pick(takes[0].id,'body')]
  t.mock.method(globalThis,'fetch', async (url,options) => {
    const body = expectOpenAI(url,options,'/responses')
    assert.equal(body.model,'gpt-4.1-mini')
    assert.match(body.input[0].content[0].text,/Abra pelo resultado/)
    return responsesReply({sequence})
  })
  const response = await POST(jsonRequest('/api/autoedit/sequence',{takes,visuals:[],style:'documental',
    allowOmissions:true,target:8,brief:'Abra pelo resultado',model:'gpt-4.1-mini'}))
  assert.equal(response.status,200)
  const result = await response.json()
  const plan = buildPlan({assets,style:'documental',sequence:resolveSequence(takes,result.sequence,true),overrides:{maxDuration:8}})
  assert.deepEqual(plan.clips.map(c => c.assetId),['b','a'])
  assert.equal(plan.clips[0].from,8)
  assert.ok(plan.clips[1].to >= speech.words[0].e)
})
test('recusa IDs inventados, duplicações e omissões proibidas', () => {
  assert.throws(() => resolveSequence(takes,[pick('x','body')],true))
  assert.throws(() => resolveSequence(takes,[pick('t0','body'),pick('t0','body')],true))
  assert.throws(() => resolveSequence(takes,[pick('t0','hook')],false))
})

test('preserva a fala sob a cobertura e mantém a duração da montagem', async () => {
  const {applyOps,emptyProject} = await import('../lib/engine/engine.mjs')
  const {applyPlan} = await import('../lib/autoedit/compose.mjs')
  const {reviewEdit} = await import('../lib/autoedit/review.mjs')
  const material = assets.map(a => ({...a,hasAudio:true}))
  const sequence = resolveSequence(takes,[pick('t0','body'),{...pick(takes.at(-1).id,'broll'),coverOn:'t0'}],true)
  const plan = buildPlan({assets:material,sequence,features:{captions:false,graphics:false}})
  let state = {...emptyProject(),media:material}
  const ed = {getProject:() => state,applyEngineOps:ops => {
    const result = applyOps(state,ops)
    if (result.ok) state = result.state
    return result
  }}
  const result = applyPlan({plan,ed,runId:'cut',words:new Map(),templates:{}})
  assert.ok(result.ok,result.error)
  assert.equal(result.duration,takes[0].to - takes[0].from)
  assert.deepEqual(state.clips.filter(c => c.kind === 'audio').map(c => c.mediaId),['a'])
  assert.equal(state.tracks.find(t => t.id === result.coverTrack).muted,true)
  const review = reviewEdit(state,plan,{coverTrack:result.coverTrack})
  assert.equal(review.ok,true)
})
test('acabamento local rejeita operações externas e preserva clipes vinculados', async () => {
  const {scopeFinishingOps} = await import('../lib/agent/client.mjs')
  assert.throws(() => scopeFinishingOps([{type:'delete',ids:['a']}],['a']))
  assert.throws(() => scopeFinishingOps([{type:'set_clip',ids:['b']}],['a']))
  assert.equal(scopeFinishingOps([{type:'set_props',ids:['a'],props:{scale:106}}],['a'])[0].link,false)
})

test('exporta a cobertura com a cor esperada e conserva o áudio da fala', {timeout:180000}, async () => {
  const {execFileSync} = await import('node:child_process')
  const {mkdtemp,readFile,writeFile,rm} = await import('node:fs/promises')
  const {tmpdir} = await import('node:os')
  const {join} = await import('node:path')
  const {renderStudioWithRemotion} = await import('../lib/editup/remotion-export.mjs')
  const {applyOps,emptyProject} = await import('../lib/engine/engine.mjs')
  const {applyPlan} = await import('../lib/autoedit/compose.mjs')
  const {ffmpegPath} = await import('../lib/ffmpeg-tools.mjs')
  const dir = await mkdtemp(join(tmpdir(),'editup-cover-'))
  try {
    const form = new FormData()
    for (const [id,color] of [['a','red'],['b','blue']]) {
      const file = join(dir,id + '.mp4')
      const inputs = ['-f','lavfi','-i',`color=c=${color}:s=320x240:r=30`]
      if (id === 'a') inputs.push('-f','lavfi','-i','sine=frequency=440')
      execFileSync(ffmpegPath,['-v','error',...inputs,'-t','2','-c:v','libx264','-pix_fmt','yuv420p',file])
      form.set(id,new File([await readFile(file)],id+'.mp4'))
    }
    const media = assets.map(a => ({...a, duration:2,hasAudio:a.id === 'a',name:a.id+'.mp4'}))
    const plan = buildPlan({assets:media, sequence:[
      {...pick('t0','body'), text:'Fala', assetId:'a', from:0,to:2},
      {...pick('t1','broll'), text:'',assetId:'b',from:0,to:1,coverOn:'t0'}
    ],features:{graphics:false,captions:false}})
    let state = {...emptyProject(),media}
    const ed = {getProject:() => state, applyEngineOps:ops => {
      const result = applyOps(state,ops)
      if (result.ok) state = result.state
      return result
    }}
    assert.ok(applyPlan({plan,ed,runId:'render',words:new Map(),templates:{}}).ok)
    form.set('project',JSON.stringify({name:'Cobertura',fps:30,width:320,height:240,durationInFrames:60,
      targetLufs:-16,clips:state.clips,tracks:state.tracks,media}))
    const out = join(dir,'final.mp4')
    await writeFile(out,await renderStudioWithRemotion(form))
    const sample = at => execFileSync(ffmpegPath,['-v','error','-ss',at,'-i',out,'-vf','scale=1:1','-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','-'])
    assert.ok(sample('0.5')[2] > 180,'cobertura azul por cima da fala')
    assert.ok(sample('1.5')[0] > 180,'retorno ao plano vermelho')
    const audio = execFileSync(ffmpegPath,['-v','error','-ss','0.4','-i',out,'-t','0.2','-vn','-ac','1','-ar','16000','-f','s16le','-'])
    let peak = 0
    for (let i=0;i<audio.length;i+=2) peak = Math.max(peak,Math.abs(audio.readInt16LE(i)))
    assert.ok(peak > 300,'sinal de áudio presente durante a cobertura')
  } finally { await rm(dir,{recursive:true,force:true}) }
})
