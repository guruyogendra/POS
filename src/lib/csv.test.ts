import { describe, expect, it } from 'vitest'

import { csvEscape, stripFormulaGuard, toCsvText } from './csv'

describe('shared CSV helpers', () => {
  it('quotes commas, quotes, newlines and edge whitespace', () => {
    expect(csvEscape('a,b')).toBe('"a,b"')
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""')
    expect(csvEscape('line1\nline2')).toBe('"line1\nline2"')
    expect(csvEscape(' padded')).toBe('" padded"')
    expect(csvEscape(null)).toBe('')
  })

  it('neutralises spreadsheet formula injection in text cells only', () => {
    expect(csvEscape('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"')
    expect(csvEscape('+91 9000')).toBe("'+91 9000")
    expect(csvEscape('@cmd')).toBe("'@cmd")
    expect(csvEscape(-5)).toBe('-5') // numbers are not text formulas
  })

  it('round-trips the formula guard on import', () => {
    expect(stripFormulaGuard("'=SUM(A1)")).toBe('=SUM(A1)')
    expect(stripFormulaGuard("'plain")).toBe("'plain")
    expect(stripFormulaGuard('Ramraj 2 in 1')).toBe('Ramraj 2 in 1')
  })

  it('builds CRLF text', () => {
    expect(toCsvText([['a', 1], ['b', null]])).toBe('a,1\r\nb,\r\n')
    expect(toCsvText([['a']], false)).toBe('a')
  })
})
