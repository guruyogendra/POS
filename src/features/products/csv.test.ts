import { describe, expect, it } from 'vitest'

import { csvField, isBlankRow, parseCsv, toCsv } from './csv'

describe('parseCsv', () => {
  it('parses simple rows with LF and CRLF endings', () => {
    expect(parseCsv('a,b,c\n1,2,3\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ])
    expect(parseCsv('a,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
    expect(parseCsv('a,b\r1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  it('handles quoted fields with commas, quotes and newlines', () => {
    const text = 'name,notes\n"Shirt, cotton","He said ""hi""\nsecond line"\n'
    expect(parseCsv(text)).toEqual([
      ['name', 'notes'],
      ['Shirt, cotton', 'He said "hi"\nsecond line'],
    ])
  })

  it('strips a UTF-8 BOM', () => {
    expect(parseCsv('﻿Product Name,SKU\nA,B')).toEqual([
      ['Product Name', 'SKU'],
      ['A', 'B'],
    ])
  })

  it('keeps empty fields and an empty quoted field', () => {
    expect(parseCsv('a,,c\n"",x,\n')).toEqual([
      ['a', '', 'c'],
      ['', 'x', ''],
    ])
  })

  it('handles a last line without a newline and blank lines', () => {
    expect(parseCsv('a\n\nb')).toEqual([['a'], [''], ['b']])
    expect(parseCsv('')).toEqual([])
  })

  it('round-trips through toCsv', () => {
    const rows = [
      ['Product Name', 'Notes', 'Price'],
      ['Towel "Bath", large', 'line1\nline2', '120.50'],
      [' padded', '', '0'],
    ]
    expect(parseCsv(toCsv(rows))).toEqual(rows)
  })
})

describe('writer helpers', () => {
  it('quotes only when needed', () => {
    expect(csvField('plain')).toBe('plain')
    expect(csvField('a,b')).toBe('"a,b"')
    expect(csvField('say "x"')).toBe('"say ""x"""')
    expect(csvField(null)).toBe('')
    expect(csvField(12.5)).toBe('12.5')
  })
  it('detects blank rows', () => {
    expect(isBlankRow(['', '  '])).toBe(true)
    expect(isBlankRow(['', 'x'])).toBe(false)
  })
})
