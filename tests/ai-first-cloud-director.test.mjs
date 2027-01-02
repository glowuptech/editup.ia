import test from 'node:test'
import assert from 'node:assert/strict'
import {describeCloudDirector,planCloudDirector,CloudDirectorError} from '../lib/ai-first/cloud-director.mjs'
import {TIMEBASE} from '../lib/ai-first/manifest.mjs'
const env={OPENAI_API_KEY:'sk-'+'x'.repeat(32),ANTHROPIC_API_KEY:'sk-ant-'+'y'.repeat(32)}
const claudeEnv={...env,EDITUP_AI_DIRECTOR_MODEL:'claude-sonnet-5-6'}
const manifest={version:1,timebase:TIMEBASE,projectId:'private-project',revision:7,format:{fps:30,width:1920,height:1080,fit:'cover'},
  assets:[{id:'private-asset-name',path:'private/client-film.mp4'}],
  cuts:[{id:'original-cut-one',assetId:'private-asset-name',inTick:0,outTick:90000},
    {id:'original-cut-two',assetId:'private-asset-name',inTick:90000,outTick:180000}]}
const request={brief:'Escolha a resposta objetiva',manifest,segments:[{id:'original-cut-one',text:'Uma introdução.'},
  {id:'original-cut-two',text:'A resposta'}],maxDurationTicks:90000,allowPaid:true,provider:'openai'}
const choice=ids=>JSON.stringify({cutIds:ids})
const openaiReply=ids=>Response.json({status:'completed',model:'gpt-6.2-sol',usage:{input_tokens:150,output_tokens:30},
  output:[{type:'message',content:[{type:'output_text',text:choice(ids)}]}]},{headers:{'x-request-id':'req-openai'}})
const claudeReply=ids=>Response.json({stop_reason:'end_turn',model:'claude-sonnet-5-6',usage:{input_tokens:151,output_tokens:31},
  content:[{type:'text',text:choice(ids)}]},{headers:{'request-id':'req-claude'}})
const is=(code,status)=>e=>e instanceof CloudDirectorError&&e.code===code&&(status===undefined||e.status===status)

test('descrição pública divulga modelo e dados enviados, nunca as chaves',()=>{
  const openai=describeCloudDirector(env)
  assert.equal(openai.provider,'openai')
  assert.equal(openai.model,'gpt-6.2-sol')
  assert.equal(describeCloudDirector(claudeEnv).provider,'anthropic')
  assert.equal(describeCloudDirector(claudeEnv).model,'claude-sonnet-5-6')
  assert.ok(!JSON.stringify(openai).includes(env.OPENAI_API_KEY))
  assert.throws(()=>describeCloudDirector({EDITUP_AI_DIRECTOR_MODEL:'unknown'}),is('invalid_config',503))
})

test('OpenAI Responses API: IDs opacos e texto, retorna manifesto canônico imutável',async()=>{
  const prior=structuredClone(manifest)
  const result=await planCloudDirector({...request,env,fetchImpl:async(url,opt)=>{
    assert.equal(url,'https://api.openai.com/v1/responses')
    assert.equal(opt.headers.Authorization,'Bearer '+env.OPENAI_API_KEY)
    const body=JSON.parse(opt.body)
    assert.equal(body.model,'gpt-6.2-sol')
    assert.equal(body.store,false)
    assert.equal(body.text.format.strict,true)
    const sent=JSON.parse(body.input[0].content[0].text)
    assert.deepEqual(sent.candidates.map(c=>c.id),['candidate-1','candidate-2'])
    assert.deepEqual(sent.candidates.map(c=>c.assetId),['source-1','source-1'])
    assert.equal(sent.candidates[1].inTick,90000)
    for(const privateValue of [manifest.projectId,manifest.assets[0].path,manifest.assets[0].id,manifest.cuts[0].id,manifest.cuts[1].id,env.ANTHROPIC_API_KEY])
      assert.ok(!opt.body.includes(privateValue))
    return openaiReply(['candidate-2'])
  }})
  assert.deepEqual(manifest,prior)
  assert.deepEqual(result.manifest.cuts,[manifest.cuts[1]])
  assert.equal(result.manifest.revision,7)
  assert.deepEqual(result.manifest.assets,manifest.assets)
  assert.deepEqual(result.report.selectedCutIds,['original-cut-two'])
  assert.equal(result.report.provider,'openai')
  assert.equal(result.report.requestId,'req-openai')
  assert.equal(result.report.telemetry.calls,1)
  assert.ok(!JSON.stringify(result.report).includes(request.segments[1].text))
})

test('Claude Messages API: consentimento explícito Anthropic e ordem de cortes preservada',async()=>{
  const result=await planCloudDirector({...request,provider:'anthropic',maxDurationTicks:180000,env:claudeEnv,fetchImpl:async(url,opt)=>{
    assert.equal(url,'https://api.anthropic.com/v1/messages')
    assert.equal(opt.headers['x-api-key'],env.ANTHROPIC_API_KEY)
    assert.equal(opt.headers.Authorization,undefined)
    const body=JSON.parse(opt.body)
    assert.equal(body.model,'claude-sonnet-5-6')
    assert.equal(body.output_config.format.type,'json_schema')
    assert.equal(body.tools,undefined)
    return claudeReply(['candidate-2','candidate-1'])
  }})
  assert.equal(result.report.provider,'anthropic')
  assert.equal(result.report.usage.outputTokens,31)
  assert.deepEqual(result.manifest.cuts,[manifest.cuts[1],manifest.cuts[0]])
})

test('sem consentimento pago, provedor ausente ou divergente, nenhuma chamada',async()=>{
  let calls=0
  const fetchImpl=async()=>{calls++;return openaiReply(['candidate-1'])}
  await assert.rejects(planCloudDirector({...request,allowPaid:false,env,fetchImpl}),is('paid_disabled',403))
  await assert.rejects(planCloudDirector({...request,provider:undefined,env,fetchImpl}),is('provider_consent_required',403))
  await assert.rejects(planCloudDirector({...request,provider:'anthropic',env,fetchImpl}),is('provider_mismatch',409))
  await assert.rejects(planCloudDirector({...request,env:claudeEnv,fetchImpl}),is('provider_mismatch',409))
  await assert.rejects(planCloudDirector({...request,env:{OPENAI_API_KEY:env.ANTHROPIC_API_KEY},fetchImpl}),is('key_mismatch',503))
  assert.equal(calls,0)
})

test('candidatos inválidos e cancelamento anterior ao envio não consomem chamadas',async()=>{
  let calls=0
  const fetchImpl=async()=>{calls++;return openaiReply(['candidate-1'])}
  for(const patch of [
    {segments:[request.segments[0],request.segments[0]]},
    {segments:[request.segments[0],{...request.segments[1],extra:'untrusted'}]},
    {maxDurationTicks:TIMEBASE/30},
    {brief:''},
    {manifest:{...manifest,cuts:[{...manifest.cuts[0],outTick:1}]}},
  ]) await assert.rejects(planCloudDirector({...request,...patch,env,fetchImpl}),is('invalid_candidates',400))
  await assert.rejects(planCloudDirector({...request,env,signal:AbortSignal.abort(),fetchImpl}),is('cancelled',499))
  assert.equal(calls,0)
})

test('respostas semânticas inválidas não produzem manifesto de edição',async()=>{
  for(const ids of [['inventado'],['candidate-1','candidate-1'],['candidate-1','candidate-2'],[]]){
    await assert.rejects(planCloudDirector({...request,env,fetchImpl:async()=>openaiReply(ids)}),is('bad_output',502))
  }
  await assert.rejects(planCloudDirector({...request,env,fetchImpl:async()=>Response.json({status:'completed',
    usage:{input_tokens:1,output_tokens:1},output:[{type:'message',content:[{type:'output_text',text:'{"cutIds":["candidate-1"],"arbitrary":true}'}]}]})}),is('bad_output',502))
})

test('erro upstream redigido e sem retry/fallback',async()=>{
  let calls=0
  await assert.rejects(planCloudDirector({...request,env,fetchImpl:async()=>{
    calls++
    return Response.json({error:{message:env.OPENAI_API_KEY}},{status:429,headers:{'x-request-id':'req-limit'}})
  }}),e=>is('rate_limit',429)(e)&&e.requestId==='req-limit'&&!e.message.includes(env.OPENAI_API_KEY))
  assert.equal(calls,1)
})
