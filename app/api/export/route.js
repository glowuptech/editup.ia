import {renderCuts} from '../../../lib/export.mjs';
export const runtime='nodejs';
export async function POST(request){
 try{
  // Development-only synchronous route. Deploy authenticated dedicated workers before public exposure.
  const max=Number(process.env.EDITUP_MAX_UPLOAD_BYTES||process.env.FRAMEFLOW_MAX_UPLOAD_BYTES||150*1024*1024);
  const n=Number(request.headers.get('content-length')||0);
  if(n>max+1024*1024)return Response.json({error:'Upload acima do limite local.'},{status:413});
  const data=await request.formData(),project=JSON.parse(String(data.get('project')||'null')),files=new Map();
  for(const [key,value] of data.entries())if(typeof value!=='string')files.set(key,value);
  const output=await renderCuts(project,files);
  return new Response(new Uint8Array(output),{headers:{'Content-Type':'video/mp4','Content-Disposition':'attachment; filename="editup-edicao.mp4"','Cache-Control':'no-store'}});
 }catch(e){console.error('Export failure:',e.message);return Response.json({error:e.code==='ENOENT'?'FFmpeg/FFprobe não encontrados. Instale e adicione ao PATH.':e.code?'Falha no processamento do arquivo. Confira o formato e os cortes.':e.message},{status:400})}
}
