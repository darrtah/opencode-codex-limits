import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeSnapshot } from '../src/diagnostics.mjs'

test('describes each provider and the age of the last check', () => {
  const snapshot = {
    checkedAt: 1000,
    providers: [
      { id: 'openai', name: 'Codex', state: 'ready', meters: [{ label: '5 часов', usedPercent: 17.4 }, { label: 'Неделя', usedPercent: 48 }] },
      { id: 'openai', name: 'Codex', state: 'unavailable', detail: 'HTTP 403', stale: true, lastSuccess: 0, meters: [] },
    ],
  }
  const lines = describeSnapshot(snapshot, 31_000).split('\n')
  assert.equal(lines[0], 'Источники:')
  assert.ok(lines[1].includes('готово') && lines[1].includes('5 часов 17%'), lines[1])
  assert.ok(lines[2].includes('последние данные'), lines[2])
  assert.ok(lines[3].includes('30 с назад'), lines[3])
})

test('tolerates a missing snapshot', () => {
  assert.equal(describeSnapshot(undefined), 'Источники: нет данных')
})
