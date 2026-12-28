import test from 'node:test'
import assert from 'node:assert/strict'
import {createProject,applyOperation} from '../lib/timeline.mjs'
import {assembleSpeechEdit,speechClips} from '../lib/speech-edit.mjs'
import {createWave,silenceRanges,MIN_TRANSCRIPTION_AUDIO_BYTES} from '../lib/speech-audio.mjs'
import {skillForPrompt,languageForPrompt} from '../lib/editing-skills.mjs'
import {credentialCookie} from '../lib/browser-integrations.mjs'
import {fromLegacy,toLegacy} from '../lib/editup/legacy-bridge-core.mjs'
import {legacyVolumeFromDecibels} from '../lib/speech-edit.mjs'
import {contextualPhraseBatches,phrasesFromWords,retakeCandidates,approvedRetakes,plannedPhraseCuts,protectedPauses,reviewPosition} from '../lib/montage-analysis.mjs'
import {POST} from '../app/api/editing-skills/route.js'
import {detectSilenceIfAvailable} from '../lib/ffmpeg-silence.mjs'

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

test('initial montage compacts every take gap while preserving linked audio timing',()=>{
  const project=createProject()
  project.clips=[
    {id:'v1',track:'video',assetId:'take-1',start:0,sourceIn:0,length:30,name:'Take 1',linkId:'l1',audioSeparated:true},
    {id:'a1',track:'audio',assetId:'take-1',start:0,sourceIn:0,length:30,name:'Take 1 audio',linkId:'l1'},
    {id:'v2',track:'video',assetId:'take-2',start:60,sourceIn:0,length:30,name:'Take 2',linkId:'l2',audioSeparated:true},
    {id:'a2',track:'audio',assetId:'take-2',start:60,sourceIn:0,length:30,name:'Take 2 audio',linkId:'l2'}
  ]
  const assembled=assembleSpeechEdit(project,{compactGaps:true})
  assert.deepEqual(assembled.clips.filter(clip=>clip.track==='video').map(clip=>[clip.start,clip.length]),[[0,30],[30,30]])
  for(const picture of assembled.clips.filter(clip=>clip.track==='video')){
    const sound=assembled.clips.find(clip=>clip.track==='audio'&&clip.linkId===picture.linkId)
    assert.deepEqual([sound.start,sound.sourceIn,sound.length],[picture.start,picture.sourceIn,picture.length])
  }
  assert.deepEqual(project.clips.map(clip=>clip.start),[0,0,60,60])
})

test('automatic gap compaction follows the longest picture lane, not a sparse B-roll lane',()=>{
  const project=createProject()
  project.tracks=[
    {id:'broll',name:'B-roll',type:'video'},
    {id:'main',name:'Principal',type:'video'},
    {id:'audio',name:'Áudio',type:'audio'}
  ]
  project.clips=[
    {id:'b1',track:'broll',assetId:'broll-1',start:60,sourceIn:0,length:60,name:'B-roll 1'},
    {id:'b2',track:'broll',assetId:'broll-2',start:150,sourceIn:0,length:30,name:'B-roll 2'},
    {id:'main-1',track:'main',assetId:'main-video',start:0,sourceIn:0,length:180,name:'Sequência principal'}
  ]
  const assembled=assembleSpeechEdit(project,{compactGaps:true})
  assert.deepEqual(assembled.clips.filter(clip=>clip.track==='broll').map(clip=>clip.start),[60,150])
  assert.equal(assembled.clips.find(clip=>clip.id==='main-1').length,180)
})

test('accepted speech cuts restore video and audio clips with their original media properties',()=>{
  const tracks=[
    {id:'v1',name:'Vídeo',short:'V1',kind:'video',locked:false,hidden:false,muted:false,solo:false},
    {id:'a1',name:'Áudio',short:'A1',kind:'audio',locked:false,hidden:false,muted:false,solo:false}
  ]
  const video={id:'video-1',trackId:'v1',name:'Take original',kind:'video',start:0,duration:10,offset:0,mediaId:'take',keyframes:[{id:'kf-1',prop:'scale',t:5,value:125}],props:{speed:1,scale:125,volume:0}}
  const audio={id:'audio-1',trackId:'a1',name:'Take original · áudio',kind:'audio',start:0,duration:10,offset:0,mediaId:'take',keyframes:[],props:{speed:1,scale:100,volume:68}}
  const legacy=toLegacy({name:'Projeto',aspect:'16:9',clips:[video,audio],tracks})
  assert.ok(legacy.clips[0].linkId)
  assert.equal(legacy.clips[0].linkId,legacy.clips[1].linkId)
  const roundTrip=fromLegacy(legacy,[video,audio],tracks)
  assert.equal(roundTrip[0].linkId,roundTrip[1].linkId)
  const edited=assembleSpeechEdit(legacy,{cuts:[{start:90,end:120}]})
  const restored=fromLegacy(edited,[video,audio],tracks)
  assert.deepEqual(restored.filter(clip=>clip.trackId==='v1').map(clip=>[
    clip.kind,clip.mediaId,clip.start,clip.offset,clip.duration,clip.props.scale,clip.keyframes.map(frame=>frame.t)
  ]),[
    ['video','take',0,0,3,125,[]],
    ['video','take',3,4,6,125,[1]]
  ])
  assert.deepEqual(restored.filter(clip=>clip.trackId==='a1').map(clip=>[
    clip.kind,clip.mediaId,clip.start,clip.offset,clip.duration,clip.props.volume
  ]),[
    ['audio','take',0,0,3,68],
    ['audio','take',3,4,6,68]
  ])
})

test('timeline audio decibels convert to legacy linear volume for speech analysis',()=>{
  const asset={id:'voice',name:'Voz',kind:'video',hasAudio:true,duration:8,file:new Blob(['test'])}
  const volume=legacyVolumeFromDecibels(0)
  const project={tracks:[{id:'v1',type:'video',mute:false}],clips:[{
    id:'clip-1',track:'v1',assetId:'voice',start:0,sourceIn:0,length:8,props:{volume}
  }]}
  assert.equal(volume,100)
  assert.deepEqual(speechClips(project,[asset]).map(({clip})=>clip.id),['clip-1'])
})

test('audio preprocessing encodes a mono WAV and suggests only sustained quiet regions',async()=>{
  const samples=new Float32Array(32000).fill(0.1)
  samples.fill(0,8000,24000)
  assert.deepEqual(silenceRanges(samples),[{start:0.58,end:1.42}])
  const wave=createWave(samples)
  const buffer=await wave.arrayBuffer()
  assert.equal(wave.type,'audio/wav')
  assert.equal(new DataView(buffer).getUint32(24,true),16000)
  assert.equal(buffer.byteLength,64044)
})

test('silence analysis is optional and does not stop speech transcription',async()=>{
  assert.deepEqual(await detectSilenceIfAvailable(new Blob(),async()=>[{start:1,end:2}]),[{start:1,end:2}])
  assert.deepEqual(await detectSilenceIfAvailable(new Blob(),async()=>{throw Error('FFmpeg unavailable')}),[])
})

test('the speech endpoint rejects audio shorter than OpenAI minimum before sending it',async t=>{
  const previous=process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
  process.env.EDITUP_BROWSER_INTEGRATIONS_KEY='34'.repeat(32)
  t.after(()=>{
    if(previous===undefined)delete process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
    else process.env.EDITUP_BROWSER_INTEGRATIONS_KEY=previous
  })
  const url='https://editup.invalid/api/editing-skills'
  const cookie=credentialCookie(new Request(url),'openai',{key:'sk-workflow-test'}).split(';')[0]
  t.mock.method(globalThis,'fetch',async()=>{assert.fail('Áudio curto não deve ser enviado à OpenAI')})
  const form=new FormData()
  form.set('audio',createWave(new Float32Array((MIN_TRANSCRIPTION_AUDIO_BYTES-44)/2-1)),'sample.wav')
  const result=await POST(new Request(url,{method:'POST',headers:{Cookie:cookie,Origin:'https://editup.invalid'},body:form}))
  assert.equal(result.status,400)
  assert.match((await result.json()).error,/pelo menos 0,1 segundo/)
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
  const answer=await result.json()
  assert.deepEqual(answer.segments,[{start:0.2,end:1.4,text:'Olá'}])
  assert.deepEqual(answer.words,[{start:0.2,end:1.4,word:'Olá'}])
  assert.ok(answer.silence.some(item=>item.end-item.start>1.5))
})

test('unexpected editing failures log only their stage and a redacted error message',async t=>{
  const previous=process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
  process.env.EDITUP_BROWSER_INTEGRATIONS_KEY='78'.repeat(32)
  t.after(()=>{
    if(previous===undefined)delete process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
    else process.env.EDITUP_BROWSER_INTEGRATIONS_KEY=previous
  })
  const url='https://editup.invalid/api/editing-skills'
  const cookie=credentialCookie(new Request(url),'openai',{key:'sk-workflow-test'}).split(';')[0]
  const entries=[]
  t.mock.method(globalThis,'fetch',async()=>{throw new TypeError('synthetic failure')})
  t.mock.method(console,'error',(...args)=>entries.push(args))
  const result=await POST(new Request(url,{method:'POST',headers:{Cookie:cookie,Origin:'https://editup.invalid','Content-Type':'application/json'},
    body:JSON.stringify({action:'planMontage',phrases:[{id:0,start:0,end:20,text:'fala privada'}]})}))
  assert.equal(result.status,502)
  assert.equal(entries[0][0],'[editing-skills] request failed')
  assert.deepEqual(entries[0][1],{stage:'montage analysis',name:'TypeError',message:'synthetic failure',status:undefined})
  assert.ok(!JSON.stringify(entries).includes('fala privada'))
})

test('the editing specialist reviews every timed phrase with structured output',async t=>{
  const previous=process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
  process.env.EDITUP_BROWSER_INTEGRATIONS_KEY='56'.repeat(32)
  t.after(()=>{
    if(previous===undefined)delete process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
    else process.env.EDITUP_BROWSER_INTEGRATIONS_KEY=previous
  })
  const url='https://editup.invalid/api/editing-skills'
  const cookie=credentialCookie(new Request(url),'openai',{key:'sk-workflow-test'}).split(';')[0]
  t.mock.method(globalThis,'fetch',async (target,options)=>{
    assert.equal(target,'https://api.openai.com/v1/responses')
    const body=JSON.parse(options.body)
    assert.equal(body.model,process.env.EDITUP_OPENAI_MODEL||'gpt-4.1-mini')
    assert.equal(body.text.format.name,'planMontage')
    assert.equal(JSON.parse(body.input).phrases.length,2)
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({decisions:[
      {id:0,remove:true,kind:'retake',keepId:1,reason:'Primeira tomada incompleta.'},
      {id:1,remove:false,kind:'keep',keepId:null,reason:'Versão completa.'}
    ]})}]}]})
  })
  const result=await POST(new Request(url,{method:'POST',headers:{Cookie:cookie,Origin:'https://editup.invalid','Content-Type':'application/json'},
    body:JSON.stringify({action:'planMontage',phrases:[{id:0,start:0,end:30,text:'Vou falar'},
      {id:1,start:45,end:90,text:'Vou falar com você'}]})}))
  assert.equal(result.status,200)
  assert.equal((await result.json()).decisions.length,2)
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

test('phrase review batches overlap with neighboring context without duplicating target decisions',()=>{
  const phrases=Array.from({length:101},(_,id)=>({id,start:id*30,end:id*30+20,text:'Frase '+id}))
  const batches=contextualPhraseBatches(phrases)
  assert.deepEqual(batches.map(batch=>batch.target.length),[50,50,1])
  assert.deepEqual(batches.map(batch=>batch.context.length),[55,56,6])
  assert.deepEqual(batches.map(batch=>[batch.context[0].id,batch.context.at(-1).id]),[[0,54],[45,100],[95,100]])
  assert.throws(()=>contextualPhraseBatches(phrases,0),/bloco/)
})

test('pauses can be found inside coarse segments without crossing words',()=>{
  assert.deepEqual(protectedPauses([{start:20,end:80}],[{start:35,end:47}])
    .map(({start,end})=>[start,end]),[[20,32],[50,80]])
  assert.deepEqual(reviewPosition(25,5,{end:90,cuts:[{start:30,end:55}]},200),{frame:55,done:false})
  assert.deepEqual(reviewPosition(88,3,{end:90,cuts:[]},200),{frame:89,done:true})
})

test('a whole-transcript edit plan proposes several reviewed cuts and keeps unique information',()=>{
  const phrases=[
    {id:0,start:0,end:30,text:'Vou explicar o plano'},
    {id:1,start:46,end:78,text:'Vou explicar o plano para você'},
    {id:2,start:92,end:120,text:'Tem um benefício exclusivo'},
    {id:3,start:140,end:161,text:'Desculpa, errei'},
    {id:4,start:180,end:210,text:'A condição vale até sexta'}
  ]
  const decisions=[
    {id:0,remove:true,kind:'retake',keepId:1,reason:'A segunda versão é completa.'},
    {id:1,remove:false,kind:'keep',keepId:null,reason:'Tomada completa.'},
    {id:2,remove:false,kind:'keep',keepId:null,reason:'Informação única.'},
    {id:3,remove:true,kind:'error',keepId:null,reason:'Erro de gravação explícito.'},
    {id:4,remove:false,kind:'keep',keepId:null,reason:'Prazo importante.'}
  ]
  assert.deepEqual(plannedPhraseCuts(decisions,phrases).map(({start,end,reason})=>[start,end,reason]),
    [[0,32,'Tomada repetida'],[138,163,'Erro de gravação']])
  assert.throws(()=>plannedPhraseCuts(decisions.slice(0,4),phrases),/todas as frases/)
  assert.throws(()=>plannedPhraseCuts(decisions.map(item=>({...item,remove:true})),phrases),/todas as frases/)
  const words=Array.from({length:40},(_,index)=>({start:index*6,end:index*6+4,text:'palavra'}))
  assert.ok(phrasesFromWords(words).length>1)
})
