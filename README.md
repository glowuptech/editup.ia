# Frameflow AI — base do MVP

Editor de vídeo assistido por IA, com orientação para vídeos verticais, horizontais e longos. Base Next.js/React para iniciar no Codex. O layout preserva o protótipo aprovado: biblioteca à esquerda, chat e propriedades/código no meio, preview na direita ocupando toda a altura e timeline compacta somente sob as colunas à esquerda.

## Executar localmente

Pré-requisitos: Node.js 20+, npm e FFmpeg/ffprobe no PATH (para exportar MP4).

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
- Aba Dropbox e adaptador inicial de listagem/paginação server-side (`lib/dropbox.mjs`), sem OAuth ou acesso real ainda.

A sessão local não tem persistência em nuvem. O estado inicial é uma demonstração; inicie um projeto vazio antes de importar suas mídias reais. A primeira versão do renderizador é um teste local (150 MB de upload e 600 segundos por padrão); não publique esta rota sem autenticação, quotas, armazenamento privado, fila, isolamento e proteção contra abuso. O objetivo para vídeos longos é processamento assíncrono com proxies, não fazer upload de todos os arquivos por FormData.

## Dropbox nativo (próxima etapa)
1. Criar app no Dropbox Developer Console. Para pastas preexistentes da GlowUp, avaliar Full Dropbox; restringir o workspace às raízes escolhidas pelo usuário. Não importar arquivos automaticamente.
2. OAuth Authorization Code com state, PKCE quando aplicável, acesso offline e tokens criptografados no backend. Nunca compartilhar tokens com o chat ou frontend. Escopos iniciais: account_info.read, files.metadata.read, files.content.read. Escrita futura: files.content.write e demais escopos estritamente necessários à operação autorizada.
3. Implementar endpoints autenticados para iniciar/retornar OAuth, desconectar, listar pastas, selecionar raízes, buscar arquivos e importar por job. Validar membro do workspace, conexão, namespace e raiz em toda requisição; nunca confiar no path recebido do navegador.
4. Indexar IDs, revisões, hashes e paths; transferência via streaming para cache privado, gerar proxies e miniaturas, usar revisão fixa na timeline. Referências e identidade visual vinculadas por cliente.
5. Sincronização incremental por cursor e webhooks verificados; backoff em 429, refresh em expiração, reconciliação de mudanças. Não alterar a mídia original nem substituir revisões automaticamente.
6. Exportação opcional para pasta Dropbox escolhida, upload por sessão para arquivos grandes, permissões explícitas e versionamento.
7. Testes com conta autorizada, paginação, isolamento por cliente, revogação e arquivos reais.

Não há credenciais neste projeto. Configure as variáveis de ambiente do OAuth apenas após implementar o fluxo real.

## Versões locais

Use **Projetos locais → Salvar versão** antes de sair. Cada versão inclui a sequência, o cursor, a seleção, os templates instalados e uma cópia da biblioteca em IndexedDB. Abra pelo mesmo navegador, perfil e origem. Cada gravação consome espaço adicional. Guarde os originais separadamente. O chat e o histórico de desfazer são temporários. **Novo** limpa a sessão ativa e mantém as versões salvas.

Para reproduzir a validação, execute `npm ci`, `npm test`, `npm run build` e `npm start`. Em outro terminal rode `python tests/smoke.py` com Playwright para Python, Chromium em /usr/bin/chromium e FFmpeg instalado. O teste usa um perfil temporário e verifica importação, gravação, recarga, abertura, exportação e exclusão.

## Continuidade com v0

Use a base Next.js existente. Para a próxima rodada visual, refine o diálogo de versões em components/Projects.jsx e os estilos em app/globals.css. Preserve os callbacks onOpen, onSaved e onClose, o acesso por teclado e os avisos de armazenamento. Mantenha a prévia à direita e a timeline abaixo dos painéis de edição. Preserve o comportamento de components/Editor.jsx e os contratos de lib/projects.mjs e lib/timeline.mjs. Valide os fluxos acima depois de integrar mudanças. Use dados de teste. Mantenha a rota de renderização restrita ao desenvolvimento local até implementar autenticação e isolamento.
