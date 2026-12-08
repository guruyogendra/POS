import { describe, expect, it } from 'vitest'

import { CODE39_PATTERNS, Code39Error, code39Patterns, encodeCode39, invalidCode39Chars } from './code39'

describe('Code 39 patterns', () => {
  it('covers A–Z, 0–9, "-" and the "*" start/stop character', () => {
    const expected = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-*']
    expect(Object.keys(CODE39_PATTERNS).sort()).toEqual(expected.sort())
  })

  it('every pattern has 9 elements, 3 wide: 2 of the 5 bars and 1 of the 4 spaces', () => {
    for (const [char, p] of Object.entries(CODE39_PATTERNS)) {
      expect(p, char).toMatch(/^[nw]{9}$/)
      const bars = [...p].filter((_, i) => i % 2 === 0)
      const spaces = [...p].filter((_, i) => i % 2 === 1)
      expect(bars.filter((e) => e === 'w'), char).toHaveLength(2)
      expect(spaces.filter((e) => e === 'w'), char).toHaveLength(1)
    }
  })

  it('patterns are unique', () => {
    const values = Object.values(CODE39_PATTERNS)
    expect(new Set(values).size).toBe(values.length)
  })
})

describe('code39Patterns', () => {
  it('frames the text with start/stop characters', () => {
    const p = code39Patterns('R-1')
    expect(p).toHaveLength(5)
    expect(p[0]).toBe(CODE39_PATTERNS['*'])
    expect(p[4]).toBe(CODE39_PATTERNS['*'])
    expect(p.slice(1, 4)).toEqual([CODE39_PATTERNS.R, CODE39_PATTERNS['-'], CODE39_PATTERNS['1']])
  })

  it('rejects invalid characters', () => {
    expect(() => code39Patterns('roll-1')).toThrow(Code39Error)
    expect(() => code39Patterns('A_B')).toThrow(/"_"/)
    expect(() => code39Patterns('A*B')).toThrow(Code39Error)
    expect(() => code39Patterns('')).toThrow(Code39Error)
    expect(invalidCode39Chars('AB C$')).toEqual([' ', '$'])
    expect(invalidCode39Chars('RL-000123')).toEqual([])
  })
})

describe('encodeCode39', () => {
  it('produces 5 bars per character and the expected total width', () => {
    const sym = encodeCode39('AB-1', 3, 10)
    // 6 characters incl. start/stop; each = 6 narrow + 3 wide(3) = 15 modules; 5 gaps; 2 quiet zones of 10
    expect(sym.bars).toHaveLength(30)
    expect(sym.width).toBe(6 * 15 + 5 + 20)
  })

  it('starts after the quiet zone with the start character bars', () => {
    const sym = encodeCode39('X', 2, 10)
    // '*' = n w n n w n w n n with wide = 2 → bars at 10 (1), 13 (1), 15 (2), 18 (2), 21 (1)
    expect(sym.bars.slice(0, 5)).toEqual([
      { x: 10, width: 1 },
      { x: 13, width: 1 },
      { x: 15, width: 2 },
      { x: 18, width: 2 },
      { x: 21, width: 1 },
    ])
    const last = sym.bars.at(-1)!
    expect(last.x + last.width + 10).toBe(sym.width)
  })
})
