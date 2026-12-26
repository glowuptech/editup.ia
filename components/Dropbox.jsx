import {useEffect, useState, useRef} from 'react'
import {defaultLimit,formatSize} from '../lib/media.mjs'
import {browserIntegration} from '../lib/browser-integrations-client.mjs'
import {downloadFile} from '../lib/dropbox-download.mjs'
import {cloudClient, cloudStore} from '../lib/cloud.mjs'

export async function request(client, space, action, fields={}, signal) {
  const {data:{session}} = await client.auth.getSession()
  if (!session) throw Error('Entre novamente em Projetos → Nuvem.')
  const response = await fetch('/api/dropbox',{
    method:'POST', signal, cache:'no-store',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
    body:JSON.stringify({space,action,...fields})
  })
  if (response.ok && action==='download') return response
  const data = await response.json().catch(()=>null)
  if (!response.ok || !data) throw Error(data?.error || 'O servidor não concluiu a operação.')
  return data
}

export default function Dropbox({onImport,openCloud,openSettings,query}) {
  const [personal,setPersonal]=useState(null)
  useEffect(()=>{
    let active=true
    function refresh() {
      browserIntegration('status').then(data=>{if (active) setPersonal(data.dropbox)})
        .catch(()=>{if (active) setPersonal(false)})
    }
    window.addEventListener('editup-dropbox-credentials',refresh)
    refresh()
    return ()=>{active=false;window.removeEventListener('editup-dropbox-credentials',refresh)}
  },[])
  if (personal===null) return <p className="library-list">Verificando Dropbox…</p>
  if (personal) return <section className="library-list dropbox" aria-label="Dropbox">
    <Library personal onImport={onImport} query={query}/>
    <button className="btn" onClick={openSettings}>Configurar Dropbox</button>
  </section>
  return <CloudDropbox {...{onImport,openCloud,openSettings,query}}/>
}

function CloudDropbox({onImport,openCloud,openSettings,query}) {
  const [account,setAccount] = useState()
  const [spaces,setSpaces] = useState([])
  const [space,setSpace] = useState('')
  const [failure,setFailure] = useState('')
  useEffect(()=>{
    let client
    try { client = cloudClient() } catch { client = null }
    if (!client) { setFailure('Cadastre o Dropbox em Configurações para importar mídias.'); return }
    const {data:{subscription}} = client.auth.onAuthStateChange((_,session)=>{
      const id = session?.user.id
      setAccount(current => !id ? null : current?.id===id ? current : {client,id})
    })
    return ()=>subscription.unsubscribe()
  },[])
  useEffect(()=>{
    setSpaces([])
    setSpace('')
    if (!account) return
    let active = true
    setFailure('')
    cloudStore(account.client,account.id).listSpaces().then(({data})=>{
      if (!active) return
      let previous
      try { previous = sessionStorage.getItem('editup-space-'+account.id) } catch {}
      setSpaces(data)
      setSpace(data.find(row=>row.id===previous)?.id ?? data[0]?.id ?? '')
    }).catch(()=>{ if (active) setFailure('Não foi possível carregar seus espaços.') })
    return ()=>{ active=false }
  },[account])

  return <section className="library-list dropbox" aria-label="Dropbox">
    <button className="btn" onClick={openSettings}>Configurar Dropbox</button>
    {failure ? <p role="status">{failure}</p> : account===undefined ? <p>Verificando sessão…</p> :
    !account || !space ? <>
      <p>{account?'Crie um espaço privado para conectar uma pasta.':'Cadastre o Dropbox na engrenagem ou abra um vínculo antigo de um espaço na nuvem.'}</p>
      <button className="btn" onClick={openCloud}>Projetos → Nuvem</button>
    </> : <>
      <label>Espaço privado
        <select value={space} onChange={e=>setSpace(e.target.value)}>
          {spaces.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <Library key={account.id+space} client={account.client} {...{space,onImport,query}}/>
    </>}
  </section>
}

export function Library({client,space,onImport,query,onConnection,personal=false}) {
  const [connected,setConnected] = useState(null)
  const [path,setPath] = useState('')
  const [url,setUrl] = useState('')
  const [folders,setFolders] = useState([])
  const [page,setPage] = useState(null)
  const [busy,setBusy] = useState('')
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const controller = useRef(null)
  const [progress,setProgress] = useState(null)

  async function run(label, action) {
    controller.current?.abort()
    const active = new AbortController()
    controller.current = active
    setBusy(label)
    setError('')
    setNotice('')
    const api = (method, fields) => personal
      ? browserIntegration(method,fields,active.signal) : request(client,space,method,fields,active.signal)
    try {
      await action(api,active.signal)
    } catch (e) {
      if (!active.signal.aborted) {
        const message=e.message || 'Falha de conexão com o Dropbox.'
        setError(message)
        onConnection?.('error',message)
      }
    } finally {
      if (controller.current===active) { setBusy(''); setProgress(null) }
    }
  }

  async function list(api, trail, cursor) {
    const result = await api('list',{item:trail.at(-1)?.id,cursor})
    setFolders(trail)
    setPage(previous => cursor ? {...result,entries:[...previous.entries,...result.entries]} : result)
  }

  function check() {
    run('Verificando conexão…',async api=>{
      const status = await api(onConnection || personal ? 'check' : 'status',personal?{provider:'dropbox'}:undefined)
      setConnected(status.connected)
      setUrl('')
      if (onConnection) onConnection(status.connected?'ok':'pending',status.connected?'Pasta acessível · '+status.root:'Selecione uma pasta para conectar.')
      else if (status.connected) await list(api,[])
      else setPage(null)
    })
  }
  useEffect(()=>{
    check()
    return ()=>controller.current?.abort()
  },[])

  function download(entry) {
    run('Importando '+entry.name+'…',async (api,signal)=>{
      setProgress(0)
      const file = await downloadFile(api,entry,signal,r=>setProgress(Math.round(r*100)))
      setProgress(null)
      await onImport(file,personal?undefined:{provider:'dropbox',id:entry.id,rev:entry.rev,space})
    })
  }

  const visible = page?.entries.filter(item=>item.name.toLowerCase().includes(query.trim().toLowerCase()))
  return <>
    {busy && <p role="status">{busy}</p>}
    {progress!==null && <>
      <progress value={progress} max={100} aria-label="Progresso da importação"/>
      <button className="btn" onClick={()=>controller.current?.abort()}>Cancelar · {progress}%</button>
    </>}
    {error && <p role="alert">{error}</p>}
    {notice && <p>{notice}</p>}
    {connected===null && !busy && <button className="btn" onClick={check}>Tentar novamente</button>}
    {connected===false && (url ? <>
      <p>Autorize a leitura de <strong>{path}</strong> na nova aba e volte para verificar.</p>
      <a className="btn primary" href={url} target="_blank" rel="noopener noreferrer">Abrir Dropbox ↗</a>
      <button className="btn" disabled={!!busy} onClick={check}>Verificar conexão</button>
      <button disabled={!!busy} onClick={()=>setUrl('')}>Alterar pasta</button>
    </> : <form onSubmit={e=>{
      e.preventDefault()
      run('Preparando autorização…',async api=>setUrl((await api('start',{path})).url))
    }}>
      <label>Pasta no Dropbox
        <input placeholder="/Clientes/Estúdio" value={path} onChange={e=>setPath(e.target.value)} maxLength={500} required/>
      </label>
      <p>Use o caminho de uma subpasta. O editor só permite ler esta pasta e suas subpastas. O Dropbox pode solicitar acesso mais amplo conforme a configuração do app.</p>
      <button className="btn primary" disabled={!!busy || !path.trim()}>Conectar Dropbox</button>
    </form>)}
    {connected && <>
      {onConnection ? <button className="btn" disabled={!!busy} onClick={check}>Verificar conexão</button> :
      <div className="dbx-actions">
        <button disabled={!!busy || !folders.length} onClick={()=>run('Abrindo…',api=>list(api,folders.slice(0,-1)))}>‹ Voltar</button>
        <button disabled={!!busy} onClick={()=>run('Atualizando…',api=>list(api,folders))}>Atualizar</button>
      </div>}
      {page && <>
        <strong>{[page.root,...folders.map(f=>f.name)].join(' / ')}</strong>
        <p>Clique para importar uma cópia de até {formatSize(defaultLimit)}. Busque entre os itens carregados.</p>
        {!visible.length && <p>Nenhuma mídia ou pasta nesta página.</p>}
        {visible.map(entry=><button key={entry.id} className="dbx-entry" disabled={!!busy || entry.tooLarge}
          onClick={()=>entry.folder?run('Abrindo…',api=>list(api,[...folders,entry])):download(entry)}>
          <span>{entry.name}</span>
          <small>{entry.folder?'Abrir pasta ›':entry.tooLarge?'Acima de '+formatSize(defaultLimit):'Importar · '+formatSize(entry.size)}</small>
        </button>)}
        {page.cursor && <button className="btn" disabled={!!busy} onClick={()=>run('Carregando…',api=>list(api,folders,page.cursor))}>Carregar mais</button>}
      </>}
      {!personal && <button className="dbx-disconnect" disabled={!!busy} onClick={()=>{
        if (!confirm('Desconectar a pasta deste espaço? As cópias importadas serão mantidas.')) return
        run('Desconectando…',async api=>{
          const result = await api('disconnect')
          onConnection?.('pending','Pasta desconectada.')
          setConnected(false)
          setFolders([])
          setPage(null)
          setPath('')
          if (!result.revoked) setNotice('Vínculo removido. Confira a revogação em Aplicativos conectados no Dropbox.')
        })
      }}>Desconectar</button>}
    </>}
  </>
}
