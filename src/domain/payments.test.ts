import { describe, expect, it } from 'vitest'

import { evaluateCashTender, parseRupeeInput, quickCashOptions } from './cash'
import { buildUpiUri, isValidPayeeName, isValidVpa, upiAmount, upiEncode } from './upi'

// SYNTHETIC test values: "merchantname@upi" is a placeholder, not a real account.
const base = { vpa: 'merchantname@upi', payeeName: 'Guru Prasad Textiles', note: 'Invoice GPT/26-27/00012', transactionRef: 'GPT2612100A1B2C3D4E5F' }

describe('UPI payment links', () => {
  it.each([
    [45_000, '450.00'],
    [45_050, '450.50'],
    [45_075, '450.75'],
    [125_025, '1250.25'],
    [1_099_999, '10999.99'],
    [1, '0.01'],
  ])('%i paise → am=%s (never rounded to rupees)', (paise, am) => {
    expect(upiAmount(paise)).toBe(am)
    expect(buildUpiUri({ ...base, amountPaise: paise })).toContain(`&am=${am}&`)
  })

  it('builds the standard intent with encoded name and note, literal VPA and unique reference', () => {
    expect(buildUpiUri({ ...base, amountPaise: 45_075 })).toBe(
      'upi://pay?pa=merchantname@upi&pn=Guru%20Prasad%20Textiles&am=450.75&cu=INR&tn=Invoice%20GPT%2F26-27%2F00012&tr=GPT2612100A1B2C3D4E5F',
    )
  })

  it('percent-encodes special and non-ASCII characters as UTF-8', () => {
    expect(upiEncode("Sri & Sons' #1 + 50% ₹")).toBe('Sri%20%26%20Sons%27%20%231%20%2B%2050%25%20%E2%82%B9')
    expect(upiEncode('a=b&c?d')).toBe('a%3Db%26c%3Fd')
  })

  it('rejects invalid UPI IDs, amounts and references', () => {
    for (const bad of ['', 'merchant', '@upi', 'merchant@', 'mer chant@upi', 'merchant@1bank', 'a@b']) expect(isValidVpa(bad)).toBe(false)
    for (const good of ['merchantname@upi', 'guru.prasad-01@okicici', 'shop_2024@ybl']) expect(isValidVpa(good)).toBe(true)
    expect(() => buildUpiUri({ ...base, vpa: 'not-a-vpa', amountPaise: 100 })).toThrow(/name@bank/)
    expect(() => upiAmount(0)).toThrow()
    expect(() => upiAmount(-5)).toThrow()
    expect(() => upiAmount(450.5)).toThrow()
    expect(() => buildUpiUri({ ...base, transactionRef: 'short', amountPaise: 100 })).toThrow(/reference/)
    expect(isValidPayeeName('Guru Prasad Textiles')).toBe(true)
    expect(isValidPayeeName('')).toBe(false)
    expect(isValidPayeeName('x'.repeat(51))).toBe(false)
  })
})

describe('cash tendering (exact paise)', () => {
  it('parses rupee input strictly', () => {
    expect(parseRupeeInput('500')).toBe(50_000)
    expect(parseRupeeInput('450.5')).toBe(45_050)
    expect(parseRupeeInput('450.75')).toBe(45_075)
    expect(parseRupeeInput('1,250.25')).toBe(125_025)
    expect(parseRupeeInput('  ')).toBeNull()
    for (const bad of ['abc', '-5', '1.234', '1e3', '450.', '.5', '1 000']) expect(() => parseRupeeInput(bad)).toThrow(/amount/)
  })

  it('exact cash: no change', () => {
    expect(evaluateCashTender(45_000, 45_000)).toEqual({ appliedPaise: 45_000, tenderedPaise: 45_000, changePaise: 0, shortPaise: 0, isFullPayment: true })
  })

  it('₹500 against ₹450 → ₹50 change; ₹500 against ₹450.75 → ₹49.25 change', () => {
    expect(evaluateCashTender(45_000, 50_000).changePaise).toBe(5_000)
    expect(evaluateCashTender(45_075, 50_000).changePaise).toBe(4_925)
  })

  it('insufficient cash is not a full payment and never gives negative change', () => {
    const t = evaluateCashTender(45_075, 40_000)
    expect(t).toMatchObject({ isFullPayment: false, shortPaise: 5_075, changePaise: 0, appliedPaise: 40_000 })
    expect(() => evaluateCashTender(45_000, -1)).toThrow()
  })

  it('quick-cash buttons are absolute amounts that cover the bill, starting with the exact amount', () => {
    expect(quickCashOptions(45_000)).toEqual([45_000, 50_000, 100_000, 200_000])
    expect(quickCashOptions(45_075)).toEqual([45_075, 50_000, 100_000, 200_000])
    expect(quickCashOptions(5_000)).toEqual([5_000, 10_000, 20_000, 50_000, 100_000, 200_000])
    expect(quickCashOptions(125_025)).toEqual([125_025, 130_000, 150_000, 200_000])
  })
})

describe('exact paise end to end (round-off off — owner decision)', () => {
  // Rate is a test input only; the app never hard-codes GST rates.
  it.each([
    [45_000, 50_000],
    [45_050, 50_000],
    [45_075, 50_000],
    [125_025, 200_000],
    [1_099_999, 1_100_000],
  ])('%i paise: retail invoice total = price; QR amount = total; change = tendered − total', async (pricePaise, tenderedPaise) => {
    const { computeInvoice } = await import('./invoice')
    const { summarizeReceipt } = await import('../features/sales/receipt-logic')
    const inv = computeInvoice({
      lines: [{ key: '1', description: 't', hsnCode: '9999', uom: 'piece', quantityMilli: 1000, unitPricePaise: pricePaise, listPricePaise: pricePaise, priceSource: 'retail', gstRateBp: 500 }],
      supplyType: 'intra_state',
      pricesIncludeTax: true,
      roundOffToRupee: false,
    })
    expect(inv.totals.grandTotalPaise).toBe(pricePaise)
    expect(inv.totals.roundOffPaise).toBe(0)
    expect(inv.totals.taxablePaise + inv.totals.cgstPaise + inv.totals.sgstPaise).toBe(pricePaise)
    expect(buildUpiUri({ ...base, amountPaise: inv.totals.grandTotalPaise })).toContain(`&am=${upiAmount(pricePaise)}&`)
    expect(evaluateCashTender(inv.totals.grandTotalPaise, tenderedPaise).changePaise).toBe(tenderedPaise - pricePaise)
    const receipt = summarizeReceipt({ cancelled: false, isCreditSale: false, grandTotalRupees: pricePaise / 100, outstandingRupees: 0, payments: [{ status: 'confirmed', amount: pricePaise / 100, changeReturned: (tenderedPaise - pricePaise) / 100 }] })
    expect(receipt).toMatchObject({ status: 'PAID', paidPaise: pricePaise, outstandingPaise: 0, changePaise: tenderedPaise - pricePaise })
  })

  it('₹450.75 is requested as 450.75 (never 451.00) and ₹500 gives ₹49.25 change', () => {
    expect(buildUpiUri({ ...base, amountPaise: 45_075 })).toContain('&am=450.75&')
    expect(evaluateCashTender(45_075, 50_000).changePaise).toBe(4_925)
  })
})
