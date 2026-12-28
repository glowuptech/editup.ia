import {FPS} from './timeline.mjs'

const spokenWords=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .toLowerCase().match(/[a-z0-9]+/g) || []

export function contextualPhraseBatches(phrases,batchSize=50,contextSize=5) {
  if(!Number.isSafeInteger(batchSize)||batchSize<1||!Number.isSafeInteger(contextSize)||contextSize<0) {
    throw Error('Tamanho do bloco de frases inválido.')
  }
  const batches=[]
  for(let start=0;start<phrases.length;start+=batchSize) {
    const target=phrases.slice(start,start+batchSize)
    batches.push({target,context:phrases.slice(Math.max(0,start-contextSize),Math.min(phrases.length,start+batchSize+contextSize))})
  }
  return batches
}

export function phrasesFromWords(words,boundaries=[]) {
  const phrases=[]
  let phrase
  for(const word of words){
    if(!phrase || word.start-phrase.end>=Math.round(0.32*FPS) || /[.!?…]$/.test(phrase.text) ||
      boundaries.some(boundary=>boundary>phrase.start&&boundary<=word.start) ||
      phrase.wordCount>=18 || word.end-phrase.start>=7*FPS){
      phrase={id:phrases.length,start:word.start,end:word.end,text:word.text,wordCount:1}
      phrases.push(phrase)
    }else{
      phrase.end=Math.max(phrase.end,word.end)
      phrase.text+=' '+word.text
      phrase.wordCount++
    }
  }
  return phrases.map(({wordCount,...item})=>item)
}

// The model reviews every phrase. Only timestamped phrases present in the transcript can be removed.
export function plannedPhraseCuts(decisions,phrases){
  const byId=new Map(phrases.map(item=>[item.id,item]))
  if(new Set(decisions.map(item=>item.id)).size!==phrases.length ||
      decisions.some(item=>!byId.has(item.id)) ||
      decisions.every(item=>item.remove))throw Error('A IA não revisou todas as frases. Analise novamente.')
  const removed=new Set(decisions.filter(item=>item.remove).map(item=>item.id))
  const cuts=[]
  for(const decision of decisions){
    if(!decision.remove)continue
    if(decision.kind==='keep'||(decision.kind==='retake'&&decision.keepId===null))continue
    const phrase=byId.get(decision.id)
    const index=phrases.findIndex(item=>item.id===phrase.id)
    const previous=phrases[index-1],next=phrases[index+1]
    const start=Math.max(previous?previous.end+2:0,phrase.start-2)
    const end=Math.min(next?next.start-2:Number.MAX_SAFE_INTEGER,phrase.end+2)
    if(end-start<6)continue
    const keep=decision.keepId===null?null:byId.get(decision.keepId)
    if(decision.keepId!==null && (!keep || keep.id===phrase.id || removed.has(keep.id)))continue
    cuts.push({start,end,phraseId:phrase.id,reason:decision.kind==='retake'?'Tomada repetida':
      decision.kind==='error'?'Erro de gravação':'Trecho dispensável',text:phrase.text,
      keepText:keep?.text||'',detail:decision.reason})
  }
  return cuts
}

export function retakeCandidates(phrases) {
  const indexed=phrases.map(phrase=>({...phrase,tokens:spokenWords(phrase.text)}))
  const pairs=[]
  for(let i=0;i<indexed.length;i++){
    const first=indexed[i]
    if(first.tokens.length<4)continue
    for(let j=i+1;j<indexed.length;j++){
      const second=indexed[j]
      if(second.start-first.end>90*FPS)break
      if(second.tokens.length<4 || first.end>second.start)continue
      const shorter=Math.min(first.tokens.length,second.tokens.length)
      const longer=Math.max(first.tokens.length,second.tokens.length)
      let shared=0
      while(shared<shorter && first.tokens[shared]===second.tokens[shared])shared++
      // Allow an exact restart of a phrase. A continuation or a single repeated word is insufficient.
      if(shared<4 || shared<shorter || new Set(first.tokens.slice(0,shared)).size<3)continue
      const replaceable=first.tokens.length<=second.tokens.length?[first.id]:[second.id]
      if(shorter===longer)replaceable.push(second.id)
      const before=phrases[i-1]?.text.slice(-180)
      const between=phrases.slice(i+1,j).map(item=>item.text).join(' ').slice(0,250)
      const after=phrases[j+1]?.text.slice(0,180)
      pairs.push({id:pairs.length,first:first.id,second:second.id,replaceable,before,between,after})
    }
  }
  return pairs
}

export function approvedRetakes(decisions,pairs,phrases) {
  const byId=new Map(phrases.map(phrase=>[phrase.id,phrase]))
  const lookup=new Map(pairs.map(pair=>[pair.id,pair]))
  const accepted=new Map()
  const surviving=new Set()
  for(const decision of decisions){
    const pair=lookup.get(decision.pairId)
    if(!pair?.replaceable.includes(decision.removeId))continue
    const kept=pair.first===decision.removeId?pair.second:pair.first
    const remove=byId.get(decision.removeId)
    const keep=byId.get(kept)
    if(!remove||!keep||accepted.has(remove.id)||accepted.has(kept)||surviving.has(remove.id))continue
    if(phrases.some(item=>item.id!==remove.id&&item.start<remove.end&&remove.start<item.end))continue
    surviving.add(kept)
    accepted.set(remove.id,{start:remove.start,end:remove.end,reason:'Retomada ou repetição',
      text:remove.text,keepText:keep.text,detail:decision.reason})
  }
  return [...accepted.values()]
}

export function protectedPauses(quiet,words) {
  const protectedWords=words.map(word=>({start:Math.max(0,word.start-3),end:word.end+3}))
  return quiet.flatMap(range=>{
    const parts=[]
    let cursor=range.start
    for(const word of protectedWords){
      if(word.end<=cursor)continue
      if(word.start>=range.end)break
      if(word.start-cursor>=6)parts.push({start:cursor,end:word.start,reason:'Pausa entre falas'})
      cursor=Math.max(cursor,word.end)
    }
    if(range.end-cursor>=6)parts.push({start:cursor,end:range.end,reason:'Pausa entre falas'})
    return parts
  })
}

export function reviewPosition(frame,step,preview,total) {
  const limit=Math.min(total,preview?.end ?? total)
  let next=frame+step
  for(const cut of preview?.cuts || []){
    if(next>=cut.start&&next<cut.end)next=cut.end
  }
  return {frame:Math.min(next,Math.max(0,limit-1)),done:next>=limit}
}
