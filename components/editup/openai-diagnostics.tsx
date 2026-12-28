'use client'
import { useState } from 'react'
import { CheckCircle2, Loader2, Stethoscope, XCircle } from 'lucide-react'

type Check = {id:string;label:string;ok:boolean;detail:string;ms?:number;requestId?:string|null;code?:string|null}
type Report = {ok:boolean;source:string|null;notes:string[];checks:Check[];config:{environment:string;serverKeyPresent:boolean;model:string}}
const sources:Record<string,string> = {browser:'chave deste navegador',server:'OPENAI_API_KEY do servidor',admin:'chave de administração'}

export function OpenAIDiagnostics() {
  const [busy,setBusy]=useState(false)
  const [report,setReport]=useState<Report|null>(null)
  const [failure,setFailure]=useState('')
  async function run(){
    setBusy(true);setFailure('');setReport(null)
    try{
      const response=await fetch('/api/diagnostics/openai',{method:'POST',cache:'no-store',credentials:'include'})
      const data=await response.json().catch(()=>null)
      if(!response.ok||!data) throw new Error(data?.error||'O diagnóstico não respondeu.')
      setReport(data)
    }catch(cause){setFailure(cause instanceof Error?cause.message:'Falha no diagnóstico.')}
    finally{setBusy(false)}
  }
  return <div className="space-y-2 rounded-lg border border-border bg-raised/60 p-3">
    <div className="flex items-center gap-2">
      <Stethoscope className="size-4 text-primary"/>
      <span className="flex-1 text-sm font-medium">Diagnóstico da OpenAI</span>
      <button type="button" onClick={run} disabled={busy} className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs disabled:opacity-50">
        {busy&&<Loader2 className="size-3 animate-spin"/>}{busy?'Testando':'Testar agora'}
      </button>
    </div>
    <p className="text-[11px] text-muted-foreground">Faz uma chamada mínima à OpenAI com a chave que o editor usaria e mostra onde falha.</p>
    {failure&&<p role="alert" className="text-xs text-destructive">{failure}</p>}
    {report&&<div className="space-y-2" aria-live="polite">
      <p className="text-[11px] text-muted-foreground">Ambiente: {report.config.environment} · Origem da chave: {report.source?sources[report.source]:'nenhuma'} · Modelo: {report.config.model}</p>
      <ul className="space-y-1.5">
        {report.checks.map(check=><li key={check.id} className="flex gap-2 text-xs">
          {check.ok?<CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-ai"/>:<XCircle className="mt-0.5 size-3.5 shrink-0 text-destructive"/>}
          <span><span className="font-medium">{check.label}</span>{check.ms!=null&&<span className="text-muted-foreground"> · {check.ms} ms</span>}<br/><span className={check.ok?'text-muted-foreground':'text-destructive'}>{check.detail}</span>{check.requestId&&<span className="block text-[10px] text-muted-foreground">request-id {check.requestId}</span>}</span>
        </li>)}
      </ul>
      {report.notes.map(note=><p key={note} className="rounded-md border border-warn/40 p-2 text-[11px] text-warn">{note}</p>)}
    </div>}
  </div>
}
