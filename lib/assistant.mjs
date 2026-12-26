// Intérprete local deliberadamente limitado; provider GPT futuro deverá produzir estas mesmas operações.
export function parseCommand(text,selected,at){let t=text.toLowerCase().trim();
if(/vertical|9:16/.test(t))return {op:{type:'aspect',value:'9:16'},message:'Formato vertical selecionado. A mídia preenche o quadro.'};
if(/horizontal|16:9/.test(t))return {op:{type:'aspect',value:'16:9'},message:'Formato horizontal selecionado. A mídia preenche o quadro.'};
if(/quadrad|1:1/.test(t))return {op:{type:'aspect',value:'1:1'},message:'Formato quadrado selecionado. A mídia preenche o quadro.'};
if(/divid|cort(e|ar) aqui/.test(t))return {op:{type:'split',id:selected,at},message:'Clipe dividido no cursor.'};
if(/exclu|remov(er|a) (o )?clipe/.test(t))return {op:{type:'delete',id:selected},message:'Clipe excluído da sequência.'};
if(/sil[eê]ncio|pausas|erro de gravação|transcri/.test(t))return {message:'A análise automática de fala ainda não está integrada. Você pode cortar os trechos manualmente na timeline.'};
if(/motion|anima/.test(t))return {template:'editorial',message:'Template editorial inserido.'};
if(/legenda/.test(t))return {template:'clean',message:'Bloco de legenda manual inserido. Transcrição automática ainda não integrada.'};
return {message:'O modo local aceita formato vertical/horizontal, dividir aqui, excluir clipe, adicionar motion e legenda. Para propostas por IA, abra a aba GPT.'};
}
