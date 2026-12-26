export default function SignIn({client,run,busy}) {
  return <form className="signin" onSubmit={e=>{
      e.preventDefault()
      const form = new FormData(e.currentTarget)
      run(async()=>{
        const {error} = await client.auth.signInWithPassword({
          email:form.get('email').trim(), password:form.get('password')
        })
        if (error) throw error
      })
    }}>
      <p>O Supabase do projeto está conectado. Entre com sua conta EditUp.IA para acessar espaços e versões privadas.</p>
      <input name="email" type="email" required autoComplete="username" aria-label="E-mail" placeholder="E-mail"/>
      <input name="password" type="password" required autoComplete="current-password" aria-label="Senha" placeholder="Senha"/>
      <button className="btn primary" disabled={busy}>Entrar</button>
    </form>
}
