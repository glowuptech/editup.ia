export const FPS=30;
export const BASE_PROPS={text:'',scale:100,opacity:100,blur:0,posX:0,cropX:50,cropY:50,fit:'auto',color:'#3d7d62',easing:'ease-in-out',volume:100};
export const TRACKS=[
  {id:'motion',name:'Motion',type:'motion',color:'#b6a0ed'},
  {id:'video',name:'Vídeo 1',type:'video',color:'#8d9df2'},
  {id:'caption',name:'Legendas',type:'caption',color:'#f1bf7f'},
  {id:'audio',name:'Áudio 1',type:'audio',color:'#84c7a9'}
];
export const uid=()=>globalThis.crypto?.randomUUID?.()??Math.random().toString(36).slice(2);
export const sec=f=>f/FPS;
export const frames=s=>Math.max(0,Math.round(s*FPS));
export const getProps=c=>({...BASE_PROPS,...c?.props});
export const end=c=>c.start+c.length;
export function duration(p){return Math.max(FPS,...p.clips.map(end));}
export function format(f){const s=Math.floor(sec(f));return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':')}
export function createProject(demo=false){return {id:uid(),name:demo?'Manifesto criativo':'Novo projeto',aspect:demo?'9:16':'16:9',fps:FPS,tracks:structuredClone(TRACKS),clips:demo?[
 {id:'opening',track:'motion',assetId:null,start:0,sourceIn:0,length:frames(5),name:'Abertura editorial',props:{text:'Ideias em movimento.'}},
 {id:'demo1',track:'video',assetId:'demo',start:0,sourceIn:0,length:frames(14),name:'Cena editorial'},
 {id:'demo2',track:'video',assetId:'demo',start:frames(14),sourceIn:0,length:frames(14),name:'Cena conceito'},
 {id:'demo3',track:'video',assetId:'demo',start:frames(28),sourceIn:0,length:frames(17),name:'Encerramento'},
 {id:'demo-caption',track:'caption',assetId:null,start:frames(3),sourceIn:0,length:frames(7),name:'Ideias em movimento',props:{text:'Ideias em movimento.'}}
]:[]}}
function assertClip(p,id){let c=p.clips.find(x=>x.id===id);if(!c)throw Error('Selecione um clipe.');if(p.tracks.find(t=>t.id===c.track)?.lock)throw Error('Faixa bloqueada.');return c}
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const change=(p,clips)=>({...p,clips});
export const MAX_TRACKS=24;
export const trackOf=(p,id)=>p.tracks.find(t=>t.id===id);
const overlaps=(a,b)=>a.track===b.track&&a.start<end(b)&&b.start<end(a);

export function addTrack(p,type) {
 const base=TRACKS.find(track=>track.type===type);
 if(!base||type==='caption'||p.tracks.length>=MAX_TRACKS)throw Error('Não é possível adicionar outra faixa.');
 const same=p.tracks.filter(track=>track.type===type);
 const label={video:'Vídeo',audio:'Áudio',motion:'Motion'}[type];
 const track={...base,id:type+'-'+uid(),name:label+' '+(same.length+1)};
 const tracks=[...p.tracks];
 const index=tracks.findIndex(item=>item.type===type);
 tracks.splice(type==='audio'?tracks.length:index,0,track);
 return {...p,tracks};
}

function insertMedia(p,{asset,track}) {
 const kind=asset.kind==='audio'?'audio':'video';
 const target=trackOf(p,track);
 if(target?.type!==kind)throw Error('Selecione uma faixa compatível.');
 const clip={id:uid(),track,assetId:asset.id,start:nextPosition(p,track),
   sourceIn:0,length:Math.max(1,frames(asset.duration)),name:asset.name};
 if(asset.kind!=='video'||!asset.hasAudio)return applyOperation(p,{type:'add',clip});
 const linkId=uid();
 const sound={...clip,id:uid(),name:asset.name+' · áudio',linkId};
 let audioTrack=p.tracks.find(t=>t.type==='audio'&&!t.lock&&!p.clips.some(c=>overlaps(c,{...sound,track:t.id})));
 if(!audioTrack){
  p=addTrack(p,'audio');
  audioTrack=p.tracks.at(-1);
 }
 const picture=applyOperation(p,{type:'add',clip:{...clip,linkId,audioSeparated:true}});
 return applyOperation(picture,{type:'add',clip:{...sound,track:audioTrack.id}});
}

function editTiming(p,op) {
 const clip=assertClip(p,op.id);
 const group=clip.linkId?p.clips.filter(item=>item.linkId===clip.linkId):[clip];
 for(const item of group)assertClip(p,item.id);
 const ids=new Set(group.map(item=>item.id));
 if(op.type==='unlink'){
  return change(p,p.clips.map(item=>{
   if(!ids.has(item.id))return item;
   const {linkId,...unlinked}=item;
   return unlinked;
  }));
 }
 if(op.type==='delete')return change(p,p.clips.filter(item=>!ids.has(item.id)));
 if(op.type==='split'){
  if(!integer(op.at)||op.at<=clip.start||op.at>=end(clip))throw Error('Posicione o cursor dentro do clipe.');
  const n=op.at-clip.start;
  const linkId=clip.linkId?uid():undefined;
  return change(p,p.clips.flatMap(item=>ids.has(item.id)?[
   {...item,length:n},{...item,id:uid(),start:op.at,sourceIn:item.sourceIn+n,length:item.length-n,linkId}
  ]:[item]));
 }
 if(op.type==='move'&&!integer(op.start))throw Error('Posição inválida.');
 if(op.type==='trim'&&(!integer(op.sourceIn)||!integer(op.length)||op.length<1||
   op.sourceIn+op.length>op.maxSource))throw Error('Corte fora da mídia original.');
 const changes=new Map(group.map(item=>[item.id,op.type==='move'?{...item,start:op.start}:
   {...item,sourceIn:op.sourceIn,length:op.length}]));
 for(const next of changes.values()){
  if(p.clips.some(item=>!ids.has(item.id)&&overlaps(item,next)))throw Error('Há um clipe neste intervalo.');
 }
 return change(p,p.clips.map(item=>changes.get(item.id)||item));
}

export function applyOperation(p,op){
 switch(op.type){
 case 'aspect':if(!['16:9','9:16','1:1'].includes(op.value))throw Error('Proporção inválida.');return {...p,aspect:op.value,mediaFit:'cover'};
 case 'reframe':{
  const clip=assertClip(p,op.id);
  if(trackOf(p,clip.track)?.type!=='video')throw Error('Selecione um clipe visual.');
  const next=applyOperation(p,{type:'aspect',value:op.value});
  return applyOperation(next,{type:'props',id:op.id,props:{fit:'cover',scale:100,posX:0,cropX:op.cropX,cropY:op.cropY}});
 }
 case 'add':{const c=op.clip;const t=p.tracks.find(t=>t.id===c.track);if(!t||t.lock||!integer(c.start)||!integer(c.sourceIn)||!integer(c.length)||c.length<1||p.clips.some(x=>x.id===c.id))throw Error('Clipe inválido ou faixa bloqueada.');if(p.clips.some(x=>x.track===c.track&&x.start<end(c)&&end(x)>c.start))throw Error('Há um clipe neste intervalo.');return change(p,[...p.clips,c])}
 case 'moveTrack':{
  const clip=assertClip(p,op.id);
  const target=trackOf(p,op.track);
  if(!target||target.lock||target.type!==trackOf(p,clip.track)?.type)throw Error('Use uma faixa compatível e desbloqueada.');
  const next={...clip,track:target.id};
  if(p.clips.some(item=>item.id!==clip.id&&overlaps(item,next)))throw Error('Há um clipe neste intervalo.');
  return change(p,p.clips.map(item=>item.id===clip.id?next:item));
 }
 case 'insertMedia':return insertMedia(p,op);
 case 'addTrack':return addTrack(p,op.trackType);
 case 'split':
 case 'delete':
 case 'move':
 case 'trim':
 case 'unlink':return editTiming(p,op);
 case 'props':{const c=assertClip(p,op.id);let v={...getProps(c),...op.props};if(!Number.isFinite(v.scale)||v.scale<70||v.scale>140||!Number.isFinite(v.opacity)||v.opacity<20||v.opacity>100||!Number.isFinite(v.blur)||v.blur<0||v.blur>12||!Number.isFinite(v.posX)||Math.abs(v.posX)>25||!['auto','cover','contain'].includes(v.fit)||![v.cropX,v.cropY].every(n=>Number.isFinite(n)&&n>=0&&n<=100)||!Number.isFinite(v.volume)||v.volume<0||v.volume>100||!/^#[0-9a-f]{6}$/i.test(v.color)||typeof v.text!=='string'||v.text.length>1000||!['ease-in-out','linear','ease-in','ease-out'].includes(v.easing))throw Error('Parâmetros inválidos.');return change(p,p.clips.map(x=>x.id===c.id?{...c,props:v}:x))}
 case 'track':return {...p,tracks:p.tracks.map(t=>t.id===op.id?{...t,[op.key]:!t[op.key]}:t)};
 default:throw Error('Operação não reconhecida.');
 }
}
export function activeClips(p,type,at){
 const byTrack=new Map(p.clips.filter(c=>c.start<=at&&at<end(c)).map(c=>[c.track,c]));
 return p.tracks.filter(t=>t.type===type&&!t.mute).map(t=>byTrack.get(t.id)).filter(Boolean);
}
export function activeClip(p,type,at){return activeClips(p,type,at)[0]??null;}
export function nextPosition(p,track){return Math.max(0,...p.clips.filter(c=>c.track===track).map(end))}
export function getRenderCode(p,c){if(!c)return '// Selecione um clipe.';const v=getProps(c);return '// Representação da cena (adapter Remotion futuro)\n<Sequence from={'+c.start+'}\n  durationInFrames={'+c.length+'}>\n  <Scene\n'+Object.entries({aspect:p.aspect,...v}).map(([k,val])=>'    '+k+'={'+JSON.stringify(val)+'}').join('\n')+'\n  />\n</Sequence>'}
