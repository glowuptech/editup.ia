import test from 'node:test'
import assert from 'node:assert/strict'
import {createProject,applyOperation} from '../lib/timeline.mjs'
import {assembleSpeechEdit,speechClips} from '../lib/speech-edit.mjs'
import {createWave,silenceRanges} from '../lib/speech-audio.mjs'
import {skillForPrompt,languageForPrompt} from '../lib/editing-skills.mjs'
import {credentialCookie} from '../lib/browser-integrations.mjs'
import {phrasesFromWords,retakeCandidates,approvedRetakes,protectedPauses,reviewPosition} from '../lib/montage-analysis.mjs'
import {POST} from '../app/api/editing-skills/route.js'

test('editing requests select the specialist and preserve ordinary editor commands',()=>{
  assert.equal(skillForPrompt('Remova os erros de gravação'), 'montage')
  assert.equal(skillForPrompt('Adicionar legenda em inglês'), 'captions')
  assert.equal(languageForPrompt('Adicionar legenda em inglês'),'en')
  assert.equal(skillForPrompt('Adicionar legenda manual'),null)
  assert.equal(skillForPrompt('Deixe em formato quadrado'),null)
})

test('speech edits keep sources and linked pairs aligned after ripple cuts',()=>{
  const asset={id:'take',name:'Vídeo',kind:'video',hasAudio:true,duration:10,file:new Blob(['test'])}
  const project=applyOperation(createProject(),{type:'insertMedia',asset,track:'video'})
  assert.deepEqual(speechClips(project,[asset]).map(({clip})=>clip.track),['audio'])
  const segments=[{id:0,start:30,end:50,text:'Retomada'},{id:1,start:110,end:150,text:'Frase completa'}]
  const candidates=[{start:30,end:50}]
  const next=assembleSpeechEdit(project,{cuts:[...candidates,{start:60,end:90}],segments,aspect:'9:16'})
  assert.equal(project.clips.length,2)
  for(const picture of next.clips.filter(clip=>clip.track==='video')){
    const sound=next.clips.find(clip=>clip.track==='audio'&&clip.linkId===picture.linkId)
    assert.deepEqual([sound.start,sound.sourceIn,sound.length],[picture.start,picture.sourceIn,picture.length])
  }
  assert.equal(next.clips.find(clip=>clip.track==='caption').start,60)
  assert.equal(next.aspect,'9:16')
  const locked=applyOperation(project,{type:'track',id:'audio',key:'lock'})
  assert.throws(()=>assembleSpeechEdit(locked,{cuts:candidates}),/Desbloqueie/)
})

test('audio preprocessing encodes a mono WAV and suggests only sustained quiet regions',async()=>{
  const samples=new Float32Array(32000).fill(0.1)
  samples.fill(0,8000,24000)
  assert.deepEqual(silenceRanges(samples),[{start:0.62,end:1.38}])
  const wave=createWave(samples)
  const buffer=await wave.arrayBuffer()
  assert.equal(wave.type,'audio/wav')
  assert.equal(new DataView(buffer).getUint32(24,true),16000)
  assert.equal(buffer.byteLength,64044)
})

test('the speech endpoint requires access and returns timestamped segments without provider secrets',async t=>{
  const previous=process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
  process.env.EDITUP_BROWSER_INTEGRATIONS_KEY='34'.repeat(32)
  t.after(()=>{
    if(previous===undefined)delete process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
    else process.env.EDITUP_BROWSER_INTEGRATIONS_KEY=previous
  })
  const url='https://editup.invalid/api/editing-skills'
  const cookie=credentialCookie(new Request(url),'openai',{key:'sk-workflow-test'}).split(';')[0]
  t.mock.method(globalThis,'fetch',async (target,options)=>{
    assert.equal(new Headers(options.headers).get('authorization'),'Bearer sk-workflow-test')
    assert.equal(target,'https://api.openai.com/v1/audio/transcriptions')
    assert.equal(options.body.get('model'),'whisper-1')
    return Response.json({segments:[{start:0.2,end:1.4,text:'Olá'}],words:[{start:0.2,end:1.4,word:'Olá'}]})
  })
  assert.equal((await POST(new Request(url,{method:'POST'}))).status,401)
  const form=new FormData()
  form.set('precision','word')
  form.set('audio',createWave(new Float32Array(32000)),'sample.wav')
  const result=await POST(new Request(url,{method:'POST',headers:{Cookie:cookie,Origin:'https://editup.invalid'},body:form}))
  assert.deepEqual(await result.json(),{segments:[{start:0.2,end:1.4,text:'Olá'}],words:[{start:0.2,end:1.4,word:'Olá'}]})
})

test('a clause continuation stays intact while a corroborated restart can be suggested',()=>{
  const phrases=[
    {id:0,start:0,end:140,text:'Uma pergunta é se realizo atendimentos por plano'},
    {id:1,start:150,end:180,text:'de saúde.'},
    {id:2,start:210,end:240,text:'Vou mostrar como funciona'},
    {id:3,start:265,end:330,text:'Vou mostrar como funciona o atendimento.'}
  ]
  const pairs=retakeCandidates(phrases)
  assert.deepEqual(pairs.map(({first,second,replaceable})=>[first,second,replaceable]),[[2,3,[2]]])
  const cuts=approvedRetakes([{pairId:0,removeId:1,reason:'Inválido'},{pairId:0,removeId:2,reason:'Retomada'}],pairs,phrases)
  assert.deepEqual(cuts.map(({start,end})=>[start,end]),[[210,240]])
  assert.deepEqual(phrasesFromWords([{start:0,end:3,text:'Plano'},{start:3,end:8,text:'de'},{start:8,end:12,text:'saúde.'}])
    .map(phrase=>phrase.text),['Plano de saúde.'])
})

test('pauses can be found inside coarse segments without crossing words',()=>{
  assert.deepEqual(protectedPauses([{start:20,end:80}],[{start:35,end:47}])
    .map(({start,end})=>[start,end]),[[20,32],[50,80]])
  assert.deepEqual(reviewPosition(25,5,{end:90,cuts:[{start:30,end:55}]},200),{frame:55,done:false})
  assert.deepEqual(reviewPosition(88,3,{end:90,cuts:[]},200),{frame:89,done:true})
})
