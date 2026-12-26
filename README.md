# EditUp.IA — base do MVP

Editor de vídeo assistido por IA, com orientação para vídeos verticais, horizontais e longos. Base Next.js/React para iniciar no Codex. O layout preserva o protótipo aprovado: biblioteca à esquerda, chat e propriedades/código no meio, preview na direita ocupando toda a altura e timeline compacta somente sob as colunas à esquerda.
![Editor do EditUp.IA ao iniciar um projeto vazio](docs/EditUp-IA.png)


## Executar localmente

Pré-requisitos: Node.js 22+, npm e FFmpeg/ffprobe no PATH (para exportar MP4).

```sh
npm install
npm run dev
# abra http://localhost:3000
npm test
```

O protótipo visual está em `design/`. O blueprint completo v1.1 está em `docs/`. Consulte AGENTS.md antes de expandir.

## Implementado nesta entrega
- Importação local de mídia, inserção na sequência, seleção, reprodução, cursor, divisão, remoção, propriedades, undo, formatos 9:16, 16:9 e 1:1.
- Chat com parser local de comandos determinados (não é uma integração GPT).
- Templates declarativos JSON com exemplo em `examples/`; não executa código de terceiros.
- Exportação do estado JSON; MP4 por FFmpeg para sequência contínua de cortes de vídeo local, sem composição de overlays, efeitos, ou trilha separada. A rota valida os limites e rejeita recursos que não suporta.
- Dropbox opcional com OAuth, uma pasta por espaço privado, navegação paginada e importação de cópias de mídia por revisão.

O editor abre um projeto vazio em 16:9. Importe um arquivo e clique nele para inserir na sequência. Abra **Projetos** para recuperar versões salvas. A primeira versão do renderizador é um teste local (150 MB de upload e 600 segundos por padrão); não publique esta rota sem autenticação, quotas, armazenamento privado, fila, isolamento e proteção contra abuso. O objetivo para vídeos longos é processamento assíncrono com proxies, não fazer upload de todos os arquivos por FormData.

## Versões privadas no Supabase (opcional)

1. No SQL Editor do Supabase, revise e execute uma única vez [20261226011000_editup_private_versions.sql](supabase/migrations/20261226011000_editup_private_versions.sql). O script cria `public.editup_workspaces` e `public.editup_project_versions` com RLS. Não há dados de exemplo. Em caso de conflito de nomes, a transação falha inteira. Em um banco compartilhado, evite aplicar em lote migrations de projetos diferentes.
2. No ambiente do app ou em `.env.local`, configure `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` com a URL do projeto e sua chave publicável (`sb_publishable_...`). Nunca coloque chaves secretas ou service_role nessas variáveis. Reinicie o servidor de desenvolvimento ou gere uma nova build para atualizar o cliente.
3. Com a Data API habilitada para public, acesse **Projetos → Nuvem** e entre com uma conta existente do Supabase Auth por e-mail e senha. Crie um espaço, escolha o nome do projeto e clique em **Salvar na nuvem**. Cada clique cria uma versão independente. O editor lista versões por espaço. As políticas permitem que cada usuário autenticado acesse somente seus próprios espaços e versões. Não há compartilhamento entre membros nesta etapa. A exclusão de uma conta em auth.users também remove seus espaços e versões.
4. Para abrir, selecione o espaço e clique em **Abrir**. Se houver mídias, selecione todos os originais juntos. A conferência local por SHA-256 aceita arquivos renomeados e recusa conteúdo diferente. As versões guardam os dados de edição, modelos, textos, nomes e impressões digitais de toda a biblioteca, até 5 MiB de JSON por versão. Os arquivos não são enviados ao Supabase. A exportação MP4 usa o servidor de renderização separadamente.

Ao sair da conta, o projeto aberto permanece no editor. Em um computador compartilhado, use **Novo**, feche a aba e evite salvar cópias locais. A migration não importa nem apaga versões do navegador.

### Testes do fluxo de nuvem

`npm test` usa PGlite em memória com duas contas de teste e uma função auth.uid() simulada. Para testar a interface sem credenciais reais, pare o outro processo Next.js e execute em terminais separados:

```sh
NEXT_PUBLIC_SUPABASE_URL=https://editup-test.invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test_placeholder npm run dev -- --port 3100
python tests/cloud_smoke.py
```

O Playwright intercepta Auth, PostgREST e a rota Dropbox e testa a importação de um MP4 gerado pelo FFmpeg. A confirmação em um projeto Supabase real depende da configuração acima.

## Dropbox em modo de leitura

1. Primeiro configure as versões privadas e aplique a migration inicial se ainda estiver pendente. Depois execute uma vez [20261226012000_editup_dropbox_connections.sql](supabase/migrations/20261226012000_editup_dropbox_connections.sql). Ela cria somente `public.editup_dropbox_connections`, sem acesso pelo navegador. O banco compartilhado mantém as demais tabelas.
2. No [Dropbox App Console](https://www.dropbox.com/developers/apps), configure um app Scoped Access. Prefira App Folder para mídias dedicadas ao EditUp.IA. Full Dropbox permite acessar pastas preexistentes e concede ao aplicativo acesso de leitura mais amplo do que a pasta configurada no editor. Habilite somente `account_info.read`, `files.metadata.read` e `files.content.read`.
3. Cadastre a URI OAuth exata do editor, por exemplo `https://seu-dominio.com/api/dropbox` ou `http://localhost:3000/api/dropbox` em desenvolvimento. Use uma origem estável, sem barra ao final. Abra o editor na mesma origem e fora de iframes para permitir a autorização.
4. Configure as cinco variáveis abaixo no servidor e reinicie a aplicação. Use um gerenciador de segredos ou `.env.local`. Nunca use o prefixo NEXT_PUBLIC_ para elas, nem envie os valores por chat ou Git.

| Variável do servidor | Origem |
| --- | --- |
| `DROPBOX_APP_KEY` | App key do Dropbox |
| `DROPBOX_APP_SECRET` | App secret do Dropbox |
| `DROPBOX_REDIRECT_URI` | URI exata cadastrada no passo 3 |
| `SUPABASE_SECRET_KEY` | Chave de servidor `sb_secret_...` do mesmo projeto Supabase. Tem privilégios amplos no banco compartilhado e ignora RLS. Restrinja a ambientes confiáveis. |
| `EDITUP_DROPBOX_ENCRYPTION_KEY` | Gere uma vez com `openssl rand -hex 32` e mantenha a mesma chave em todas as instâncias deste ambiente. |

Em **Projetos → Nuvem**, entre e crie um espaço. Em **Biblioteca → Dropbox**, selecione o espaço e informe uma subpasta existente, como `/Clientes/Estúdio`. No modo App Folder, use um caminho relativo à pasta do aplicativo, como `/Brutos`. Clique em **Conectar Dropbox**, abra a autorização na nova aba, aprove e volte para **Verificar conexão**. A autorização expira em dez minutos. Inicie uma conexão por vez no navegador.

Entre nas subpastas, carregue mais itens se necessário e use a busca para filtrar os nomes carregados. Clique no arquivo para importar uma cópia e depois no cartão da biblioteca para inserir na timeline. São aceitos MP4, MOV, M4V, WebM, MP3, AAC, WAV, M4A, OGG, JPG, PNG, WebP e GIF conforme o suporte do navegador. O limite é 150 MiB por arquivo, sujeito a limites de tempo e resposta da hospedagem.

A conexão acompanha a pasta pelo ID. A API verifica o usuário, o espaço, a conta, a pasta pessoal e os limites da pasta autorizada. O OAuth usa state, PKCE e cookie HttpOnly. O servidor guarda credenciais criptografadas com AES-256-GCM. Antes de trocar a chave de criptografia ou excluir uma conta, desconecte a pasta. Em caso de perda da chave, revogue o app no Dropbox e remova o vínculo inutilizável com apoio de um administrador.

**Desconectar** solicita a revogação ao Dropbox e remove o vínculo. As cópias locais permanecem disponíveis. As versões guardam o ID e a revisão do arquivo. Uma edição posterior no Dropbox não modifica a timeline. A reabertura de versões salvas na nuvem ainda pede os arquivos originais correspondentes. Não há sincronização automática, fila persistente, proxies, leitura de outros espaços de equipe ou escrita no Dropbox nesta etapa.

## Versões locais

Use **Projetos → Salvar versão** antes de sair. Cada versão inclui a sequência, o cursor, a seleção, os templates instalados e uma cópia da biblioteca em IndexedDB. Abra pelo mesmo navegador, perfil e origem. Cada gravação consome espaço adicional. Guarde os originais separadamente. O chat e o histórico de desfazer são temporários. **Novo** limpa a sessão ativa e mantém as versões salvas.

Para reproduzir a validação, execute `npm ci`, `npm test`, `npm run build` e `npm start`. Em outro terminal rode `python tests/smoke.py` com Playwright para Python, Chromium em /usr/bin/chromium e FFmpeg instalado. O teste usa um perfil temporário e verifica importação, gravação, recarga, abertura, exportação e exclusão.

## Continuidade com v0

Use a base Next.js existente. Para a próxima rodada visual, refine o diálogo de versões em components/Projects.jsx e os estilos em app/globals.css. Preserve os callbacks onOpen, onSaved e onClose, o acesso por teclado e os avisos de armazenamento. Mantenha a prévia à direita e a timeline abaixo dos painéis de edição. Preserve o comportamento de components/Editor.jsx e os contratos de lib/projects.mjs e lib/timeline.mjs. Valide os fluxos acima depois de integrar mudanças. Use dados de teste. Mantenha a rota de renderização restrita ao desenvolvimento local até implementar autenticação e isolamento.
