# EditUp.IA com montagem editorial

**Novo incremento AI-first experimental:** [guia do motor local independente da timeline](docs/AI-FIRST-MIGRACAO.md). O fluxo anterior continua disponível.

Extraia o projeto, use Node.js 22 ou superior e execute `npm ci`. Configure `OPENAI_API_KEY` no servidor, por exemplo em `.env.local`. O modelo padrão pode ser configurado por `EDITUP_OPENAI_MODEL`. Inicie com `npm run dev` e abra o endereço indicado no terminal. O renderer precisa de FFmpeg, FFprobe e Chromium. Para usar um Chromium já instalado, configure `EDITUP_CHROMIUM_PATH` com o caminho do executável.

Importe os arquivos na biblioteca, abra **AutoEdit com IA**, informe o briefing e escolha o modelo multimodal com suporte à API Responses e a saídas estruturadas. A transcrição usa Whisper com tempos por palavra. O modelo de direção analisa amostras de cada trecho, escolhe a sequência e pode indicar uma imagem de cobertura sobre a voz de outro take. O limite opcional de duração é um teto em segundos. A aplicação pode devolver uma edição mais curta para preservar a fala.

Com **Exportar MP4 após a revisão** marcado, o editor renderiza o arquivo e inicia o download. Se a exportação falhar, consulte a mensagem no resultado e use o comando de exportação da timeline para tentar novamente. Ao substituir uma timeline, a versão anterior fica em Projetos. Para ajustar texto, transição, cor ou keyframes de clipes específicos, selecione-os na timeline e marque **Ajustar somente os clipes selecionados** no copiloto.

A interpretação visual usa duas amostras por trecho. A análise e a transcrição ficam em cache local no navegador. O planejamento aceita até 600 trechos. O render usa, por padrão, até 600 segundos e 150 MiB de mídia, além dos limites de clipes e de carga do projeto. A revisão técnica verifica a timeline, os fluxos do MP4 e sua decodificação. A adequação narrativa depende do material e do briefing.

Para verificar a instalação, execute `npm test` e `npm run build`. Os testes de render geram mídias sintéticas e precisam das mesmas ferramentas da exportação. Os documentos de auditoria fornecidos com o ZIP descrevem a versão anterior. O README original segue abaixo.

---

# Pacote de auditoria — motor do EditUp.IA

## Escopo e proveniência

Este pacote reúne código do checkout `glowuptech/editup.ia`, branch `main`, commit `e863c0be48fdcae1ec42cca10a45baccb803c3fc` (HEAD observado durante a coleta), junto com testes relacionados, templates versionados, skills encontradas no repositório, manifesto/lockfile de dependências e documentação técnica criada para esta auditoria. O código-fonte foi copiado sem alterações e preservando caminhos relativos. Os documentos analíticos distinguem evidência do código, hipóteses e itens que precisam de teste em mídia real.

O arquivo foi preparado para inspeção independente; não é um build nem uma exportação de mídia. Não contém `node_modules`, `.next`, vídeos do usuário, `.env*`, tokens ou chaves. `package.json` e `package-lock.json` foram mantidos para reconstruir as dependências declaradas. As dependências privadas/variáveis não são copiadas.

## Começar a leitura

1. Leia `ARQUITETURA-ATUAL.md` e `FLUXO-DE-EXECUCAO.md`.
2. Leia `INSTRUCOES-DA-IA.md`, `SKILLS-E-FERRAMENTAS.md` e compare prompts declarados com chamadas reais.
3. Use `MAPEAMENTO-DE-ARQUIVOS.md` para navegar por responsabilidades e `PROBLEMAS-CONHECIDOS.md` / `DIAGNOSTICO-TECNICO.md` para a lista de hipóteses auditáveis.
4. Consulte os testes incluídos para contratos esperados. Testes unitários não substituem reprodução em vídeo/áudio real.

## Mapa rápido

- Agente com ciclo modelo-ferramentas: `lib/agent/`, `/app/api/agent/`.
- AutoEdit: `lib/autoedit/`, `/app/api/autoedit/`, interface em `components/editup/autoedit-dialog.tsx`.
- Edição segura da timeline: `lib/engine/`, `lib/timeline.mjs`, `lib/editup/store.tsx`.
- Skills dinâmicas: `skills/`, `lib/skills/`, `app/api/skills/`, `app/api/agent/tool/`.
- Templates e composição: `templates/`, `lib/templates/`, `lib/composition/`, `remotion/`, `lib/editup/remotion-export.mjs`.
- Exportação: `app/api/export/route.js`, `lib/export.mjs`, `lib/editup/remotion-export.mjs`.

## Estado observado e limitações de leitura

A pasta versionada `skills/` contém `video-editing`, `storyboard` e `rea-video`. O diretório de skills instaladas em `.editup/skills` estava vazio na máquina de coleta; estados de skill são runtime e não versionados. Logo, não é possível afirmar que outro ambiente de produção não tenha skills instaladas fora do checkout.

As rotas, módulos e testes listados no ZIP foram selecionados por associação com IA, timeline, AutoEdit, análise de mídia e render. Arquivos de build, dependências instaladas e conteúdo de mídia foram deliberadamente excluídos. Este pacote não altera o aplicativo.
