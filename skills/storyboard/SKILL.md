---
name: storyboard
description: >-
  Planeja motions por cena em um storyboard revisável antes de animar. Use quando a pessoa pedir storyboard, planejar gráficos, títulos, legendas animadas ou validar ideias visuais. Trabalhe com o projeto e os templates do EditUp; apresente opções por item para aceitar, revisar ou trocar a ideia antes de aplicar animações.
metadata:
  version: 1.0.0
  source: https://github.com/matt-j-penny/storyboard
---

# Storyboard para EditUp

Converta uma intenção de motion em decisões visuais pequenas, localizadas no tempo e aprováveis. Esta skill é uma adaptação original para as ferramentas do EditUp; não inclui scripts nem o código do projeto de referência. O repositório de referência não apresentou arquivo de licença no commit inspecionado `a37bbabef6f7d417f1ea05ab2083e0d7b94e16f4`, portanto não redistribua seus arquivos ou texto.

## Limites do fluxo

- O EditUp não tem uma página dedicada de storyboard com botões de revisão por cartão. Faça a rodada de aprovação nesta conversa, com IDs estáveis por ideia e respostas explícitas: **Aceitar**, **Revisar** (incluindo a nota) ou **Nova ideia**.
- Não interprete um pedido de storyboard como autorização para modificar a timeline. Primeiro apresente as propostas; espere o usuário aprovar quais delas devem ser construídas.
- Não alegue que produziu uma prancha visual se apenas descreveu quadros em texto. Para uma verificação visual, crie somente composições de rascunho após autorização, valide-as, coloque-as em um intervalo de trabalho acordado e mostre quadros de prévia. Não substitua nem apague mídia original.
- Use apenas os templates, operações tipadas e recursos disponíveis no EditUp. Não execute scripts externos, não importe código de terceiros sem revisão e não invente imagens ou assets já existentes.

## Preparar o storyboard

1. Consulte `get_timeline` e `list_media`. Identifique formato, duração, clipes, faixas e material realmente presente. Se o projeto ainda não contém a mídia necessária, peça que o usuário a importe.
2. Selecione cenas ou falas relevantes usando tempos reais da timeline. Quando precisar entender o material visual, chame `sample_frames` em lotes de até seis quadros por mídia. Para texto falado, use `transcribe_media`; não invente falas nem cue points.
3. Consulte `list_templates` e `read_template` para reutilizar layouts e parâmetros existentes. Se não houver template adequado, proponha uma composição nova sem afirmar que já existe.
4. Apresente cada ideia em uma tabela com: ID estável, cena e intervalo, fala/cue, objetivo comunicativo, composição estática proposta, hierarquia e posição dos elementos, template ou referência existente e dúvidas/asset necessário. Um ID aceito não muda entre rodadas.
5. Aguarde uma decisão por ID. **Revisar** segue a nota específica, mesmo que altere a proposta original. **Nova ideia** precisa mudar o conceito, não apenas cores ou tipografia. Não remova nem renumere IDs durante uma revisão; acrescente uma revisão identificável.

## Construir depois da aprovação

1. Construa apenas as ideias aceitas e dentro do escopo aprovado. Prefira composições que possam ser revisadas antes da animação final.
2. Antes de adicionar cada composição, consulte o template relevante, confirme o alvo e o intervalo na timeline, e execute `validate_composition`. Corrija erros até validar; só então aplique `add_composition` via `apply_ops`.
3. Faça lotes pequenos e confira cada um com `get_timeline`. Use `preview_timeline_frames` nos pontos de entrada, leitura e saída para revisar visualmente o resultado.
4. Rode `analyze_timeline` ao terminar. Relate IDs aceitos, adicionados, não aplicados e seus motivos; não diga que houve render/export final sem confirmação da ferramenta correspondente.

## Critério de qualidade

Cada elemento deve reforçar a fala ou a cena, entrar no momento certo, respeitar o quadro e não encobrir informação importante. Se faltarem evidências visuais, template ou asset, deixe isso explícito e peça o mínimo necessário em vez de inventar.
