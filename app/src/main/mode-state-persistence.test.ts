// app/src/main/mode-state-persistence.test.ts
import { describe, it, expect } from 'vitest'
import {
  readPersistedMode,
  writePersistedMode,
} from './mode-state-persistence.js'

const fakeFsOk = {
  readFileSync: (_p: string) => '{"mode":"mini"}',
  writeFileSync: (_p: string, _s: string) => {},
}

const fakeFsBad = {
  readFileSync: (_p: string) => 'not json',
  writeFileSync: (_p: string, _s: string) => {},
}

const fakeFsMissing = {
  readFileSync: (_p: string) => { throw new Error('ENOENT') },
  writeFileSync: (_p: string, _s: string) => {},
}

const fakeFsNoField = {
  readFileSync: (_p: string) => '{"foo":"bar"}',
  writeFileSync: (_p: string, _s: string) => {},
}

const fakeFsUnknownMode = {
  readFileSync: (_p: string) => '{"mode":"floating"}',
  writeFileSync: (_p: string, _s: string) => {},
}

describe('mode-state-persistence', () => {
  it('readPersistedMode returns null on missing file', () => {
    expect(readPersistedMode('/x', fakeFsMissing)).toBeNull()
  })

  it('readPersistedMode parses valid mode', () => {
    expect(readPersistedMode('/x', fakeFsOk)).toBe('mini')
  })

  it('readPersistedMode returns null on bad JSON', () => {
    expect(readPersistedMode('/x', fakeFsBad)).toBeNull()
  })

  it('readPersistedMode returns null when mode field missing', () => {
    expect(readPersistedMode('/x', fakeFsNoField)).toBeNull()
  })

  it('readPersistedMode returns null on unrecognized mode', () => {
    expect(readPersistedMode('/x', fakeFsUnknownMode)).toBeNull()
  })

  it('writePersistedMode round-trips through readPersistedMode', () => {
    let written = ''
    const fs = {
      readFileSync: (_p: string) => written,
      writeFileSync: (_p: string, s: string) => { written = s },
    }
    writePersistedMode('/x', fs, 'both-hidden')
    expect(JSON.parse(written)).toEqual({ mode: 'both-hidden' })
    expect(readPersistedMode('/x', fs)).toBe('both-hidden')
  })

  it('writePersistedMode denies writing an invalid mode', () => {
    let written: string | null = null
    const fs = { writeFileSync: (_p: string, s: string) => { written = s } }
    writePersistedMode('/x', fs, 'floating' as never)
    expect(written).toBeNull()
  })
})
