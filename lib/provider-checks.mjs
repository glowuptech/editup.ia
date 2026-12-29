import {list} from '@vercel/blob'

export class IntegrationError extends Error {}

// Somente relatórios administrativos de consumo. A geração de IA fica em lib/openai.
async function organizationReport(key,path) {
  const response=await fetch('https://api.openai.com/v1/'+path,{
    headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(12000),
    redirect:'error',cache:'no-store'
  })
  if (!response.ok) {
    const messages={
      401:'A chave de administração foi recusada.',
      403:'Chave sem permissão para relatórios de uso.',
      429:'Limite da API atingido. Tente novamente em instantes.'
    }
    throw new IntegrationError(messages[response.status] || 'O provedor não concluiu a consulta.')
  }
  return response.json()
}

export async function checkProvider(provider,value,owner) {
  if (provider==='blob') {
    const {blobs}=await list({token:value.token,prefix:'editup/'+owner+'/',limit:1,abortSignal:AbortSignal.timeout(12000)})
    if (blobs.length && !new URL(blobs[0].url).hostname.endsWith('.private.blob.vercel-storage.com')) {
      throw new IntegrationError('O armazenamento deve ser privado.')
    }
    return blobs.length ? 'Leitura do Blob privado confirmada.' : 'Leitura confirmada. Sem arquivos para confirmar a privacidade.'
  }
  throw new IntegrationError('Verificação indisponível.')
}

// Filter the project both in the request and in every returned bucket. Never
// attribute organization-wide totals to the editor if grouping isn't available.
async function aggregate({key,project},endpoint,start,end) {
  const query=new URLSearchParams({
    start_time:String(start),end_time:String(end),bucket_width:'1d',limit:'31',
    project_ids:project,group_by:'project_id'
  })
  const total={input:0,output:0,usd:0}
  for (let page=0;page<10;page++) {
    const result=await organizationReport(key,'organization/'+endpoint+'?'+query)
    if (!Array.isArray(result.data)) throw new IntegrationError('Relatório inválido.')
    for (const bucket of result.data) {
      for (const row of bucket.results) {
        if (row.project_id==null) throw new IntegrationError('O provedor não separou os dados por projeto.')
        if (row.project_id!==project) continue
        if (endpoint==='costs') {
          if (row.amount?.currency?.toLowerCase()!=='usd' || !Number.isFinite(row.amount.value)) {
            throw new IntegrationError('Valor em USD indisponível.')
          }
          total.usd+=row.amount.value
        } else {
          if (![row.input_tokens,row.output_tokens].every(Number.isSafeInteger)) throw new IntegrationError('Contagem inválida.')
          total.input+=row.input_tokens
          total.output+=row.output_tokens
        }
      }
    }
    if (!result.has_more) return total
    if (!result.next_page) break
    query.set('page',result.next_page)
  }
  throw new IntegrationError('Relatório incompleto. Tente novamente.')
}

export async function usageReport(value,now=new Date()) {
  const start=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1)/1000
  const end=Math.floor(now.getTime()/1000)
  if (end<=start) throw new IntegrationError('O primeiro período do mês ainda não foi consolidado.')
  const [tokens,cost]=await Promise.all([
    aggregate(value,'usage/completions',start,end),aggregate(value,'costs',start,end)
  ])
  return {start,end,input:tokens.input,output:tokens.output,usd:cost.usd,project:value.project}
}
