/**
 * Minimal Code 39 (3 of 9) barcode encoder for roll labels.
 *
 * Each character is 9 elements — 5 bars and 4 spaces, alternating and starting
 * with a bar — of which exactly 3 are wide. Characters are separated by a
 * narrow inter-character gap and the whole symbol is framed by the '*'
 * start/stop character. Roll codes only use A–Z, 0–9 and '-', so only that
 * subset (plus '*') is supported. No check digit (optional in Code 39).
 */

/** n = narrow, w = wide; order: bar, space, bar, space, bar, space, bar, space, bar. */
export const CODE39_PATTERNS: Readonly<Record<string, string>> = {
  '0': 'nnnwwnwnn',
  '1': 'wnnwnnnnw',
  '2': 'nnwwnnnnw',
  '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn',
  '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn',
  '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw',
  B: 'nnwnnwnnw',
  C: 'wnwnnwnnn',
  D: 'nnnnwwnnw',
  E: 'wnnnwwnnn',
  F: 'nnwnwwnnn',
  G: 'nnnnnwwnw',
  H: 'wnnnnwwnn',
  I: 'nnwnnwwnn',
  J: 'nnnnwwwnn',
  K: 'wnnnnnnww',
  L: 'nnwnnnnww',
  M: 'wnwnnnnwn',
  N: 'nnnnwnnww',
  O: 'wnnnwnnwn',
  P: 'nnwnwnnwn',
  Q: 'nnnnnnwww',
  R: 'wnnnnnwwn',
  S: 'nnwnnnwwn',
  T: 'nnnnwnwwn',
  U: 'wwnnnnnnw',
  V: 'nwwnnnnnw',
  W: 'wwwnnnnnn',
  X: 'nwnnwnnnw',
  Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw',
  '*': 'nwnnwnwnn',
}

export const CODE39_START_STOP = '*'
/** Width of a wide element in narrow-module units (spec allows 2:1–3:1). */
export const CODE39_WIDE_RATIO = 3
/** Quiet zone on each side, in narrow modules (spec minimum is 10). */
export const CODE39_QUIET_ZONE = 10

export class Code39Error extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Code39Error'
  }
}

/** Returns the invalid characters in `text` (empty array = encodable). */
export function invalidCode39Chars(text: string): string[] {
  return [...new Set([...text].filter((c) => c === CODE39_START_STOP || !(c in CODE39_PATTERNS)))]
}

/** The element patterns for `text`, framed by the start/stop character. */
export function code39Patterns(text: string): string[] {
  if (text.length === 0) throw new Code39Error('Nothing to encode')
  const bad = invalidCode39Chars(text)
  if (bad.length) throw new Code39Error(`Cannot encode character(s) ${bad.map((c) => JSON.stringify(c)).join(', ')} in Code 39`)
  return [CODE39_START_STOP, ...text, CODE39_START_STOP].map((c) => CODE39_PATTERNS[c]!)
}

export interface Code39Bar {
  /** Left edge in narrow-module units (quiet zone included). */
  x: number
  width: number
}

export interface Code39Symbol {
  bars: Code39Bar[]
  /** Total width in narrow-module units, including both quiet zones. */
  width: number
}

/** Encodes `text` into bar positions (module units) ready to render as SVG rects. */
export function encodeCode39(text: string, wideRatio = CODE39_WIDE_RATIO, quietZone = CODE39_QUIET_ZONE): Code39Symbol {
  const patterns = code39Patterns(text)
  const bars: Code39Bar[] = []
  let x = quietZone
  patterns.forEach((pattern, i) => {
    if (i > 0) x += 1 // narrow inter-character gap
    for (let e = 0; e < pattern.length; e++) {
      const w = pattern[e] === 'w' ? wideRatio : 1
      if (e % 2 === 0) bars.push({ x, width: w })
      x += w
    }
  })
  return { bars, width: x + quietZone }
}
