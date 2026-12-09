import type { RollStatus, StockMovementType } from '@/data/models'

export const ROLL_STATUS_LABELS: Record<RollStatus, string> = {
  available: 'Available',
  remnant: 'Remnant',
  depleted: 'Depleted',
  damaged: 'Damaged',
  in_transit: 'In transit',
}

export const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  receipt: 'Receipt',
  sale: 'Sale',
  sale_cancel: 'Sale cancelled',
  transfer_out: 'Transfer out',
  transfer_in: 'Transfer in',
  adjustment_increase: 'Adjustment +',
  adjustment_decrease: 'Adjustment −',
  damage: 'Damage',
}
