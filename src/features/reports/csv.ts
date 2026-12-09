import type { LocationType } from '@/data/models'
import { todayInIndia } from '@/domain/dates'

import { downloadCsvText } from '@/lib/csv'

import { toCsv, type CsvCell } from './report-logic'

/** Triggers a client-side CSV download (UTF-8 with BOM so Excel shows ₹ and names correctly). */
export function downloadCsv(name: string, headers: string[], rows: CsvCell[][]): void {
  downloadCsvText(`${name}-${todayInIndia()}.csv`, toCsv(headers, rows))
}

/** CSV-friendly numbers (3 dp for meters, whole pieces). */
export const csvMeters = (v: number): string => v.toFixed(3)
export const csvPieces = (v: number): string => String(Math.round(v))
export const typeLabel = (t: LocationType | null): string => (t === 'retail' ? 'Retail' : t === 'warehouse' ? 'Warehouse' : '')
