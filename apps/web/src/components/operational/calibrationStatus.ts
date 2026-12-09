import { daysUntilIsoDate, LICENSE_WARNING_DAYS } from '@quiver/types'

export type CalibrationDueInput = {
  calibrationDueDate: string | null | undefined
  deactivatedAt?: string | null
}

export type CalibrationStatus =
  | { kind: 'overdue'; daysUntil: number; daysOverdue: number }
  | { kind: 'due_soon'; daysUntil: number }
  | { kind: 'none'; daysUntil: number | null }

export type ActiveCalibrationStatus = Exclude<CalibrationStatus, { kind: 'none' }>

export function classifyCalibrationStatus(
  row: CalibrationDueInput,
  now: Date = new Date(),
): CalibrationStatus {
  if (row.deactivatedAt != null) return { kind: 'none', daysUntil: null }
  const days = daysUntilIsoDate(row.calibrationDueDate, now)
  if (days == null) return { kind: 'none', daysUntil: null }
  if (days < 0) return { kind: 'overdue', daysUntil: days, daysOverdue: Math.abs(days) }
  if (days <= LICENSE_WARNING_DAYS) return { kind: 'due_soon', daysUntil: days }
  return { kind: 'none', daysUntil: days }
}

export function calibrationStatusText(status: ActiveCalibrationStatus): string
export function calibrationStatusText(status: CalibrationStatus): string | null
export function calibrationStatusText(status: CalibrationStatus): string | null {
  if (status.kind === 'overdue') {
    const n = status.daysOverdue
    return `Calibration overdue by ${n} ${n === 1 ? 'day' : 'days'}`
  }
  if (status.kind === 'due_soon') {
    if (status.daysUntil === 0) return 'Calibration due today'
    const n = status.daysUntil
    return `Calibration due in ${n} ${n === 1 ? 'day' : 'days'}`
  }
  return null
}
