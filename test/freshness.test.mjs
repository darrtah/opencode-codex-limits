import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkedNote, isStale, snapshotAge, STALE_AFTER } from '../src/freshness.mjs'

test('a reading the server marks stale is stale', () => {
  assert.equal(isStale({ providers: [{ state: 'ready', stale: true, lastSuccess: 1 }] }), true)
})

test('a ready reading without a success time cannot be trusted', () => {
  assert.equal(isStale({ providers: [{ state: 'ready' }] }), true)
  assert.equal(isStale({ providers: [{ state: 'ready', lastSuccess: 1 }] }), false)
})

test('an unavailable provider on its own is not stale', () => {
  assert.equal(isStale({ providers: [{ state: 'unavailable', detail: 'HTTP 403' }] }), false)
})

test('the note says how old the reading is without off-by-a-year arithmetic', () => {
  assert.equal(checkedNote({ checkedAt: 1000 }, 21_000), 'проверено 20 с назад')
  assert.equal(checkedNote({ checkedAt: 1000 }, 1000 + 5 * 60_000), 'проверено 5 мин назад')
  assert.equal(checkedNote(undefined), 'время проверки неизвестно')
  assert.equal(snapshotAge({ checkedAt: 500 }, 1500), 1000)
  assert.equal(snapshotAge({}), undefined)
  assert.equal(STALE_AFTER, 600_000)
})
