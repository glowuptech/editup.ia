import {cloudClient} from './cloud.mjs'
import {frames} from './timeline.mjs'
import {speechAudio} from './speech-audio.mjs'
import {sanitizeTakes,speechClips} from './speech-edit.mjs'

async function requestHeaders() {
  try {
    const {data}=await cloudClient()?.auth.getSession() || {}
    return data?.session?{Authorization:'Bearer '+data.session.access_token}:{}
  } catch {return {}}
}

export async function runEditingSkill({project,assets,track,skill,language,signal,progress}) {
  const sources=speechClips(project,assets,track)
  const headers=await requestHeaders()
  async function request(body) {
    const form=body instanceof FormData
    const response=await fetch('/api/editing-skills',{
      method:'POST',signal,headers:form?headers:{...headers,'Content-Type':'application/json'},
      body:form?body:JSON.stringify(body)
    })
    const data=await response.json().catch(()=>null)
    if (!response.ok || !data) throw Error(data?.error || 'A análise não foi concluída.')
    return data
  }
  const segments=[]
  const silences=[]
  for(const [index,source] of sources.entries()){
    progress('Transcrevendo clipe '+(index+1)+' de '+sources.length+'…')
    for await(const chunk of speechAudio(source,signal)){
      const form=new FormData()
      form.set('audio',chunk.audio,'fala.wav')
      const transcript=await request(form)
      for(const item of transcript.segments){
        const start=chunk.start+frames(Math.min(chunk.duration,item.start))
        const end=chunk.start+frames(Math.min(chunk.duration,item.end))
        if (end>start) segments.push({id:segments.length,start,end,text:item.text})
      }
      for(const range of chunk.silence){
        const start=chunk.start+frames(range.start)
        const end=chunk.start+frames(range.end)
        if (end>start) silences.push({start,end,reason:'Pausa de baixo volume'})
      }
    }
  }
  if (!segments.length) throw Error('Nenhuma fala foi identificada no áudio escolhido.')
  segments.sort((a,b)=>a.start-b.start)
  const cuts=[]
  if(skill.cleanup){
    // A quiet window under a transcribed phrase may be soft speech. Preserve it.
    cuts.push(...silences.filter(range=>!segments.some(item=>item.start<range.end&&range.start<item.end)))
    if(segments.length>1){
      progress('Comparando frases e retomadas…')
      // Batches stay within the model output budget and preserve cross-clip context.
      for(let i=0;i<segments.length;i+=80){
        const batch=segments.slice(i,i+80)
        if(batch.length<2)continue
        const result=await request({action:'selectTakes',segments:batch})
        cuts.push(...sanitizeTakes(result.cuts,batch))
      }
    }
  }
  if(skill.captions && language!=='original'){
    progress('Traduzindo as legendas…')
    for(let i=0;i<segments.length;i+=24){
      const batch=segments.slice(i,i+24)
      const result=await request({action:'translate',language,segments:batch.map(({id,text})=>({id,text}))})
      const translated=new Map(result.segments.map(item=>[item.id,item.text]))
      if(translated.size!==batch.length || batch.some(item=>!translated.has(item.id))) {
        throw Error('A tradução não incluiu todas as legendas. Tente novamente.')
      }
      for(const item of batch)item.text=translated.get(item.id)
    }
  }
  return {cuts:cuts.sort((a,b)=>a.start-b.start),segments:skill.captions?segments:[],aspect:skill.aspect}
}
