import {
  FITTING_QUIVER_TYPE_KEYS,
  deviceTriggerKey,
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

type Predicate = MarketingSupportListCriteria['all'][number]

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

/** D7 interim: delay is civil UTC days (event date + N <= evaluation date). */
function delayElapsed(eventAt: Date, delayDays: number, evaluationAt: Date): boolean {
  return addDays(eventAt, delayDays) <= startOfUtcDay(evaluationAt)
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
    (d) => d.typeCode === 'HAID' && d.discardedAt == null && d.deactivatedAt == null,
  )
}

/** D2 interim: not-returned = live HAID (deactivated_at null) and no returned line. */
function notReturnedDevices(graph: CandidateGraph): CandidateDevice[] {
  return liveHaidDevices(graph).filter((d) => d.lineReturnedAt == null)
}

function deviceEventAt(device: CandidateDevice): Date | null {
  return asDate(device.observedAt) ?? asDate(device.lineDeliveredAt)
}

function preferTrigger(
  a: MatchTrigger | undefined,
  b: MatchTrigger | undefined,
): MatchTrigger | undefined {
  if (a?.arm === 'visit') return a
  if (b?.arm === 'visit') return b
  return a ?? b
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

type PredicateEval = { ok: boolean; trigger?: MatchTrigger }

function evaluatePredicate(
  graph: CandidateGraph,
  predicate: Predicate,
  evaluationAt: Date,
): PredicateEval {
  switch (predicate.type) {
    case 'event_delay': {
      assertEventImplemented(predicate.event)
      switch (predicate.event) {
        case 'fitting_completed': {
          const hits = liveVisits(graph).filter((v) => {
            if (!isCompleted(v) || !isFittingVisit(v)) return false
            const e = visitEventAt(v)
            return e != null && delayElapsed(e, predicate.delayDays, evaluationAt)
          })
          return { ok: hits.length > 0, trigger: latestVisitTrigger(hits) }
        }
        case 'appointment_completed': {
          const hits = liveVisits(graph).filter((v) => {
            if (!isCompleted(v)) return false
            const e = visitEventAt(v)
            return e != null && delayElapsed(e, predicate.delayDays, evaluationAt)
          })
          return { ok: hits.length > 0, trigger: latestVisitTrigger(hits) }
        }
        case 'ha_fit': {
          const hits = liveHaidDevices(graph).filter((d) => {
            const e = deviceEventAt(d)
            return e != null && delayElapsed(e, predicate.delayDays, evaluationAt)
          })
          return { ok: hits.length > 0, trigger: latestDeviceTrigger(hits) }
        }
        case 'haf_completed': {
          throw new CriteriaNotImplementedError('haf_completed')
        }
        default: {
          const _never: never = predicate.event
          throw new Error(`Unexpected event: ${String(_never)}`)
        }
      }
    }
    case 'appointment_status': {
      const hits = liveVisits(graph).filter((v) => v.status === predicate.status)
      return { ok: hits.length > 0, trigger: latestVisitTrigger(hits) }
    }
    case 'appointment_types': {
      const hits = visitsMatchingTypes(liveVisits(graph), predicate.mode, predicate.quiverKeys)
      return {
        ok: predicate.mode === 'all' ? true : hits.length > 0,
        trigger: latestVisitTrigger(hits),
      }
    }
    case 'age_min': {
      const age = ageYearsAt(graph.patient.dateOfBirth, evaluationAt)
      return { ok: age != null && age >= predicate.years }
    }
    case 'has_hearing_aid_fit': {
      const hits = liveHaidDevices(graph)
      return { ok: hits.length > 0, trigger: latestDeviceTrigger(hits) }
    }
    case 'not_returned': {
      const hits = notReturnedDevices(graph)
      return { ok: hits.length > 0, trigger: latestDeviceTrigger(hits) }
    }
    case 'no_future_appointment_within': {
      const windowEnd = addMonths(evaluationAt, predicate.months)
      const future = liveVisits(graph).some((v) => {
        if (v.status === 'canceled') return false
        const scheduled = asDate(v.scheduledAt)
        return scheduled != null && scheduled > evaluationAt && scheduled < windowEnd
      })
      return { ok: !future }
    }
    default: {
      const _never: never = predicate
      throw new Error(`Unexpected predicate: ${String(_never)}`)
    }
  }
}

/**
 * Pure matcher. No TypeORM, no wall clock. Preview and run both call this (invariant 16).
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

  let trigger: MatchTrigger | undefined
  for (const predicate of criteria.all) {
    const result = evaluatePredicate(graph, predicate, evaluationAt)
    if (!result.ok) return { matched: false }
    trigger = preferTrigger(trigger, result.trigger)
  }

  if (criteria.fitSignalAny != null && criteria.fitSignalAny.length > 0) {
    let anyOk = false
    let fitTrigger: MatchTrigger | undefined
    for (const signal of criteria.fitSignalAny) {
      const result = evaluatePredicate(graph, signal, evaluationAt)
      if (result.ok) {
        anyOk = true
        fitTrigger = preferTrigger(fitTrigger, result.trigger)
      }
    }
    if (!anyOk) return { matched: false }
    trigger = preferTrigger(fitTrigger, trigger)
  }

  if (trigger == null) {
    return { matched: false }
  }
  return { matched: true, trigger }
}

export function collectUnimplementedEvents(criteria: MarketingSupportListCriteria): string[] {
  const events: string[] = []
  const walk = (p: { type: string; event?: string }) => {
    if (p.type === 'event_delay' && p.event === 'haf_completed') {
      events.push('haf_completed')
    }
  }
  for (const p of criteria.all) walk(p)
  for (const p of criteria.fitSignalAny ?? []) walk(p)
  return events
}
