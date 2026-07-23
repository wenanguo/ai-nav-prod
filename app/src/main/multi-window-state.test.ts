// app/src/main/multi-window-state.test.ts
import { describe, it, expect } from 'vitest'
import {
  readWindowState,
  writeWindowState,
  isOnAnyDisplay,
  centerOnPrimary,
} from './multi-window-state.js'

const fakeFsOk = {
  readFileSync: (p: string) => '{"x":100,"y":200,"width":180,"height":56}',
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

describe('multi-window-state', () => {
  it('readWindowState parses valid JSON', () => {
    expect(readWindowState('/x', fakeFsOk)).toEqual({ x: 100, y: 200, width: 180, height: 56 })
  })

  it('readWindowState returns null on bad JSON', () => {
    expect(readWindowState('/x', fakeFsBad)).toBeNull()
  })

  it('readWindowState returns null on missing file', () => {
    expect(readWindowState('/x', fakeFsMissing)).toBeNull()
  })

  it('writeWindowState produces parseable JSON', () => {
    let written = ''
    const fs = { writeFileSync: (_p: string, s: string) => { written = s } }
    writeWindowState('/x', fs, { x: 1, y: 2, width: 3, height: 4, hiddenSide: 'left' })
    expect(JSON.parse(written)).toEqual({ x: 1, y: 2, width: 3, height: 4, hiddenSide: 'left' })
  })

  it('isOnAnyDisplay returns true when bounds intersect a display', () => {
    const displays = [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }]
    expect(isOnAnyDisplay({ x: 100, y: 100, width: 180, height: 56 }, displays)).toBe(true)
  })

  it('isOnAnyDisplay returns false when bounds are entirely off-screen', () => {
    const displays = [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }]
    expect(isOnAnyDisplay({ x: 3000, y: 3000, width: 180, height: 56 }, displays)).toBe(false)
  })

  it('centerOnPrimary places window in the middle of the display work area', () => {
    expect(centerOnPrimary({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }, 180, 56))
      .toEqual({ x: 870, y: 512 })
  })
})
