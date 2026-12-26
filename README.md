# EditUp.IA — base do MVP

Editor de vídeo assistido por IA, com orientação para vídeos verticais, horizontais e longos. Base Next.js/React para iniciar no Codex. No desktop, o espaço de edição tem a biblioteca à esquerda, abas para Copiloto, Ajustes e Código no centro, monitor à direita e timeline em toda a largura nos formatos 16:9 e 1:1. No formato 9:16, o monitor fica em uma coluna mais estreita que ocupa toda a altura acima do rodapé, enquanto a timeline fica à esquerda. Dê duplo clique em um clipe para abrir seus ajustes.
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
- Chat com comandos locais e aba GPT para propostas de edição revisáveis.
- Montagem inicial: extrai áudio de todos os clipes do trecho, transcreve palavras com tempos, confere pausas também com FFmpeg `silencedetect` e envia as frases completas ao especialista GPT para revisar retomadas, erros e informação que deve permanecer. O painel mostra a decisão para cada frase, permite ouvir original e emendas e só aplica cortes aprovados. A análise usa áudio e transcrição; ainda não avalia expressão facial, qualidade estética da tomada nem o render final.
- Templates declarativos JSON com exemplo em `examples/`; não executa código de terceiros.
- Biblioteca **Motions → Importar código + prompt**: escolha um arquivo Remotion (`.tsx`, `.jsx` ou `.js`), cole ou envie o prompt sugerido e acrescente uma imagem ou vídeo de prévia. O app guarda o código e uma imagem extraída da prévia na versão do projeto. Ao inserir na timeline, revise o texto principal ou peça ao GPT uma sugestão baseada no nome do projeto, nomes dos vídeos e legendas da sequência. O arquivo não é executado. O monitor mostra uma camada de texto editável, e o exportador MP4 atual não compõe motions. Salve uma versão do projeto para conservar o pacote. Arquivos JSON declarativos antigos (schemaVersion 1) seguem aceitos; schemaVersion 2 aceita `sourceCode`, `prompt` e `previewData` JPEG para cada motion.
- Exportação do estado JSON; MP4 por FFmpeg para sequência contínua de cortes de vídeo local, com áudio vinculado, sem composição de overlays, efeitos ou mixagem independente. A rota valida os limites e rejeita recursos que não suporta.
- FFmpeg e FFprobe são dependências empacotadas para o renderizador Node, com os binários Linux incluídos no rastreamento da rota de exportação. `npm test` verifica os codificadores libx264/AAC e faz uma renderização real. O limite de corpo das Vercel Functions continua independente da presença do FFmpeg; exportações longas ou com arquivos grandes exigem um worker dedicado.
- Dropbox opcional com OAuth, uma pasta por espaço privado, navegação paginada e importação de cópias de mídia por revisão.

O editor abre um projeto vazio em 16:9. Importe um arquivo e clique nele para inserir na sequência. Abra **Projetos** para recuperar versões salvas. A primeira versão do renderizador é um teste local (150 MB de upload e 600 segundos por padrão); não publique esta rota sem autenticação, quotas, armazenamento privado, fila, isolamento e proteção contra abuso. O objetivo para vídeos longos é processamento assíncrono com proxies, não fazer upload de todos os arquivos por FormData.

## Versões privadas no Supabase (opcional)

1. No SQL Editor do Supabase, revise e execute uma única vez [20261226011000_editup_private_versions.sql](supabase/migrations/20261226011000_editup_private_versions.sql). O script cria `public.editup_workspaces` e `public.editup_project_versions` com RLS. Não há dados de exemplo. Em caso de conflito de nomes, a transação falha inteira. Em um banco compartilhado, evite aplicar em lote migrations de projetos diferentes.
2. No ambiente do app ou em `.env.local`, configure `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` com a URL do projeto e sua chave publicável (`sb_publishable_...`). Nunca coloque chaves secretas ou service_role nessas variáveis. Reinicie o servidor de desenvolvimento ou gere uma nova build para atualizar o cliente.
3. Com a Data API habilitada para public, acesse **Projetos → Nuvem** e entre com uma conta existente do Supabase Auth por e-mail e senha. Crie um espaço, escolha o nome do projeto e clique em **Salvar na nuvem**. Cada clique cria uma versão independente. O editor lista versões por espaço. As políticas permitem que cada usuário autenticado acesse somente seus próprios espaços e versões. Não há compartilhamento entre membros nesta etapa. A exclusão de uma conta em auth.users também remove seus espaços e versões.
4. Para abrir, selecione o espaço e clique em **Abrir**. Em versões sem cópias privadas, selecione todos os originais juntos. A conferência local por SHA-256 aceita arquivos renomeados e recusa conteúdo diferente. As versões guardam os dados de edição, modelos, textos, nomes e impressões digitais de toda a biblioteca, até 5 MiB de JSON por versão. Os arquivos não são enviados ao Supabase. A exportação MP4 usa o servidor de renderização separadamente.

Ao sair da conta, o projeto aberto permanece no editor. Em um computador compartilhado, use **Novo**, feche a aba e evite salvar cópias locais. A migration não importa nem apaga versões do navegador.

## Arquivos grandes e Vercel Blob privado

O plano Pro permite contratar armazenamento e tráfego, mas o limite de corpo da requisição das Vercel Functions continua em 4,5 MB. O [upload direto](https://vercel.com/docs/vercel-blob/client-upload) envia os bytes do navegador para a loja privada. A API do EditUp.IA recebe apenas solicitações de autorização com metadados. Esta etapa usa o campo JSON existente na versão e não exige nova migration.

1. Ative **Versões privadas no Supabase** conforme acima. No projeto Vercel, crie e conecte um [Vercel Blob privado](https://vercel.com/docs/vercel-blob/private-storage). Verifique se `BLOB_READ_WRITE_TOKEN` está disponível para o servidor no ambiente de implantação. Nunca exponha o token ao navegador.
2. Em um banco compartilhado, configure `EDITUP_BLOB_USER_IDS` com os UUIDs dos usuários autorizados, separados por vírgula. Se não houver lista, qualquer conta autenticada não anônima capaz de criar seu próprio espaço poderá consumir armazenamento e tráfego. Configure alertas de gastos e confira os preços da conta. Para evitar abuso, restrinja o acesso antes de ativar o armazenamento.
3. O limite inicial do app é **5 GiB por arquivo**. Ajuste `EDITUP_BLOB_MAX_BYTES` no servidor, em bytes, conforme o orçamento e a capacidade dos dispositivos. Esta configuração é independente dos limites do Dropbox e do exportador. Faça um novo deploy após configurar as variáveis.
4. Importe os arquivos e abra **Projetos → Nuvem**. Escolha um espaço e marque **Incluir mídias no Vercel Blob privado** antes de salvar. A opção inclui toda a biblioteca, mesmo arquivos fora da timeline. Ela começa desmarcada em cada abertura do diálogo. Sem a opção, só os dados de edição serão salvos.
5. Ao reabrir, o editor recupera os arquivos em sequência com URLs temporárias de leitura e confere o conteúdo por SHA-256. Se uma cópia estiver indisponível, selecione os originais locais. Os arquivos precisam caber no armazenamento temporário do navegador e o tempo de transferência varia com a conexão.

A fila processa um arquivo de cada vez enquanto o diálogo está aberto. Acima de 8 MiB o SDK envia partes em paralelo. As permissões de upload expiram em quatro horas e as de leitura em 15 minutos. Versões do mesmo espaço reutilizam cópias com o mesmo conteúdo e extensão normalizada. Uma transferência cancelada não grava a versão. Cópias já enviadas **continuam armazenadas e podem gerar custos**, inclusive após excluir versões ou contas. Para removê-las, confira as referências nas versões antes de excluir manualmente em Blob, sob `editup/<usuário>/<espaço>/<sha256>.<extensão>`. Não há retomada de uma parte interrompida após fechar a página.

### Prévia leve no navegador

Com um vídeo no monitor, clique em **Gerar prévia leve**. Um Web Worker usa Mediabunny e WebCodecs para criar um WebM temporário, com lado maior de até 640 px e áudio quando presente. Alterne entre a prévia e o original. A prévia é descartada ao trocar de projeto ou gerar outra. Nenhuma cópia de prévia é salva no Supabase ou Blob. O processamento depende de HTTPS ou localhost, codecs, memória e espaço disponíveis. Em caso de incompatibilidade, o editor mantém o vídeo original.

A exportação MP4 por FFmpeg ainda é local e síncrona. Armazenar um vídeo grande no Blob não habilita a renderização de projetos grandes na Vercel.

### Testes do fluxo de nuvem

`npm test` usa PGlite em memória com duas contas de teste e uma função auth.uid() simulada. Para testar a interface sem credenciais reais, pare o outro processo Next.js e execute em terminais separados:

```sh
NEXT_PUBLIC_SUPABASE_URL=https://editup-test.invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test_placeholder npm run dev -- --port 3100
python tests/cloud_smoke.py
```

O Playwright intercepta Auth, PostgREST, Dropbox, a autorização do Blob e as requisições multipart do SDK. A leitura usa um servidor de teste local. Para testar um arquivo maior, rode `EDITUP_TEST_MB=155 python tests/cloud_smoke.py`. A validação nas contas reais depende da configuração acima.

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

Entre nas subpastas, carregue mais itens se necessário e use a busca para filtrar os nomes carregados. Clique no arquivo para importar uma cópia e depois no cartão da biblioteca para inserir na timeline. São aceitos MP4, MOV, M4V, WebM, MP3, AAC, WAV, M4A, OGG, JPG, PNG, WebP e GIF conforme o suporte do navegador. O limite do Dropbox é 5 GiB por arquivo. A importação solicita partes de até 4 MiB e verifica a revisão e a faixa de bytes. Mantenha a aba aberta. Cada parte envolve requisições à Vercel e ao Dropbox, sujeitas a cobrança e limites de uso.

A conexão acompanha a pasta pelo ID. A API verifica o usuário, o espaço, a conta, a pasta pessoal e os limites da pasta autorizada. O OAuth usa state, PKCE e cookie HttpOnly. O servidor guarda credenciais criptografadas com AES-256-GCM. Antes de trocar a chave de criptografia ou excluir uma conta, desconecte a pasta. Em caso de perda da chave, revogue o app no Dropbox e remova o vínculo inutilizável com apoio de um administrador.

**Desconectar** solicita a revogação ao Dropbox e remove o vínculo. As cópias locais permanecem disponíveis. As versões guardam o ID e a revisão do arquivo. Uma edição posterior no Dropbox não modifica a timeline. Uma versão com mídias no Blob usa essas cópias ao reabrir. Sem elas, mantenha os originais locais para reconectar. A importação não sincroniza alterações nem escreve no Dropbox.

## Versões locais

Use **Salvar projeto** no cabeçalho ou Ctrl/Cmd+S antes de sair. Escolha o nome e confirme em **Salvar versão**. Abra as versões salvas em **Projetos**. Cada versão inclui a sequência, o cursor, a seleção, os templates instalados e uma cópia da biblioteca em IndexedDB. Abra pelo mesmo navegador, perfil e origem. Cada gravação consome espaço adicional. Guarde os originais separadamente. O chat e o histórico de desfazer são temporários. **Novo** limpa a sessão ativa e mantém as versões salvas.

Para reproduzir a validação, execute `npm ci`, `npm test`, `npm run build` e `npm start`. Em outro terminal rode `python tests/smoke.py` com Playwright para Python, Chromium em /usr/bin/chromium e FFmpeg instalado. O teste usa um perfil temporário e verifica importação, gravação, recarga, abertura, exportação e exclusão.

## Continuidade com v0

Use a base Next.js existente. Para a próxima rodada visual, refine o diálogo de versões em components/Projects.jsx e os estilos em app/globals.css. Preserve os callbacks onOpen, onSaved e onClose, o acesso por teclado e os avisos de armazenamento. Mantenha a prévia à direita e a timeline abaixo dos painéis de edição. Preserve o comportamento de components/Editor.jsx e os contratos de lib/projects.mjs e lib/timeline.mjs. Valide os fluxos acima depois de integrar mudanças. Use dados de teste. Mantenha a rota de renderização restrita ao desenvolvimento local até implementar autenticação e isolamento.

## Configurações de integrações

Abra a engrenagem no editor. Em **Conexões**, cadastre OpenAI e Dropbox seguindo
a seção de credenciais sem login abaixo. Entre no Supabase para verificar as
integrações de projetos na nuvem e Vercel Blob. Vínculos Dropbox por espaço
criados anteriormente continuam acessíveis na biblioteca.

Para habilitar a edição de credenciais pelo painel:

1. Aplique a migração `20261226033000_editup_integrations.sql` no Supabase.
2. No ambiente do servidor na Vercel, configure `SUPABASE_SECRET_KEY` e inclua
   os IDs de usuários do Supabase Auth em `EDITUP_ADMIN_USER_IDS`, separados
   por vírgula.
3. Defina `EDITUP_SETTINGS_ENCRYPTION_KEY` com uma chave permanente gerada por
   `openssl rand -hex 32`. Use uma chave distinta por ambiente e guarde uma
   cópia segura. Para instalações que compartilham o banco, defina também
   `EDITUP_SETTINGS_SCOPE` com um identificador exclusivo por instalação.
4. Faça um novo deploy e abra a engrenagem com uma conta administradora.
   As credenciais salvas ali têm prioridade sobre as variáveis do servidor
   e valem para todos os espaços da instalação.

Em **Uso e cobrança**, configure a chave administrativa da organização e o ID
do projeto OpenAI, ou defina `OPENAI_ADMIN_KEY` e `EDITUP_OPENAI_PROJECT_ID`
no servidor. A consulta mostra tokens de completions e custos do mês em USD
para esse projeto. O limite de aviso fica neste navegador e é avaliado quando
você atualiza os dados. Faturas e pagamentos ficam nos portais dos provedores.

## Propostas de edição com GPT

Cadastre sua chave OpenAI na engrenagem. Instalações com uma chave compartilhada
via `OPENAI_API_KEY` ainda podem usá-la com as contas de `EDITUP_ADMIN_USER_IDS`.
A aba **GPT** pode propor mudança de proporção, divisão no cursor ou remoção da
seleção. Revise a ação e clique em **Aplicar proposta**. Use **Desfazer** para
reverter. A divisão usa a posição do cursor no momento do pedido. Se a seleção
ou a timeline mudar, gere outra proposta.

Ao mudar a proporção, vídeos e imagens preenchem o quadro por padrão.
Em **Ajustes manuais → Enquadramento**, use **Mostrar inteiro** para manter
as bordas ou ajuste os controles de recorte horizontal e vertical.
Se pedir uma mudança de proporção pela aba **GPT** com um vídeo selecionado,
o editor envia o texto do pedido e até três quadros reduzidos do clipe à OpenAI.
Quando há um foco estável, a proposta inclui um recorte fixo para o clipe.
Sem foco claro, o editor sugere o preenchimento e deixa o ajuste manual disponível.
O MP4 local aplica o mesmo modo de preenchimento e a posição do recorte.

O modelo inicial é `gpt-4.1-mini`. Use `EDITUP_OPENAI_MODEL` para selecionar
outro modelo com suporte a imagens e saídas estruturadas na API Responses.
As consultas usam a cota do projeto OpenAI. A análise não usa áudio e o foco
não é rastreado quadro a quadro.

## Legendas SRT e WebVTT

Na biblioteca, abra **Texto → Importar SRT** para revisar e inserir legendas
UTF-8 nos horários da sequência. A faixa de legendas precisa estar desbloqueada
e os trechos não podem se sobrepor. O editor arredonda os horários para os
frames da timeline e permite desfazer a importação inteira de uma vez.

Selecione uma legenda na timeline para editar o texto em **Ajustes manuais**.
Use **Baixar SRT** ou **Baixar VTT** na aba **Texto** para salvar a faixa em
um arquivo separado. Para gerar legendas a partir da fala, use **Adicionar legenda** no copiloto.
A composição de legendas no MP4 ainda não está disponível.

## Vídeo → Template

Abra **Biblioteca → Motions → Vídeo → Template** e selecione um vídeo compatível
com o navegador. Informe o início do trecho e analise até 60 segundos por vez.
Use **Ver cena** para conferir cada trecho. A leitura local amostra quatro quadros
por segundo e usa mudanças bruscas como sugestões de corte. Ajuste o quadro
inicial, use o cursor do vídeo para adicionar cortes ou una cenas vizinhas.
Anote textos, movimentos, transições e eventos sonoros manualmente.

Use **Baixar mapa JSON** para guardar o trabalho. Para retomar, selecione o
mesmo vídeo e use **Abrir mapa JSON**. O arquivo contém tempos e anotações.
O vídeo original fica separado e precisa ser mantido por você.

Ordem de implementação:

1. Análise local e revisão de possíveis cortes (disponível).
2. Mapa editável das cenas com correção dos cortes, títulos, sobreposições e
   marcação de transições e eventos sonoros (disponível).
3. Geração de composição Remotion a partir de operações e componentes validados.
   Adaptação de textos e tempos ao contexto da edição.
4. Renderização de prévia, comparação com a referência e publicação no catálogo,
   com exportação do código e mapeamento das mídias substituíveis.

Valide o fluxo com motion puro, selfie com overlays e comercial com montagem.
Confira os pontos de corte, a legibilidade, o encaixe dos textos e a sincronização
antes de aprovar a prévia. Para sonorização, use efeitos originais ou licenciados.

### OpenAI e Dropbox sem login

Na Vercel, defina a variável privada `EDITUP_BROWSER_INTEGRATIONS_KEY` com uma
chave gerada por `openssl rand -hex 32` e faça um novo deploy. A instalação pode
reutilizar `EDITUP_SETTINGS_ENCRYPTION_KEY` quando a nova variável estiver vazia.
Em **Configurações → Conexões**, cadastre a chave de API OpenAI para usar o GPT,
ou um token Dropbox e o caminho da pasta para importar mídias na biblioteca.

Para o token Dropbox, use um app com `account_info.read`,
`files.metadata.read` e `files.content.read`. O token pode expirar e deve ser
substituído pelo painel. A conexão local usa cookies HttpOnly criptografados,
com duração de até 30 dias, e vale apenas para este navegador e domínio.
Em um navegador compartilhado, remova as credenciais pelo painel ao terminar.
A remoção apaga o cookie e a revogação definitiva pode ser feita no provedor.

Supabase continua disponível para versões na nuvem, vínculos Dropbox antigos
por espaço, Vercel Blob e relatórios administrativos de cobrança.

## Faixas e áudio vinculado

Ao inserir um vídeo com áudio detectado, o editor coloca a imagem na faixa de
vídeo e o áudio numa faixa compatível, usando o mesmo arquivo original. Cortar,
mover, aparar ou excluir uma parte vinculada também afeta a outra. Para editar
cada parte de forma independente, selecione um dos clipes e use **Desvincular
áudio e vídeo**. Para silenciar sem separar o vínculo, use o volume do clipe de
áudio ou silencie a faixa.

Em **Timeline → ＋ Faixa**, adicione camadas de vídeo, áudio e motion. Clique no
nome da faixa para escolher o destino das próximas inserções compatíveis ou
use o campo **Faixa** nos ajustes de um clipe existente. Faixas de vídeo e motion
mais acima aparecem à frente no monitor. O monitor reproduz as faixas de áudio
visíveis em conjunto. O MP4 local continua limitado a uma sequência visual
contínua de cortes, com o áudio original vinculado e seu volume. Sobreposições,
efeitos e áudio independente ainda ficam na prévia e nas versões do projeto.

## Redimensionar o espaço de edição

No desktop, arraste as divisórias entre biblioteca, ferramentas e monitor. Arraste a borda superior da timeline para ajustar a altura. As medidas
ficam salvas no navegador. Você também pode focar uma divisória com Tab e usar
as setas, com Shift para passos maiores. Duplo clique ou Home restaura as
dimensões padrão. Em telas estreitas, o editor mantém o layout responsivo.

## Etapas de edição no copiloto

Os atalhos **Montagem inicial**, **Adicionar legenda** e **Modelos de montagem**
abrem etapas revisáveis no chat. Pedidos de montagem e legendagem digitados no
chat também abrem a etapa correspondente. A classificação, a análise de tomadas
e a tradução têm instruções e formatos de saída próprios. Os especialistas
retornam dados, e o editor valida e aplica as operações na timeline.

- **Montagem inicial** roda dentro do Copiloto, com progresso em segundos
  transcritos. Selecione um clipe ou a sequência inteira. A etapa usa a energia
  do áudio e timestamps de palavras para sugerir pausas sem remover fala
  detectada. O GPT revisa pares de retomadas com início repetido e avalia o
  contexto. Complementos curtos e continuações ficam protegidos.
  Use a régua para selecionar um corte e comparar o original com a emenda
  no monitor. Desmarque os cortes indesejados e aplique quando estiver pronto.
- **Adicionar legenda** cria blocos sincronizados. Detecta o idioma original ou
  traduz para português, inglês, espanhol ou francês, preservando os tempos.
- **Modelos de montagem** incluem Reel de fala, Entrevista limpa e Aula
  legendada. Eles combinam formato, montagem e legendagem conforme o modelo.
  Estilos animados de legenda ainda ficam para outra etapa.

Escolha uma faixa de fala se houver áudio sobreposto. Cada análise aceita até
10 minutos de fala em até 40 clipes. O navegador extrai trechos WAV mono de até
45 segundos e envia somente esses trechos à OpenAI. A transcrição usa
`whisper-1`; a comparação e a tradução usam o modelo do copiloto. Para análise
de pausas, a etapa mantém margem antes e depois das palavras, mesmo dentro de
frases longas. A escolha entre tomadas usa a fala transcrita e não mede
qualidade visual. Respirações audíveis e retomadas sem repetição textual
podem exigir edição manual.

Os cortes aceitos fecham os intervalos em todas as faixas. Faixas bloqueadas
impedem ajustes que as afetem. Legendas existentes são preservadas, e a
sobreposição precisa ser resolvida antes de inserir novas legendas. Use
**Desfazer** para reverter a etapa inteira. O MP4 local continua limitado a
cortes e áudio sincronizado. As legendas ficam na prévia, no projeto e em
SRT/VTT para exportação separada.
