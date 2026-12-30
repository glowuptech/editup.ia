// Cache local descartável. O editor continua funcional em navegação privada ou sem quota.
export async function cachedAnalysis(key, compute, signal) {
  const url = new URL('/__editup_analysis/v1/' + encodeURIComponent(key), location.origin).href
  let cache
  try {
    cache = await caches.open('editup-analysis-v1')
    const hit = await cache.match(url)
    if (hit) return await hit.json()
  } catch { /* armazenamento opcional */ }
  const value = await compute()
  signal.throwIfAborted()
  try { await cache?.put(url, Response.json(value)) } catch { /* quota */ }
  return value
}
