import { appendFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const MAX_BYTES = 256 * 1024

export function logPath(env = process.env) {
  const base = env.LOCALAPPDATA || env.XDG_STATE_HOME || join(homedir(), '.local', 'state')
  return join(base, 'opencode-codex-limits', 'plugin.log')
}

// The plugin's console output never reaches the server log, so failures go to a small file the user can open.
export function logFailure(message, env = process.env, now = new Date()) {
  const file = logPath(env)
  try {
    mkdirSync(join(file, '..'), { recursive: true })
    let size = 0
    try { size = statSync(file).size } catch {}
    const line = `${now.toISOString()} ${message}\n`
    if (size + line.length > MAX_BYTES) writeFileSync(file, line)
    else appendFileSync(file, line)
    return file
  } catch {
    return undefined
  }
}
