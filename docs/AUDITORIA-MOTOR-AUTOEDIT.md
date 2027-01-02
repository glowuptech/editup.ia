# Auditoria técnica e funcional do motor AI-first do EditUp.IA

- **Data da auditoria:** 2 de janeiro de 2027
- **Código auditado:** `glowuptech/editup.ia`, branch `main`, commit `0aff9ddeab213c72e53a5d519251e1750e9d3ed5`
- **Escopo:** código, testes existentes, configuração Vercel disponível, interface de Production e Preview local. Nenhuma inferência paga, edição com vídeo de cliente, migration, alteração de variável de ambiente ou correção do aplicativo foi executada.

## 1. Resumo executivo

**Resposta à pergunta central: parcialmente.** Existe um pipeline AI-first que pode planejar cortes a partir de transcrição e renderizar sem ler nem alterar a timeline ativa. Porém, ele é um modo experimental separado do AutoEdit padrão; o diretor da modalidade web só recebe transcrições e seleciona trechos existentes, não analisa a imagem, não escolhe/executa skills e não cria motion graphics. O resultado web atual é uma sequência de cortes, um MP4 e uma projeção limitada de timeline — não uma edição profissional completa com composição, revisão audiovisual abrangente e autocorreção.

**Não há evidência suficiente para declarar o motor pronto para edição autônoma profissional em Production.** O deployment Production serve a interface e o painel AI-first abre, mas a execução real em Vercel está bloqueada por configuração ausente: `EDITUP_AI_FIRST_USER_IDS` impede acesso de qualquer conta ao fluxo cloud, e `EDITUP_CHROMIUM_PATH` impede o render Remotion cloud. O deployment Vercel Preview está `Ready`, porém a navegação de teste é redirecionada para SSO e o conteúdo protegido não pôde ser verificado interativamente.

Há também um **risco alto de abuso de custo/recursos**: as rotas legadas que transcrevem, analisam, planejam, fazem revisão visual e exportam usam checagem de origem e rate limit em memória, mas não verificam uma sessão/usuário no servidor. A checagem de `Origin` não é autenticação. O teste de autorização existente cobre `/api/ai-first/plan` e `/api/ai-first/render`, não as rotas pagas legadas.

A suíte registrada no commit auditado passou **248 de 250 testes**, com **0 falhas** e **2 ignorados**, ambos dependentes de Chromium configurado para render Remotion real. Os testes incluem vídeo sintético e mocks para contratos/modelos; não substituem edição com mídia licenciada real, Whisper real, inferência paga autorizada nem homologação Vercel. Nenhuma chamada paga foi feita nesta auditoria.

### Parecer executivo

| Área | Parecer |
|---|---|
| AI-first independente da timeline | Parcialmente implementado na modalidade web; o AutoEdit padrão ainda opera sobre a timeline viva. |
| Autonomia editorial | Limitada a seleção/ordenação de candidatos, especialmente na modalidade cloud. |
| Skills e ferramentas | Runtime estático e local disponível; seleção dinâmica de skills não faz parte do fluxo web AI-first. |
| Motion graphics | Há templates e um adapter experimental, mas ele não está conectado ao render cloud. |
| MP4 / revisão pós-render | Validação técnica e detecção de preto existem; revisão semântica é amostral e limitada. |
| Deploy Vercel | UI verificada; execução AI-first web bloqueada por configuração e limites de transporte. |
| Segurança de rotas pagas | Falha de autorização nas rotas legadas; requer correção antes de expor publicamente. |
| Prontidão para Production | **Não aprovada para anunciar edição autônoma profissional.** |

## 2. Escopo, fonte de referência e limites

O pedido menciona `EditUp.IA_Arquitetura_Tecnica_AI-First.docx`; esse arquivo não está no checkout. O documento de produto/arquitetura disponível e usado como referência foi `docs/Blueprint_Editor_de_Video_IA.docx`, versão 1.1, datado de 25/12/2026. Ele especifica timeline canônica, edição não destrutiva, workers/fila, Supabase, Remotion/FFmpeg, jobs duráveis e validação progressiva de mídia longa. Também registra que a licença comercial do Remotion, binários/codec FFmpeg e ativos precisam ser confirmados.

O blueprint não fornece prioridade individual para os 15 repositórios enumerados no pedido; ele define fases de produto (prova técnica, MVP, montagem, pós-produção, extensibilidade, projetos longos e produto avançado). A tabela de referências abaixo não inventa prioridades ausentes.

A auditoria é de código e evidências observáveis. Não havia vídeo real de cliente fornecido; não foram executados os testes de 30 s, 3 min e 10 min com fala portuguesa real, nem benchmark de 5/30/60 minutos citado pelo blueprint. Não foi consultado banco compartilhado nem alterado armazenamento. A revisão não declara inferência real só porque o cliente/API está implementado.

## 3. Arquitetura atualmente executada

O aplicativo tem **dois fluxos diferentes** sob o mesmo diálogo:

```mermaid
flowchart TD
  U[AutoEdit no editor] --> M{Modo inicial: AutoEdit atual}
  M -->|padrão| L[runAutoEdit no navegador]
  L --> A[Decodifica áudio e extrai silêncios]
  A --> T[/api/autoedit/transcribe]
  L --> V[/api/autoedit/observations: até 20 quadros amostrados]
  L --> S[/api/autoedit/sequence: seleção e ordem de takes]
  L --> P[planner determinístico: cortes, captions, gráficos e áudio]
  P --> C[/api/autoedit/creative: decisões visuais estruturadas, opcional]
  C --> R[Revisão humana do plano]
  R -->|aprovar| E[applyPlan / motor e estado da timeline ativa]
  E --> Q[reviewAndFix: revisão estrutural limitada]
  Q --> X[/api/export: Remotion, validação técnica e revisão visual opcional]
  X --> D[MP4 baixado; correções de posição podem provocar novo render]

  M -->|usuário seleciona AI-first web| W[AIFirstCloud]
  W --> C1[Seleciona vídeos importados, briefing e consentimentos]
  C1 --> C2[Browser speechAudio: até 8 chunks WAV de 45 s]
  C2 --> T
  C2 --> P1[/api/ai-first/plan: diretor recebe briefing, texto e tempos]
  P1 --> P2[Escolhe/ordena IDs de cortes existentes; sem frames ou código]
  P2 -->|consentimento separado| R1[/api/ai-first/render: upload dos originais]
  R1 --> R2[Hash + FFprobe + manifesto]
  R2 --> R3[Remotion em função Vercel, se Chromium estiver provisionado]
  R3 --> R4[FFprobe + decodificação completa + blackdetect]
  R4 --> R5[Retorna MP4 + timeline de cortes; projeto ativo permanece intacto]
  R5 --> R6[Download ou novo projeto de revisão IndexedDB]

  N[AI-first local: componente separado] --> N1[Worker loopback 127.0.0.1:4317]
  N1 --> N2[Whisper/Python local configurados pelo operador]
  N2 --> N3[runAutonomousEdit → runEditJob → FFmpeg]
  N3 --> N4[MP4 + state/QA/timeline em arquivos do workspace]
```

### Fluxo padrão: `AutoEdit atual`

`components/editup/autoedit-dialog.tsx:84` inicia `engineMode` como `existing`; o usuário precisa mudar explicitamente para `AI-first web` (`:339-345`). O caminho padrão chama `runAutoEdit` (`lib/autoedit/client.mjs:219`), lê mídia de `ed.media`, analisa áudio e frames, obtém uma sequência por endpoint/modelo, monta um plano majoritariamente determinístico, pede aprovação do plano antes de aplicar e usa o motor sobre a timeline aberta. O código pode exportar e solicitar revisão visual depois (`autoedit-dialog.tsx:177-219`; `lib/editup/export.ts:6`; `app/api/export/route.js:8-34`). Portanto, esse fluxo tem IA e exportação, mas não é independente da timeline/UI.

### Fluxo AI-first web

`components/editup/ai-first-cloud.tsx:30-152` é separado do fluxo padrão. No modo briefing, o browser decodifica áudio, chama a rota de transcrição, e o diretor recebe briefing, transcrição e tempos, não arquivos de vídeo ou frames (`lib/ai-first/cloud-director.mjs:72-104`; `lib/ai-first/director.mjs:9-31`). O modelo só pode devolver IDs de cortes existentes; validação impede IDs inventados e duração acima do teto. O render cloud valida os bytes reais e gera MP4/timeline após o render (`lib/ai-first/cloud-render.mjs:60-129`). O diálogo não modifica a timeline atual; a revisão é importada como projeto separado.

### Modalidade local não conta como solução web

`components/editup/ai-first-local.tsx:30-53,125` só habilita worker em origem HTTP localhost. O worker usa raiz de arquivos local, Python/Whisper/checkpoint provisionados pelo operador e FFmpeg (`lib/ai-first/worker/index.mjs:82-191`, `lib/ai-first/media/whisper.mjs:215`). Essa modalidade não é usada para atender Vercel e não foi considerada evidência de conformidade web.

## 4. Comparação com o blueprint AI-first

| Princípio do pedido/blueprint | Implementação observada | Diferença material |
|---|---|---|
| IA analisa fala e contexto visual | O AutoEdit padrão amostra frames e usa transcrição; o diretor AI-first cloud recebe só briefing/transcrições/tempos. | O modo promovido como AI-first web não recebe conteúdo visual; não pode decidir visualmente sobre takes ou motions. |
| IA escolhe ferramentas/skills conforme o trabalho | Cloud usa uma chamada estruturada de diretor; `runEditJob` registra um adapter fixo `media.cut`. | Não há seleção dinâmica/executável de tools/skills no fluxo cloud. |
| Pipeline headless no ambiente web | O `cloudRender` é independente do estado de timeline após receber manifesto e arquivos. | O caminho local headless é funcional em código, mas Vercel cloud está bloqueado por allowlist e Chromium ausentes. |
| Jobs/fila, progresso real, retry, recuperação e retomada | Cloud é POST síncrono com `maxDuration=300`; worker local mantém mapa de jobs em memória e um job ativo. | Não há fila durável/resume de job após reinício no fluxo web; cancelamento durante Remotion não interrompe o renderer legado. |
| Motion contextual, export fiel | AutoEdit padrão pode usar catálogo de templates; adapter AI-first aprova 4 templates com hash pinado. | `buildApprovedMotionFormData`/`renderApprovedMotionProject` não são chamados por `/api/ai-first/render`; manifesto cloud só contém assets e cuts. |
| Quality Engine sobre o MP4 | Remotion valida streams/duração/áudio e decodifica; `blackdetect` sinaliza segmentos pretos. A revisão visual legada amostra até 12 frames e pode sugerir posição de overlays. | Não há revisão completa de narrativa, áudio, sincronismo perceptual, legibilidade em todo o vídeo ou autocorreção geral. A rota cloud só sinaliza revisão; não corrige. |
| Manifesto canônico completo e reversível | `lib/ai-first/manifest.mjs:1-48` é versionado, frame-aligned e seguro; `timeline-bridge.mjs:5-28` projeta cuts após o render. | v1 não representa títulos, efeitos, captions, áudio/mixagem, keyframes, transições ou código; import é de mão única e só aceita duas tracks/cuts. |
| Timeline como revisão posterior | AI-first web renderiza antes e pode criar projeto separado; AutoEdit atual aplica plano à timeline viva. | A independência existe apenas no modo experimental; o botão/modal padrão continua sendo timeline-first. |
| Upload/storage e processamento de mídia profissional | Remotion usa filesystem temporário de função, multipart request/response e limites pequenos. | Não há upload resumível em Blob nem processamento durável em worker; não atende o blueprint de projetos longos. |

## 5. Matriz de aceitação e percentuais

Cada requisito A01-A12 recebe peso igual (1). Para **implementação**, 1 = fluxo completo, 0,5 = parcial, 0 = ausente. Para **validação funcional**, 1 = fluxo real representativo validado, 0,5 = evidência técnica parcial/sintética, 0,25 = contrato/unit test sem execução real do caminho, 0 = nenhuma evidência. Código presente, teste com mock, UI visível ou status `Ready` não contam como prova do produto completo.

| ID | Critério | Status | Implementação | Validação | Evidência e limite |
|---|---|---:|---:|---:|---|
| A01 | Headless: MP4 e manifesto sem timeline visual | BLOQUEADO POR INFRAESTRUTURA | 0,5 | 0,5 | `runEditJob` é headless e teste pipeline renderiza mídia sintética com FFmpeg e router mock; o render Remotion cloud real foi ignorado e Production não tem Chromium. |
| A02 | Cortes/retakes certos sem cortar palavras | PARCIALMENTE IMPLEMENTADO | 0,5 | 0,25 | Diretor seleciona candidatos transcritos e valida IDs/duração; testes usam respostas simuladas. Sem fixture humana anotada, Whisper/LLM real ou validação de bordas em fala real. |
| A03 | Continuidade sem preto/lacunas | PARCIALMENTE IMPLEMENTADO | 0,5 | 0,5 | FFmpeg render/decodificação e `blackdetect` são testados em arquivos sintéticos. Não prova ausência de preto involuntário em mídia real; preto intencional e preto interno à origem exigem revisão. |
| A04 | Legendas precisas, sincronizadas e em safe zones | PARCIALMENTE IMPLEMENTADO | 0,5 | 0,25 | Há timestamps por palavra, SRT/VTT e decisões de posição; não houve ASR pago/real nem avaliação de cobertura/legibilidade com vídeo anotado. Cloud AI-first não gera legendas. |
| A05 | Motion real visível no MP4 | IMPLEMENTADO, MAS NÃO INTEGRADO | 0,5 | 0,25 | Quatro templates pinados compilam e desenham pixels em Canvas; teste de MP4 Remotion com overlay foi ignorado por Chromium ausente; adapter não é chamado pelo render AI-first cloud. |
| A06 | Timeline Bridge editável e re-renderizável | PARCIALMENTE IMPLEMENTADO | 0,5 | 0,5 | Projeção, hash de mídia, relink e validação estrutural têm testes. Suporta apenas projeção de cortes; alterações manuais gerais não voltam ao manifesto. |
| A07 | Retomar com segurança após interrupção | PARCIALMENTE IMPLEMENTADO | 0,5 | 0,25 | Worker grava fases/arquivos e testa cancelamento; seu mapa de jobs fica em memória e não reconstrói jobs após reinício. Cloud não tem job durável. |
| A08 | Erros, timeouts, cancelamento, orçamento e retries | PARCIALMENTE IMPLEMENTADO | 0,5 | 0,5 | Há limites de schema, router por chamada, opt-in, timeout e cancelamento; não existe orçamento monetário por usuário/workspace nem retry/resume durável cloud. |
| A09 | Segurança de tools/skills e dados | PARCIALMENTE IMPLEMENTADO | 0,5 | 0,25 | Plan/render AI-first exigem JWT e allowlist; testes cobrem esses endpoints. Rotas pagas legadas e export não verificam sessão; a autorização de transcrição não é coberta pelo teste cloud. |
| A10 | Deploy web Preview e Production | BLOQUEADO POR INFRAESTRUTURA | 0,5 | 0,5 | Production e Preview local exibem a UI; deployment Preview Vercel está Ready mas SSO impede inspeção interativa. O processamento cloud está desabilitado por env ausente. |
| A11 | Licenças e direitos de uso | PARCIALMENTE IMPLEMENTADO | 0,5 | 0,5 | Foi consultado o metadado de licença das 15 referências. Seis retornam `NOASSERTION`; não há integração direta dessas fontes nem varredura completa da árvore de dependências/ativos/modelos. |
| A12 | Paridade Preview/master da mesma revisão | PARCIALMENTE IMPLEMENTADO | 0,5 | 0,25 | Manifesto, render e projeção carregam revision/hash, mas não houve render real Remotion na Vercel nem comparação audiovisual Preview vs MP4 em mídia real. |
| **Total** | **12 pontos possíveis** |  | **6,0 / 12 = 50,0%** | **4,5 / 12 = 37,5%** | **Percentuais de cobertura desta matriz, não nota subjetiva de qualidade ou garantia estatística.** |

## 6. Auditoria das 15 referências técnicas

A licença abaixo é o `spdx_id`/resultado de detecção retornado pelo GitHub durante a consulta. `NOASSERTION` significa que a API não detectou uma licença declarada; não prova que todos os arquivos sejam sem licença. O blueprint não mapeia prioridade para cada repositório. Todos os itens ficaram sem prioridade documental individual; nenhum foi instalado/vendorizado como repositório no aplicativo.

| # | Referência e finalidade | Integração observada no EditUp.IA | Compatibilidade web / pendência | Licença detectada | Prioridade no blueprint |
|---:|---|---|---|---|---|
| 1 | [yt-dlp](https://github.com/yt-dlp/yt-dlp): download de áudio/vídeo por CLI. | Não integrada nem dependência. O app espera mídia importada/autorizada. | CLI local não é adequada para executar em requisição Vercel; não é necessária para upload próprio. | Unlicense | Não atribuída |
| 2 | [openai/whisper](https://github.com/openai/whisper): ASR open source. | O modo web usa a API OpenAI de transcrição; o worker local pode chamar Python `whisper` e checkpoint fornecidos pelo operador, não instala pesos. | Local only para Whisper offline; não valida ASR no Vercel. | MIT | Não atribuída |
| 3 | [kajisho5/ffmpeg-skill](https://github.com/kajisho5/ffmpeg-skill): instruções/skill de edição via FFmpeg. | Não integrada; o app usa seus módulos próprios e binários FFmpeg/FFprobe. | O repo/skill é orientado a ambiente local; não é o adapter de mídia do app. | NOASSERTION | Não atribuída |
| 4 | [WyattBlue/auto-editor](https://github.com/WyattBlue/auto-editor): edição automática por CLI. | Não integrada. `renderCutSequence`/planner próprio não é o mesmo algoritmo. | CLI não está no runtime web; substituição funcional equivalente não foi demonstrada. | Unlicense | Não atribuída |
| 5 | [kurbaitaev/ghost-editor](https://github.com/kurbaitaev/ghost-editor): skill/editor local para vídeos verticais. | Não integrada. | Dependência de ambiente local/Apple Silicon declarada pelo projeto upstream; não atende Vercel sem adaptação. | MIT | Não atribuída |
| 6 | [AgriciDaniel/claude-shorts](https://github.com/AgriciDaniel/claude-shorts): short-form com captions animadas e Remotion. | Não integrada. O app tem seu próprio planner/Remotion. | Referência potencial; não prova montagem de vídeos longos nem integração atual. | MIT | Não atribuída |
| 7 | [heygen-com/hyperframes](https://github.com/heygen-com/hyperframes): composição de vídeo em HTML/JS. | Não integrada; há `remotion`/templates próprios. | Alternativa possível, mas nenhuma comparação ou paridade foi validada. | Apache-2.0 | Não atribuída |
| 8 | [remotion-dev/skills](https://github.com/remotion-dev/skills): skills para agentes Remotion. | Não instalada/integrada; Remotion npm não equivale ao repositório de skills. | Compatibilidade potencial, sem runtime/execução comprovados no AI-first cloud. | NOASSERTION | Não atribuída |
| 9 | [iart-ai/motion-skills](https://github.com/iart-ai/motion-skills): catálogo de skills de motion/video. | Não integrado; há skills Markdown próprias e templates internos. | Skills upstream não podem ser consideradas executáveis no app sem adapter, dependências e revisão. | MIT | Não atribuída |
| 10 | [Barty-Bart/motion-graphics](https://github.com/Barty-Bart/motion-graphics): skills de motion graphics. | Não integrada. | Sem compatibilidade/runtime demonstrado; licença precisa ser revisada antes de copiar conteúdo. | NOASSERTION | Não atribuída |
| 11 | [mattypark/Motion-graphics-skill](https://github.com/mattypark/Motion-graphics-skill): skill para motion/edição local. | Não integrada. | Não é o catálogo/adapter Remotion do app; capacidade local descrita upstream não prova web. | NOASSERTION | Não atribuída |
| 12 | [CloudAI-X/threejs-skills](https://github.com/CloudAI-X/threejs-skills): skills Three.js/WebGL. | Não integrada; não há Three.js no runtime AI-first auditado. | Não aplicável ao editor 2D atual sem requisito de composição 3D. | MIT | Não atribuída |
| 13 | [Impertio-Studio/Three.js-Claude-Skill-Package](https://github.com/FreekHeijting/Three.js-Claude-Skill-Package): pacote de skills Three.js; repositório transferido. | Não integrado. | Mesmo limite do item Three.js; nome upstream redireciona para `FreekHeijting`. | MIT | Não atribuída |
| 14 | [LPengYang/MotionClone](https://github.com/LPengYang/MotionClone): pesquisa/implementação de motion cloning. | Não integrada. | Não é render de edição por cortes; dependências/modelos e licença de dados/weights precisam ser avaliados antes de uso. | NOASSERTION | Não atribuída |
| 15 | [zhuyansen/awesome-claude-video-skills](https://github.com/zhuyansen/awesome-claude-video-skills): catálogo/agregador de skills de vídeo. | Não integrado como catálogo nem como runtime. | Referência de descoberta, não implementação funcional do app. | NOASSERTION | Não atribuída |

**Síntese:** a implementação usa `@remotion/*`, FFmpeg/FFprobe, `mediabunny` e adapters próprios. Isso é substituição/implementação interna em alguns casos, não integração desses 15 repositórios. Antes de copiar código, templates, assets ou modelos de qualquer referência, conferir licença por arquivo, dependências, pesos e termos comerciais. O blueprint ainda marca como pendente validar a licença comercial/automação Remotion e a build/codec FFmpeg.

## 7. Testes e evidências executadas

### Suíte automatizada

Na execução registrada no commit auditado, `npm test` chamou `node --test tests/*.test.mjs`: **250 testes, 248 pass, 0 fail, 2 skipped, 48,4 s**. Os dois testes de render Remotion real são condicionados a `EDITUP_CHROMIUM_PATH`:

- `tests/ai-first-cloud-render.test.mjs`: render real via Remotion, pixels/ordem/áudio e projeção de origem; skipped porque Chromium do servidor não está configurado.
- `tests/ai-first-motion.test.mjs`: MP4 real com pixels de overlay, vídeo e áudio; skipped sob a mesma condição.

Evidência que passou, com limites explícitos:

- `tests/ai-first-pipeline.test.mjs`: FFmpeg produz MP4 de mídia sintética, timeline e relatório; o router de seleção é mockado, portanto não prova decisão real de IA.
- `tests/ai-first-cloud-render.test.mjs`: bytes de `File` são hasheados, FFprobe distingue vídeo com/sem áudio, valida cuts e rejeita paths/arquivos inválidos; o teste confirma que a falta de Chromium falha fechada com 503.
- `tests/ai-first-cloud-routes.test.mjs`: chamadas sem usuário são negadas para plan-info/plan/render; não testa `/api/autoedit/transcribe`, observations, sequence, creative ou `/api/export`.
- `tests/ai-first-motion.test.mjs`: templates aprovados são verificados por hash e desenham pixels Canvas em tempos diferentes; isso não substitui um MP4 Remotion renderizado.
- `tests/ai-first-bridge-import.test.mjs`: valida hash/relink de mídia e rejeita timeline alterada; cobre a projeção de cortes restrita.
- `tests/ai-first-worker.test.mjs` e `tests/ai-first-skills.test.mjs`: exercitam loopback, token/origem/path, cancelamento, limites de artefatos e capabilities do runtime local.

### Preview e Production

| Ambiente | Evidência | Resultado e alcance |
|---|---|---|
| Production `https://editup-ia.vercel.app` | Deployment Vercel `dpl_5tW3867mtnmQXjJyxJJgcEzu2y3X`, target `production`, `Ready`; browser abriu EditUp, AutoEdit e o painel AI-first. | **UI validada**. Não foi feita sessão Supabase nem chamada de API, transcrição, render ou inferência paga. |
| Preview local v0 `http://localhost:3000` | Serviço registrado `preview`, port 3000, ficou saudável após reinício; browser abriu o mesmo painel AI-first. | **UI validada**, não o backend cloud/Remotion. O primeiro carregamento retornou 500 com `ENOENT .next/routes-manifest.json`; reiniciar o serviço existente recuperou a página. O dev overlay reportou mismatch de atributo `data-__ab-ci` injetado pelo browser de teste e um erro GSI/FedCM de rede; não houve evidência de falha no fluxo AI-first em Production. |
| Vercel Preview `https://editup-lfdt0147s-contato-2066s-projects.vercel.app` | `vercel inspect`: deployment `dpl_H9M2og7Ey4TFevD7Mw5HAmZWcT2e`, target `preview`, status `Ready`; branch `ai-first/incremento-01`, commit `e45d527e16faeee5e6329bba0622a59786c0eaf6` na listagem de deployments. | **Bloqueado por SSO para verificação interativa**: browser redirecionou a `vercel.com/login`; não declaramos a UI nem as rotas do deployment como aprovadas. |

Depois da consulta ao Preview, o bypass temporário foi revogado com autorização explícita. A leitura de proteção do projeto confirmou `ssoProtection.deploymentType=all_except_custom_domains` e `protectionBypass={}`; SSO permanece ativo e não houve alteração permanente de proteção.

### Chamadas pagas e mídia real

Nenhum request foi enviado a OpenAI/Anthropic durante os checks visuais; o browser só abriu a interface e selecionou o modo. Não foi enviado vídeo de cliente e nenhum teste de qualidade editorial foi executado com arquivo real autorizado. Os testes sintéticos medem contratos/decodificação, não “profissionalismo” da edição.

## 8. Achados críticos e riscos

### R1 — Alto: endpoints pagos legados sem autenticação de usuário

**Evidência:** `lib/openai/route.mjs:51-70` valida origem e rate limit em memória; não valida sessão Supabase nem identidade/ACL. `app/api/autoedit/transcribe/route.js:12`, `app/api/autoedit/sequence/route.js:33`, `app/api/autoedit/observations/route.js:15`, `app/api/autoedit/creative/route.js:64` usam esse padrão e podem invocar provedores com chave server-side. `/api/export` também chama apenas `guardRequest` (`app/api/export/route.js:8-9`); com `visualReview=1`, o renderer ainda pode chamar o modelo (`lib/autoedit/rendered-review.mjs:82-101`).

**Impacto:** same-origin não é autorização; um cliente HTTP fora do browser também pode enviar cabeçalhos. Os limites por processo/IP não são cota durável por usuário. Isso pode permitir consumo não autorizado de inference e capacidade de render; transcrições/imagens enviadas ao provedor também não estão vinculadas no servidor a um usuário autenticado. No AutoEdit padrão, clicar em “Editar com IA” inicia chamadas pagas e `autoExport` começa ativo, podendo acionar também a revisão visual; não há confirmação de custo/dados tão explícita quanto no modo AI-first web. Nenhuma tentativa ou chamada paga foi feita para reproduzir.

**Lacuna de teste:** `tests/ai-first-cloud-routes.test.mjs:5-12` valida somente `plan`/`render` AI-first. O endpoint de transcrição usado pelo AI-first cloud não está incluído nessa prova de negação anônima.

**Correção proposta, não aplicada:** exigir sessão verificada e autorização de recurso nas rotas pagas/export, aplicar limite de chamadas/tokens/bytes por usuário e workspace no servidor, e testar que chamadas anônimas e fora da cota não chegam ao provedor.

### R2 — Bloqueador: o AI-first cloud está fechado para usuários e sem renderer provisionado

`lib/ai-first/cloud-auth.mjs:5-19` retorna 403 quando `EDITUP_AI_FIRST_USER_IDS` está vazio. `lib/ai-first/cloud-render.mjs:92-98` retorna 503 se `EDITUP_CHROMIUM_PATH` não aponta para Chromium executável. A listagem de variáveis Vercel (Production, Preview e Development) contém OpenAI/Supabase e storage, mas **não contém** `EDITUP_AI_FIRST_USER_IDS`, `EDITUP_CHROMIUM_PATH` nem `ANTHROPIC_API_KEY`. Portanto a UI abrir não significa que um usuário autorizado consiga planejar/renderizar; sem os dois primeiros requisitos o caminho cloud não conclui. Nenhuma variável foi alterada nesta auditoria.

### R3 — Bloqueador de escala: render dentro de função síncrona e transporte minúsculo

`components/editup/ai-first-cloud.tsx` e `lib/ai-first/cloud-client.mjs:9-50` limitam mídia selecionada a 3,65 MB e oito chunks de transcrição de 45 s (no máximo 360 s agregados de áudio, apesar do campo de duração permitir 600 s). `/api/ai-first/render` limita corpo/resposta a 3,8 MB (`app/api/ai-first/render/route.js:7-33`); a rota é síncrona, `maxDuration=300`, sem fila ou storage de objeto. O blueprint prevê upload resumível e workers/jobs duráveis; o atual caminho web não atende essa arquitetura nem vídeos comuns longos em qualidade de produção.

### R4 — AI-first cloud não inclui motion, revisão audiovisual ampla nem autocorreção

O manifesto `v1` contém `format`, `assets` e `cuts`. O diretor de cloud recebe apenas texto e tempos e documenta que não verifica a mídia (`cloud-director.mjs:104`). A API render não aceita `motions`; a busca no repositório encontrou `buildApprovedMotionFormData`/`renderApprovedMotionProject` somente na implementação e testes do adapter, sem chamada pelo cloud renderer. O AI-first cloud faz decode técnico e `blackdetect` (`cloud-render.mjs:92-129`) e retorna sinal de revisão, não correções. No AutoEdit padrão, `reviewRenderedVideo` amostra até 12 quadros e pode reposicionar alguns overlays; não inspeciona o vídeo inteiro, áudio, sync perceptual ou narrativa (`rendered-review.mjs:19-48,71-112`).

### R5 — O nome “AI-first” ainda é um modo experimental, não a porta de entrada padrão

`engineMode` começa em `existing` (`autoedit-dialog.tsx:84`); `AI-first web` é opt-in por um botão dentro do diálogo (`:339-345`). O modo padrão é mais rico visualmente, mas aplica operações ao estado/timeline ativo e exige revisão humana. O modo cloud evita mutar a timeline, porém faz apenas seleção de cortes por transcrição e limita severamente ingest/render.

### R6 — Estado, retomada e reversibilidade ainda não formam job durável web

`runEditJob` grava manifesto, observações, status, QA, timeline e artefato em disco local (`lib/ai-first/job.mjs:10-87`); `startLocalWorker` mantém `jobs`/um `active` em memória. O estado no filesystem não é reconstruído automaticamente após reinício. O endpoint cloud não cria registro persistente de job: aguarda render em uma requisição e devolve multipart. No AI-first web, a timeline importada vira um projeto de revisão separado em IndexedDB (`components/editup/ai-first-cloud.tsx:100-110`; `lib/editup/persistence.ts:20,38-42`), não um histórico durável de job compartilhado entre dispositivos.

### R7 — Remotion comercial e FFmpeg ainda exigem confirmação de licença

O blueprint registra que a licença Remotion/automação varia conforme uso/organização e manda confirmar termos comerciais vigentes, além das obrigações de FFmpeg/codecs. Não encontrei evidência documental de licença/contrato; isso permanece pendente, sem assumir violação ou conformidade.

## 9. Funcionalidades parcialmente implementadas

- **Director:** sequência legado recebe transcrições e descrições/amostras visuais; cloud director só seleciona IDs de candidatos textuais e declara que não viu o vídeo. Não há uma estratégia narrativa unificada ponta a ponta.
- **Planner e cuts:** `buildPlan` compõe intervalos, captions, gráficos e áudio a partir de heurísticas/templates; a sequência de modelo usa schema e IDs existentes. Isso é mais seguro que geração arbitrária de código, mas não equivale a editar qualquer conteúdo/briefing com autonomia editorial ampla.
- **Transcrição:** web usa OpenAI API com timestamps por palavra; local worker pode usar checkpoint OpenAI Whisper, mas exige Python, pacote e modelo instalados manualmente. Não foi executado ASR real nesta auditoria.
- **Motion:** quatro templates AI-first (`callout`, `highlight-ring`, `comparison`, `progress-bar`) têm hash pinado e Canvas real; o adapter não está no fluxo render cloud e o teste MP4 foi ignorado sem Chromium.
- **Revisão e autocorreção:** o AutoEdit padrão compara plano/timeline, identifica alguns cortes em palavras/ausência de captions/volumes/gaps e, após export, pode sugerir posição para overlay. A modalidade cloud somente valida mídia/render e sinaliza preto; autocorreção audiovisual do resultado não está implementada ali.
- **Timeline Bridge:** `projectTimeline` gera tracks/clips de corte com vínculo A/V após o render; `bridge-import.mjs` confere SHA-256, metadados e arquivo original. Só aceita duas tracks sem markers e não preserva a totalidade de effects, captions, music, transitions ou keyframes.
- **Skills:** `lib/ai-first/skills/runtime.mjs:5-6,119-173` implementa `createSkillRuntime`, um dispatcher de código confiável no processo Node, com capacidades e receipts; o job registra uma skill fixa `media.cut` (`lib/ai-first/job.mjs:44-62`). Não é sandbox de sistema operacional nem seleção dinâmica pelo AI-first cloud.
- **VFR, frames e mixagem:** o manifesto aceita FPS inteiros `[24,25,30,50,60]`; não encontrei prova de conversão robusta de PTS VFR/23.976/29.97 em material longo nem de loudness/sync perceptual em export de cliente.

## 10. Funcionalidades ausentes para a promessa solicitada

1. AI-first web habilitado para usuários autorizados e Chromium de servidor realmente provisionado.
2. Processamento em fila/worker remoto durável, com estado consultável, retomada após restart, cancelamento cooperativo durante render, idempotência e progresso persistente.
3. Upload resumível/privado e entrega de artefatos via storage; transporte atual de poucos megabytes não substitui isso.
4. Análise visual de vídeo no modo cloud e direção editorial multimodal baseada em quadros/áudio com evidências rastreáveis.
5. Integração do adapter de motion ao manifesto, director, render cloud e preview; motion personalizado/parametrizado validado em MP4 real.
6. Quality Engine que verifica o MP4 final em áudio e imagem: bordas de palavra, sync A/V, black frames/cortes, clipping/loudness, captions/safe zones, narrativa e fidelidade ao briefing; autocorreção limitada, rerender e nova prova.
7. Manifesto canônico completo e round-trip após edição manual; atual v1 é manifesto de cortes.
8. Fixtures anotadas de fala portuguesa e testes da UX integrada para 30 s, 3 min, 10 min, VFR, codecs e 16:9/9:16. O blueprint também exige validação progressiva de 5/30/60 min.
9. Autorização e cotas server-side para todas as rotas que consomem API paga ou CPU de render.
10. Auditoria automatizada de licenças para dependências transitivas, binários, codecs, fonts, assets e pesos de modelo; revisão de uso comercial do Remotion.

## 11. Dependências da timeline

**O backend cloud não precisa da timeline ativa para executar os cortes depois que recebe manifesto e arquivos.** `cloudRender` valida entrada, cria DTO Remotion e só depois projeta a timeline (`lib/ai-first/cloud-render.mjs:60-129`; `timeline-bridge.mjs:5-28`). Esse é um ponto forte e comprovável do desenho.

Limites dessa independência:

- A interface ainda obtém mídia, dimensões e FPS do `useEditor` e exige que os vídeos estejam na biblioteca; não há uma API de job web independente da sessão do editor.
- A modalidade AI-first local é headless, mas requer serviço local — explicitamente fora do requisito web atual.
- O AutoEdit padrão chama `runAutoEdit({ed,...})`, cria operações e aplica o plano no projeto React/timeline antes de exportar.
- A ponte pós-render só projeta cuts e não cria round-trip geral de edições manuais para o manifesto.

## 12. Limitações de infraestrutura Vercel

- Os deployment endpoints de Preview e Production estavam `Ready`, mas o estado `Ready` só confirma deploy/build; não valida APIs protegidas nem render.
- `EDITUP_AI_FIRST_USER_IDS` ausente resulta em 403 para todas as contas na cloud authorization. `EDITUP_CHROMIUM_PATH` ausente resulta em 503 no cloud render.
- Transporte multipart é limitado a 3,65 MB no cliente e 3,8 MB na rota/resposta; diretor só recebe até oito chunks de áudio de 45 s. A saída não é armazenada por job em storage remoto.
- O `maxDuration=300` reduz duração possível por chamada e não implementa retomada. Não foi medido o limite efetivo do plano Vercel nem consumo de RAM com vídeo real.
- O blueprint prevê workers e fila separados do frontend. A arquitetura web atual ainda compila e executa Remotion dentro de uma função Node de request/response.
- Não há integração com Dropbox/Blob para arquivo grande dentro do AI-first web, apesar de Blob e Dropbox existirem em outros subsistemas do produto.

## 13. Riscos de regressão

1. Ativar `AI-first web` por padrão antes de configurar auth/Chromium deixaria o AutoEdit principal indisponível; manter o modo existente até passar smoke test.
2. Alterar a estrutura do manifesto sem versão nova pode quebrar `timeline.json` antigo e `prepareTimelineProject`.
3. Expandir a ponte para novas tracks sem preservar IDs, hashes e vínculos A/V pode corromper projetos importados.
4. Apertar autorização nas rotas pagas sem mapear os clientes existentes pode quebrar AutoEdit atual, seleção Claude via credencial de browser e export; cada consumidor precisa de teste autorizado e anônimo.
5. Mudar o caminho de Remotion/FFmpeg sem fixture binária e teste de decode pode afetar timebase, áudio, FPS e codecs.
6. Instalar referência de terceiros sem licença e revisão de dependências pode introduzir obrigações comerciais, rede ou execução de código não confiável.
7. Remotion render tests estão skipped; mudança de template sem execução do renderizador não prova paridade no MP4.

## 14. Evidências e arquivos principais

| Responsabilidade | Evidência no código | Teste/resultado | Limite |
|---|---|---|---|
| Porta AutoEdit e modos | `components/editup/autoedit-dialog.tsx:84,132-170,177-238,339-345` | Browser Production e Preview local abriram painel | AI-first web não é o modo inicial; não foi submetido um job |
| UI cloud/consentimento | `components/editup/ai-first-cloud.tsx:30-152` | Screenshot/vídeo QA local e Production | Nenhuma chamada paga nem upload real |
| Limites de candidatos | `lib/ai-first/cloud-client.mjs:9-50` | `tests/ai-first-cloud-client.test.mjs:17-54` | Até 3,65 MB e 8 × 45 s |
| Director e saída de cortes | `lib/ai-first/cloud-director.mjs:72-104`; `lib/ai-first/director.mjs:9-31` | `tests/ai-first-cloud-director.test.mjs`, `tests/ai-first-director.test.mjs` | Tests mockam fetch/provider ou validam contrato; sem inferência real |
| Autorização AI-first | `lib/ai-first/cloud-auth.mjs:5-19`; `app/api/ai-first/plan/route.js:6-20`; `render/route.js:7-34` | `tests/ai-first-cloud-routes.test.mjs:5-12` | Allowlist ausente em Vercel impede usuários reais |
| Ingest/render cloud | `lib/ai-first/cloud-render.mjs:60-129`; `app/api/ai-first/render/route.js:7-33` | `tests/ai-first-cloud-render.test.mjs:33-73` | Remotion real em Vercel não executado; Chromium ausente |
| Job headless/QA | `lib/ai-first/job.mjs:10-87`; `lib/ai-first/media/quality.mjs` | `tests/ai-first-pipeline.test.mjs:19`, `tests/ai-first-media.test.mjs:67-158`, `tests/ai-first-quality.test.mjs:8` | Sintético/router mockado; não demonstra edição editorial real |
| Bridge e manifesto | `lib/ai-first/manifest.mjs:1-48`; `lib/ai-first/timeline-bridge.mjs:5-28`; `bridge-import.mjs` | `tests/ai-first-bridge-import.test.mjs:21-67` | Apenas cortes, duas tracks, relink obrigatório |
| Motion adapter | `lib/ai-first/motion/index.mjs:95-235` | `tests/ai-first-motion.test.mjs:28-147` passou Canvas/hash; render real condicionado a Chromium | Busca de call sites encontrou somente implementação e testes; não integrado ao cloud route |
| Revisão visual legada | `lib/autoedit/review.mjs:7-60`; `lib/autoedit/rendered-review.mjs:19-112`; `lib/editup/remotion-export.mjs:65-145` | testes de safety/renderer na suíte | Amostragem limitada; não é QA audiovisual completo |
| Rotas pagas legadas | `lib/openai/route.mjs:19-70`; `app/api/autoedit/{transcribe,sequence,observations,creative}/route.js`; `app/api/export/route.js:8-34` | testes cobrem schemas/rate limits; ausência de sessão não é testada em todas as rotas | Finding R1: sessão e cotas por usuário ausentes |
| Worker local | `components/editup/ai-first-local.tsx:30-53,125`; `lib/ai-first/worker/index.mjs:82-191`; `lib/ai-first/media/whisper.mjs:148-215` | `tests/ai-first-worker.test.mjs:52-141` | Local-only; não prova deployment web |

### Artefatos visuais do teste

- Vídeo QA do painel AI-first em Production: exibido junto deste relatório; teste não acionou inference.
- Vídeo QA do Preview local: exibido junto deste relatório; teste não acionou inference.
- Deployment Preview Vercel: tela de login/SAML observada; sem acesso autenticado, logo não classificado como aprovado.

## 15. Plano incremental de correção

### P0 — bloquear abuso e viabilizar teste seguro

1. Colocar autenticação Supabase verificada e ACL por usuário/workspace nas rotas pagas e export. Não tratar `Origin` como sessão.
2. Criar orçamento servidor-side por usuário/job (ASR chunks, tokens, render bytes/duração e frequência), incluindo respostas anônimas/abortadas; testar chamada não enviada ao provedor quando bloqueada.
3. Configurar `EDITUP_AI_FIRST_USER_IDS` com UUIDs explicitamente autorizados e provisionar Chromium executável de servidor ou renderer remoto compatível. Não basta definir um caminho para binário inexistente.
4. Não liberar AI-first web publicamente até um usuário autorizado completar plan → upload consentido → MP4 → validação em deployment Preview protegido.

### P1 — provar o fluxo web e o resultado audiovisual

5. Executar Remotion render real em Preview com vídeo próprio/licenciado, registrar tamanho, duração, SHA, streams, decode, blackdetect e frames nas bordas dos cortes.
6. Criar fixtures 30 s/3 min/10 min em português com ground truth de transcript, cuts, áudio, tela preta intencional e marcadores de sync; comparar Planner, preview e MP4.
7. Conectar o motion adapter ao contrato manifest/cloud render ou declarar explicitamente que essa versão é cut-only; validar a composição no MP4 (não apenas Canvas).
8. Revisar o resultado com áudio e imagem em toda a duração/cobertura definida, registrar evidências e não marcar conclusão se revisão estiver indisponível.

### P2 — tornar um serviço operacional

9. Implementar upload direto privado/resumível e armazenamento de artefatos, job durable/queue, retomada após restart, progresso consultável, idempotência e cancelamento real do renderer.
10. Evoluir o manifesto com versões e entidades para captions, audio/mix, motions, transitions, keyframes, origem/revisão e logs de execução; manter migrations versionadas e bridge reversível.
11. Concluir inventário/licenças de pacotes transitivos, binários/codec, fontes, assets e pesos; confirmar contrato comercial Remotion antes do uso contínuo.
12. Promover a modalidade ao botão primário somente após Preview/Production smoke test, security tests anônimo/authorized, budgets, test matrix e aprovação da equipe.

## 16. Critérios de aceite sugeridos

| Correção | Critério objetivo |
|---|---|
| Autorização/custo | Cada rota paga devolve 401 sem sessão, 403 sem ACL e 429/413 ao exceder cota; testes confirmam zero chamadas upstream em cada bloqueio e sucesso autorizado usa o provedor confirmado. |
| Provisionamento web | Em Preview, usuário autorizado pode gerar plan e render sem download local; log/receipt liga request, revision, provider, usage, hash e resultado. |
| Jobs e mídia | Um upload real licenciado é retomável; interromper/reiniciar worker não perde estado; render concluído só é publicado depois de checksum, ffprobe e decode. |
| Cuts/captions | Nos fixtures anotados, cuts não cortam palavra; cobertura captions >=95%; tempos dentro de 1 frame; verificar fonte/PTS e FPS não inteiro/VFR suportado ou rejeitado claramente. |
| Continuidade e sync | Zero frames pretos involuntários na fixture; comparar frames ±2 de cada corte; marcador A/V sincronizado em até 1 frame; loudness conforme limiar publicado e sem clipping. |
| Motion | Cada motion previsto está visível no MP4 final e preview usa mesma revision/template/params; validação com imagem e decode do render real. |
| Bridge | Import/relink valida SHA, duration e áudio; alteração manual gera revisão nova e re-render a partir do manifesto sem nova inferência. |
| Segurança/licença | Acesso isolado entre workspaces; source files não ficam públicos; licença de Remotion/FFmpeg/fonts/assets/modelos documentada para uso comercial. |

## 17. Percentuais e leitura correta

A matriz dá **50,0% de cobertura de implementação** (6/12 pontos) e **37,5% de cobertura funcional validada** (4,5/12). O primeiro percentual mede a existência parcial dos doze blocos; o segundo desconta módulos demonstrados apenas por contrato/mocks, render Remotion skipped, inexistência de fixture real longa e bloqueio de rotas cloud. Os percentuais não significam que 50% dos vídeos serão editados corretamente nem substituem QA de usuário.

O código tem uma fatia headless promissora, controles de manifesto/hash e um AutoEdit padrão mais completo que um simples removedor de silêncio. Ainda assim, AI-first web não entrega hoje o ciclo solicitado de análise audiovisual → decisões multimodais → skills/tools → composição/motion → render remoto durável → QA amplo → autocorreção → edição completa na timeline.

## 18. Prontidão de produção e alterações realizadas

**Prontidão:** não aprovada para anunciar o motor AI-first web como editor autônomo profissional. Pode ser tratada como experimento condicionado a allowlist, Chromium e mídia muito pequena; o AI-first local é um fluxo diferente e não substitui esse requisito. O AutoEdit padrão continua utilizável como modo separado, mas tem a lacuna de autenticação/cotas nas rotas pagas descrita em R1.

**Alteração permanente desta auditoria:** somente este relatório (`docs/AUDITORIA-MOTOR-AUTOEDIT.md`) será incluído no commit. Não foram alterados arquivos de aplicação, migrations, dados, projeto Vercel, ambientes ou deployment. O bypass temporário de Preview foi revogado e a proteção SSO continua ativa.

**Nenhuma migration Supabase/SQL é necessária.**
