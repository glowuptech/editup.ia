export default function BrowserCredentials({id,status,busy,update,verify}) {
  if (!status) return <p>Consultando a configuração…</p>
  if (!status.ready) return <p>Defina <code>EDITUP_BROWSER_INTEGRATIONS_KEY</code> na Vercel para habilitar o cadastro de credenciais neste navegador.</p>
  const dropbox=id==='dropbox'
  const saved=status[id]
  return <>
    <p>{dropbox?'Use um token do Dropbox com permissão de leitura e informe a pasta da biblioteca.':'Use uma chave de API do projeto OpenAI para habilitar a aba GPT.'}</p>
    {dropbox && <small>Se o token expirar, gere outro no painel do Dropbox e cadastre novamente.</small>}
    <form className="secret-form" autoComplete="off" onSubmit={event=>{
      event.preventDefault()
      const form=event.currentTarget
      const fields=Object.fromEntries(new FormData(form))
      form.reset()
      update('save',fields)
    }}>
      <label>{dropbox?'Token de acesso do Dropbox':'Chave de API da OpenAI'}
        <input type="password" name="token" maxLength={1800} required autoComplete="new-password" disabled={busy}/>
      </label>
      {dropbox && <label>Pasta no Dropbox
        <input name="path" placeholder="/Clientes/Estúdio" maxLength={500} required disabled={busy}/>
      </label>}
      <div className="settings-actions">
        <button className="btn primary" disabled={busy}>{saved?'Verificar e substituir':'Verificar e salvar'}</button>
        {saved && <button className="btn" type="button" disabled={busy} onClick={verify}>Verificar conexão</button>}
        {saved && <button className="btn" type="button" disabled={busy} onClick={()=>update('reset')}>Remover deste navegador</button>}
      </div>
    </form>
  </>
}
