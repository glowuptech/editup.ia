import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCutExport,renderCuts} from '../lib/export.mjs';
import {createProject,applyOperation} from '../lib/timeline.mjs';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
test('rejects non-renderable demo or gaps',()=>{assert.throws(()=>validateCutExport(createProject(true)));const p=createProject(false);p.clips=[{id:'x',track:'video',assetId:'src',start:10,length:30,sourceIn:0}];assert.throws(()=>validateCutExport(p));});
let hasFfmpeg=true;try{execFileSync('ffmpeg',['-version'],{stdio:'ignore'});execFileSync('ffprobe',['-version'],{stdio:'ignore'})}catch{hasFfmpeg=false}
test('real FFmpeg render of two source intervals',{skip:!hasFfmpeg,timeout:120000},async()=>{const dir=await mkdtemp(path.join(tmpdir(),'ff-test-'));try{const src=path.join(dir,'test.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=green:s=96x64:r=30','-t','2','-c:v','libx264','-pix_fmt','yuv420p',src]);let p=createProject(false);p.aspect='16:9';for(let i=0;i<2;i++)p=applyOperation(p,{type:'add',clip:{id:'c'+i,track:'video',assetId:'src',start:i*30,sourceIn:i*15,length:30,name:'take'}});const blob=new Blob([await readFile(src)]);const out=await renderCuts(p,new Map([['src',blob]]));assert.equal(out.subarray(4,8).toString(),'ftyp');assert.ok(out.length>1000)}finally{await rm(dir,{recursive:true,force:true})}});
