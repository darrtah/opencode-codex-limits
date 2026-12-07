export const STALE_AFTER = 10 * 60_000

// `lastSuccess` comes from the OpenCode server clock and `now` from this window, so compare only a clearly old reading.
export function isStale(snapshot, now = Date.now()) {
  for (const provider of snapshot?.providers ?? []) {
    if (provider.stale) return true
    if (provider.state === 'ready' && typeof provider.lastSuccess !== 'number') return true
  }
  return false
}

export function snapshotAge(snapshot, now = Date.now()) {
  if (typeof snapshot?.checkedAt !== 'number') return undefined
  return now - snapshot.checkedAt
}

export function checkedNote(snapshot, now = Date.now()) {
  const age = snapshotAge(snapshot, now)
  if (age === undefined) return 'время проверки неизвестно'
  const seconds = Math.max(0, Math.round(age / 1000))
  if (seconds < 60) return `проверено ${seconds} с назад`
  const minutes = Math.round(seconds / 60)
  return `проверено ${minutes} мин назад`
}
