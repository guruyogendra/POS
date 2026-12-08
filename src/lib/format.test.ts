import { describe, expect, it } from 'vitest'

import { formatCurrency, formatDate, formatPercent, formatStock } from './format'

describe('display formatting', () => {
  it('formats rupees in Indian grouping', () => {
    expect(formatCurrency(123456.5)).toBe('₹1,23,456.50')
    expect(formatCurrency(null)).toBe('—')
  })

  it('formats stock with units', () => {
    expect(formatStock(88, 'meter')).toBe('88.00 m')
    expect(formatStock(12.345, 'meter')).toBe('12.345 m')
    expect(formatStock(7, 'piece')).toBe('7 pcs')
  })

  it('formats dates without timezone shifts', () => {
    expect(formatDate('2026-04-01')).toBe('01 Apr 2026')
    expect(formatDate(null)).toBe('—')
  })

  it('formats percentages', () => {
    expect(formatPercent(18)).toBe('18%')
    expect(formatPercent(2.5)).toBe('2.50%')
  })
})
