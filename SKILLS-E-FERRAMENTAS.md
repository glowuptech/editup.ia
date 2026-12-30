# Skills, ferramentas e templates

## Skills encontradas

Em `skills/` versionado neste checkout:

| ID | Conteúdo e uso descrito | Observação de auditoria |
|---|---|---|
| `video-editing-skill` (`skills/video-editing/SKILL.md`) | Edição de talking-head, transcrição, silêncios/fillers/retakes, export e publicação opcional | O diretório de skill contém SKILL.md; os scripts e referências citados no próprio texto não aparecem no inventário versionado. Não tratar como pipeline executável completo do app. |
| `storyboard` | Propostas de motion por cena com aprovação explícita antes de alterar timeline | Instrução Markdown; sem pasta/rota dedicada de storyboard com revisão por cartão. |
| `rea-video` | Análise de referência por frames, com afirmações classificadas em observação/inferência/limites | Adaptação textual. Código upstream/CLI externo não incluso. |

`lib/skills/registry.mjs` procura skills bundled em `<cwd>/skills` e instaladas em `.editup/skills` (ou `EDITUP_DATA_DIR/skills`), carrega apenas skills com `SKILL.md` e controla enabled em `skills-state.json`. As bundled ficam habilitadas por padrão; novas instaladas são iniciadas desabilitadas. No ambiente de coleta `.editup/skills` estava vazio. Skills externas de runtime não podem ser reconstruídas deste checkout.

## Ferramentas de agente

### Cliente (estado do editor)
`get_timeline`, `list_media`, `apply_ops`, `analyze_timeline`, `sample_frames`, `preview_timeline_frames`, `transcribe_media`.

### Servidor
`list_skills`, `read_skill`, `read_skill_file`, `run_skill_script`, `list_templates`, `read_template`, `validate_composition`, `delegate` (`coder`, `reviewer`, `planner`). Definições e schemas estão em `lib/agent/tools.mjs`; roteamento em `lib/agent/client.mjs` e `app/api/agent/tool/route.js`.

## Operações da timeline

Lista exata de tipos exportada pelo motor: `lib/engine/engine.mjs` (`OP_TYPES`). Inclui assemble/add media/text/composition/text effect, split/trim/move/delete, props/clip/keyframe, link/unlink, close gaps, tracks/aspect e markers. Leia o código e testes antes de assumir que todo campo descrito na prosa da ferramenta tem mesma semântica em cada versão.

## Templates motion

Todos os `templates/<id>/template.json` e `composition.js` foram incluídos. O registry lê diretórios dinamicamente, ignora metadata ilegível e valida ID. Há templates de barra/gráfico, callout, caption/kinetic caption, comparison, CTA, highlight, list card, lower third, particle burst, progress, stat counter, title card e transitions (dip/flash/whip). Catálogo efetivo retornado depende do conteúdo versionado presente no checkout; inspecione os arquivos e os parâmetros de cada template.

Templates JavaScript não são modelos IA: são implementações concretas chamadas pelo renderer/preview. O agente pode consultar/validar/adaptar via ferramentas; o export Remotion exige código idêntico ao template registrado. Os efeitos E002/E003/E007 são catálogo separado e schema restrito em `lib/editup/text-effects.mjs`.

## Infra, testes e dependências

Rotas relevantes estão em `app/api`; schemas/validação em `lib/autoedit/schema.mjs`, rotas e lógica em seus módulos, e `package.json`/lockfile declaram os pacotes. A relação detalhada está em `MAPEAMENTO-DE-ARQUIVOS.md`. Testes relevantes incluídos preservam contratos unitários, mas não substituem validação perceptual e export real.
