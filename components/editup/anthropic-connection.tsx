'use client'
import {useEffect,useState} from 'react'
import {browserIntegration,saveBrowserIntegration} from '@/lib/browser-integrations-client.mjs'

type Status={configured:boolean;browserSaved:boolean;checked:boolean;ready:boolean;message:string}
export function AnthropicConnection(){
  const [status,setStatus]=useState<Status|null>(null)
  const [apiKey,setApiKey]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  async function check(probe=false){
    setBusy(true);setError('')
    try{
      const response=await fetch('/api/anthropic/status'+(probe?'?probe=1':''),{cache:'no-store'})
      const data=await response.json()
      if(!response.ok)throw new Error(data.error||'Não foi possível verificar a conexão.')
      setStatus(data)
      if(probe&&data.ready)setMessage(data.message)
      return data as Status
    }catch(cause){setError(cause instanceof Error?cause.message:'Falha ao verificar a conexão.')}
    finally{setBusy(false)}
  }
  useEffect(()=>{void check()},[])
  async function save(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();setBusy(true);setError('');setMessage('')
    try{
      const result=await saveBrowserIntegration({provider:'anthropic',token:apiKey.trim()})
      setApiKey('')
      const confirmed=await check(true)
      if(!confirmed?.ready)throw new Error('A chave foi salva, mas não passou no teste de conexão.')
      setMessage(result.result.message||'Chave Claude salva e conectada neste navegador.')
    }catch(cause){setError(cause instanceof Error?cause.message:'Não foi possível salvar a chave Claude.')}
    finally{setBusy(false)}
  }
  async function remove(){
    setBusy(true);setError('');setMessage('')
    try{
      const result=await browserIntegration('reset',{provider:'anthropic'})
      await check()
      setMessage(result.message||'Chave removida deste navegador.')
    }catch(cause){setError(cause instanceof Error?cause.message:'Não foi possível remover a chave.')}
    finally{setBusy(false)}
  }
  const ready=status?.ready===true
  const label=!status?'Verificando…':ready?'Conectada':status.configured?'Configurada, não testada':'Não configurada'
  return <section aria-labelledby="anthropic-heading" className="rounded-lg border border-border bg-raised/60">
    <div className="flex items-center gap-3 px-3 py-3"><div className="flex-1"><h3 id="anthropic-heading" className="text-sm font-medium">Claude · Anthropic</h3><p className="text-[11px] text-muted-foreground">{status?.browserSaved?'Chave protegida neste navegador':'Chave Anthropic'}</p></div><span role="status" className="text-[11px]">{label}</span></div>
    <div className="space-y-3 border-t border-border px-3 py-3 text-xs">
      <p>{error||message||status?.message||'Verificando configuração…'}</p>
      <form onSubmit={save} className="space-y-2">
        <label htmlFor="anthropic-api-key" className="block">Chave API da Anthropic</label>
        <input id="anthropic-api-key" name="token" type="password" value={apiKey} onChange={event=>{setApiKey(event.target.value);setError('');setMessage('')}} autoComplete="new-password" spellCheck={false} required maxLength={1800} disabled={busy} placeholder="sk-ant-…" className="w-full rounded-md border border-border bg-background px-2.5 py-2 text-xs" />
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy||!apiKey.trim()} className="rounded-md border border-border px-2.5 py-1.5 disabled:opacity-50">{busy?'Salvando…':status?.browserSaved?'Verificar e substituir':'Verificar e salvar'}</button>
          <button type="button" disabled={busy||!status?.configured} onClick={()=>void check(true)} className="rounded-md border border-border px-2.5 py-1.5 disabled:opacity-50">Testar conexão</button>
          {status?.browserSaved&&<button type="button" disabled={busy} onClick={()=>void remove()} className="rounded-md border border-border px-2.5 py-1.5 disabled:opacity-50">Remover deste navegador</button>}
        </div>
      </form>
      <p className="text-muted-foreground">A chave é enviada apenas ao servidor para validação e, depois de salva, fica cifrada em um cookie HttpOnly vinculado a este navegador e a esta origem; o JavaScript não pode reler a credencial salva. Para usar em outro ambiente ou navegador, salve a chave novamente lá.</p>
      <p className="text-muted-foreground">Quando há uma chave salva aqui, o AutoEdit usa Claude como planejador editorial, a menos que o servidor esteja configurado explicitamente para OpenAI.</p>
    </div>
  </section>
}
