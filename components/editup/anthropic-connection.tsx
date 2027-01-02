'use client'

import useSWR from 'swr'
import {useState} from 'react'

type Status={configured:boolean;checked:boolean;ready:boolean;message:string;source:'panel'|'server'|null;canConfigure:boolean}
type BusyAction='save'|'test'|'remove'|null
const STATUS_URL='/api/anthropic/status'

async function readStatus(url:string):Promise<Status>{
  const response=await fetch(url,{cache:'no-store'})
  const data=await response.json().catch(()=>({}))
  if(!response.ok)throw new Error(data.error||'Não foi possível verificar a conexão.')
  return data as Status
}

export function AnthropicConnection(){
  const {data:status,error:statusError,isLoading,mutate}=useSWR<Status>(STATUS_URL,readStatus,{revalidateOnFocus:false,revalidateOnReconnect:false,shouldRetryOnError:false})
  const [apiKey,setApiKey]=useState('')
  const [busy,setBusy]=useState<BusyAction>(null)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')

  async function check(){
    setBusy('test');setError('');setMessage('')
    try{
      const result=await readStatus(STATUS_URL+'?probe=1')
      await mutate(result,{revalidate:false})
      setMessage(result.message)
    }catch(cause){setError(cause instanceof Error?cause.message:'Falha ao verificar a conexão.')}
    finally{setBusy(null)}
  }

  async function save(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();setBusy('save');setError('');setMessage('')
    try{
      const response=await fetch(STATUS_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save',key:apiKey}),cache:'no-store'})
      const result=await response.json().catch(()=>({}))
      if(!response.ok)throw new Error(result.error||'Não foi possível salvar a chave.')
      setApiKey('')
      await mutate(result as Status,{revalidate:false})
      setMessage(result.message)
    }catch(cause){setError(cause instanceof Error?cause.message:'Falha ao salvar a chave.')}
    finally{setBusy(null)}
  }

  async function remove(){
    setBusy('remove');setError('');setMessage('')
    try{
      const response=await fetch(STATUS_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'reset'}),cache:'no-store'})
      const result=await response.json().catch(()=>({}))
      if(!response.ok)throw new Error(result.error||'Não foi possível remover a chave.')
      await mutate()
      setMessage(result.message)
    }catch(cause){setError(cause instanceof Error?cause.message:'Falha ao remover a chave.')}
    finally{setBusy(null)}
  }

  const label=isLoading&&!status?'Verificando…':status?.ready?'Conectada':status?.configured?'Configurada':'Não configurada'
  const providerError=error||(statusError instanceof Error?statusError.message:'')

  return <section aria-labelledby="anthropic-heading" className="rounded-lg border border-border bg-raised/60">
    <div className="flex items-center gap-3 px-3 py-3">
      <div className="min-w-0 flex-1"><h3 id="anthropic-heading" className="text-sm font-medium">Claude · Anthropic</h3><p className="text-[11px] text-muted-foreground">Chave pessoal ou chave do servidor</p></div>
      <span role="status" className={`text-[11px] ${status?.ready?'text-ai':'text-muted-foreground'}`}>{label}</span>
    </div>
    <div className="flex flex-col gap-3 border-t border-border px-3 py-3 text-xs">
      {providerError&&<p role="alert" className="text-destructive">{providerError}</p>}
      {message&&<p role="status" className="text-ai">{message}</p>}
      {!providerError&&!message&&<p>{status?.message||'Verificando configuração…'}</p>}
      {status?.source==='server'&&<p className="text-muted-foreground">A chave atual vem de ANTHROPIC_API_KEY nas variáveis de ambiente do servidor.</p>}
      <form onSubmit={save} className="flex flex-col gap-2">
        <label htmlFor="anthropic-api-key" className="text-xs">Chave da API Anthropic
          <input id="anthropic-api-key" name="key" type="password" value={apiKey} onChange={event=>setApiKey(event.target.value)} placeholder="sk-ant-…" autoComplete="new-password" spellCheck={false} maxLength={512} disabled={!status?.canConfigure||busy!==null} className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-2 text-xs disabled:opacity-50" />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={!status?.canConfigure||!apiKey.trim()||busy!==null} className="rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50">{busy==='save'?'Validando e salvando…':'Salvar e testar chave'}</button>
          <button type="button" disabled={!status?.configured||busy!==null} onClick={()=>void check()} className="rounded-md border border-border px-2.5 py-1.5 disabled:opacity-50">{busy==='test'?'Verificando…':'Testar conexão'}</button>
          {status?.source==='panel'&&<button type="button" disabled={busy!==null} onClick={()=>void remove()} className="rounded-md border border-border px-2.5 py-1.5 disabled:opacity-50">{busy==='remove'?'Removendo…':'Remover chave pessoal'}</button>}
        </div>
      </form>
      {!status?.canConfigure&&<p className="text-muted-foreground">O armazenamento seguro de chaves pessoais não está disponível neste ambiente.</p>}
      <p className="text-muted-foreground">A chave pessoal é validada no servidor e guardada cifrada em um cookie HttpOnly deste navegador; ela nunca é devolvida à página. O adaptador está disponível no motor AI-first; o chat e o AutoEdit atuais ainda usam OpenAI.</p>
    </div>
  </section>
}
