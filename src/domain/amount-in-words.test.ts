import { describe, expect, it } from 'vitest'

import { amountInWords, integerToIndianWords } from './amount-in-words'

describe('amount in words (Indian system)', () => {
  it('handles small numbers', () => {
    expect(integerToIndianWords(0)).toBe('Zero')
    expect(integerToIndianWords(7)).toBe('Seven')
    expect(integerToIndianWords(19)).toBe('Nineteen')
    expect(integerToIndianWords(45)).toBe('Forty-Five')
    expect(integerToIndianWords(100)).toBe('One Hundred')
    expect(integerToIndianWords(999)).toBe('Nine Hundred Ninety-Nine')
  })

  it('uses thousand, lakh and crore', () => {
    expect(integerToIndianWords(6628)).toBe('Six Thousand Six Hundred Twenty-Eight')
    expect(integerToIndianWords(123456)).toBe('One Lakh Twenty-Three Thousand Four Hundred Fifty-Six')
    expect(integerToIndianWords(10000000)).toBe('One Crore')
    expect(integerToIndianWords(1234567890)).toBe('One Hundred Twenty-Three Crore Forty-Five Lakh Sixty-Seven Thousand Eight Hundred Ninety')
  })

  it('formats rupees and paise', () => {
    expect(amountInWords(662_800)).toBe('Rupees Six Thousand Six Hundred Twenty-Eight Only')
    expect(amountInWords(105)).toBe('Rupees One and Five Paise Only')
    expect(amountInWords(0)).toBe('Rupees Zero Only')
    expect(() => amountInWords(-1)).toThrow()
  })
})
