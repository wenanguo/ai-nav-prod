import { describe, expect, it } from 'vitest'
import {
  computeHiddenBounds,
  nearestSideDistance,
  restoreBounds,
  snapSide,
} from './mini-window-geometry.js'

const displays = [
  { bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
  { bounds: { x: 1920, y: 0, width: 1920, height: 1080 } },
]

describe('mini-window geometry', () => {
  it('finds the nearest side distance across multiple displays', () => {
    expect(nearestSideDistance({ x: 1915, y: 100, width: 180, height: 56 }, displays)).toBe(5)
  })

  it('returns null when the window has no vertical overlap with a display', () => {
    expect(nearestSideDistance({ x: 0, y: 2000, width: 180, height: 56 }, displays)).toBeNull()
  })

  it('counts a single pixel of vertical overlap', () => {
    expect(nearestSideDistance({ x: 0, y: 1079, width: 180, height: 56 }, displays)).toBe(0)
  })

  it('snaps to the closer left edge on one display', () => {
    expect(snapSide({ x: 9, y: 100, width: 180, height: 56 }, [displays[0]!])).toBe('left')
  })

  it('snaps to the closer right edge on one display', () => {
    expect(snapSide({ x: 1731, y: 100, width: 180, height: 56 }, [displays[0]!])).toBe('right')
  })

  it('does not snap at the ten pixel threshold', () => {
    expect(snapSide({ x: 10, y: 100, width: 180, height: 56 }, [displays[0]!])).toBeNull()
  })

  it('returns null for snap side when fully off-screen vertically', () => {
    expect(snapSide({ x: 0, y: 2000, width: 180, height: 56 }, displays)).toBeNull()
  })

  it('computes hidden bounds for both sides', () => {
    const bounds = { x: 100, y: 200, width: 180, height: 56 }
    expect(computeHiddenBounds(bounds, 'left')).toEqual({ x: -76, y: 200, width: 4, height: 56 })
    expect(computeHiddenBounds(bounds, 'right')).toEqual({ x: 276, y: 200, width: 4, height: 56 })
  })

  it('restores hidden bounds for both sides', () => {
    expect(restoreBounds({ x: -76, y: 200, width: 4, height: 56 }, 'left'))
      .toEqual({ x: 100, y: 200, width: 180, height: 56 })
    expect(restoreBounds({ x: 276, y: 200, width: 4, height: 56 }, 'right'))
      .toEqual({ x: 100, y: 200, width: 180, height: 56 })
  })
})
