import { isValidGstin, stateCodeFromGstin } from '@/domain/gst'
import { GST_STATES } from '@/domain/indian-states'

/**
 * GSTIN / PAN / state consistency checks shared by the business settings and
 * customer forms. The database enforces the same rules (CHECK constraints).
 * Format + checksum only: nothing here verifies that a GSTIN is active on the GST portal.
 */

export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/

export const GSTIN_OK_MESSAGE = 'Format and checksum OK — not verified with the GST portal'
export const GSTIN_INVALID_MESSAGE = 'Invalid GSTIN: 15 characters, e.g. 29ABCDE1234F1Z5, and the last character must match the checksum'
export const PAN_INVALID_MESSAGE = 'PAN must look like ABCDE1234F'

export const normalizeId = (v: string) => v.trim().toUpperCase()

/** Characters 3–12 of a GSTIN are the holder's PAN. */
export function panFromGstin(gstin: string): string {
  return normalizeId(gstin).slice(2, 12)
}

export function isKnownStateCode(code: string): boolean {
  return GST_STATES.some((s) => s.code === code)
}

/** Live feedback while typing a GSTIN: null when empty. */
export function gstinFeedback(raw: string): { ok: boolean; message: string } | null {
  const v = normalizeId(raw)
  if (v === '') return null
  if (v.length < 15) return { ok: false, message: `${v.length} of 15 characters` }
  return isValidGstin(v) ? { ok: true, message: GSTIN_OK_MESSAGE } : { ok: false, message: GSTIN_INVALID_MESSAGE }
}

export interface GstIdentityIssue {
  path: 'pan' | 'stateCode'
  message: string
}

/** Cross-field rules for an (already format-checked) GSTIN with PAN and state code. Blank values are skipped. */
export function gstIdentityIssues(v: { gstin: string; pan: string; stateCode: string }): GstIdentityIssue[] {
  const gstin = normalizeId(v.gstin)
  const pan = normalizeId(v.pan)
  const stateCode = v.stateCode.trim()
  const issues: GstIdentityIssue[] = []
  if (!gstin || !isValidGstin(gstin)) return issues
  const gstinState = stateCodeFromGstin(gstin)
  if (stateCode && stateCode !== gstinState) {
    issues.push({ path: 'stateCode', message: `The GSTIN starts with ${gstinState}; the state must be ${gstinState}` })
  }
  if (pan && PAN_RE.test(pan) && pan !== panFromGstin(gstin)) {
    issues.push({ path: 'pan', message: `PAN must match characters 3–12 of the GSTIN (${panFromGstin(gstin)})` })
  }
  return issues
}
