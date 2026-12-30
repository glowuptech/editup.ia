import test from 'node:test'
import assert from 'node:assert/strict'
import {applySafePositions,chooseSafePosition,samplesByAsset} from '../lib/autoedit/visual-safety.mjs'
import {resolveVisualReview,reviewSampleTimes} from '../lib/autoedit/rendered-review.mjs'
import {exportOutcomeStatus} from '../lib/autoedit/export-status.mjs'
import {overlayOps} from '../lib/autoedit/compose.mjs'

const personLower = [{at:4,subjects:[{kind:'person',confidence:.94,box:{x:.25,y:.58,width:.5,height:.4}},{kind:'face',confidence:.92,box:{x:.4,y:.35,width:.2,height:.2}}]}]

test('zones contextuais evitam caixas de pessoas e rostos quando há espaço amostrado', () => {
  const placement = chooseSafePosition(personLower,4,'lower')
  assert.equal(placement.position,'upper')
  assert.equal(placement.verified,true)
  assert.equal(chooseSafePosition([],4,'lower').verified,false)
})

test('análise sem caixa confirmada não altera posição padrão nem afirma proteção', () => {
  const safety = new Map([['a',[{at:1,subjects:[]}]]])
  const plan = {graphics:[{id:'g1',template:'stat-counter',assetId:'a',at:1,params:{value:1}}],textEffects:[]}
  const result = applySafePositions(plan,safety)
  assert.equal(result.plan.graphics[0].params.safePosition,undefined)
  assert.equal(result.unverified,1)
})

test('quando todas as posições colidem, resultado permanece explicitamente incerto', () => {
  const safety = new Map([['a',[{at:1,subjects:[{kind:'person',confidence:1,box:{x:0,y:0,width:1,height:1}}]}]]])
  const result = applySafePositions({graphics:[{id:'g1',template:'stat-counter',assetId:'a',at:1,params:{value:1}}],textEffects:[]},safety)
  assert.equal(result.uncertain,1)
  assert.equal(result.positioned,0)
})

test('posições são associadas aos assets sem perder amostras temporais', () => {
  const safety = samplesByAsset([{assetId:'a',visualSamples:[{at:1,subjects:[]},{at:2,subjects:[]}]}])
  assert.deepEqual(safety.get('a').map(sample=>sample.at),[1,2])
})

test('legenda troca de zona em função do assunto observado perto da frase', () => {
  const plan={clips:[{id:'clip-a',assetId:'a',from:0,to:5}],captions:{enabled:true,style:'clean-bar',maxWords:4,position:'lower',emphasis:[]},graphics:[],textEffects:[]}
  const result=overlayOps(plan,{mapping:[],words:new Map([['a',[{w:'fala',s:1,e:1.5}]]]),templates:{caption:{code:'verified-template'}},visualSafety:new Map([['a',[{...personLower[0],at:1}]]])})
  const caption=result.ops.find(op=>op.templateId==='caption')
  assert.equal(caption.params.position,'upper')
})

test('correções do render exigem evidência repetida e IDs ativos', () => {
  const samples=[
    {id:'f1',at:1,overlays:[{id:'motion-1'}]},
    {id:'f2',at:2,overlays:[{id:'motion-1'}]},
    {id:'f3',at:3,overlays:[]},
  ]
  const report=resolveVisualReview(samples,{samples:[
    {sampleId:'f1',findings:[{overlayId:'motion-1',category:'face_overlap',confidence:.9,description:'Texto cobre o rosto.',safePosition:'upper'},{overlayId:'unknown',category:'face_overlap',confidence:.99,description:'ID alheio.',safePosition:'left'}]},
    {sampleId:'f2',findings:[{overlayId:'motion-1',category:'face_overlap',confidence:.88,description:'O texto ainda cruza a face.',safePosition:'upper'}]},
    {sampleId:'f3',findings:[{overlayId:'motion-1',category:'face_overlap',confidence:1,description:'Não está ativo.',safePosition:'left'}]},
  ]})
  assert.equal(report.status,'reviewed')
  assert.equal(report.issues.length,2)
  assert.deepEqual(report.fixes.map(fix=>({clipId:fix.clipId,safePosition:fix.safePosition})),[{clipId:'motion-1',safePosition:'upper'}])
})

test('um conflito forte com rosto no quadro final já reposiciona o texto automaticamente', () => {
  const samples = [{id:'frame-1',at:1,overlays:[{id:'motion-1'}]}]
  const report = resolveVisualReview(samples, {samples:[{sampleId:'frame-1',findings:[
    {overlayId:'motion-1',category:'face_overlap',confidence:.91,description:'O texto cobre o rosto.',safePosition:'upper'},
  ]}]})
  assert.equal(report.status,'reviewed')
  assert.deepEqual(report.fixes.map(fix=>({clipId:fix.clipId,safePosition:fix.safePosition})),[{clipId:'motion-1',safePosition:'upper'}])
})

test('revisão sem evidência nunca é marcada como concluída', () => {
  assert.equal(resolveVisualReview([], {samples:[]}).status, 'unavailable')
  const report = resolveVisualReview([{id:'frame-1',at:1,overlays:[]}], {samples:[]})
  assert.equal(report.status, 'partial')
  assert.equal(report.reviewedFrames, 0)
})

test('status separa exportação, revisão amostral e ausência de verificação', () => {
  assert.equal(exportOutcomeStatus({requested:false,exported:false}), 'not-requested')
  assert.equal(exportOutcomeStatus({requested:true,exported:false}), 'failed')
  assert.equal(exportOutcomeStatus({requested:true,exported:true,visualReview:{status:'reviewed'}}), 'visual-sampled')
  assert.equal(exportOutcomeStatus({requested:true,exported:true,visualReview:{status:'partial'}}), 'visual-incomplete')
  assert.equal(exportOutcomeStatus({requested:true,exported:true,visualReview:{status:'unavailable'}}), 'technical-only')
  assert.equal(exportOutcomeStatus({requested:true,exported:true}), 'technical-only')
})

test('amostragem do vídeo renderizado respeita o limite configurado', () => {
  const clips=Array.from({length:20},(_,index)=>({start:index*2,duration:1,overlay:true}))
  const times=reviewSampleTimes(45,clips,8)
  assert.equal(times.length,8)
  assert.ok(times.every(time=>time>=0&&time<45))
})
