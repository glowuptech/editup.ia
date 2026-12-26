export async function browserIntegration(action,fields={},signal) {
  const response=await fetch('/api/browser-integrations',{
    method:'POST',signal,cache:'no-store',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action,...fields})
  })
  if (response.ok && action==='download') return response
  const result=await response.json().catch(()=>null)
  if (!response.ok || !result) throw Error(result?.error || 'Não foi possível acessar a integração.')
  return result
}
