// Revisão determinística da edição aplicada: compara o projeto real com o plano e corrige o que é seguro corrigir.
import {analyzeProject} from '../engine/engine.mjs'

const r3 = n => Math.round(n * 1000) / 1000
const AUTO_FIX = new Set(['gap', 'black_start'])

export function reviewEdit(project, plan, {words = new Map(), coverTrack} = {}) {
  const issues = []
  const push = (severity, code, message, clipIds = []) => issues.push({severity, code, message, clipIds})
  const analysis = analyzeProject(project)
  for (const issue of analysis.issues) if (issue.severity !== 'info') {
    const intentional = coverTrack && AUTO_FIX.has(issue.code) && issue.clipIds.every(id => project.clips.some(c => c.id === id && c.trackId === coverTrack))
    if (!intentional) issues.push(issue)
  }

  const fps = project.fps || 30
  const frame = 1 / fps
  const primaryAudio = new Set(project.media.filter(m => m.kind === 'audio' && plan.clips.some(c => c.assetId === m.id)).map(m => m.id))
  const pictures = project.clips.filter(c => (c.kind === 'video' && c.mediaId && c.trackId !== coverTrack) || (c.kind === 'audio' && primaryAudio.has(c.mediaId))).sort((a, b) => a.start - b.start)
  if (pictures.length !== plan.clips.length) push('error', 'plan_mismatch', `O plano tem ${plan.clips.length} trecho(s), mas a timeline tem ${pictures.length}.`)
  plan.clips.forEach((planned, i) => {
    const clip = pictures[i]
    if (!clip) return
    if (clip.mediaId !== planned.assetId) push('error', 'plan_mismatch', `O trecho ${i + 1} usa outra mídia que a do plano.`, [clip.id])
    if (Math.abs(clip.offset - planned.from) > frame * 1.5 || Math.abs(clip.duration - (planned.to - planned.from)) > frame * 1.5) {
      push('error', 'plan_mismatch', `O trecho ${i + 1} não corresponde ao intervalo planejado (${planned.from}s–${planned.to}s).`, [clip.id])
    }
  })

  for (const planned of plan.clips) {
    const crossing = (words.get(planned.assetId) ?? []).find(w => (planned.from > w.s + 0.03 && planned.from < w.e - 0.03) || (planned.to > w.s + 0.03 && planned.to < w.e - 0.03))
    if (crossing) push('warning', 'cut_in_word', `O corte em ${planned.from}s–${planned.to}s interrompe a palavra "${crossing.w}".`)
  }

  const end = analysis.duration
  const captions = project.clips.filter(c => c.templateId === 'caption')
  if (plan.captions?.enabled && !captions.length && [...words.values()].some(list => list.length)) push('warning', 'no_captions', 'As legendas foram planejadas, mas nenhuma entrou na timeline.')
  for (const clip of project.clips.filter(c => c.kind === 'motion')) {
    if (clip.start + clip.duration > end + 0.05) push('error', 'beyond_end', `"${clip.name}" termina depois do fim da edição.`, [clip.id])
  }
  for (const clip of project.clips.filter(c => c.kind === 'audio' && /^(SFX|Trilha)/.test(c.name ?? ''))) {
    const volume = clip.props?.volume
    if (typeof volume === 'number' && volume > -3 && /^Trilha/.test(clip.name)) push('warning', 'loud_music', `"${clip.name}" está alto demais e pode cobrir a fala.`, [clip.id])
  }

  const ops = []
  if (issues.some(i => AUTO_FIX.has(i.code))) ops.push({type: 'close_gaps'})
  return {ok: !issues.some(i => i.severity === 'error'), issues, ops, duration: r3(end), counts: analysis.counts}
}

/** Revisa, aplica correções seguras e revisa de novo (no máximo duas passagens). */
export function reviewAndFix(ed, plan, runId, {words, coverTrack} = {}) {
  let report = reviewEdit(ed.getProject(), plan, {words, coverTrack})
  const fixed = []
  for (let pass = 0; pass < 2 && report.ops.length; pass++) {
    const result = ed.applyEngineOps(report.ops, {runId})
    if (!result.ok) break
    fixed.push(...report.issues.filter(i => AUTO_FIX.has(i.code)).map(i => i.message))
    report = reviewEdit(ed.getProject(), plan, {words, coverTrack})
  }
  return {...report, fixed}
}
