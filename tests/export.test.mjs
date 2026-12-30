import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCutExport,renderCuts} from '../lib/export.mjs';
import {checkMediaTools,ffmpegPath,ffprobePath} from '../lib/ffmpeg-tools.mjs';
import {createProject,applyOperation} from '../lib/timeline.mjs';
import {makeProps} from '../lib/engine/defaults.mjs';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {renderStudioWithRemotion} from '../lib/editup/remotion-export.mjs';
test('rejects non-renderable demo or gaps',()=>{assert.throws(()=>validateCutExport(createProject(true)));const p=createProject(false);p.clips=[{id:'x',track:'video',assetId:'src',start:10,length:30,sourceIn:0}];assert.throws(()=>validateCutExport(p));});
test('bundled FFmpeg and FFprobe support the required codecs',async()=>{
  const tools=await checkMediaTools()
  assert.equal(tools.ffmpegPath,ffmpegPath)
  assert.equal(tools.ffprobePath,ffprobePath)
  assert.match(tools.ffmpeg,/ffmpeg version/)
})
test('real FFmpeg render of two source intervals',{timeout:120000},async()=>{const dir=await mkdtemp(path.join(tmpdir(),'ff-test-'));try{const src=path.join(dir,'test.mp4');execFileSync(ffmpegPath,['-v','error','-f','lavfi','-i','color=c=green:s=96x64:r=30','-t','2','-c:v','libx264','-pix_fmt','yuv420p',src]);let p=createProject(false);p.aspect='16:9';for(let i=0;i<2;i++)p=applyOperation(p,{type:'add',clip:{id:'c'+i,track:'video',assetId:'src',start:i*30,sourceIn:i*15,length:30,name:'take'}});const blob=new Blob([await readFile(src)]);const out=await renderCuts(p,new Map([['src',blob]]));assert.equal(out.subarray(4,8).toString(),'ftyp');assert.ok(out.length>1000)}finally{await rm(dir,{recursive:true,force:true})}});

test('MP4 export keeps the first frame after a take splice and exact CFR duration',{timeout:120000},async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'splice-render-'))
  try{
    const red=path.join(dir,'red.mp4'),blue=path.join(dir,'blue.mp4')
    for(const [file,color] of [[red,'red'],[blue,'blue']]){
      execFileSync(ffmpegPath,['-v','error','-f','lavfi','-i',`color=c=${color}:s=96x64:r=30`,'-t','1','-c:v','libx264','-pix_fmt','yuv420p',file])
    }
    const project=createProject()
    project.clips=[
      {id:'red',track:'video',assetId:'red',start:0,sourceIn:0,length:30,name:'Take 1'},
      {id:'blue',track:'video',assetId:'blue',start:30,sourceIn:0,length:30,name:'Take 2'}
    ]
    const output=path.join(dir,'out.mp4')
    await (await import('node:fs/promises')).writeFile(output,await renderCuts(project,new Map([
      ['red',new Blob([await readFile(red)])],['blue',new Blob([await readFile(blue)])]
    ])))
    const frame=execFileSync(ffmpegPath,['-v','error','-ss','1','-i',output,'-frames:v','1','-vf','scale=1:1,format=gray','-f','rawvideo','-'],{maxBuffer:1024})
    assert.equal(frame.length,1)
    assert.ok(frame[0]>30,`expected a visible frame at splice, got grayscale=${frame[0]}`)
    const frames=execFileSync(ffprobePath,['-v','error','-count_frames','-select_streams','v:0','-show_entries','stream=nb_read_frames','-of','csv=p=0',output]).toString().trim()
    assert.equal(frames,'60')
  }finally{await rm(dir,{recursive:true,force:true})}
})

test('Remotion export applies timeline keyframes to the rendered video',{timeout:180000},async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'keyframe-render-'))
  try{
    const source=path.join(dir,'source.mp4')
    execFileSync(ffmpegPath,['-v','error','-f','lavfi','-i','color=c=gray:s=320x240:r=30','-t','1','-c:v','libx264','-pix_fmt','yuv420p',source])
    const project={
      name:'Teste de keyframes',width:320,height:240,fps:30,durationInFrames:30,
      clips:[{
        id:'video',trackId:'video-track',name:'Vídeo com exposição animada',kind:'video',start:0,duration:1,offset:0,mediaId:'source',
        props:makeProps(),keyframes:[
          {id:'kf-start',prop:'exposure',t:0,value:0},
          {id:'kf-end',prop:'exposure',t:0.5,value:100},
        ],
      }],
      tracks:[{id:'video-track',kind:'video',hidden:false,muted:false,solo:false}],
      media:[{id:'source',kind:'video',name:'source.mp4',hasAudio:false}],
    }
    const form=new FormData()
    form.set('project',JSON.stringify(project))
    form.set('source',new File([await readFile(source)],'source.mp4',{type:'video/mp4'}))
    const output=path.join(dir,'out.mp4')
    await (await import('node:fs/promises')).writeFile(output,await renderStudioWithRemotion(form))
    const sample=seconds=>execFileSync(ffmpegPath,['-v','error','-ss',String(seconds),'-i',output,'-frames:v','1','-vf','scale=1:1,format=gray','-f','rawvideo','-'],{maxBuffer:1024})[0]
    const before=sample(0.1)
    const after=sample(0.8)
    assert.ok(after>before+30,`expected the animated exposure to brighten the exported frame (before=${before}, after=${after})`)
  }finally{await rm(dir,{recursive:true,force:true})}
})

test('Remotion export includes an explicitly selected text animation in the MP4',{timeout:180000},async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'text-effect-render-'))
  try{
    const source=path.join(dir,'source.mp4')
    execFileSync(ffmpegPath,['-v','error','-f','lavfi','-i','color=c=black:s=320x180:r=30','-t','1','-c:v','libx264','-pix_fmt','yuv420p',source])
    const project={
      name:'Teste de efeito',width:320,height:240,fps:30,durationInFrames:30,
      clips:[
        {id:'video',trackId:'video-track',name:'Fundo',kind:'video',start:0,duration:1,offset:0,mediaId:'source',props:makeProps(),keyframes:[]},
        {id:'effect',trackId:'motion-track',name:'E002 · Texto',kind:'motion',start:0,duration:1,offset:0,templateId:'E002',params:{text:'Teste *real',wordIntervalFrames:2,wordRevealFrames:4,fontScale:0.2,colorMode:'solid',textColor:'#FFFFFF',highlightColor:'#FFFFFF'},props:makeProps(),keyframes:[]},
      ],
      tracks:[
        {id:'motion-track',kind:'motion',hidden:false,muted:false,solo:false},
        {id:'video-track',kind:'video',hidden:false,muted:false,solo:false},
      ],
      media:[{id:'source',kind:'video',name:'source.mp4',hasAudio:false}],
    }
    const form=new FormData()
    form.set('project',JSON.stringify(project))
    form.set('source',new File([await readFile(source)],'source.mp4',{type:'video/mp4'}))
    const output=path.join(dir,'out.mp4')
    const buffer=await renderStudioWithRemotion(form)
    await (await import('node:fs/promises')).writeFile(output,buffer)
    const frame=execFileSync(ffmpegPath,['-v','error','-ss','0.65','-i',output,'-frames:v','1','-vf','scale=320:240,format=gray','-f','rawvideo','-'],{maxBuffer:320*240})
    assert.equal(frame.length,320*240)
    assert.ok(frame.some(value=>value>180),'expected visible bright text on the black source frame')
  }finally{await rm(dir,{recursive:true,force:true})}
})

test('generated motion is composed into the MP4',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'motion-render-'))
  try{
    const source=path.join(dir,'source.mp4')
    execFileSync(ffmpegPath,['-v','error','-f','lavfi','-i','color=black:s=160x90:r=30','-t','1','-c:v','libx264',source])
    const project=createProject()
    project.clips=[
      {id:'v',track:'video',assetId:'src',start:0,sourceIn:0,length:30,name:'Vídeo'},
      {id:'m',track:'motion',assetId:null,start:0,sourceIn:0,length:30,name:'Motion',motion:{
        primary:'#ffffff',secondary:'#333333',scenes:[{start:0,length:30,title:'Edição real',subtitle:'',variant:'impact'}]
      }}
    ]
    const output=path.join(dir,'out.mp4')
    const {writeFile}=await import('node:fs/promises')
    await writeFile(output,await renderCuts(project,new Map([['src',new Blob([await readFile(source)])]])))
    const frame=execFileSync(ffmpegPath,['-v','error','-ss','0.5','-i',output,'-frames:v','1','-f','rawvideo','-pix_fmt','gray','-'],{maxBuffer:3000000})
    assert.ok(frame.some(value=>value>180))
  }finally{await rm(dir,{recursive:true,force:true})}
})
