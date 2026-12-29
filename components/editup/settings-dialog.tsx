'use client'
import { useEffect, useState } from 'react'
import { BrainCircuit, Cloud, CreditCard, KeyRound, Loader2, Settings2, ShieldCheck } from 'lucide-react'
import { useEditor } from '@/lib/editup/store'
import { browserIntegration, saveBrowserIntegration } from '@/lib/browser-integrations-client.mjs'
import { Modal } from './ui-kit'
import { OpenAIDiagnostics } from './openai-diagnostics'

type Provider = 'openai' | 'dropbox'
type Status = {ready:boolean;openai:boolean;dropbox:boolean}
const labels = {openai:'OpenAI',dropbox:'Dropbox'}
export function SettingsDialog() {
  const ed=useEditor()
  const [section,setSection]=useState<'connections'|'usage'>('connections')
  const [status,setStatus]=useState<Status|null>(null)
  const [open,setOpen]=useState<Provider|null>(null)
  const [busy,setBusy]=useState<Provider|null>(null)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [statusError,setStatusError]=useState(false)
  const [statusAttempt,setStatusAttempt]=useState(0)
  useEffect(()=>{
    let active=true
    browserIntegration('status').then(data=>{
      if(active){setStatus(data);setStatusError(false);setError('')}
    }).catch(()=>{
      if(active){setStatusError(true);setError('Não foi possível consultar as integrações deste Preview.')}
    })
    return ()=>{active=false}
  },[statusAttempt])
  async function submit(event:React.FormEvent<HTMLFormElement>,id:Provider){
    event.preventDefault()
    const form=event.currentTarget
    const data=Object.fromEntries(new FormData(form))
    setBusy(id);setError('');setMessage('')
    try{
      const {result,status:confirmed}=await saveBrowserIntegration({provider:id,...data}) as {result:{message?:string};status:Status}
      setStatus(confirmed)
      setMessage(result.message||`${labels[id]} conectado.`)
      form.reset()
      if(id==='dropbox') window.dispatchEvent(new Event('editup-dropbox-credentials'))
    }catch(cause){setError(cause instanceof Error?cause.message:'Falha ao salvar credencial.')}
    finally{setBusy(null)}
  }
  async function action(id:Provider,kind:'check'|'reset'){
    setBusy(id);setError('');setMessage('')
    try{
      const result=await browserIntegration(kind,{provider:id})
      if(kind==='reset')setStatus(s=>s?{...s,[id]:false}:s)
      setMessage(result.message||`${labels[id]} ${kind==='reset'?'desconectado':'conectado'}.`)
      if(id==='dropbox')window.dispatchEvent(new Event('editup-dropbox-credentials'))
    }catch(cause){setError(cause instanceof Error?cause.message:'Falha na verificação.')}
    finally{setBusy(null)}
  }
  return <Modal title="Configurações" description="Conexões e uso do EditUp.IA" icon={Settings2} onClose={()=>ed.set({dialog:null})} className="max-w-2xl">
    <div className="flex min-h-[360px]">
      <nav aria-label="Seções de configurações" className="w-44 shrink-0 space-y-1 border-r border-border bg-background/30 p-2">
        <button onClick={()=>setSection('connections')} aria-current={section==='connections'} className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs ${section==='connections'?'bg-primary/15 text-primary':'hover:bg-accent'}`}><KeyRound className="size-4"/> Conexões</button>
        <button onClick={()=>setSection('usage')} aria-current={section==='usage'} className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs ${section==='usage'?'bg-primary/15 text-primary':'hover:bg-accent'}`}><CreditCard className="size-4"/> Uso e cobrança</button>
      </nav>
      <div className="min-w-0 flex-1 space-y-3 overflow-auto p-4">
        {error&&<div role="alert" className="flex items-center justify-between gap-3 rounded-md bg-destructive/10 p-2 text-xs text-destructive"><span>{error}</span>{statusError&&<button type="button" onClick={()=>{setError('');setStatusError(false);setStatus(null);setStatusAttempt(attempt=>attempt+1)}} className="shrink-0 rounded border border-destructive/30 px-2 py-1">Tentar novamente</button>}</div>}
        {message&&<p role="status" className="rounded-md bg-ai/10 p-2 text-xs text-ai">{message}</p>}
        {section==='connections'?<>
          <p className="text-xs text-muted-foreground">Cadastre suas próprias chaves neste navegador. A conexão não exige login no Supabase.</p>
          {status&&!status.ready&&<p className="rounded-md border border-warn/40 p-2 text-xs text-warn">Configure EDITUP_BROWSER_INTEGRATIONS_KEY na Vercel para habilitar o cadastro seguro.</p>}
          {(['openai','dropbox'] as const).map(id=><div key={id} className="rounded-lg border border-border bg-raised/60">
            <button type="button" onClick={()=>setOpen(open===id?null:id)} aria-expanded={open===id} className="flex w-full items-center gap-3 px-3 py-3 text-left">
              {id==='openai'?<BrainCircuit className="size-4 text-primary"/>:<Cloud className="size-4 text-primary"/>}
              <span className="flex-1 text-sm font-medium">{labels[id]}</span>
              <span className={`text-[11px] ${status?.[id]?'text-ai':'text-muted-foreground'}`}>{status?.[id]?'Configurada':'Conectar'}</span>
            </button>
            {open===id&&<div className="space-y-3 border-t border-border px-3 py-3">
              <form onSubmit={event=>submit(event,id)} className="space-y-2">
                <label className="block text-xs">{id==='openai'?'Chave de API do projeto OpenAI':'Token de acesso do Dropbox'}<input name="token" type="password" required maxLength={1800} autoComplete="new-password" disabled={!status?.ready||!!busy} className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5" /></label>
                {id==='dropbox'&&<label className="block text-xs">Pasta autorizada<input name="path" placeholder="/Clientes/Estúdio" required maxLength={500} disabled={!status?.ready||!!busy} className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5" /></label>}
                <button disabled={!status?.ready||!!busy} className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50">{busy===id?<Loader2 className="size-3 animate-spin"/>:'Verificar e salvar'}</button>
              </form>
              {status?.[id]&&<div className="flex gap-2"><button disabled={!!busy} onClick={()=>action(id,'check')} className="rounded-md border border-border px-2 py-1 text-xs">Testar conexão</button><button disabled={!!busy} onClick={()=>action(id,'reset')} className="rounded-md border border-border px-2 py-1 text-xs">Remover deste navegador</button></div>}
            </div>}
          </div>)}
          <OpenAIDiagnostics/>
          <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><ShieldCheck className="size-3"/> As credenciais são protegidas no servidor e vinculadas a este navegador.</p>
        </>:<div className="space-y-3 text-xs text-muted-foreground"><p>Consulte o consumo de tokens e pagamentos diretamente no provedor.</p><a href="https://platform.openai.com/usage" target="_blank" rel="noopener noreferrer" className="block text-primary underline">Uso de tokens da OpenAI</a><a href="https://platform.openai.com/settings/organization/billing/overview" target="_blank" rel="noopener noreferrer" className="block text-primary underline">Pagamentos da OpenAI</a><a href="https://vercel.com/dashboard" target="_blank" rel="noopener noreferrer" className="block text-primary underline">Cobrança da Vercel</a></div>}
      </div>
    </div>
  </Modal>
}
