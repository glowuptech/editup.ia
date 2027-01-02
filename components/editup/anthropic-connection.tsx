'use client'
import {useEffect,useState} from 'react'
type Status={configured:boolean;checked:boolean;ready:boolean;message:string}
export function AnthropicConnection(){
  const [status,setStatus]=useState<Status|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function check(probe=false){
    setBusy(true);setError('')
    try{
      const response=await fetch('/api/anthropic/status'+(probe?'?probe=1':''),{cache:'no-store'})
      const data=await response.json()
      if(!response.ok)throw new Error(data.error||'Não foi possível verificar a conexão.')
      setStatus(data)
    }catch(e){setError(e instanceof Error?e.message:'Falha ao verificar a conexão.')}
    finally{setBusy(false)}
  }
  useEffect(()=>{void check()},[])
  return <section aria-labelledby="anthropic-heading" className="rounded-lg border border-border bg-raised/60">
    <div className="flex items-center gap-3 px-3 py-3"><div className="flex-1"><h3 id="anthropic-heading" className="text-sm font-medium">Claude · Anthropic</h3><p className="text-[11px] text-muted-foreground">Chave ANTHROPIC_API_KEY do servidor</p></div><span role="status" className="text-[11px]">{status?.ready?'Conectada':status?.configured?'Configurada':'Não configurada'}</span></div>
    <div className="space-y-3 border-t border-border px-3 py-3 text-xs">
      <p>{error||status?.message||'Verificando configuração…'}</p>
      <p className="text-muted-foreground">Cadastre ANTHROPIC_API_KEY nas variáveis de ambiente do servidor. Na Vercel, habilite Preview e Production e faça novo deploy. O teste consulta os modelos disponíveis, sem gerar texto.</p>
      <p className="text-muted-foreground">O adaptador está disponível no motor AI-first; o chat e o AutoEdit atuais ainda não usam Claude.</p>
      <button type="button" disabled={busy||!status?.configured} onClick={()=>void check(true)} className="rounded-md border border-border px-2.5 py-1.5 disabled:opacity-50">{busy?'Verificando…':'Testar conexão'}</button>
    </div>
  </section>
}
