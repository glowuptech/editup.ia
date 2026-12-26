import {useEffect, useRef, useState} from 'react'
import {cloudClient, cloudStore} from '../lib/cloud.mjs'
import {formatSize} from '../lib/media.mjs'
import {TransferError, uploadOriginals, restoreOriginals} from '../lib/cloud-media.mjs'
import {makeSnapshot, readSnapshot, relink} from '../lib/snapshot.mjs'

function problem(error) {
  if (error instanceof TransferError) return error.message
  if (error?.code === '23505') return 'Você já tem um espaço com esse nome.'
  if (['PGRST205','42P01'].includes(error?.code)) return 'Tabelas indisponíveis. Confira a migration do EditUp.IA.'
  if (error?.code === '23514') return 'Versão inválida ou maior que 5 MB de dados de edição.'
  if (error?.code === 'invalid_credentials') return 'Confira o e-mail e a senha.'
  if (error?.code === 'email_not_confirmed') return 'Confirme seu e-mail antes de entrar.'
  if (error?.name === 'ZodError' || error?.message === 'Versão incompatível.') return 'Versão incompatível com este editor.'
  return 'A operação não foi concluída. Confira a conexão e o acesso ao Supabase.'
}

export default function CloudProjects(props) {
  const [user,setUser] = useState(undefined)
  const [client,setClient] = useState(undefined)
  const [error,setError] = useState('')
  useEffect(() => {
    let api
    try { api = cloudClient() } catch { api = null }
    setClient(api)
    if (!api) return
    const {data:{subscription}} = api.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null)
      if (event !== 'INITIAL_SESSION') setError('')
    })
    return () => subscription.unsubscribe()
  }, [])

  async function run(action) {
    setError('')
    props.setBusy(true)
    try { await action() }
    catch (e) { setError(problem(e)) }
    finally { props.setBusy(false) }
  }

  if (client === null) return <p>Para ativar a nuvem, configure a URL e a chave publicável do Supabase e aplique a migration do EditUp.IA. Você pode continuar salvando neste navegador.</p>
  if (user === undefined) return <p>Verificando sessão…</p>

  return <div className="cloud">
    {user ? <>
      <div className="version-row">
        <small>{user.email}</small>
        <button disabled={props.busy} onClick={()=>run(async()=>{
          const {error} = await client.auth.signOut({scope:'local'})
          if (error) throw error
        })}>Sair</button>
      </div>
      <Workspace key={user.id} {...props} run={run} client={client} owner={user.id}/>
    </> : <form className="signin" onSubmit={e=>{
      e.preventDefault()
      const form = new FormData(e.currentTarget)
      run(async()=>{
        const {error} = await client.auth.signInWithPassword({
          email:form.get('email').trim(), password:form.get('password')
        })
        if (error) throw error
      })
    }}>
      <p>Entre com sua conta existente do Supabase deste projeto.</p>
      <input name="email" type="email" required autoComplete="username" aria-label="E-mail" placeholder="E-mail"/>
      <input name="password" type="password" required autoComplete="current-password" aria-label="Senha" placeholder="Senha"/>
      <button className="btn primary" disabled={props.busy}>Entrar</button>
    </form>}
    {props.busy && !user && <p role="status">Processando…</p>}
    {error && <p role="alert">{error}</p>}
  </div>
}

function Workspace({client,owner,session,onOpen,onSaved,run,busy}) {
  const store = cloudStore(client,owner)
  const spaceKey = 'editup-space-' + owner
  const [spaces,setSpaces] = useState(null)
  const [space,setSpace] = useState('')
  const [creating,setCreating] = useState(false)
  const [rows,setRows] = useState(null)
  const [page,setPage] = useState(0)
  const [pending,setPending] = useState(null)
  const [missing,setMissing] = useState([])
  const [name,setName] = useState(session.project.name)
  const [failure,setFailure] = useState('')
  const [includeFiles,setIncludeFiles] = useState(false)
  const [progress,setProgress] = useState(null)
  const transfer = useRef(null)
  useEffect(()=>()=>transfer.current?.abort(),[])

  async function moveFiles(assets,work) {
    const controller = new AbortController()
    transfer.current = controller
    const {signal} = controller
    let last = ''
    function report(stage,index,ratio) {
      const percent = Math.min(100,Math.round(ratio*100))
      const stamp = stage+':'+index+':'+percent
      if (stamp===last || signal.aborted) return
      last = stamp
      setProgress({stage,index,percent,total:assets.length,name:assets[index].name})
    }
    try {
      const result = await work({client,space,signal,report})
      signal.throwIfAborted()
      return result
    } catch(e) {
      if (signal.aborted) throw new TransferError('Transferência cancelada. O projeto atual foi mantido.')
      if (e instanceof TransferError || e?.name==='ZodError') throw e
      throw new TransferError('Falha na transferência. Verifique a conexão e o Vercel Blob privado e tente novamente.')
    } finally {
      transfer.current=null
      setProgress(null)
    }
  }

  useEffect(() => {
    let active = true
    async function init() {
      const {data} = await cloudStore(client,owner).listSpaces()
      if (!active) return
      setSpaces(data)
      let previous
      try { previous = sessionStorage.getItem(spaceKey) } catch { /* storage unavailable */ }
      setSpace(data.find(row=>row.id === previous)?.id ?? data[0]?.id ?? '')
      setCreating(!data.length)
    }
    init().catch(e => { if (active) setFailure(problem(e)) })
    return () => { active = false }
  }, [client,owner,spaceKey])

  useEffect(()=>{
    if (!space) return
    try { sessionStorage.setItem(spaceKey,space) } catch { /* optional preference */ }
    let active = true
    setRows(null)
    setFailure('')
    cloudStore(client,owner).list(space,page).then(({data})=>{
      if (active) setRows(data)
    }).catch(e=>{ if (active) setFailure(problem(e)) })
    return ()=>{ active=false }
  },[client,owner,space,page,spaceKey])

  if (failure) return <p role="alert">{failure}</p>
  if (!spaces) return <p>Buscando seus espaços…</p>
  if (pending) return <>
    <h3>Reconectar mídias</h3>
    <p>Selecione todos os originais de “{pending.project.name}” de uma vez. O conteúdo será conferido neste dispositivo.</p>
    <ul>{pending.assets.map(a=><li key={a.id}>{a.name}</li>)}</ul>
    <input type="file" multiple aria-label="Arquivos originais" disabled={busy} onChange={e=>{
      const files = [...e.target.files]
      e.target.value = ''
      if (!files.length) return
      run(async()=>{
        const result = await relink(pending,files)
        if (result.missing) setMissing(result.missing)
        else onOpen(result.session)
      })
    }}/>
    {missing.length>0 && <p role="alert">Arquivos ausentes ou diferentes — {missing.join(', ')}</p>}
    <button className="btn" disabled={busy} onClick={()=>setPending(null)}>Voltar</button>
  </>

  if (creating) return <>
    <p>Crie um espaço privado para organizar suas versões. Só a sua conta terá acesso pelo editor.</p>
    <form className="version-row" onSubmit={e=>{
      e.preventDefault()
      const value = new FormData(e.currentTarget).get('space').trim()
      if (value) run(async()=>{
        const {data} = await store.createSpace(value)
        setSpaces([...spaces,data])
        setSpace(data.id)
        setPage(0)
        setCreating(false)
      })
    }}>
      <input required maxLength={60} pattern=".*\S.*" name="space" aria-label="Nome do espaço" placeholder="Nome do espaço"/>
      <button className="btn primary" disabled={busy}>Criar espaço</button>
    </form>
    {!!spaces.length && <button disabled={busy} onClick={()=>setCreating(false)}>Cancelar</button>}
  </>

  return <>
    <div className="version-row">
      <select aria-label="Espaço privado" value={space} disabled={busy}
        onChange={e=>{setRows(null);setSpace(e.target.value);setPage(0)}}>
        {spaces.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <button className="btn" disabled={busy} onClick={()=>setCreating(true)}>＋ Novo espaço</button>
    </div>
    {progress ? <div className="file-progress" role="status">
      <strong>{progress.stage} · {progress.index+1}/{progress.total} · {progress.percent}%</strong>
      <small>{progress.name}</small>
      <progress value={progress.percent} max={100}/>
      <button className="btn" onClick={()=>transfer.current?.abort()}>Cancelar transferência</button>
    </div> : busy && <p role="status">Processando…</p>}
    {session.assets.length>0 && <div className="originals">
      <label><input type="checkbox" checked={includeFiles} disabled={busy}
        onChange={e=>setIncludeFiles(e.target.checked)}/> Incluir mídias no Vercel Blob privado</label>
      <small>{includeFiles ? 'Enviar toda a biblioteca ('+formatSize(session.assets.reduce((n,a)=>n+a.file.size,0))+'). Armazenamento e tráfego podem gerar custos. Excluir uma versão mantém as mídias.' :
        'Salvar apenas a edição. Você precisará selecionar os originais ao reabrir.'}</small>
    </div>}
    {session.project.clips.some(c=>c.assetId==='demo') ? <p>Esta versão local contém cenas de demonstração. Remova essas cenas para salvar na nuvem.</p> :
    <form className="version-row" onSubmit={e=>{
      e.preventDefault()
      if (name.trim()) run(async()=>{
        const snapshot = await moveFiles(session.assets,options=>includeFiles
          ? uploadOriginals(session,name.trim(),options)
          : makeSnapshot(session,name.trim(),{signal:options.signal,progress:(i,r)=>options.report('Conferindo',i,r)}))
        await store.save(space,snapshot)
        onSaved(name.trim(),true)
      })
    }}>
      <input aria-label="Nome do projeto" required maxLength={60} value={name} onChange={e=>setName(e.target.value)}/>
      <button className="btn primary" disabled={busy || !name.trim()}>Salvar na nuvem</button>
    </form>}
    {!rows ? <p>Carregando versões…</p> : !rows.length && <p>Nenhuma versão neste espaço.</p>}
    {rows?.slice(0,20).map(row=><div className="version-row" key={row.id}>
      <div><strong>{row.name}</strong><br/><small>{new Date(row.created_at).toLocaleString('pt-BR')}</small></div>
      <button className="btn" disabled={busy} onClick={()=>run(async()=>{
        if (!confirm('Abrir esta versão? Alterações não salvas serão perdidas.')) return
        const {data} = await store.load(space,row.id)
        const snapshot = readSnapshot(data.snapshot)
        if (!snapshot.assets.length) return onOpen(snapshot)
        setMissing([])
        if (snapshot.assets.every(a=>a.blobType)) {
          try {
            const restored = await moveFiles(snapshot.assets,options=>restoreOriginals(snapshot,options))
            onOpen(restored)
            return
          } catch(e) {
            setPending(snapshot)
            throw e
          }
        }
        setPending(snapshot)
      })}>Abrir</button>
      <button disabled={busy} onClick={()=>run(async()=>{
        if (!confirm('Excluir esta versão da nuvem? As mídias no Blob serão mantidas.')) return
        await store.remove(space,row.id)
        if (page && rows.length === 1) setPage(page-1)
        else setRows((await store.list(space,page)).data)
      })}>Excluir</button>
    </div>)}
    {(page>0 || rows?.length>20) && <div className="version-row">
      <button disabled={busy || !page} onClick={()=>setPage(page-1)}>Anterior</button>
      <button disabled={busy || !(rows?.length>20)} onClick={()=>setPage(page+1)}>Próxima</button>
    </div>}
  </>
}
