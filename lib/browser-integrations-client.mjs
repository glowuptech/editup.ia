export async function browserIntegration(action,fields={},signal) {
  const response=await fetch('/api/browser-integrations',{
    method:'POST',signal,cache:'no-store',credentials:'include',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action,...fields})
  })
  if (response.ok && action==='download') return response
  const result=await response.json().catch(()=>null)
  if (!response.ok || !result) throw Error(result?.error || 'Não foi possível acessar a integração.')
  return result
}

export async function saveBrowserIntegration(fields) {
  const result=await browserIntegration('save',fields)
  const status=await browserIntegration('status')
  if (!status?.[fields.provider]) {
    throw Error('A chave foi validada, mas não ficou disponível neste Preview. Abra as configurações no mesmo Preview e tente salvar novamente.')
  }
  return {result,status}
}
