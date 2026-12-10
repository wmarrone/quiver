import {
  classifyDueDateStatus,
  dueDateStatusText,
  type ActiveDueDateStatus,
  type DueDateStatus,
} from '@/components/operational/opsDueStatus'

export type CalibrationDueInput = {
  calibrationDueDate: string | null | undefined
  deactivatedAt?: string | null
}

export type CalibrationStatus = DueDateStatus

export type ActiveCalibrationStatus = ActiveDueDateStatus

export function classifyCalibrationStatus(
  row: CalibrationDueInput,
  now: Date = new Date(),
): CalibrationStatus {
  return classifyDueDateStatus(
    { dueDate: row.calibrationDueDate, deactivatedAt: row.deactivatedAt },
    now,
  )
}

export function calibrationStatusText(status: ActiveCalibrationStatus): string
export function calibrationStatusText(status: CalibrationStatus): string | null
export function calibrationStatusText(status: CalibrationStatus): string | null {
  return dueDateStatusText(status, 'Calibration')
}
