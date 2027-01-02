# EditUp.IA — migração AI-first (incremento experimental 01)

Base: main 3a626eee6e5cc99f42ceb5db73048c26a419d8d7. O editor atual, Dropbox, Supabase, preview, timeline e renderer Remotion foram preservados. O núcleo novo é independente do estado do navegador e não substitui automaticamente o AutoEdit existente.

## Arquitetura verificável

Manifesto → ingest/probe → skill de montagem FFmpeg → MP4 H.264/AAC → validação de resolução, FPS, duração por frame, áudio e decodificação → SHA-256 → diagnóstico de quadros pretos → projeção JSON da timeline, **depois** da renderização. Uma falha impede a conclusão; quadros pretos são sinalizados, não corrigidos automaticamente, pois podem ser intencionais.

- lib/ai-first/manifest.mjs: contrato v1, 90.000 ticks/s, grade de frames, IDs estáveis e revisão.
- workspace.mjs e job.mjs: autorização de caminhos, execução local, checksum de fontes e produto, evidências duráveis por job.
- providers/: adaptadores OpenAI Responses e Anthropic Messages, modelos por papel, validação local de JSON, autorização paga explícita, orçamento de chamadas/bytes/tokens e telemetria.
- director.mjs: escolha de candidatos temporizados, sem poder inventar mídias, IDs, comandos ou tempos.
- media/: FFmpeg/FFprobe, verificação audiovisual e adapter Whisper local.
- skills/: registro e execução de adapters confiáveis, artefatos e capacidades.
- timeline-bridge.mjs: projeção e revisão de cortes sem usar timeline como motor.
- cli.mjs: ponto de entrada local.

## Executar no Windows (PowerShell)

Node.js 22+, instalação de FFmpeg com libx264/AAC e FFprobe. Configure executáveis confiáveis se necessário:

```powershell
npm ci
$env:EDITUP_FFMPEG_PATH = 'C:\ffmpeg\bin\ffmpeg.exe'
$env:EDITUP_FFPROBE_PATH = 'C:\ffmpeg\bin\ffprobe.exe'
node --test tests/ai-first-*.test.mjs
```

Crie G:\Projetos\EditUp-Teste\midia\take01.mp4 com material próprio ou autorizado, de pelo menos 15 segundos, ou ajuste examples/ai-first/manifest.json aos tempos reais. Caminhos no manifesto são relativos ao workspace (barras /). O fim de cada corte é exclusivo.

```powershell
node lib/ai-first/cli.mjs render "G:\Projetos\EditUp-Teste" examples/ai-first/manifest.json teste-01
```

Não precisa de chave, internet ou navegador. Evidências em .editup-ai-first/jobs/teste-01/: manifesto, observações de mídia, state.json, qa.json, timeline.json, result.json e recibo/artefato em skills/runs/render/. Confirme status succeeded no state.json; result.json aponta o MP4 e SHA-256. Um job ID existente não será sobrescrito; os originais permanecem intactos. Nunca versione esses diretórios.

### Transcrição local e direção

Para preparar cortes de um vídeo falado, instale Python com openai-whisper e PyTorch em ambiente confiável e um checkpoint Whisper .pt legítimo previamente disponível. O adapter não instala dependências ou baixa pesos automaticamente. Indique caminho absoluto do Python, checkpoint e, preferencialmente, SHA-256 esperado. CPU por padrão; auto usa CUDA quando disponível; não há fallback de falta de VRAM.

```powershell
$env:EDITUP_WHISPER_PYTHON = 'C:\venv\Scripts\python.exe'
$env:EDITUP_WHISPER_MODEL_PATH = 'G:\Modelos\whisper\small.pt'
$env:EDITUP_WHISPER_DEVICE = 'cpu'
node lib/ai-first/cli.mjs prepare "G:\Projetos\EditUp-Teste" examples/ai-first/prepare.json | Set-Content -Encoding utf8 "G:\Projetos\EditUp-Teste\brief.json"
```

Este passo gera um JSON com briefing, teto de duração, candidatos de cuts e transcrições em segments. Pode-se elaborar o mesmo JSON manualmente. O caminho local de checkpoint não ativa automaticamente o preset de alignment heads de um modelo nomeado; a qualidade de timestamps por palavra precisa de benchmark. O ambiente de desenvolvimento não continha Whisper/pesos e a inferência real permanece pendente.

O router usa os seguintes defaults:

| Papel | Modelo |
| --- | --- |
| Diretor editorial | gpt-6.2-sol |
| Executor econômico | gpt-6-luna |
| Motion | claude-sonnet-5-6 |
| Revisor e visão | gpt-6.1-terra |

Cada papel permite EDITUP_AI_<PAPEL>_MODEL (DIRECTOR/EXECUTOR/MOTION/REVIEWER/VISION). EDITUP_OPENAI_MODEL é override legado também aceito nos papéis OpenAI sem configuração específica; deixe-o vazio para os defaults distintos. Chaves somente server-side/processo local, nunca commitadas. O fluxo legado OpenAI migra seu default para Luna; Claude não é automaticamente ativada no editor antigo.

A CLI auto envia explicitamente **somente briefing, transcrição, IDs e tempos** ao diretor, não os vídeos. Uma chamada, 4096 tokens máximos de saída e corpo máximo de 512 KiB. Não há retries/fallback pagos automáticos; bytes/tokens não constituem um teto monetário exato.

```powershell
$env:OPENAI_API_KEY = '<chave própria>'
node lib/ai-first/cli.mjs auto "G:\Projetos\EditUp-Teste" "G:\Projetos\EditUp-Teste\brief.json" teste-02 --allow-paid
```

## Limites desta primeira entrega

- Até 32 fontes/cortes, 600 segundos de saída, 8 GiB de fontes e 2 GiB por artefato; FPS 24/25/30/50/60, dimensões pares e cover. Vídeos longos exigem particionamento posterior.
- Skills registradas e confiáveis, sem execução arbitrária; não constituem sandbox OS. Nenhum dos repositórios externos auditados foi instalado indiscriminadamente.
- Jobs persistem em arquivos; não há SQLite, retomada automática após queda, IPC autenticada ou executável Windows novo.
- Render headless comprovado com mídia sintética; qualidade de edição de clientes, inferência Whisper e credenciais/modelos reais ainda não testados. QA de quadros pretos é técnico, não revisão semântica completa.
- O manifesto não suporta toda edição da timeline legada; não confundir projeção dos cortes com round-trip de qualquer efeito.
- O novo runtime ainda não é o botão AutoEdit principal.

## Próximos incrementos

1. Rodar Windows/NTFS e benchmark autorizado com mídia da GlowUp, modelos e orçamento.
2. Consolidar segmentação, análise de cenas/frames e inteligência editorial com testes de longas durações.
3. Ampliar manifesto para motion, legendas animadas, efeitos e mixagem, validar Remotion e HyperFrames após análise de licença.
4. Fila SQLite, retomada, revisões manuais, sincronização e migração de projetos sem perda.
5. Worker desktop com progresso/cancelamento, integração do chat e preview; migrar AutoEdit por feature flag e só promover após aceite.

Sem migrations Supabase. Nenhum binário de teste, mídia privada ou chave deve ser publicado.

## Revisão manual opcional e motion

Depois do render, no aplicativo existente, abra Projetos → Importar timeline AI-first. Selecione timeline.json do job concluído e associe cada ID ao respectivo arquivo original. O importador confere SHA-256, duração e faixa de áudio, reconstrói somente o contrato de cortes reconhecido e salva em **novo projeto** IndexedDB sem substituir nem abrir automaticamente o projeto corrente. O suporte à mídia depende do navegador; codecs e contêineres não decodificados pelo editor podem exigir conversão. O MP4 headless permanece disponível independentemente da importação. Alterações manuais ainda não fazem round-trip para qualquer manifesto.

O adapter experimental lib/ai-first/motion/ compila quatro templates de Canvas auditados (callout, highlight-ring, comparison, progress-bar) para o DTO do Remotion, verifica hash fixado, parâmetros e comandos de desenho e oferece uma chamada ao exportador real já existente. Não executa código proposto pelo modelo. O adapter ainda não está ligado ao job/CLI e a renderização completa no ambiente de desenvolvimento foi bloqueada pela enumeração de interfaces de rede do Chromium/Remotion; não é uma validação de qualidade visual. O motor AI-first de corte continua utilizável separadamente.

## Evidências desta entrega

- CLI real executada com vídeo sintético, dois cortes não contíguos, 30 quadros decodificados em 1 s, áudio AAC, SHA-256 confirmado e originais intactos.
- Quatro templates aprovados passaram em Canvas real com pixels visíveis e mudanças de pixels ao longo do tempo; o compilador anterior falhava com o parâmetro eval em modo estrito. A correção só executa código de hash aprovado, não scripts externos. Não é sandbox de código arbitrário.
- Chromium real em harness isolado: importação de dois MP4 sintéticos (um com áudio, um sem), SHA-256 e metadados reais, persistência IndexedDB em novo projeto 25 FPS 320×240, vínculo A/V e projeto anterior preservado; colisão de ID rejeitada. A interface React completa e a reexportação precisam de smoke test no Windows.
- A suíte de Remotion integrada chegou ao bundle, mas a execução foi bloqueada por erro uv_interface_addresses ao enumerar interfaces de rede neste ambiente. Nenhuma equivalência visual do MP4 Remotion é declarada.
- Suíte AI-first: 53 aprovados, 0 falhas, 1 teste opcional de render Remotion ignorado sem Chromium explícito. Suíte total com Chromium: 205 aprovados, 5 falhas, todas com uv_interface_addresses na inicialização do renderer. Nenhuma API paga usada.

## Pipeline em um comando

Com Whisper local configurado e chave do diretor no servidor, o comando abaixo encadeia transcrição, seleção editorial e render validado. Envia briefing e transcrição ao provedor configurado, mediante o consentimento explícito na opção --allow-paid.

```powershell
node lib/ai-first/cli.mjs run "G:\Projetos\EditUp-Teste" examples/ai-first/prepare.json teste-03 --allow-paid
```

Este comando ainda não está conectado ao botão AutoEdit nem ao chat. Inferência real Whisper/API e execução no Windows continuam pendentes de validação.

## AutoEdit AI-first local no editor

Inicie o editor Next.js local em http://localhost:3000. Em outro terminal, na pasta do projeto, execute o worker apontando para uma pasta absoluta com suas mídias:

```powershell
node lib/ai-first/worker/cli.mjs --root "G:\Projetos\EditUp-Teste" --origin http://localhost:3000 --allow-paid
```

O terminal apresenta um token temporário. Em AutoEdit com IA → AI-first local, cole esse token, informe os caminhos dos vídeos relativos ao workspace (um por linha), briefing, duração e idioma. Autorize explicitamente o envio do briefing e transcrições ao provedor. O Whisper local e a chave da API precisam estar configurados previamente no ambiente do worker. O worker usa localhost:4317; o endereço do editor deve coincidir exatamente com --origin. Não há acesso remoto nem suporte a origem Vercel.

Também é possível usar um manifesto existente sem chamadas pagas, iniciando o worker sem --allow-paid. O vídeo é gerado independentemente da timeline e pode ser verificado, assistido e baixado no AutoEdit. Baixe a timeline e importe-a em Projetos caso deseje revisão manual; selecione os originais para revinculação. Fechar o AutoEdit apenas interrompe o acompanhamento; cancele explicitamente para pedir interrupção. O worker deve permanecer aberto para consultar o job; reiniciá-lo perde o registro em memória, embora os arquivos do job permaneçam no disco.

Limites: um job por vez; 600 segundos de saída; até 32 arquivos/cortes; a interface limita o vídeo baixado a 512 MiB. O modo atual monta trechos de fala, sem legendas animadas, motion ou revisão semântica integrada. A instalação no Windows, o uso em navegador real e o pipeline Whisper/API pago precisam ser validados no ambiente do usuário.

### Claude no AutoEdit atual

Para que somente a seleção editorial de takes use Claude, configure no servidor ANTHROPIC_API_KEY e EDITUP_AUTOEDIT_SEQUENCE_PROVIDER=anthropic. Isso envia briefing, transcrições e descrições de quadros à Anthropic, sem enviar arquivos de vídeo; até 120 takes. Outras etapas do AutoEdit atual continuam exigindo OpenAI. O controle de mesma origem e o rate limit existentes não autenticam usuários: habilite esse provedor apenas em instalação local ou privada autenticada. A conexão com uma conta real e a disponibilidade do modelo precisam ser testadas; não há fallback automático.

## Integração AI-first web experimental

No AutoEdit → AI-first web, um usuário autenticado e autorizado escolhe vídeos importados, informa o briefing e autoriza explicitamente transcrição e direção. O navegador extrai áudio e envia até oito trechos para transcrição OpenAI; o diretor configurado recebe apenas texto e tempos. O servidor então recebe as mídias para renderização headless Remotion e retorna MP4 e timeline após validações. É possível salvar a timeline em um projeto de revisão separado. O fluxo legado continua disponível.

Pré-requisitos no servidor: configuração Supabase de autenticação, EDITUP_AI_FIRST_USER_IDS com UUIDs autorizados, chaves dos provedores, EDITUP_AI_DIRECTOR_MODEL e Chromium compatível em EDITUP_CHROMIUM_PATH. Os filtros de conta são obrigatórios por padrão. O envio de mídia e a resposta foram limitados nesta prova de conceito a aproximadamente 3,65 MB, para respeitar o transporte de funções; para vídeos usuais, ainda será necessária integração de upload direto ao Blob privado e processamento durável de jobs. A suíte não validou uma renderização Remotion em implantação Vercel real. Provisão de Chromium, tamanho da função, tempo de execução, transcrição e acesso dos modelos precisam ser verificados no ambiente de preview antes de liberar o recurso. Não declarar edição de vídeos reais como concluída enquanto esses testes não passarem.
