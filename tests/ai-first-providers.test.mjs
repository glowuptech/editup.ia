import test from 'node:test'
import assert from 'node:assert/strict'
import {createRoleRouter,resolveRole,DEFAULT_ROLE_MODELS,ProviderError} from '../lib/ai-first/providers/router.mjs'

const env={OPENAI_API_KEY:'sk-'+'x'.repeat(32),ANTHROPIC_API_KEY:'sk-ant-'+'y'.repeat(32)}
const resultSchema={type:'object',properties:{ok:{type:'boolean'},edits:{type:'array',items:{type:'object',properties:{
  start:{type:'integer',minimum:0},title:{anyOf:[{type:'string',minLength:1,maxLength:10},{type:'null'}]}
},required:['start','title'],additionalProperties:false},maxItems:3}},required:['ok','edits'],additionalProperties:false}
const value={ok:true,edits:[{start:0,title:'corte'}]}
const request={role:'executor',input:'Edite o vídeo',schema:resultSchema,maxOutputTokens:64}
const openaiBody=(text=JSON.stringify(value),usage={input_tokens:120,output_tokens:16,input_tokens_details:{cached_tokens:5}})=>({status:'completed',model:'gpt-6-luna',output:[{type:'reasoning',summary:[]},{type:'message',content:[{type:'output_text',text}]}],usage})
const openaiReply=(...args)=>Response.json(openaiBody(...args),{headers:{'x-request-id':'req-test'}})
const claudeReply=(text=JSON.stringify(value))=>Response.json({stop_reason:'end_turn',content:[{type:'thinking',thinking:'not persisted'},{type:'text',text}],usage:{input_tokens:30,output_tokens:14,cache_read_input_tokens:4,cache_creation_input_tokens:5}},{headers:{'request-id':'req-claude'}})
const code=expected=>error=>error instanceof ProviderError && error.code===expected

test('papéis com IDs confirmados e overrides específicos, incluindo o modelo OpenAI configurado no legado',()=>{
  assert.equal(resolveRole('director',{}).model,'gpt-6.2-sol')
  assert.equal(resolveRole('executor',{}).model,'gpt-6-luna')
  assert.equal(resolveRole('vision',{}).model,'gpt-6.1-terra')
  assert.equal(resolveRole('coder',{}).model,'claude-sonnet-5-6')
  assert.equal(resolveRole('planner',{}).role,'director')
  assert.equal(resolveRole('reviewer',{EDITUP_OPENAI_MODEL:'gpt-4.1-mini'}).model,'gpt-4.1-mini')
  assert.equal(resolveRole('executor',{EDITUP_OPENAI_MODEL:'gpt-4.1-mini',EDITUP_AI_EXECUTOR_MODEL:'claude-sonnet-5-6'}).provider,'anthropic')
  assert.equal(resolveRole('director',{EDITUP_AI_DIRECTOR_MODEL:'   '}).model,DEFAULT_ROLE_MODELS.director)
  assert.throws(()=>resolveRole('__proto__',{}),code('invalid_role'))
  assert.throws(()=>resolveRole('director',{EDITUP_AI_DIRECTOR_MODEL:'http://evil.test'}),code('invalid_model'))
})

test('bloqueia chamadas pagas por padrão e falha sem credencial sem fallback',async()=>{
  let sent=0
  const fetchImpl=async()=>{sent++;return openaiReply()}
  const locked=createRoleRouter({env,fetchImpl})
  await assert.rejects(locked.run(request),code('paid_disabled'))
  const missing=createRoleRouter({env:{OPENAI_API_KEY:env.OPENAI_API_KEY},allowPaid:true,fetchImpl})
  await assert.rejects(missing.run({...request,role:'motion'}),code('key_missing'))
  assert.equal(sent,0)
  assert.equal(missing.snapshot().calls,0)
})

test('envia Responses API com schema portável, baixa reflexão, sem storage e telemetria normalizada',async()=>{
  const router=createRoleRouter({env,allowPaid:true,fetchImpl:async(url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/responses')
    assert.equal(options.headers.Authorization,'Bearer '+env.OPENAI_API_KEY)
    assert.equal(options.redirect,'error')
    const body=JSON.parse(options.body)
    assert.equal(body.model,'gpt-6-luna')
    assert.equal(body.store,false)
    assert.equal(body.max_output_tokens,64)
    assert.deepEqual(body.reasoning,{effort:'none'})
    assert.equal(body.text.format.strict,true)
    // Constraints unsupported by some provider grammars remain local.
    assert.equal(body.text.format.schema.properties.edits.maxItems,undefined)
    assert.match(body.text.format.schema.properties.edits.description,/maxItems=3/)
    return openaiReply()
  }})
  const result=await router.run(request)
  assert.deepEqual(result.value,value)
  assert.equal(result.model,'gpt-6-luna')
  assert.equal(result.reportedModel,'gpt-6-luna')
  assert.equal(result.requestId,'req-test')
  assert.deepEqual(result.usage,{inputTokens:120,outputTokens:16,cachedInputTokens:5,cacheWriteInputTokens:0})
  const status=router.snapshot()
  assert.equal(status.calls,1)
  assert.equal(status.reservedOutputTokens,16)
  assert.equal(status.journal[0].status,'ok')
  assert.ok(!JSON.stringify(status).includes(env.OPENAI_API_KEY))
  assert.ok(!JSON.stringify(status).includes('Edite o vídeo'))
})

test('Anthropic Messages API, código do modelo explícito e amostra de frame sem URL remota',async()=>{
  const router=createRoleRouter({env,allowPaid:true,fetchImpl:async(url,options)=>{
    assert.equal(url,'https://api.anthropic.com/v1/messages')
    assert.equal(options.headers['x-api-key'],env.ANTHROPIC_API_KEY)
    assert.equal(options.headers['anthropic-version'],'2023-06-01')
    const body=JSON.parse(options.body)
    assert.equal(body.model,'claude-sonnet-5-6')
    assert.equal(body.max_tokens,64)
    assert.equal(body.system,'Motion')
    assert.equal(body.output_config.format.type,'json_schema')
    assert.deepEqual(body.messages[0].content[1],{type:'image',source:{type:'base64',media_type:'image/png',data:'YWJj'}})
    return claudeReply()
  }})
  const result=await router.run({...request,role:'motion',instructions:'Motion',input:[{type:'text',text:'Crie a animação'},{type:'image',mediaType:'image/png',data:'YWJj'}]})
  assert.deepEqual(result.value,value)
  assert.deepEqual(result.usage,{inputTokens:39,outputTokens:14,cachedInputTokens:4,cacheWriteInputTokens:5})
  assert.ok(!JSON.stringify(router.snapshot()).includes('not persisted'))
})

test('rejeita JSON inválido, estruturas extras e violações de constraints locais',async()=>{
  for (const text of ['não é JSON','{"ok":true,"edits":[],"intruso":1}','{"ok":true,"edits":[{"start":-1,"title":null}]}',
    '{"ok":true,"edits":[{"start":1,"title":""}]}','{"ok":true,"edits":[{"start":1}]}']) {
    const router=createRoleRouter({env,allowPaid:true,fetchImpl:async()=>openaiReply(text)})
    await assert.rejects(router.run(request),code('bad_output'))
    assert.equal(router.snapshot().reservedOutputTokens,16)
  }
})

test('schema não suportado e URL remota são rejeitados antes da chamada',async()=>{
  let called=false
  const router=createRoleRouter({env,allowPaid:true,fetchImpl:async()=>{called=true;return openaiReply()}})
  await assert.rejects(router.run({...request,schema:{type:'object',properties:{x:{$ref:'#/$defs/x'}},required:['x'],additionalProperties:false}}),code('invalid_schema'))
  await assert.rejects(router.run({...request,input:[{type:'image',mediaType:'image/png',data:'https://other.example/private'}]}),code('invalid_input'))
  await assert.rejects(router.run({...request,schema:{type:'object',properties:{x:{type:'string'}},required:[],additionalProperties:false}}),code('invalid_schema'))
  assert.equal(called,false)
})

test('reserva concorrente não excede orçamento e libera apenas saída conhecida',async()=>{
  let release
  let entered=0
  const barrier=new Promise(resolve=>{release=resolve})
  const router=createRoleRouter({env,allowPaid:true,maxCalls:3,maxTotalOutputTokens:100,fetchImpl:async()=>{entered++;await barrier;return openaiReply()}})
  const first=router.run(request)
  await assert.rejects(router.run(request),code('budget_exceeded'))
  assert.equal(entered,1)
  release()
  await first
  await router.run(request)
  await router.run(request)
  await assert.rejects(router.run(request),code('budget_exceeded'))
  assert.equal(router.snapshot().calls,3)
  assert.equal(router.snapshot().reservedOutputTokens,48)
})

test('orçamento do corpo limita custo de entrada aproximado sem chamar API',async()=>{
  const router=createRoleRouter({env,allowPaid:true,maxTotalInputBytes:1024,fetchImpl:async()=>assert.fail('não deve chamar')})
  await assert.rejects(router.run({...request,input:'x'.repeat(1024)}),code('budget_exceeded'))
  assert.equal(router.snapshot().calls,0)
})

test('rate limit sem retry ou fallback, sem ecoar corpo de erro e conservando reserva',async()=>{
  let calls=0
  const router=createRoleRouter({env,allowPaid:true,maxTotalOutputTokens:100,fetchImpl:async()=>{
    calls++
    return Response.json({error:{message:env.OPENAI_API_KEY}},{status:429,headers:{'x-request-id':'req-rate'}})
  }})
  await assert.rejects(router.run(request),error=>code('rate_limit')(error)&&!error.message.includes(env.OPENAI_API_KEY)&&error.requestId==='req-rate')
  assert.equal(calls,1)
  assert.equal(router.snapshot().reservedOutputTokens,64)
  await assert.rejects(router.run(request),code('budget_exceeded'))
  assert.equal(calls,1)
})

test('respostas recusadas ou incompletas não contam como resultado válido',async()=>{
  for (const [response,expected] of [
    [Response.json({...openaiBody(),status:'incomplete'}),'incomplete'],
    [Response.json({...openaiBody(),output:[{type:'message',content:[{type:'refusal',refusal:'reason'}]}]}),'refusal'],
    [Response.json({...openaiBody(),usage:undefined}),'bad_usage'],
  ]) {
    const router=createRoleRouter({env,allowPaid:true,fetchImpl:async()=>response})
    await assert.rejects(router.run(request),code(expected))
  }
})

test('timeout e cancelamento com AbortSignal, sem exposição de exceção de rede',async()=>{
  const aborted=new AbortController()
  aborted.abort()
  const router=createRoleRouter({env,allowPaid:true,timeoutMs:50,fetchImpl:async(_,options)=>{
    // A referenced timer allows the native AbortSignal.timeout timer to fire in node --test.
    return new Promise((resolve,reject)=>{
      const guard=setTimeout(()=>resolve(openaiReply()),500)
      options.signal.addEventListener('abort',()=>{clearTimeout(guard);reject(new Error(env.OPENAI_API_KEY))},{once:true})
    })
  }})
  await assert.rejects(router.run({...request,signal:aborted.signal}),code('cancelled'))
  assert.equal(router.snapshot().calls,0)
  await assert.rejects(router.run(request),error=>code('timeout')(error)&&!error.message.includes(env.OPENAI_API_KEY))
  assert.equal(router.snapshot().calls,1)
  const running=new AbortController()
  const job=router.run({...request,signal:running.signal})
  running.abort()
  await assert.rejects(job,code('cancelled'))
})

test('limite de resposta impede saída HTTP arbitrariamente grande',async()=>{
  const router=createRoleRouter({env,allowPaid:true,maxResponseBytes:1024,fetchImpl:async()=>new Response('x'.repeat(2048))})
  await assert.rejects(router.run(request),code('bad_response'))
  assert.equal(router.snapshot().reservedOutputTokens,64)
})
