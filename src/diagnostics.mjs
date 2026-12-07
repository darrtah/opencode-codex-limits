export function describeSnapshot(snapshot, now = Date.now()) {
  if (!snapshot || !Array.isArray(snapshot.providers)) return 'Источники: нет данных'
  const lines = ['Источники:']
  for (const provider of snapshot.providers) {
    const meters = (provider.meters ?? [])
      .map((meter) => `${meter.label} ${Math.round(meter.usedPercent)}%`)
      .join(', ')
    const state = provider.state === 'ready' ? 'готово' : provider.state === 'unavailable' ? 'недоступно' : 'нет входа'
    const age = typeof provider.lastSuccess === 'number' ? `${Math.round((now - provider.lastSuccess) / 1000)} с назад` : undefined
    const stale = provider.stale ? ` (показаны последние данные${age ? `, ${age}` : ''})` : ''
    const detail = provider.detail ? ` [${provider.detail}]` : ''
    lines.push(`${provider.name}: ${state}${detail}${meters ? ` — ${meters}` : ''}${stale}`)
  }
  const checkedSeconds = typeof snapshot.checkedAt === 'number' ? Math.round((now - snapshot.checkedAt) / 1000) : undefined
  if (checkedSeconds !== undefined) lines.push(`Проверено: ${time(snapshot.checkedAt)} (${checkedSeconds >= 0 ? `${checkedSeconds} с назад` : 'в будущем'})`)
  return lines.join('\n')
}

function time(milliseconds) {
  if (typeof milliseconds !== 'number' || !Number.isFinite(milliseconds)) return '—'
  const date = new Date(milliseconds)
  const pad = (value) => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
