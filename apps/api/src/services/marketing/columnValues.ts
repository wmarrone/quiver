import { isMarketingSupportListColumnKey, type MarketingSupportListColumnKey } from '@quiver/types'
import type { CandidateGraph, MatchTrigger } from './candidateGraph.js'

function iso(value: Date | string | null | undefined): string {
  if (value == null) return ''
  if (typeof value === 'string') return value
  return value.toISOString()
}

function visitFor(graph: CandidateGraph, trigger?: MatchTrigger) {
  if (trigger?.arm !== 'visit') return undefined
  return graph.visits.find((v) => v.id === trigger.visitId)
}

function deviceFor(graph: CandidateGraph, trigger?: MatchTrigger) {
  if (trigger?.arm !== 'device') return undefined
  return graph.devices.find((d) => d.id === trigger.deviceId)
}

export function columnCell(
  key: MarketingSupportListColumnKey,
  graph: CandidateGraph,
  trigger?: MatchTrigger,
): string {
  const p = graph.patient
  const v = visitFor(graph, trigger)
  const d = deviceFor(graph, trigger)
  switch (key) {
    case 'patient.slug':
      return p.slug
    case 'patient.given_name':
      return p.givenName ?? ''
    case 'patient.family_name':
      return p.familyName ?? ''
    case 'patient.preferred_name':
      return p.preferredName ?? ''
    case 'patient.display_full_name':
      return p.displayFullName ?? ''
    case 'patient.date_of_birth':
      return p.dateOfBirth ?? ''
    case 'patient.email':
      return p.email ?? ''
    case 'patient.phone':
      return p.phone ?? ''
    case 'patient.do_not_email':
      return p.doNotEmail ? 'true' : 'false'
    case 'patient.do_not_message':
      return p.doNotMessage ? 'true' : 'false'
    case 'patient.city':
      return p.city ?? ''
    case 'patient.state':
      return p.state ?? ''
    case 'patient.postal_code':
      return p.postalCode ?? ''
    case 'visit.slug':
      return v?.slug ?? ''
    case 'visit.status':
      return v?.status ?? ''
    case 'visit.scheduled_at':
      return iso(v?.scheduledAt)
    case 'visit.ended_at':
      return iso(v?.endedAt)
    case 'visit.type_name':
      return v?.typeName ?? ''
    case 'visit.quiver_type_key':
      return v?.quiverAppointmentTypeKey ?? ''
    case 'visit.location_name':
      return v?.locationName ?? ''
    case 'visit.provider_name':
      return v?.providerName ?? ''
    case 'device.type_code':
      return d?.typeCode ?? ''
    case 'device.observed_at':
      return iso(d?.observedAt)
    default: {
      const _never: never = key
      throw new Error(`Unexpected column: ${String(_never)}`)
    }
  }
}

export function escapeCsvCell(value: string): string {
  let cell = value
  // Excel trims leading space, tab, and line breaks before it decides a cell is a formula.
  if (/^[\t\r\n ]*[=+\-@]/.test(cell)) cell = `'${cell}`
  if (/[",\n\r]/.test(cell)) {
    return `"${cell.replace(/"/g, '""')}"`
  }
  return cell
}

export class UnknownTemplateTokenError extends Error {
  readonly code = 'unknown_token'
  constructor(readonly token: string) {
    super('Webhook template token is not in the column allowlist')
    this.name = 'UnknownTemplateTokenError'
  }
}

const TOKEN = /\{\{\s*([A-Za-z0-9_.]+)\s*\}\}/g

/** Replace `{{column.key}}` tokens. Unknown tokens throw and do not emit a partial body. */
export function hydrateTemplate(
  template: string,
  columnKeys: readonly MarketingSupportListColumnKey[],
  graph: CandidateGraph,
  trigger?: MatchTrigger,
  mapValue: (value: string) => string = (value) => value,
): string {
  const allowed = new Set<string>(columnKeys)
  return template.replace(TOKEN, (_full, key: string) => {
    if (!allowed.has(key) || !isMarketingSupportListColumnKey(key)) {
      throw new UnknownTemplateTokenError(key)
    }
    return mapValue(columnCell(key, graph, trigger))
  })
}

export function buildCsv(
  columnKeys: readonly MarketingSupportListColumnKey[],
  rows: Array<{ graph: CandidateGraph; trigger?: MatchTrigger }>,
): string {
  const headers = columnKeys.map((k) => k)
  const lines = [headers.map(escapeCsvCell).join(',')]
  for (const row of rows) {
    lines.push(
      columnKeys.map((k) => escapeCsvCell(columnCell(k, row.graph, row.trigger))).join(','),
    )
  }
  return `${lines.join('\r\n')}\r\n`
}

export function patientDisplayName(graph: CandidateGraph): string {
  const p = graph.patient
  if (p.displayFullName != null && p.displayFullName.trim().length > 0) return p.displayFullName
  const joined = [p.givenName, p.familyName].filter(Boolean).join(' ').trim()
  return joined.length > 0 ? joined : p.slug
}
