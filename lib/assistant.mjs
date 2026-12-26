const speechAnalysisMessage='A detecção automática de erros, pausas e repetições ainda não está disponível. Selecione o clipe, posicione o cursor no começo e no fim do trecho, divida nos dois pontos e exclua a parte isolada.'

export function requiresSpeechAnalysis(text) {
 return /erros?\s+(?:de|na)\s+gravaç[aã]o|sil[eê]ncios?|pausas?|transcri|repetiç(?:ão|ões)|takes?\s+errad/i.test(text)
}
export {speechAnalysisMessage};
export function parseCommand(text,selected,at){const t=text.toLowerCase().trim();
if(requiresSpeechAnalysis(t))return {message:speechAnalysisMessage};
if(/vertical|9:16/.test(t))return {op:{type:'aspect',value:'9:16'},message:'Formato vertical selecionado. A mídia preenche o quadro.'};
if(/horizontal|16:9/.test(t))return {op:{type:'aspect',value:'16:9'},message:'Formato horizontal selecionado. A mídia preenche o quadro.'};
if(/quadrad|1:1/.test(t))return {op:{type:'aspect',value:'1:1'},message:'Formato quadrado selecionado. A mídia preenche o quadro.'};
if(/divid|cort(e|ar) aqui/.test(t))return {op:{type:'split',id:selected,at},message:'Clipe dividido no cursor.'};
if(/exclu|remov(er|a) (o )?clipe/.test(t))return {op:{type:'delete',id:selected},message:'Clipe excluído da sequência.'};
if(/motion|anima/.test(t))return {template:'editorial',message:'Template editorial inserido.'};
if(/legenda/.test(t))return {template:'clean',message:'Bloco de legenda manual inserido. Transcrição automática ainda não integrada.'};
return {message:'Você está no Chat local, que usa os comandos rápidos abaixo. Abra a aba GPT · OpenAI para pedir uma proposta por IA.'};
}
