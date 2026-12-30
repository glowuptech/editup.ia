export function exportOutcomeStatus({requested, exported, visualReview}) {
  if (!requested) return 'not-requested'
  if (!exported) return 'failed'
  if (visualReview?.status === 'reviewed') return 'visual-sampled'
  if (visualReview?.status === 'partial') return 'visual-incomplete'
  return 'technical-only'
}
