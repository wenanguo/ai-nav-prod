// app/src/main/mode-state-persistence.ts
import type { Mode } from './mini-mode-state.js'

export interface PersistedModeState {
  mode: Mode
}

const VALID_MODES: readonly Mode[] = ['detail', 'mini', 'both-hidden', 'both-visible']

function isMode(v: unknown): v is Mode {
  return typeof v === 'string' && (VALID_MODES as readonly string[]).includes(v)
}

export function readPersistedMode(
  path: string,
  fs: { readFileSync(p: string): string },
): Mode | null {
  try {
    const raw = fs.readFileSync(path)
    const obj = JSON.parse(raw)
    if (!isMode(obj?.mode)) return null
    return obj.mode
  } catch {
    return null
  }
}

export function writePersistedMode(
  path: string,
  fs: { writeFileSync(p: string, s: string): void },
  mode: Mode,
): void {
  if (!isMode(mode)) return
  const state: PersistedModeState = { mode }
  fs.writeFileSync(path, JSON.stringify(state))
}
