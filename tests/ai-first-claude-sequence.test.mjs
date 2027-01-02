import test from 'node:test'
import assert from 'node:assert/strict'
import {autoEditSequenceProvider,planClaudeEditorialSequence,claudeSequenceResponse,CLAUDE_SEQUENCE_MODEL} from '../lib/ai-first/claude-sequence.mjs'
import {resolveSequence} from '../lib/autoedit/editorial.mjs'
import {buildPlan} from '../lib/autoedit/planner.mjs'
const key='sk-ant-'+'testSecret'.repeat(4)
const env={EDITUP_AUTOEDIT_SEQUENCE_PROVIDER:'anthropic',ANTHROPIC_API_KEY:key,OPENAI_API_KEY:'sk-'+'x'.repeat(32)}
const takes=[
  {id:'speech-actual',assetId:'medical-private-id',name:'Private patient filename.mp4',kind:'video',from:0,to:3,text:'Uma explicação.'},
  {id:'demo-actual',assetId:'demo-private-id',name:'private location.mp4',kind:'video',from:5,to:7,text:'',visual:'Resultado de demonstração visível',visualSamples:[{at:5.5,description:'Resultado',subjects:[]}]},
]
const context={brief:'Mostre o resultado primeiro',style:'documental',allowOmissions:true,target:null,takes}
const pick=(id,role='body',extra={})=>({id,role,reason:'Conexão narrativa',transition:'cut',preservePause:true,exposure:0,temperature:0,coverOn:null,...extra})
const reply=sequence=>Response.json({model:CLAUDE_SEQUENCE_MODEL,stop_reason:'end_turn',usage:{input_tokens:400,output_tokens:90},
  content:[{type:'text',text:JSON.stringify({sequence})}]},{headers:{'request-id':'req-sequence'}})
const code=expected=>error=>error.code===expected
test('seleção somente por configuração do servidor: legado default, Claude explícito',()=>{
  assert.equal(autoEditSequenceProvider({}),'openai')
  assert.equal(autoEditSequenceProvider({EDITUP_AUTOEDIT_SEQUENCE_PROVIDER:'openai'}),'openai')
  assert.equal(autoEditSequenceProvider(env),'anthropic')
  assert.throws(()=>autoEditSequenceProvider({EDITUP_AUTOEDIT_SEQUENCE_PROVIDER:'typo'}),code('invalid_config'))
})
test('Claude Messages devolve IDs remapeados consumíveis pelo planner atual; minimiza dados enviados',async()=>{
  let calls=0
  const result=await planClaudeEditorialSequence({context:{...context,model:'gpt-6.2-sol'},env:{...env,EDITUP_AI_DIRECTOR_MODEL:'gpt-6-luna'},
    fetchImpl:async(url,options)=>{
      calls++
      assert.equal(url,'https://api.anthropic.com/v1/messages')
      assert.equal(options.headers['x-api-key'],key)
      const body=JSON.parse(options.body)
      assert.equal(body.model,'claude-sonnet-5-6')
      assert.equal(body.output_config.format.type,'json_schema')
      assert.equal(body.max_tokens,14000)
      assert.equal(body.tools,undefined)
      const sent=JSON.parse(body.messages[0].content[0].text)
      assert.deepEqual(sent.takes.map(t=>t.id),['take-1','take-2'])
      for(const privateValue of [takes[0].id,takes[0].name,takes[0].assetId,takes[1].name,takes[1].assetId,key,'gpt-6.2-sol']) assert.ok(!options.body.includes(privateValue))
      assert.equal(sent.takes[1].from,5)
      assert.equal(sent.takes[1].visualSamples[0].description,'Resultado')
      return reply([pick('take-2','hook'),pick('take-1')])
    }})
  assert.equal(calls,1)
  assert.equal(result.provider,'anthropic')
  assert.equal(result.requestId,'req-sequence')
  assert.deepEqual(result.sequence.map(t=>t.id),['demo-actual','speech-actual'])
  const resolved=resolveSequence(takes,result.sequence,true)
  const assets=[{id:takes[0].assetId,name:'main',kind:'video',duration:3,words:[]},{id:takes[1].assetId,name:'demo',kind:'video',duration:9,words:[]}]
  const plan=buildPlan({assets,sequence:resolved,style:'documental',features:{captions:false,graphics:false}})
  assert.deepEqual(plan.clips.map(c=>c.assetId),[takes[1].assetId,takes[0].assetId])
  assert.equal(plan.clips[0].from,5)
})
test('cobertura válida de fala é remapeada e respeita duração da montagem',async()=>{
  const result=await planClaudeEditorialSequence({context:{...context,target:3,allowOmissions:false},env,
    fetchImpl:async()=>reply([pick('take-1'),pick('take-2','broll',{coverOn:'take-1'})])})
  assert.equal(result.sequence[1].coverOn,'speech-actual')
})
test('rejeita IDs inventados, repetidos, cobertura inválida, omissões proibidas e duração acima do teto',async()=>{
  for(const [patch,sequence] of [
    [{},[pick('take-99')]],
    [{},[pick('take-1'),pick('take-1')]],
    [{allowOmissions:false},[pick('take-1')]],
    [{target:2},[pick('take-1')]],
    [{},[pick('take-2'),pick('take-1','broll',{coverOn:'take-2'})]],
    [{takes:[takes[0],{...takes[1],visual:undefined,visualSamples:undefined}]},[pick('take-1'),pick('take-2','broll',{coverOn:'take-1'})]],
    [{},[pick('take-1','body',{temperature:999})]],
    [{},[pick('take-1','body',{reason:'  '})]],
  ]) await assert.rejects(planClaudeEditorialSequence({context:{...context,...patch},env,fetchImpl:async()=>reply(sequence)}),code('bad_output'))
})
test('inventário inválido e opt-in ausente impedem chamada paga',async()=>{
  let calls=0
  const fetchImpl=async()=>{calls++;return reply([pick('take-1')])}
  await assert.rejects(planClaudeEditorialSequence({context,env:{},fetchImpl}),code('provider_disabled'))
  for(const invalid of [
    {...context,takes:[takes[0],takes[0]]},
    {...context,takes:[{...takes[0],from:3,to:2}]},
    {...context,takes:Array.from({length:121},(_,i)=>({...takes[0],id:'t-'+i}))},
  ]) await assert.rejects(planClaudeEditorialSequence({context:invalid,env,fetchImpl}),code('invalid_inventory'))
  await assert.rejects(planClaudeEditorialSequence({context,env:{...env,ANTHROPIC_API_KEY:undefined},fetchImpl}),code('key_missing'))
  assert.equal(calls,0)
})
test('resposta de erro redigida: sem chave, sem eco do provedor, sem retry ou fallback',async()=>{
  let calls=0
  const response=await claudeSequenceResponse({context,env,fetchImpl:async()=>{
    calls++
    return Response.json({error:{message:key}},{status:429,headers:{'request-id':'req-rate'}})
  }})
  assert.equal(response.status,429)
  assert.equal(response.headers.get('Cache-Control'),'private, no-store')
  const body=await response.json()
  assert.equal(body.provider,'anthropic')
  assert.equal(body.requestId,'req-rate')
  assert.ok(!JSON.stringify(body).includes(key))
  assert.equal(calls,1)
})
