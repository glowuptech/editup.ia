import {useEffect, useRef, useState} from 'react'
import dynamic from 'next/dynamic'
import {listVersions, saveVersion, deleteVersion, loadVersion} from '../lib/projects.mjs'

const CloudProjects = dynamic(() => import('./CloudProjects'), {
  loading: () => <p>Carregando opções da nuvem…</p>
})

export default function Projects({session, onClose, onOpen, onSaved, startCloud=false, saveOnly=false}) {
  const [cloud,setCloud] = useState(startCloud)
  const dialog = useRef(null)
  const [name, setName] = useState(session.project.name)
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(action) {
    setError('')
    setBusy(true)
    try {
      await action()
    } catch (e) {
      setError(e?.name === 'QuotaExceededError'
        ? 'Espaço insuficiente. Remova uma versão antiga e tente novamente.'
        : 'Não foi possível acessar a versão. Verifique o armazenamento do navegador.')
    } finally {
      setBusy(false)
    }
  }

  async function refresh() { setRows(await listVersions()) }
  useEffect(() => {
    dialog.current.showModal()
    if (!saveOnly) run(refresh)
  }, [])

  return <dialog className="versions" ref={dialog} aria-label={saveOnly?"Salvar projeto":"Projetos"}
    onCancel={e => busy ? e.preventDefault() : onClose()}>
    <div className="version-row">
      <h2>{saveOnly?"Salvar projeto":"Projetos"}</h2>
      <button disabled={busy} onClick={onClose} aria-label="Fechar">✕</button>
    </div>
    <div className="project-tabs">
      <button disabled={busy} aria-pressed={!cloud} onClick={()=>setCloud(false)}>Neste navegador</button>
      <button disabled={busy} aria-pressed={cloud} onClick={()=>setCloud(true)}>Nuvem</button>
    </div>
    {cloud ? <CloudProjects {...{session, onOpen, onSaved, busy, setBusy}}/> : <>
    <p>Salve uma versão com todas as mídias da biblioteca. Ela fica neste navegador e pode ser perdida ao limpar os dados do site.</p>
    <form className="version-row" onSubmit={e => {
      e.preventDefault()
      if (!busy && name.trim()) run(async () => {
        await saveVersion(session, name.trim())
        onSaved(name.trim())
      })
    }}>
      <input autoFocus={saveOnly} aria-label="Nome do projeto" value={name} maxLength={60} required
        onChange={e => setName(e.target.value)} />
      <button className="btn primary" disabled={busy || !name.trim()}>Salvar versão</button>
    </form>
    {error && <p role="alert" className="error">{error}</p>}
    {!saveOnly && rows?.length === 0 && <p>Nenhuma versão salva.</p>}
    {!saveOnly && rows?.map(row => <div className="version-row" key={row.id}>
      <div><strong>{row.name}</strong><br/>
        <small>{new Date(row.date).toLocaleString('pt-BR')} · {row.aspect} · {row.count} clipes</small>
      </div>
      <button className="btn" disabled={busy} onClick={() => run(async () => {
        if (confirm('Abrir esta versão? Alterações não salvas serão perdidas.')) {
          const data = await loadVersion(row.id)
          if (!data) { await refresh(); throw Error('Versão indisponível') }
          onOpen(data)
        }
      })}>Abrir</button>
      <button disabled={busy} onClick={() => run(async () => {
        if (confirm('Excluir esta versão e sua cópia das mídias?')) {
          await deleteVersion(row.id)
          await refresh()
        }
      })}>Excluir</button>
    </div>)}
    </>}
  </dialog>
}
