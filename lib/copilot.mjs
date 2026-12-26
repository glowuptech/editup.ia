export const actions = ['vertical','horizontal','square','split','remove','montage','captions','unsupported']

const formats = {
  vertical:'9:16',
  horizontal:'16:9',
  square:'1:1'
}

export function proposalFor(action,clip,at) {
  if (Object.hasOwn(formats,action)) {
    const value=formats[action]
    return {op:{type:'aspect',value},label:'Alterar formato para '+value+' e preencher o quadro com a mídia'}
  }
  if (action==='unsupported') return null
  if (action!=='split' && action!=='remove') throw Error('Ação desconhecida.')
  if (!clip) throw Error('Selecione um clipe e solicite a edição novamente.')
  if (action==='remove') return {
    op:{type:'delete',id:clip.id},
    label:'Remover “'+clip.name+'” da sequência'
  }
  if (at<=clip.start || at>=clip.start+clip.length) {
    throw Error('Posicione o cursor dentro do clipe e solicite a divisão novamente.')
  }
  return {op:{type:'split',id:clip.id,at},label:'Dividir “'+clip.name+'” no frame '+at}
}
