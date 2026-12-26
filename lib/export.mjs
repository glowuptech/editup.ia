import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {BASE_PROPS,FPS} from './timeline.mjs';
const run=promisify(execFile);
const dimensions={'9:16':[1080,1920],'16:9':[1920,1080],'1:1':[1080,1080]};
const framingProps = new Set(['fit','cropX','cropY']);
export function framingFilter(project,clip,w,h) {
 const {fit='auto',cropX=50,cropY=50}=clip.props || {};
 const cover=(fit==='auto'?project.mediaFit:fit)==='cover';
 const scale=`scale=${w}:${h}:force_original_aspect_ratio=${cover?'increase':'decrease'}:force_divisible_by=2`;
 const frame=cover
  ? `crop=${w}:${h}:(iw-ow)*${cropX/100}:(ih-oh)*${cropY/100}`
  : `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`;
 return `${scale},${frame},setsar=1,fps=${FPS}`;
}
const maxSeconds=()=>Number(process.env.EDITUP_MAX_RENDER_SECONDS||process.env.FRAMEFLOW_MAX_RENDER_SECONDS||600);
const maxBytes=()=>Number(process.env.EDITUP_MAX_UPLOAD_BYTES||process.env.FRAMEFLOW_MAX_UPLOAD_BYTES||150*1024*1024);
export function validateCutExport(project){
 if(!project||!Object.hasOwn(dimensions,project.aspect)||project.fps!==FPS||!Array.isArray(project.clips)||!Array.isArray(project.tracks))throw Error('Projeto inválido.');
 if(project.mediaFit!==undefined&&!['contain','cover'].includes(project.mediaFit))throw Error('Enquadramento inválido.');
 const tracks=new Map(project.tracks.map(t=>[t.id,t]));
 const clips=project.clips.filter(c=>tracks.get(c.track)?.mute!==true).sort((a,b)=>a.start-b.start);
 if(!clips.length||clips.length>100)throw Error('A sequência deve conter de 1 a 100 clipes.');
 let cursor=0;
 for(const c of clips){
  if(tracks.get(c.track)?.type!=='video'||!c.assetId||c.assetId==='demo'||!/^[a-zA-Z0-9_-]{1,80}$/.test(c.assetId))throw Error('O exportador inicial aceita apenas clipes de vídeos reais. Remova ou oculte motion, legendas e faixas de áudio separadas.');
  if(!Number.isSafeInteger(c.start)||!Number.isSafeInteger(c.length)||!Number.isSafeInteger(c.sourceIn)||c.start!==cursor||c.length<1||c.sourceIn<0)throw Error('A sequência deve ser contínua, sem gaps ou sobreposições.');
  const {fit='auto',cropX=50,cropY=50}=c.props || {};
  if(!['auto','cover','contain'].includes(fit)||![cropX,cropY].every(n=>Number.isFinite(n)&&n>=0&&n<=100))throw Error('Enquadramento inválido.');
  if(c.props&&Object.entries(c.props).some(([k,v])=>!framingProps.has(k)&&(!Object.hasOwn(BASE_PROPS,k)||BASE_PROPS[k]!==v)))throw Error('A exportação de efeitos ainda não está integrada. Restaure os parâmetros do clipe.');
  cursor+=c.length;
 }
 if(cursor/FPS>maxSeconds())throw Error('Duração acima do limite local configurado.');
 return clips;
}
// Local proof engine: no shell; no remote URL inputs, only request files, temporary directory cleanup.
export async function renderCuts(project,files){
 const clips=validateCutExport(project),dir=await mkdtemp(path.join(tmpdir(),'editup-'));
 try{
 const sources=new Map();let bytes=0;const [w,h]=dimensions[project.aspect];
 for(const id of new Set(clips.map(c=>c.assetId))){
  const file=files.get(id);if(!file||!Number.isSafeInteger(file.size)||file.size<1)throw Error('Mídia original ausente.');
  bytes+=file.size;if(bytes>maxBytes())throw Error('Mídias acima do limite local configurado.');
  const name=path.join(dir,'source-'+sources.size);await writeFile(name,Buffer.from(await file.arrayBuffer()));
  const {stdout}=await run('ffprobe',['-v','error','-show_streams','-show_format','-of','json',name],{timeout:30000,maxBuffer:2*1024*1024});const info=JSON.parse(stdout);const vs=info.streams.find(s=>s.codec_type==='video');if(!vs||vs.disposition?.attached_pic===1)throw Error('Arquivo não contém vídeo válido.');const dur=Number(vs.duration||info.format.duration);if(!Number.isFinite(dur)||dur<=0)throw Error('Duração de origem inválida.');
  sources.set(id,{name,dur,audio:info.streams.some(s=>s.codec_type==='audio')});
 }
 const parts=[];
 for(let i=0;i<clips.length;i++){
  const c=clips[i],s=sources.get(c.assetId),ss=c.sourceIn/FPS,len=c.length/FPS;
  if(ss+len>s.dur+1/FPS+.02)throw Error('Corte ultrapassa a duração da mídia original.');
  const part=path.join(dir,'part-'+i+'.mp4');parts.push(part);
  const args=['-hide_banner','-loglevel','error','-y','-ss',String(ss),'-i',s.name];
  if(!s.audio)args.push('-f','lavfi','-i','anullsrc=channel_layout=stereo:sample_rate=48000');
  args.push('-t',String(len),'-map','0:v:0','-map',s.audio?'0:a:0':'1:a:0','-vf',framingFilter(project,c,w,h),'-af','apad','-c:v','libx264','-preset','veryfast','-crf','22','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2','-threads','2','-movflags','+faststart',part);
  await run('ffmpeg',args,{timeout:Math.max(60000,len*12000),maxBuffer:2*1024*1024});
 }
 const list=path.join(dir,'concat.txt');await writeFile(list,parts.map((_,i)=>`file 'part-${i}.mp4'`).join('\n'));
 const result=path.join(dir,'output.mp4');await run('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','concat','-safe','1','-i',list,'-c','copy','-movflags','+faststart',result],{timeout:120000,maxBuffer:2*1024*1024});
 return await readFile(result);
 }finally{await rm(dir,{recursive:true,force:true})}
}
