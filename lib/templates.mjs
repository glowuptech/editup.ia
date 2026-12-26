export const templates=[
{id:'editorial',name:'Editorial',kind:'motion',text:'Ideias em movimento.',thumb:'Aa',style:'th4',seconds:5},
{id:'number',name:'Número em destaque',kind:'motion',text:'42%',thumb:'42%',style:'th2',seconds:3},
{id:'title',name:'Título cinético',kind:'motion',text:'O futuro da edição é seu.',thumb:'Aa',style:'th3',seconds:5},
{id:'lowerthird',name:'Lower third',kind:'motion',text:'Rafael Souza',thumb:'NOME',style:'th6',seconds:4}
];
export const captions=[{id:'clean',name:'Legenda simples',text:'Escreva sua legenda',style:'th5',thumb:'Aa',kind:'caption',seconds:4}];
// Declarative, data-only packs. Never evaluate user-provided code.
export function readTemplatePack(data){
 if(data?.schemaVersion!==1||!Array.isArray(data.templates)||data.templates.length<1||data.templates.length>100)throw Error('Pacote inválido. Use schemaVersion 1 e templates.');
 return data.templates.map(t=>{
  if(!t||!/^[-a-zA-Z0-9_]{1,60}$/.test(t.id)||typeof t.name!=='string'||!t.name.trim()||t.name.length>80||typeof t.text!=='string'||t.text.length>300||!Number.isFinite(t.seconds)||t.seconds<.2||t.seconds>60||!['motion','caption'].includes(t.kind))throw Error('Template inválido no pacote.');
  return {id:t.id,name:t.name,text:t.text,seconds:t.seconds,kind:t.kind,thumb:t.kind==='caption'?'Cc':'Aa',style:'th4'};
 });
}
