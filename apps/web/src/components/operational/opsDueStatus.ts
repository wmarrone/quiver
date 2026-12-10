import { daysUntilIsoDate, LICENSE_WARNING_DAYS } from '@quiver/types'

export type DueDateInput = {
  dueDate: string | null | undefined
  deactivatedAt?: string | null
}

export type DueDateStatus =
  | { kind: 'overdue'; daysUntil: number; daysOverdue: number }
  | { kind: 'due_soon'; daysUntil: number }
  | { kind: 'none'; daysUntil: number | null }

export type ActiveDueDateStatus = Exclude<DueDateStatus, { kind: 'none' }>

export function classifyDueDateStatus(input: DueDateInput, now: Date = new Date()): DueDateStatus {
  if (input.deactivatedAt != null) return { kind: 'none', daysUntil: null }
  const days = daysUntilIsoDate(input.dueDate, now)
  if (days == null) return { kind: 'none', daysUntil: null }
  if (days < 0) return { kind: 'overdue', daysUntil: days, daysOverdue: Math.abs(days) }
  if (days <= LICENSE_WARNING_DAYS) return { kind: 'due_soon', daysUntil: days }
  return { kind: 'none', daysUntil: days }
}

export function dueDateStatusText(status: ActiveDueDateStatus, prefix: string): string
export function dueDateStatusText(status: DueDateStatus, prefix: string): string | null
export function dueDateStatusText(status: DueDateStatus, prefix: string): string | null {
  if (status.kind === 'overdue') {
    const n = status.daysOverdue
    return `${prefix} overdue by ${n} ${n === 1 ? 'day' : 'days'}`
  }
  if (status.kind === 'due_soon') {
    if (status.daysUntil === 0) return `${prefix} due today`
    const n = status.daysUntil
    return `${prefix} due in ${n} ${n === 1 ? 'day' : 'days'}`
  }
  return null
}
