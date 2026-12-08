import { assertInteger } from './decimal'
import { assert } from './errors'
import type { Paise } from './money'

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function belowHundred(n: number): string {
  if (n < 20) return ONES[n]!
  const t = TENS[Math.floor(n / 10)]!
  const o = ONES[n % 10]!
  return o ? `${t}-${o}` : t
}

function belowThousand(n: number): string {
  const h = Math.floor(n / 100)
  const rest = n % 100
  return [h ? `${ONES[h]} Hundred` : '', rest ? belowHundred(rest) : ''].filter(Boolean).join(' ')
}

/** Integer to words in the Indian numbering system (thousand, lakh, crore). */
export function integerToIndianWords(n: number): string {
  assertInteger(n, 'amount')
  assert(n >= 0, 'NEGATIVE_AMOUNT', 'Amount cannot be negative')
  if (n === 0) return 'Zero'
  const parts: string[] = []
  const crore = Math.floor(n / 10_000_000)
  let rest = n % 10_000_000
  if (crore) parts.push(`${integerToIndianWords(crore)} Crore`)
  const lakh = Math.floor(rest / 100_000)
  rest %= 100_000
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`)
  const thousand = Math.floor(rest / 1000)
  rest %= 1000
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`)
  if (rest) parts.push(belowThousand(rest))
  return parts.join(' ')
}

/** e.g. 662800 paise → "Rupees Six Thousand Six Hundred Twenty-Eight Only". */
export function amountInWords(amount: Paise): string {
  assertInteger(amount, 'amount')
  assert(amount >= 0, 'NEGATIVE_AMOUNT', 'Amount cannot be negative')
  const rupees = Math.floor(amount / 100)
  const paise = amount % 100
  const r = `Rupees ${integerToIndianWords(rupees)}`
  return paise ? `${r} and ${belowHundred(paise)} Paise Only` : `${r} Only`
}
