import {useEffect,useRef,useState} from 'react'
import {
  Activity, ArrowUpRight, Bell, Boxes, BrainCircuit, Check, ChevronDown, CircleAlert,
  Cloud, CreditCard, Database, KeyRound, LoaderCircle, LockKeyhole, Plug, RefreshCw, Settings, X
} from 'lucide-react'
import {cloudClient,cloudStore} from '../lib/cloud.mjs'
import {formatSize} from '../lib/media.mjs'
import {Library,request as dropbox} from './Dropbox'
import SignIn from './SignIn'

const services = {
  supabase:['Supabase','Autenticação, espaços e versões privadas',Database,'https://supabase.com/dashboard'],
  dropbox:['Dropbox','Pastas de mídia e importação',Boxes,'https://www.dropbox.com/developers/apps'],
  blob:['Vercel Blob','Armazenamento privado de originais',Cloud,'https://vercel.com/dashboard/stores'],
  openai:['OpenAI','Acesso aos modelos de IA',BrainCircuit,'https://platform.openai.com/api-keys']
}
const fields={
  blob:[['token','Token de leitura e escrita']],
  dropbox:[['appKey','App key'],['appSecret','App secret']],
  openai:[['key','Chave de API do projeto']],
  reports:[['project','ID do projeto OpenAI'],['key','Chave de administração da organização']]
}
const labels={ok:'Verificada',error:'Falha',pending:'Conectar',ready:'Configurada',connected:'Projeto conectado',missing:'Configurar',wait:'Verificando',locked:'Restrita'}
const money = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'USD'})
const count = new Intl.NumberFormat('pt-BR')

function Link({href,children}) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children} <ArrowUpRight size={13}/></a>
}

async function api(client,action,provider,value) {
  const {data:{session}}=await client.auth.getSession()
  if (!session) throw Error('Entre novamente para continuar.')
  const response=await fetch('/api/settings',{
    method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
    body:JSON.stringify({action,provider,value})
  })
  const result=await response.json()
  if (!response.ok) throw Error(result.error || 'A operação não foi concluída.')
  return result
}

function Credentials({id,info,busy,update}) {
  if (!info?.admin) return null
  if (!info.editable) return <p className="settings-note">Para salvar credenciais, configure SUPABASE_SECRET_KEY e EDITUP_SETTINGS_ENCRYPTION_KEY no servidor e aplique a migração de integrações.</p>
  const saved=info.sources[id]==='panel'
  const redirect=window.location.origin+'/api/dropbox'
  return <details className="secret-form">
    <summary><KeyRound size={14}/>{saved?'Substituir credenciais':id==='reports'?'Configurar relatórios':'Configurar credenciais'}</summary>
    <form autoComplete="off" onSubmit={e=>{
      e.preventDefault()
      const form=e.currentTarget
      const data=Object.fromEntries(new FormData(form))
      if (id==='dropbox') data.redirect=redirect
      if (!confirm('Salvar para toda esta instalação do EditUp.IA? A alteração afeta todos os espaços.')) return
      form.reset()
      update(id,data)
    }}>
      <small>Uso administrativo · As chaves valem para todos os espaços e substituem a configuração do servidor.</small>
      {id==='dropbox' && <small>Cadastre o retorno <code>{redirect}</code> no Dropbox. Trocar de aplicativo pode exigir nova autorização das pastas.</small>}
      {id==='blob' && <small>Use uma loja privada. Ao trocar de loja, os originais anteriores podem ficar inacessíveis.</small>}
      {id==='reports' && <small>A chave administrativa tem acesso amplo à organização. Use apenas em um servidor confiável e informe o projeto dedicado ao EditUp.IA.</small>}
      {fields[id].map(([name,label])=><label key={name}>{label}
        <input type={name==='project'?'text':'password'} autoComplete="new-password" name={name}
          spellCheck="false" required maxLength={4096} disabled={busy}/>
      </label>)}
      <div className="settings-actions">
        <button className="btn primary" disabled={busy}>{id==='dropbox'?'Salvar aplicativo':'Verificar e salvar'}</button>
        {saved && <button type="button" className="btn" disabled={busy} onClick={()=>{
          if (confirm('Remover as credenciais do painel em todos os espaços? A configuração anterior do servidor voltará a valer.')) update(id,null)
        }}>Remover do painel</button>}
      </div>
    </form>
  </details>
}

function Billing({info,report,refresh,busy,update,budget,setBudget}) {
  const configured=info?.admin && info.sources.reports!=='missing'
  return <>
    <div className="settings-heading"><strong>OpenAI · mês atual (UTC)</strong>
      {configured && <button className="btn" disabled={busy} onClick={refresh}><RefreshCw size={13}/> Atualizar uso</button>}
    </div>
    <div className="metrics">
      {[['Tokens de entrada',report && count.format(report.input)],['Tokens de saída',report && count.format(report.output)],
        ['Custo do projeto',report && money.format(report.usd)]].map(([label,value])=>
        <div key={label}><small>{label}</small><strong>{value ?? '—'}</strong></div>)}
    </div>
    {!info?.admin ? <p>O consumo do projeto é visível apenas para administradores autenticados.</p> :
      <><p>{report ? 'Projeto '+report.project+' · Atualizado em '+new Date(report.end*1000).toLocaleString('pt-BR') :
        configured?'Clique em Atualizar uso para consultar o provedor.':'Configure os relatórios para consultar dados de uso.'}</p>
        <small>Tokens de completions e custos de todos os serviços do projeto. Os dados podem chegar com atraso. A assinatura do ChatGPT é separada da API.</small>
        <label className="budget"><Bell size={15}/> Avisar ao atingir (US$)
          <input type="number" step="0.01" min="0" placeholder="Sem aviso" value={budget}
            onChange={e=>setBudget(e.target.value)} aria-label="Aviso mensal em dólares"/>
        </label>
        <small>Aviso neste navegador após consultar o consumo. Ele não bloqueia gastos.</small>
        {report && Number(budget)>0 && report.usd>=Number(budget) && <p role="alert">O custo do projeto atingiu o valor de aviso.</p>}
        <Credentials id="reports" {...{info,busy,update}}/>
      </>}
    <h3>Pagamentos e faturas</h3>
    <small>Consulte saldo, cobranças e formas de pagamento no portal de cada serviço.</small>
    <div className="billing-links">
      <Link href="https://platform.openai.com/settings/organization/billing/overview">OpenAI</Link>
      <Link href="https://vercel.com/dashboard">Vercel</Link>
      <Link href="https://v0.app/settings">v0</Link>
      <Link href="https://supabase.com/dashboard">Supabase</Link>
      <Link href="https://www.dropbox.com/account/billing">Dropbox</Link>
    </div>
  </>
}

function Panel({client,user,openCloud,onWarning}) {
  const [billing,setBilling]=useState(false)
  const [open,setOpen]=useState(null)
  const [info,setInfo]=useState(null)
  const [spaces,setSpaces]=useState([])
  const [space,setSpace]=useState('')
  const [checks,setChecks]=useState({})
  const [notification,notify]=useState(null)
  const [busy,setBusy]=useState(false)
  const [report,setReport]=useState(null)
  const budgetKey='editup-budget-'+user?.id
  const [budget,setBudget]=useState(()=>{
    try {return user && localStorage.getItem(budgetKey) || ''} catch {return ''}
  })
  const [offline,setOffline]=useState(!navigator.onLine)
  useEffect(()=>{
    const sync=()=>setOffline(!navigator.onLine)
    window.addEventListener('online',sync)
    window.addEventListener('offline',sync)
    return ()=>{window.removeEventListener('online',sync);window.removeEventListener('offline',sync)}
  },[])
  useEffect(()=>{
    if (user) {try {localStorage.setItem(budgetKey,budget)} catch {}}
  },[budget,user,budgetKey])
  const failures=Object.values(checks).filter(row=>row?.state==='error').length
  const warn=offline || failures>0 || !!notification?.error || (!!report && Number(budget)>0 && report.usd>=Number(budget))
  useEffect(()=>{onWarning(warn)},[warn,onWarning])

  async function run(fn) {
    setBusy(true)
    notify(null)
    try { await fn() }
    catch(e) {notify({error:true,text:e?.name==='AuthApiError'?'Não foi possível entrar. Confira seu e-mail e senha.':
      e instanceof Error ? e.message : 'Não foi possível consultar o serviço.'})}
    finally {setBusy(false)}
  }
  function mark(id,state,message) {
    setChecks(old=>({...old,[id]:{state,message,time:new Date().toLocaleTimeString('pt-BR')}}))
  }
  async function refreshSettings() {
    const data=await api(client,'status')
    setInfo(data)
    return data
  }
  async function verify(id,chosen=space) {
    mark(id,'wait','Verificando…')
    try {
      if (id==='supabase') {
        const {data}=await cloudStore(client,user.id).listSpaces()
        await client.from('editup_project_versions').select('id').eq('owner_id',user.id).limit(1).throwOnError()
        setSpaces(data)
        let last
        try { last=sessionStorage.getItem('editup-space-'+user.id) } catch {}
        const selected=data.find(s=>s.id===(chosen || last))?.id || data[0]?.id || ''
        setSpace(selected)
        mark(id,'ok','Conta e tabelas de projetos acessíveis.')
        return selected
      }
      if (id==='dropbox') {
        const result=await dropbox(client,chosen,'check')
        mark(id,result.connected?'ok':'pending',result.connected?'Pasta acessível · '+result.root:'Escolha uma pasta para conectar.')
      } else {
        const result=await api(client,'check',id)
        mark(id,'ok',result.message)
      }
    } catch(e) {
      mark(id,'error',id==='supabase'?'Verifique sua sessão e as tabelas do EditUp.IA.':e.message || 'Falha na verificação.')
    }
  }

  useEffect(()=>{
    if (user) run(async()=>{await verify('supabase');await refreshSettings()})
  },[user,client])

  function status(id,config=info,chosen=space) {
    if (id==='supabase') return client ? user?'ready':'connected' : 'missing'
    if (!user || !config) return 'pending'
    if (id==='openai' && !config.admin || id==='blob' && !config.blobAllowed) return 'locked'
    if (id==='dropbox' && !config.dropboxReady) return 'missing'
    if (config.sources[id]==='missing') return 'missing'
    return id==='dropbox' && !chosen?'pending':'ready'
  }
  function verifyAll() {
    run(async()=>{
      setChecks({})
      const selected=await verify('supabase')
      const config=await refreshSettings()
      await Promise.all(['dropbox','blob','openai'].filter(id=>status(id,config,selected)==='ready')
        .map(id=>verify(id,selected)))
    })
  }
  function update(id,value) {
    run(async()=>{
      const response=await api(client,value?'save':'reset',id,value || undefined)
      setChecks(old=>({...old,[id]:undefined}))
      if (id==='reports') setReport(null)
      await refreshSettings()
      notify({text:response.message})
    })
  }
  return <>
    <nav aria-label="Configurações do editor">
      <button aria-pressed={!billing} onClick={()=>{setBilling(false);notify(null)}}><Plug size={16}/>Conexões</button>
      <button aria-pressed={billing} onClick={()=>{setBilling(true);notify(null)}}><CreditCard size={16}/>Uso e cobrança</button>
    </nav>
    <div className="settings-body">
      {offline && <p role="alert">Você está offline. A edição local continua disponível.</p>}
      {notification && <p role={notification.error?'alert':'status'}>{notification.text}</p>}
      {billing ? <Billing {...{info,report,busy,update,budget,setBudget}}
        refresh={()=>run(async()=>{setReport(null);setReport((await api(client,'check','reports')).report)})}/> : <>
        <div className="settings-heading">
          <div><strong>Integrações</strong><small>{user?user.email:'Entre com sua conta para verificar as APIs.'}</small></div>
          {user ? <button className="btn" onClick={verifyAll} disabled={busy}>
            {busy?<LoaderCircle className="spinning" size={14}/>:<RefreshCw size={14}/>}Verificar todas</button> :
            <button className="btn" onClick={()=>setOpen('supabase')}>{client?'Entrar':'Configurar Supabase'}</button>}
        </div>
        {failures>0 && <p role="alert">{failures===1?'Uma conexão falhou.':'Há '+failures+' falhas de conexão.'} Abra os detalhes para tentar novamente.</p>}
        {Object.entries(services).map(([id,[label,description,Icon,href]])=>{
          const check=checks[id]
          const state=check?.state || status(id)
          const expanded=open===id
          return <section className={'integration '+(expanded?'expanded':'')} key={id}>
            <button className="integration-row" aria-expanded={expanded} onClick={()=>setOpen(expanded?null:id)}>
              <span className={'service-icon '+id}><Icon size={20}/></span>
              <span><strong>{label}</strong><small>{description}</small></span>
              <span className={'pill '+state}>{state==='ok'?<Check size={12}/>:state==='error'?<CircleAlert size={12}/>:null}{labels[state]}</span>
              <ChevronDown className="expand-icon" size={15}/>
            </button>
            {expanded && <div className="integration-body">
              {check && <p className={'result '+state}>{check.message} <small>{check.time}</small></p>}
              {id==='supabase' ? !client ? <p>Defina <code>NEXT_PUBLIC_SUPABASE_URL</code> e uma chave pública (<code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> ou <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>) nas variáveis do projeto e gere um novo deploy para ativar o login.</p> :
                user ? <div className="settings-actions">
                  <button className="btn" disabled={busy} onClick={()=>run(()=>verify(id))}>Verificar conexão</button>
                  <button className="btn" disabled={busy} onClick={openCloud}>Gerenciar espaços</button>
                  <button className="btn" disabled={busy} onClick={()=>run(async()=>{
                    const {error}=await client.auth.signOut({scope:'local'})
                    if (error) throw error
                  })}>Sair</button>
                </div> : <SignIn {...{client,run,busy}}/> :
                !user ? <button className="btn" onClick={()=>setOpen('supabase')}>Acessar com Supabase</button> :
                <>
                  {id==='openai' && <p>A verificação consulta a lista de modelos. Use a aba GPT do copiloto para solicitar propostas.</p>}
                  {id==='blob' && info?.limit>0 && <p>Limite por arquivo de {formatSize(info.limit)}. Selecione “Incluir mídias” ao salvar na nuvem.</p>}
                  {state==='locked' && <p>Acesso restrito. Consulte o administrador do EditUp.IA.</p>}
                  {info && !info.admin && state==='missing' && <p>Peça ao administrador para configurar esta integração no servidor.</p>}
                  {info?.admin && <small>{({panel:'Credenciais salvas no painel',server:'Credenciais do servidor',missing:'Credenciais pendentes'})[info.sources[id]]}</small>}
                  {id==='dropbox' ? <>
                    {info && !info.dropboxReady && <p>Configure SUPABASE_SECRET_KEY e EDITUP_DROPBOX_ENCRYPTION_KEY no servidor.</p>}
                    {spaces.length ? <label>Espaço privado
                      <select value={space} disabled={busy} onChange={e=>{
                        setSpace(e.target.value)
                        setChecks(old=>({...old,dropbox:undefined}))
                      }}>{spaces.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>
                    </label> : <button className="btn" onClick={openCloud}>Criar espaço</button>}
                    {space && status(id)==='ready' && <div className="dropbox">
                      <Library key={space+info.sources[id]} client={client} space={space} query="" onConnection={(state,text)=>mark(id,state,text)}/>
                    </div>}
                  </> : status(id)==='ready' &&
                    <button className="btn" disabled={busy} onClick={()=>run(()=>verify(id))}><Activity size={14}/>Verificar conexão</button>}
                  <Credentials {...{id,info,busy,update}}/>
                </>}
              <Link href={href}>Abrir painel do provedor</Link>
            </div>}
          </section>
        })}
        <div className="settings-foot"><LockKeyhole size={14}/>
          <small>{info && !info.admin?'Somente administradores definidos em EDITUP_ADMIN_USER_IDS podem gerenciar chaves.':'As chaves salvas ficam criptografadas no servidor.'}</small>
        </div>
      </>}
    </div>
  </>
}

export default function SettingsDialog({onClose,...props}) {
  const dialog=useRef(null)
  const [client,setClient]=useState(null)
  const [user,setUser]=useState(null)
  useEffect(()=>{
    dialog.current.showModal()
    let api
    try {api=cloudClient()} catch {return}
    if (!api) return
    setClient(api)
    const {data:{subscription}}=api.auth.onAuthStateChange((_,session)=>{
      setUser(previous=>previous?.id===session?.user.id?previous:session?.user || null)
    })
    return ()=>subscription.unsubscribe()
  },[])
  return <dialog ref={dialog} className="settings-dialog" aria-label="Configurações" onCancel={onClose}
    onClick={e=>{if (e.target===dialog.current) onClose()}}>
    <div className="settings-sheet">
      <div className="settings-title">
        <Settings size={20}/><h2>Configurações</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Fechar configurações"><X size={18}/></button>
      </div>
      <Panel key={user?.id || 'guest'} {...{client,user,...props}}/>
    </div>
  </dialog>
}
