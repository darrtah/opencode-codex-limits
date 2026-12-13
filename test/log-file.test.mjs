import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { logFailure, logPath, MAX_BYTES } from '../src/log-file.mjs'

test('writes failures under the local app data directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codex-limits-'))
  const env = { LOCALAPPDATA: dir }
  assert.equal(logPath(env), join(dir, 'opencode-codex-limits', 'plugin.log'))
  const file = logFailure('provider-usage: refresh failed', env, new Date('2026-12-13T10:00:00Z'))
  assert.equal(file, logPath(env))
  const text = readFileSync(file, 'utf8')
  assert.ok(text.includes('2026-12-13T10:00:00.000Z provider-usage: refresh failed'))
})

test('keeps the file bounded', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codex-limits-'))
  const env = { LOCALAPPDATA: dir }
  const file = logPath(env)
  logFailure('first', env)
  writeFileSync(file, 'x'.repeat(MAX_BYTES + 10))
  logFailure('last', env)
  const text = readFileSync(file, 'utf8')
  assert.ok(text.includes('last'))
  assert.ok(statSync(file).size < MAX_BYTES + 200)
})

test('never throws when the directory cannot be created', () => {
  assert.equal(logFailure('x', { LOCALAPPDATA: '\u0000bad' }), undefined)
})
