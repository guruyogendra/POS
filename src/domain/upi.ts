import { DomainError } from './errors'
import type { Paise } from './money'

/**
 * UPI payment-intent links (upi://pay?...) for dynamic QR codes.
 *
 * A QR code only REQUESTS a payment. It never proves that money arrived: payments made
 * against it stay "pending verification" until an authorised user records the bank UTR
 * (or a verified payment-gateway webhook confirms them).
 *
 * The same link is built on the server (app.upi_uri in migration 0017); the server's
 * version is what the POS shows. This module is used for the settings preview and tests,
 * and must produce byte-identical output.
 */

/** handle@psp — format only. It does NOT prove the account exists or belongs to the business. */
const VPA_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,255}@[A-Za-z][A-Za-z0-9.-]{1,63}$/

export function isValidVpa(vpa: string): boolean {
  return VPA_RE.test(vpa.trim())
}

/** Payee names: 1–50 characters (letters, digits, spaces and . & ' -). */
export function isValidPayeeName(name: string): boolean {
  return /^[A-Za-z0-9 .&'-]{1,50}$/.test(name.trim()) && name.trim().length > 0
}

/** Formats integer paise as a UPI amount: always two decimals, never rounded to rupees. */
export function upiAmount(paise: Paise): string {
  if (!Number.isSafeInteger(paise) || paise <= 0) throw new DomainError('INVALID_AMOUNT', 'UPI amount must be a positive whole number of paise')
  const rupees = Math.floor(paise / 100)
  const rest = paise % 100
  return `${rupees}.${String(rest).padStart(2, '0')}`
}

/** RFC 3986 percent-encoding of UTF-8 bytes; only A–Z a–z 0–9 - . _ ~ stay literal (matches app.url_encode). */
export function upiEncode(value: string): string {
  const bytes = new TextEncoder().encode(value)
  let out = ''
  for (const b of bytes) {
    const literal = (b >= 48 && b <= 57) || (b >= 65 && b <= 90) || (b >= 97 && b <= 122) || b === 45 || b === 46 || b === 95 || b === 126
    out += literal ? String.fromCharCode(b) : `%${b.toString(16).toUpperCase().padStart(2, '0')}`
  }
  return out
}

export interface UpiIntent {
  /** Payee VPA (pa) — from business settings, never hard-coded. */
  vpa: string
  /** Payee name shown in the payer's app (pn). */
  payeeName: string
  /** Exact amount due, in integer paise (am). */
  amountPaise: Paise
  /** Transaction note (tn), e.g. "Invoice GPT/26-27/00012". */
  note: string
  /** Unique transaction reference for this payment attempt (tr). */
  transactionRef: string
}

export function buildUpiUri(intent: UpiIntent): string {
  if (!isValidVpa(intent.vpa)) throw new DomainError('INVALID_VPA', 'UPI ID is not in the form name@bank')
  if (!intent.payeeName.trim()) throw new DomainError('INVALID_PAYEE', 'Payee name is required')
  if (!/^[A-Za-z0-9]{8,35}$/.test(intent.transactionRef)) throw new DomainError('INVALID_REFERENCE', 'Transaction reference must be 8–35 letters/digits')
  const params = [
    // The VPA is validated to contain only URL-safe characters and "@", which UPI apps expect literally.
    `pa=${intent.vpa.trim()}`,
    `pn=${upiEncode(intent.payeeName.trim())}`,
    `am=${upiAmount(intent.amountPaise)}`,
    'cu=INR',
    `tn=${upiEncode(intent.note.trim().slice(0, 80))}`,
    `tr=${intent.transactionRef}`,
  ]
  return `upi://pay?${params.join('&')}`
}
