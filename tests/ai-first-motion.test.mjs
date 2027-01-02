import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile,writeFile,mkdtemp,mkdir,rm,cp} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {listApprovedMotions,compileMotionPlan,buildRemotionProject,buildApprovedMotionFormData,renderApprovedMotionProject} from '../lib/ai-first/motion/index.mjs'
import {TIMEBASE} from '../lib/ai-first/manifest.mjs'
import {orderVisualClips} from '../lib/editup/render-model.mjs'
import {compileForBrowser,drawComposition} from '../lib/composition/browser.mjs'
import {createCanvas} from '@napi-rs/canvas'

const run=promisify(execFile)
const root=fileURLToPath(new URL('../',import.meta.url))
const m={version:1,timebase:TIMEBASE,projectId:'approved-motion',revision:1,
  format:{fps:30,width:1080,height:1920,fit:'cover'},
  assets:[{id:'a',path:'media/a.mp4'}],
  cuts:[{id:'cut1',assetId:'a',inTick:TIMEBASE,outTick:5*TIMEBASE}]}
const motions=[{id:'one',templateId:'callout',startTick:0,endTick:2*TIMEBASE,params:{text:'Atenção'}},
  {id:'two',templateId:'progress-bar',startTick:2*TIMEBASE,endTick:4*TIMEBASE,params:{color:'#11ff33'}}]
const obs=[{id:'a',hasAudio:true,durationSeconds:8}]
const hash=buffer=>createHash('sha256').update(buffer).digest('hex')

test('catálogo explícito, escalar, não ativa templates ocultos indiscriminadamente',()=>{
  const catalogue=listApprovedMotions()
  assert.deepEqual(catalogue.map(c=>c.templateId),['callout','highlight-ring','comparison','progress-bar'])
  assert.ok(catalogue.every(c=>/^[0-9a-f]{64}$/.test(c.sha256)))
  catalogue[0].params.text.maxLength=100
  assert.equal(listApprovedMotions()[0].params.text.maxLength,24)
})

test('compila todos os templates aprovados e preserva igualdade exata com código do catálogo',async()=>{
  const cases=[
    ['callout',{text:'Atenção'}],
    ['highlight-ring',{label:'Alvo'}],
    ['comparison',{titleA:'Antes',valueA:'10',titleB:'Depois',valueB:'20'}],
    ['progress-bar',{}],
  ]
  for(const [templateId,params] of cases){
    const result=await compileMotionPlan({manifest:m,motions:[{id:'sample',templateId,startTick:0,endTick:2*TIMEBASE,params}]})
    const clip=result.clips[0],proof=result.evidence[0]
    assert.equal(clip.code,await readFile(path.join(root,'templates',templateId,'composition.js'),'utf8'))
    assert.equal(proof.sha256,hash(clip.code.replace(/\r\n/g,'\n')))
    assert.equal(proof.check,'canvas-command-probe')
    assert.equal(proof.samples.length,5)
    assert.ok(proof.samples.some(s=>s.draws>0))
    assert.deepEqual(JSON.parse(JSON.stringify(clip.params)),clip.params)
  }
})

test('rejeita código gerado, travessia, parâmetros complexos, tipos e geometria inválidos',async()=>{
  for(const patch of [
    {templateId:'../../evil'}, {templateId:'title-card'}, {templateId:'bar-chart'},
    {code:'function render(){while(true){}}'},
    {params:{text:'A',accent:'url(https://other.example)'}},
    {params:{text:['A']}},
    {params:{text:'A',unknown:1}},
    {params:{text:'A',x:Infinity}},
    {params:{text:'A',arrow:'true'}},
    {params:{text:'\u0000test'}},
    {params:{}},
    {templateId:'highlight-ring',params:{x:.1,radius:.25}},
  ]) await assert.rejects(compileMotionPlan({manifest:m,motions:[{...motions[0],...patch}]}))
})

test('limites do tempo, frame grid, duração por template, duplicação e simultaneidade',async()=>{
  for(const patch of [{startTick:1},{endTick:5*TIMEBASE},{endTick:TIMEBASE},{id:'a'.repeat(78)}]){
    await assert.rejects(compileMotionPlan({manifest:m,motions:[{...motions[0],...patch}]}))
  }
  await assert.rejects(compileMotionPlan({manifest:m,motions:[motions[0],{...motions[1],id:'one'}]}),/duplicado/)
  await assert.rejects(compileMotionPlan({manifest:m,motions:[motions[0],{...motions[1],startTick:TIMEBASE}]}),/simultâneos/)
  await assert.rejects(compileMotionPlan({manifest:{...m,format:{...m.format,width:120}},motions}),/240/)
})

test('verifica integridade do template antes de rodar qualquer composição',async()=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'editup-motion-pin-'))
  try{
    await mkdir(path.join(temp,'templates'),{recursive:true})
    await cp(path.join(root,'templates','callout'),path.join(temp,'templates','callout'),{recursive:true})
    await writeFile(path.join(temp,'templates','callout','composition.js'),'throw new Error("NÃO EXECUTAR")')
    const uri=new URL('../lib/ai-first/motion/index.mjs',import.meta.url).href
    const script='import {compileMotionPlan} from '+JSON.stringify(uri)+'; try { await compileMotionPlan('+JSON.stringify({manifest:m,motions:[motions[0]]})+'); process.exitCode=2; } catch(e) { console.log(e.message); }'
    const {stdout}=await run(process.execPath,['--input-type=module','-e',script],{cwd:temp})
    assert.match(stdout,/diverge da versão aprovada/)
    assert.doesNotMatch(stdout,/NÃO EXECUTAR/)
  }finally{await rm(temp,{recursive:true,force:true})}
})

test('DTO Remotion coloca motion por cima e mantém offset, duração e vínculo AV',async()=>{
  const {project,evidence}=await buildRemotionProject({manifest:m,motions,observations:obs})
  assert.equal(project.durationInFrames,120)
  const video=project.clips.find(c=>c.kind==='video'),audio=project.clips.find(c=>c.kind==='audio')
  assert.equal(video.offset,1)
  assert.equal(audio.offset,1)
  assert.equal(video.duration,4)
  assert.equal(video.linkId,audio.linkId)
  assert.equal(project.media[0].hasAudio,true)
  const ordered=orderVisualClips(project.clips,project.tracks)
  assert.equal(ordered[0].kind,'video')
  assert.equal(ordered.at(-1).kind,'motion')
  assert.equal(evidence.length,2)
  assert.equal(new Set(project.clips.map(c=>c.id)).size,project.clips.length)
  const reserved={...m,assets:[{id:'project',path:'a.mp4'}],cuts:m.cuts.map(c=>({...c,assetId:'project'}))}
  await assert.rejects(buildRemotionProject({manifest:reserved,motions,observations:[{...obs[0],id:'project'}]}),/reservado/)
  await assert.rejects(buildRemotionProject({manifest:m,motions,observations:[{...obs[0],durationSeconds:2}]}),/duração/)
})

test('FormData real de exportação vincula bytes observados e rejeita mídia trocada',async()=>{
  // Fixture de serialização, não um MP4 renderizável.
  const bytes=Buffer.from('fixture de contrato')
  const file=new File([bytes],'a.mp4',{type:'video/mp4'})
  const observations=[{...obs[0],sha256:hash(bytes)}]
  const {formData,project}=await buildApprovedMotionFormData({manifest:m,motions,observations,files:new Map([['a',file]])})
  assert.deepEqual(JSON.parse(formData.get('project')),project)
  assert.equal(await formData.get('a').text(),'fixture de contrato')
  await assert.rejects(buildApprovedMotionFormData({manifest:m,motions,observations,files:new Map([['a',new File(['other'],'a.mp4')]])}),/SHA-256/)
})

test('caminho Canvas usado no navegador realmente desenha pixels e só compila fontes pinadas',async()=>{
  const known=await readFile(path.join(root,'templates','progress-bar','composition.js'),'utf8')
  assert.equal(compileForBrowser(known).error,null)
  assert.equal(compileForBrowser(known.replace(/\n/g,'\r\n')).error,null)
  assert.match(compileForBrowser(known+'\n').error,/fora do catálogo/)
  assert.match(compileForBrowser('function render(){throw new Error("NAO EXECUTAR")}').error,/fora do catálogo/)
  const cases=[
    ['callout',{text:'Atenção'}],
    ['highlight-ring',{label:'Alvo'}],
    ['comparison',{titleA:'Antes',valueA:'10',titleB:'Depois',valueB:'20'}],
    ['progress-bar',{color:'#00ff00',thickness:.025}],
  ]
  for(const [templateId,params] of cases){
    const {clips:[clip]}=await compileMotionPlan({manifest:m,motions:[{id:'sample',templateId,startTick:0,endTick:2*TIMEBASE,params}]})
    const canvas=createCanvas(320,240),ctx=canvas.getContext('2d')
    const error=drawComposition(ctx,{code:clip.code,params:clip.params,t:1,duration:2,width:320,height:240,fps:24})
    assert.equal(error,null)
    assert.ok(ctx.getImageData(0,0,320,240).data.some((value,index)=>index%4===3&&value>0),'deve haver pixels visíveis: '+templateId)
    if(templateId==='progress-bar')assert.deepEqual([...ctx.getImageData(20,236,1,1).data],[0,255,0,255])
    const midDigest=hash(Buffer.from(ctx.getImageData(0,0,320,240).data))
    ctx.clearRect(0,0,320,240)
    assert.equal(drawComposition(ctx,{code:clip.code,params:clip.params,t:.2,duration:2,width:320,height:240,fps:24}),null)
    assert.notEqual(hash(Buffer.from(ctx.getImageData(0,0,320,240).data)),midDigest,'animação real: '+templateId)
  }
})

test('renderizador Remotion real: pixels de overlay, vídeo e áudio sintéticos',{skip:!process.env.EDITUP_CHROMIUM_PATH||!existsSync(process.env.EDITUP_CHROMIUM_PATH),timeout:180_000},async()=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'editup-motion-render-'))
  try{
    const input=path.join(temp,'source.mp4'),output=path.join(temp,'result.mp4')
    await run('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=320x240:r=24:d=2','-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=2',
      '-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-threads','1','-shortest',input])
    const buffer=await readFile(input)
    const manifest={...m,format:{fps:24,width:320,height:240,fit:'cover'},assets:[{id:'a',path:'source.mp4'}],
      cuts:[{id:'cut1',assetId:'a',inTick:0,outTick:2*TIMEBASE}]}
    const result=await renderApprovedMotionProject({manifest,motions:[{id:'bar',templateId:'progress-bar',startTick:0,endTick:2*TIMEBASE,
      params:{color:'#00ff00',thickness:.025,bottom:true}}],observations:[{id:'a',hasAudio:true,durationSeconds:2,sha256:hash(buffer)}],
      files:new Map([['a',new File([buffer],'source.mp4',{type:'video/mp4'})]])})
    await writeFile(output,result.video)
    const probe=JSON.parse((await run('ffprobe',['-v','error','-show_streams','-of','json',output])).stdout)
    assert.equal(Number(probe.streams.find(s=>s.codec_type==='video').nb_frames),48)
    assert.ok(probe.streams.some(s=>s.codec_type==='audio'))
    // Independently sample a real pixel region at 1 second: motion should draw
    // bright green at bottom-left, while the base remains blue above it.
    const pixel=async(x,y)=>{
      const {stdout}=await run('ffmpeg',['-v','error','-ss','1','-i',output,'-vf','crop=2:2:'+x+':'+y,'-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{encoding:'buffer'})
      return [...stdout.subarray(0,3)]
    }
    const bottom=await pixel(20,236),top=await pixel(20,20)
    assert.ok(bottom[1]>150&&bottom[1]>bottom[2]*2,'motion green at bottom '+bottom)
    assert.ok(top[2]>150&&top[2]>top[1]*2,'base blue above '+top)
  }finally{await rm(temp,{recursive:true,force:true})}
})
