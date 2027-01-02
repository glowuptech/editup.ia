'use client'
import { useEffect, useState } from 'react'
import { BookOpen, Cloud, CreditCard, KeyRound, Loader2, Settings2, ShieldCheck, Sparkles, Trash2 } from 'lucide-react'
import { useEditor } from '@/lib/editup/store'
import { browserIntegration, saveBrowserIntegration } from '@/lib/browser-integrations-client.mjs'
import { Modal } from './ui-kit'
import { OpenAIConnection } from './openai-connection'
import { AnthropicConnection } from './anthropic-connection'

type Provider = 'dropbox'
type Status = {ready:boolean;dropbox:boolean;anthropic:boolean}
type Skill = {name:string;title:string;description:string;source:'bundled'|'installed';enabled:boolean;files:string[];scripts:string[]}
const labels = {dropbox:'Dropbox'}
export function SettingsDialog() {
  const ed=useEditor()
  const [section,setSection]=useState<'connections'|'skills'|'usage'>('connections')
  const [skills,setSkills]=useState<Skill[]>([])
  const [skillsLoading,setSkillsLoading]=useState(false)
  const [skillBusy,setSkillBusy]=useState<string|null>(null)
  const [status,setStatus]=useState<Status|null>(null)
  const [open,setOpen]=useState<Provider|null>(null)
  const [busy,setBusy]=useState<Provider|null>(null)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [statusError,setStatusError]=useState(false)
  const [statusAttempt,setStatusAttempt]=useState(0)
  async function loadSkills(){
    setSkillsLoading(true);setError('')
    try{
      const response=await fetch('/api/skills',{cache:'no-store'})
      const data=await response.json()
      if(!response.ok)throw new Error(data.error||'Não foi possível carregar as skills.')
      setSkills(data.skills as Skill[])
    }catch(cause){setError(cause instanceof Error?cause.message:'Não foi possível carregar as skills.')}
    finally{setSkillsLoading(false)}
  }
  async function updateSkill(name:string,action:'enable'|'remove',enabled?:boolean){
    if(action==='remove'&&!window.confirm(`Remover a skill “${name}” deste projeto?`))return
    setSkillBusy(name);setError('');setMessage('')
    try{
      const response=await fetch('/api/skills',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(action==='remove'?{action,name}:{action,name,enabled})})
      const data=await response.json()
      if(!response.ok)throw new Error(data.error||'Não foi possível atualizar a skill.')
      setSkills(data.skills as Skill[])
      setMessage(action==='remove'?'Skill removida.':enabled?'Skill ativada.':'Skill desativada.')
    }catch(cause){setError(cause instanceof Error?cause.message:'Não foi possível atualizar a skill.')}
    finally{setSkillBusy(null)}
  }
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
    <div className="flex min-h-[360px] flex-col sm:flex-row">
      <nav aria-label="Seções de configurações" className="sticky top-0 z-10 flex shrink-0 gap-1 overflow-x-auto border-b border-border bg-panel p-2 sm:w-44 sm:flex-col sm:border-r sm:border-b-0">
        <button type="button" onClick={()=>setSection('connections')} aria-current={section==='connections'?'page':undefined} className={`flex shrink-0 items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs ${section==='connections'?'bg-primary/15 text-primary':'hover:bg-accent'}`}><KeyRound className="size-4"/> Conexões</button>
        <button type="button" onClick={()=>{setSection('skills');void loadSkills()}} aria-current={section==='skills'?'page':undefined} className={`flex shrink-0 items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs ${section==='skills'?'bg-primary/15 text-primary':'hover:bg-accent'}`}><Sparkles className="size-4"/> Skills</button>
        <button type="button" onClick={()=>setSection('usage')} aria-current={section==='usage'?'page':undefined} className={`flex shrink-0 items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs ${section==='usage'?'bg-primary/15 text-primary':'hover:bg-accent'}`}><CreditCard className="size-4"/> Uso e cobrança</button>
      </nav>
      <div className="min-w-0 flex-1 space-y-3 overflow-auto p-4">
        {error&&<div role="alert" className="flex items-center justify-between gap-3 rounded-md bg-destructive/10 p-2 text-xs text-destructive"><span>{error}</span>{statusError&&<button type="button" onClick={()=>{setError('');setStatusError(false);setStatus(null);setStatusAttempt(attempt=>attempt+1)}} className="shrink-0 rounded border border-destructive/30 px-2 py-1">Tentar novamente</button>}</div>}
        {message&&<p role="status" className="rounded-md bg-ai/10 p-2 text-xs text-ai">{message}</p>}
        {section==='connections'?<>
          <p className="text-xs text-muted-foreground">A chave OpenAI continua configurada no servidor. Cadastre a chave Claude neste cartão; ela fica protegida neste navegador. O Dropbox também usa credenciais protegidas pelo servidor.</p>
          <OpenAIConnection/>
          <AnthropicConnection/>
          {status&&!status.ready&&<p className="rounded-md border border-warn/40 p-2 text-xs text-warn">Configure EDITUP_BROWSER_INTEGRATIONS_KEY na Vercel para habilitar o cadastro do Dropbox.</p>}
          {(['dropbox'] as const).map(id=><div key={id} className="rounded-lg border border-border bg-raised/60">
            <button type="button" onClick={()=>setOpen(open===id?null:id)} aria-expanded={open===id} className="flex w-full items-center gap-3 px-3 py-3 text-left">
              <Cloud className="size-4 text-primary"/>
              <span className="flex-1 text-sm font-medium">{labels[id]}</span>
              <span className={`text-[11px] ${status?.[id]?'text-ai':'text-muted-foreground'}`}>{status?.[id]?'Configurada':'Conectar'}</span>
            </button>
            {open===id&&<div className="space-y-3 border-t border-border px-3 py-3">
              <form onSubmit={event=>submit(event,id)} className="space-y-2">
                <label className="block text-xs">Token de acesso do Dropbox<input name="token" type="password" required maxLength={1800} autoComplete="new-password" disabled={!status?.ready||!!busy} className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5" /></label>
                {id==='dropbox'&&<label className="block text-xs">Pasta autorizada<input name="path" placeholder="/Clientes/Estúdio" required maxLength={500} disabled={!status?.ready||!!busy} className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5" /></label>}
                <button disabled={!status?.ready||!!busy} className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50">{busy===id?<Loader2 className="size-3 animate-spin"/>:'Verificar e salvar'}</button>
              </form>
              {status?.[id]&&<div className="flex gap-2"><button disabled={!!busy} onClick={()=>action(id,'check')} className="rounded-md border border-border px-2 py-1 text-xs">Testar conexão</button><button disabled={!!busy} onClick={()=>action(id,'reset')} className="rounded-md border border-border px-2 py-1 text-xs">Remover deste navegador</button></div>}
            </div>}
          </div>)}
          <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><ShieldCheck className="size-3"/> A OpenAI usa uma chave somente no servidor; após salvar, a chave Claude fica cifrada em cookie HttpOnly e vinculada a este navegador.</p>
        </>:section==='skills'?<section aria-label="Skills disponíveis" className="space-y-3">
          <div><h3 className="text-sm font-semibold text-foreground">Skills do copiloto</h3><p className="mt-1 text-xs leading-relaxed text-muted-foreground">Ative as instruções e ferramentas que o copiloto pode consultar durante a edição.</p></div>
          {skillsLoading?<p role="status" className="text-xs text-muted-foreground">Carregando skills…</p>:skills.length===0?<div className="rounded-lg border border-dashed border-border p-5 text-center"><BookOpen className="mx-auto size-5 text-muted-foreground"/><p className="mt-2 text-xs font-medium text-foreground">Nenhuma skill encontrada</p><p className="mt-1 text-xs text-muted-foreground">As skills disponíveis aparecerão aqui.</p></div>:<div className="flex flex-col gap-2">{skills.map(skill=><article key={skill.name} className="rounded-lg border border-border bg-raised/50 p-3">
            <div className="flex items-start gap-3">
              <BookOpen className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true"/>
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><h4 className="text-xs font-semibold text-foreground">{skill.title}</h4><span className="text-[10px] text-muted-foreground">{skill.source==='bundled'?'Incluída no projeto':'Instalada'}</span></div><p className="mt-1 text-xs leading-relaxed text-muted-foreground">{skill.description||'Sem descrição.'}</p><p className="mt-2 text-[10px] text-muted-foreground">{skill.files.length} arquivos · {skill.scripts.length} scripts</p></div>
              <button type="button" role="switch" aria-label={`${skill.enabled?'Desativar':'Ativar'} skill ${skill.title}`} aria-checked={skill.enabled} disabled={skillBusy===skill.name} onClick={()=>void updateSkill(skill.name,'enable',!skill.enabled)} className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${skill.enabled?'border-primary bg-primary':'border-border bg-background'}`}><span className={`size-3.5 rounded-full bg-primary-foreground transition-transform ${skill.enabled?'translate-x-4':'translate-x-0.5'}`}/></button>
            </div>
            {skill.source==='installed'&&<div className="mt-2 flex justify-end border-t border-border/70 pt-2"><button type="button" disabled={skillBusy===skill.name} onClick={()=>void updateSkill(skill.name,'remove')} className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"><Trash2 className="size-3" aria-hidden="true"/> Remover</button></div>}
          </article>)}</div>}
        </section>:<div className="space-y-3 text-xs text-muted-foreground"><p>Consulte o consumo de tokens e pagamentos diretamente no provedor.</p><a href="https://platform.openai.com/usage" target="_blank" rel="noopener noreferrer" className="block text-primary underline">Uso de tokens da OpenAI</a><a href="https://platform.openai.com/settings/organization/billing/overview" target="_blank" rel="noopener noreferrer" className="block text-primary underline">Pagamentos da OpenAI</a><a href="https://vercel.com/dashboard" target="_blank" rel="noopener noreferrer" className="block text-primary underline">Cobrança da Vercel</a></div>}
      </div>
    </div>
  </Modal>
}
