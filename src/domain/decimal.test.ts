import { describe, expect, it } from 'vitest'

import { allocateProportionally, bigDivRound, fromScaledInt, mulDivRound, toScaledInt } from './decimal'
import { applyRate, paiseToDecimalString, percentToBp, roundToRupee, rupeesToPaise } from './money'

describe('fixed-point parsing', () => {
  it('parses decimal strings exactly', () => {
    expect(toScaledInt('12.345', 3)).toBe(12345)
    expect(toScaledInt('0.1', 2)).toBe(10)
    expect(toScaledInt('1,23,456.78', 2)).toBe(12345678)
    expect(toScaledInt('-2.5', 1)).toBe(-25)
  })

  it('avoids binary floating point errors', () => {
    expect(toScaledInt(0.1 + 0.2, 2)).toBe(30)
    expect(rupeesToPaise(19.99)).toBe(1999)
    expect(rupeesToPaise(1.005)).toBe(101) // 1.005 is 1.00499999… in binary; toFixed with extra digits rounds up
  })

  it('rounds half away from zero at the requested scale', () => {
    expect(toScaledInt('2.345', 2)).toBe(235)
    expect(toScaledInt('2.344', 2)).toBe(234)
    expect(toScaledInt('-2.345', 2)).toBe(-235)
  })

  it('rejects invalid input', () => {
    expect(() => toScaledInt('abc', 2)).toThrow(/valid decimal/)
    expect(() => toScaledInt('', 2)).toThrow()
    expect(() => toScaledInt(Number.NaN, 2)).toThrow()
  })

  it('formats back to strings', () => {
    expect(fromScaledInt(12345, 2)).toBe('123.45')
    expect(fromScaledInt(-5, 2)).toBe('-0.05')
    expect(paiseToDecimalString(100)).toBe('1.00')
  })
})

describe('rounding helpers', () => {
  it('mulDivRound rounds half away from zero', () => {
    expect(mulDivRound(5, 1, 2)).toBe(3)
    expect(mulDivRound(-5, 1, 2)).toBe(-3)
    expect(mulDivRound(4, 1, 3)).toBe(1)
    expect(bigDivRound(7n, 2n)).toBe(4)
  })

  it('applies percentage rates in basis points', () => {
    expect(percentToBp('18')).toBe(1800)
    expect(percentToBp(2.5)).toBe(250)
    expect(applyRate(10_000, 1800)).toBe(1800)
    expect(applyRate(333, 500)).toBe(17) // 16.65 → 17
  })

  it('rounds to the nearest rupee', () => {
    expect(roundToRupee(662_814)).toBe(662_800)
    expect(roundToRupee(662_850)).toBe(662_900)
    expect(roundToRupee(-150)).toBe(-200)
  })
})

describe('allocateProportionally', () => {
  it('splits exactly using largest remainder', () => {
    const parts = allocateProportionally(10_000, [281_250, 360_000])
    expect(parts).toEqual([4386, 5614])
    expect(parts.reduce((a, b) => a + b, 0)).toBe(10_000)
  })

  it('handles equal weights and tiny totals', () => {
    expect(allocateProportionally(1, [1, 1, 1])).toEqual([1, 0, 0])
    expect(allocateProportionally(0, [0, 0])).toEqual([0, 0])
  })

  it('refuses to allocate across zero weights', () => {
    expect(() => allocateProportionally(5, [0, 0])).toThrow()
  })
})
