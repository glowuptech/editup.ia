import {FPS} from './timeline.mjs'

const spokenWords=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .toLowerCase().match(/[a-z0-9]+/g) || []

export function phrasesFromWords(words) {
  const phrases=[]
  let phrase
  for(const word of words){
    if(!phrase || word.start-phrase.end>=Math.round(0.36*FPS) || /[.!?…]$/.test(phrase.text)){
      phrase={id:phrases.length,start:word.start,end:word.end,text:word.text}
      phrases.push(phrase)
    }else{
      phrase.end=Math.max(phrase.end,word.end)
      phrase.text+=' '+word.text
    }
  }
  return phrases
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
