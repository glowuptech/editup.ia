import {cloudClient} from './cloud.mjs'
import {frames,end} from './timeline.mjs'
import {MIN_TRANSCRIPTION_AUDIO_BYTES,speechAudio} from './speech-audio.mjs'
import {speechClips} from './speech-edit.mjs'
import {contextualPhraseBatches,phrasesFromWords,plannedPhraseCuts,protectedPauses} from './montage-analysis.mjs'

async function requestHeaders() {
  try {
    const {data}=await cloudClient()?.auth.getSession() || {}
    return data?.session?{Authorization:'Bearer '+data.session.access_token}:{}
  } catch {return {}}
}

export async function runEditingSkill({project,assets,track,range,skill,language,signal,progress,report=()=>{}}) {
  const sources=speechClips(project,assets,track,range)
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
  const words=[]
  const silence=[]
  const coverage=[]
  let skippedShortAudio=false
  const total=sources.reduce((sum,{clip})=>sum+clip.length,0)
  let scanned=0
  const reportPhase=(phase,label)=>{progress(label);report({phase,label,scanned,total})}
  reportPhase('prepare','Preparando o áudio…')
  for(const [index,source] of sources.entries()){
    reportPhase('transcribe','Transcrevendo clipe '+(index+1)+' de '+sources.length+'…')
    for await(const chunk of speechAudio(source,signal)){
      if(chunk.audio.size<MIN_TRANSCRIPTION_AUDIO_BYTES){
        skippedShortAudio=true
        continue
      }
      const form=new FormData()
      form.set('audio',chunk.audio,'fala.wav')
      if(skill.cleanup||skill.motionAnalysis)form.set('precision','word')
      const transcript=await request(form)
      const frame=time=>chunk.start+frames(Math.max(0,Math.min(chunk.duration,time)))
      for(const item of transcript.segments){
        const start=frame(item.start),finish=frame(item.end)
        if(finish>start)segments.push({id:segments.length,start,end:finish,text:item.text})
      }
      const precise=[]
      for(const item of transcript.words ?? []){
        const start=frame(item.start),finish=frame(item.end)
        if(finish>start)precise.push({start,end:finish,text:item.word})
      }
      words.push(...precise)
      // When word timings are missing, the larger speech segments still guard the audio.
      const guards=[...precise,...segments.filter(item=>item.start>=chunk.start && item.start<frame(chunk.duration)
        && !precise.some(word=>word.start<item.end&&item.start<word.end))]
        .sort((a,b)=>a.start-b.start)
      const quiet=[...chunk.silence,...(transcript.silence||[])]
        .filter(item=>Number.isFinite(item.start)&&Number.isFinite(item.end)&&item.end>item.start)
        .sort((a,b)=>a.start-b.start)
      const merged=[]
      for(const item of quiet){
        const previous=merged.at(-1)
        if(previous&&item.start<=previous.end+.04)previous.end=Math.max(previous.end,item.end)
        else merged.push({...item})
      }
      silence.push(...protectedPauses(merged.map(item=>({start:frame(item.start),end:frame(item.end)})),guards))
      scanned+=frames(chunk.duration)
      coverage.push({start:chunk.start,end:frame(chunk.duration)})
      reportPhase('transcribe','Trecho transcrito. Conferindo a sequência…')
    }
  }
  if (!segments.length) throw Error(skippedShortAudio
    ?'Os trechos de áudio têm menos de 0,1 segundo. Selecione um clipe maior ou amplie o trecho na timeline e tente novamente.'
    :'Nenhuma fala foi identificada no áudio escolhido.')
  segments.sort((a,b)=>a.start-b.start)
  const cuts=[]
  let phrases=[]
  let decisions=[]
  if(skill.cleanup){
    reportPhase('compare','Montando um plano para todas as falas…')
    phrases=words.length?phrasesFromWords(words.sort((a,b)=>a.start-b.start),coverage.slice(0,-1).map(item=>item.end)):
      segments.map(item=>({id:item.id,start:item.start,end:item.end,text:item.text}))
    for(const {target,context} of contextualPhraseBatches(phrases)){
      const targetIds=new Set(target.map(item=>item.id))
      reportPhase('compare','Revisando frases '+(target[0].id+1)+' a '+(target.at(-1).id+1)+' com contexto adjacente…')
      const answer=await request({action:'planMontage',phrases:context.map(item=>({...item,text:item.text.slice(0,350)}))})
      decisions.push(...answer.decisions.filter(item=>targetIds.has(item.id)))
    }
    cuts.push(...silence,...plannedPhraseCuts(decisions,phrases))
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
  reportPhase('review','Proposta pronta para revisão.')
  return {cuts:cuts.sort((a,b)=>a.start-b.start),segments:skill.captions||skill.motionAnalysis?segments:[],
    words:skill.motionAnalysis?words:[],aspect:skill.aspect,
    phrases,decisions,coverage,scanned,total,start:range?.start??sources[0].clip.start,end:range?.end??end(sources.at(-1).clip)}
}
