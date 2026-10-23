import { HEARING_AID_TYPE_CODE } from '@quiver/definitions'
import {
  FITTING_QUIVER_TYPE_KEYS,
  deviceTriggerKey,
  emailHost,
  emailHostMatchesPattern,
  emailIsBlank,
  visitTriggerKey,
  type MarketingSupportListCriteria,
} from '@quiver/types'
import {
  CriteriaNotImplementedError,
  type CandidateDevice,
  type CandidateGraph,
  type CandidateVisit,
  type MatchResult,
  type MatchTrigger,
} from './candidateGraph.js'

export type EvaluateMatchOptions = {
  streamDedupe: boolean
}

const MS_PER_DAY = 24 * 60 * 60 * 1000
const FITTING_KEYS = new Set<string>(FITTING_QUIVER_TYPE_KEYS)

function asDate(value: Date | string | null | undefined): Date | null {
  if (value == null) return null
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
}

function addDays(d: Date, days: number): Date {
  return new Date(startOfUtcDay(d).getTime() + days * MS_PER_DAY)
}

/** Minimum wait is UTC calendar days (event date + N <= evaluation date). */
function delayElapsed(eventAt: Date, delayDays: number, evaluationAt: Date): boolean {
  return addDays(eventAt, delayDays) <= startOfUtcDay(evaluationAt)
}

/**
 * Inclusive window of UTC calendar dates. The maximum, when set, is event date + maxDelayDays
 * still on or after the evaluation date. Omit it and the wait has no ceiling.
 */
function delayInWindow(
  eventAt: Date,
  delayDays: number,
  maxDelayDays: number | undefined,
  evaluationAt: Date,
): boolean {
  if (!delayElapsed(eventAt, delayDays, evaluationAt)) return false
  if (maxDelayDays == null) return true
  return startOfUtcDay(evaluationAt) <= addDays(eventAt, maxDelayDays)
}

function addMonths(d: Date, months: number): Date {
  const out = new Date(d.getTime())
  out.setUTCMonth(out.getUTCMonth() + months)
  return out
}

function ageYearsAt(dob: string | null, at: Date): number | null {
  if (dob == null || dob.length === 0) return null
  const born = new Date(`${dob}T00:00:00.000Z`)
  if (Number.isNaN(born.getTime())) return null
  let years = at.getUTCFullYear() - born.getUTCFullYear()
  const monthDelta = at.getUTCMonth() - born.getUTCMonth()
  if (monthDelta < 0 || (monthDelta === 0 && at.getUTCDate() < born.getUTCDate())) {
    years -= 1
  }
  return years
}

function liveVisits(graph: CandidateGraph): CandidateVisit[] {
  return graph.visits.filter((v) => v.deactivatedAt == null)
}

function visitEventAt(visit: CandidateVisit): Date | null {
  return asDate(visit.endedAt) ?? asDate(visit.visitAnchorAt)
}

function isCompleted(visit: CandidateVisit): boolean {
  return visit.status === 'completed'
}

function isFittingVisit(visit: CandidateVisit): boolean {
  return visit.quiverAppointmentTypeKey != null && FITTING_KEYS.has(visit.quiverAppointmentTypeKey)
}

function liveHaidDevices(graph: CandidateGraph): CandidateDevice[] {
  return graph.devices.filter(
    (d) => d.typeCode === HEARING_AID_TYPE_CODE && d.discardedAt == null && d.deactivatedAt == null,
  )
}

/** Interim: not-returned = live HAID and no returned line. Not tied to the visit. */
function notReturnedDevices(graph: CandidateGraph): CandidateDevice[] {
  return liveHaidDevices(graph).filter((d) => d.lineReturnedAt == null)
}

function deviceEventAt(device: CandidateDevice): Date | null {
  return asDate(device.observedAt) ?? asDate(device.lineDeliveredAt)
}

function latestVisitTrigger(visits: CandidateVisit[]): MatchTrigger | undefined {
  if (visits.length === 0) return undefined
  const sorted = [...visits].sort((x, y) => {
    const xt = visitEventAt(x)?.getTime() ?? 0
    const yt = visitEventAt(y)?.getTime() ?? 0
    return yt - xt
  })
  const v = sorted[0]!
  return { arm: 'visit', visitId: v.id, triggerKey: visitTriggerKey(v.id) }
}

function latestDeviceTrigger(devices: CandidateDevice[]): MatchTrigger | undefined {
  if (devices.length === 0) return undefined
  const sorted = [...devices].sort((x, y) => {
    const xt = deviceEventAt(x)?.getTime() ?? 0
    const yt = deviceEventAt(y)?.getTime() ?? 0
    return yt - xt
  })
  const d = sorted[0]!
  return { arm: 'device', deviceId: d.id, triggerKey: deviceTriggerKey(d.id) }
}

function visitsMatchingTypes(
  visits: CandidateVisit[],
  mode: 'all' | 'include' | 'exclude',
  quiverKeys: readonly string[],
): CandidateVisit[] {
  if (mode === 'all' || quiverKeys.length === 0) return visits
  const allow = new Set(quiverKeys)
  if (mode === 'include') {
    return visits.filter(
      (v) => v.quiverAppointmentTypeKey != null && allow.has(v.quiverAppointmentTypeKey),
    )
  }
  return visits.filter(
    (v) => v.quiverAppointmentTypeKey == null || !allow.has(v.quiverAppointmentTypeKey),
  )
}

function assertEventImplemented(event: string): void {
  if (event === 'haf_completed') {
    throw new CriteriaNotImplementedError('haf_completed')
  }
}

function isVisitDelayEvent(event: string): boolean {
  return event === 'fitting_completed' || event === 'appointment_completed'
}

function visitMatchesDelay(
  visit: CandidateVisit,
  event: 'fitting_completed' | 'appointment_completed',
  delayDays: number,
  maxDelayDays: number | undefined,
  evaluationAt: Date,
): boolean {
  if (event === 'fitting_completed') {
    if (!isCompleted(visit) || !isFittingVisit(visit)) return false
  } else if (!isCompleted(visit)) {
    return false
  }
  const at = visitEventAt(visit)
  return at != null && delayInWindow(at, delayDays, maxDelayDays, evaluationAt)
}

function patientLevelOk(
  graph: CandidateGraph,
  criteria: MarketingSupportListCriteria,
  evaluationAt: Date,
): boolean {
  for (const predicate of criteria.all) {
    if (predicate.type === 'age_min') {
      const age = ageYearsAt(graph.patient.dateOfBirth, evaluationAt)
      if (age == null || age < predicate.years) return false
    } else if (predicate.type === 'not_returned') {
      if (notReturnedDevices(graph).length === 0) return false
    } else if (predicate.type === 'no_future_appointment_within') {
      const windowEnd = addMonths(evaluationAt, predicate.months)
      const future = liveVisits(graph).some((v) => {
        if (v.status === 'canceled') return false
        const scheduled = asDate(v.scheduledAt)
        return scheduled != null && scheduled > evaluationAt && scheduled < windowEnd
      })
      if (future) return false
    } else if (predicate.type === 'has_hearing_aid_fit') {
      if (liveHaidDevices(graph).length === 0) return false
    } else if (predicate.type === 'exclude_email_domains') {
      if (predicate.excludeMissingEmail && emailIsBlank(graph.patient.email)) return false
      const host = emailHost(graph.patient.email)
      if (
        host != null &&
        predicate.domains.some((pattern) => emailHostMatchesPattern(host, pattern))
      ) {
        return false
      }
    }
  }
  return true
}

function deviceArmOk(
  graph: CandidateGraph,
  criteria: MarketingSupportListCriteria,
  evaluationAt: Date,
): { ok: boolean; trigger?: MatchTrigger } {
  let devices = liveHaidDevices(graph)
  let sawDeviceRule = false
  for (const predicate of criteria.all) {
    if (predicate.type === 'event_delay' && predicate.event === 'ha_fit') {
      sawDeviceRule = true
      devices = devices.filter((d) => {
        const at = deviceEventAt(d)
        return (
          at != null && delayInWindow(at, predicate.delayDays, predicate.maxDelayDays, evaluationAt)
        )
      })
    }
  }
  const wantsFit = criteria.all.some((p) => p.type === 'has_hearing_aid_fit')
  if (!sawDeviceRule && !wantsFit) return { ok: true }
  if (devices.length === 0) return { ok: false }
  return { ok: true, trigger: latestDeviceTrigger(devices) }
}

/**
 * Pure matcher. Delay, status, and appointment type constrain one visit.
 * Age, not-returned, and no-future-visit are patient-level. A device rule
 * does not replace a visit trigger.
 */
export function evaluateMatch(
  graph: CandidateGraph,
  criteria: MarketingSupportListCriteria,
  evaluationAt: Date,
  options: EvaluateMatchOptions,
): MatchResult {
  if (graph.patient.deactivatedAt != null) {
    return { matched: false }
  }
  if (options.streamDedupe && graph.liveMembershipOnThisList) {
    return { matched: false }
  }

  for (const predicate of criteria.all) {
    if (predicate.type === 'event_delay') assertEventImplemented(predicate.event)
  }

  if (!patientLevelOk(graph, criteria, evaluationAt)) {
    return { matched: false }
  }

  const visitScoped = criteria.all.filter(
    (p) =>
      p.type === 'appointment_status' ||
      p.type === 'appointment_types' ||
      (p.type === 'event_delay' && isVisitDelayEvent(p.event)),
  )

  let visitTrigger: MatchTrigger | undefined
  if (visitScoped.length > 0) {
    let candidates = liveVisits(graph)
    for (const predicate of visitScoped) {
      if (predicate.type === 'event_delay' && isVisitDelayEvent(predicate.event)) {
        const event = predicate.event
        if (event === 'fitting_completed' || event === 'appointment_completed') {
          candidates = candidates.filter((v) =>
            visitMatchesDelay(v, event, predicate.delayDays, predicate.maxDelayDays, evaluationAt),
          )
        }
      } else if (predicate.type === 'appointment_status') {
        candidates = candidates.filter((v) => v.status === predicate.status)
      } else if (predicate.type === 'appointment_types') {
        candidates = visitsMatchingTypes(candidates, predicate.mode, predicate.quiverKeys)
      }
    }
    if (candidates.length === 0) return { matched: false }
    visitTrigger = latestVisitTrigger(candidates)
  }

  const device = deviceArmOk(graph, criteria, evaluationAt)
  if (!device.ok) return { matched: false }

  if (visitTrigger != null) {
    return { matched: true, trigger: visitTrigger }
  }
  if (device.trigger != null) {
    return { matched: true, trigger: device.trigger }
  }
  return { matched: false }
}

export function collectUnimplementedEvents(criteria: MarketingSupportListCriteria): string[] {
  const events: string[] = []
  for (const p of criteria.all) {
    if (p.type === 'event_delay' && p.event === 'haf_completed') {
      events.push('haf_completed')
    }
  }
  return events
}
