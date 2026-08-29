import type {
  OrgEhrConnectionProbes,
  OrgEhrObservedPractice,
} from '@quiver/types'
import type { SunoConnectionProbes, SunoObservedPractice } from '../../cdr/adapters/suno/SunoClient'

export const DECRYPT_TEST_ERROR = 'Failed to decrypt stored token; Suno was not called.'

export function formatProbeSummary(probes: SunoConnectionProbes | OrgEhrConnectionProbes): string {
  const line = (label: string, probe: { ok: boolean; error?: string }) =>
    `${label}: ${probe.ok ? 'ok' : (probe.error ?? 'failed')}`
  return [line('Clinics', probes.clinic), line('Staff', probes.staff), line('Patients', probes.patient)].join(
    ' ',
  )
}

export function staffPatientWarning(probes: SunoConnectionProbes | OrgEhrConnectionProbes): string | null {
  const parts: string[] = []
  if (!probes.staff.ok) {
    parts.push(`Staff: ${probes.staff.error ?? 'failed'}`)
  }
  if (!probes.patient.ok) {
    parts.push(`Patients: ${probes.patient.error ?? 'failed'}`)
  }
  return parts.length > 0 ? parts.join(' ') : null
}

export function formatUnboundLastTestError(practice: SunoObservedPractice): string {
  const mid =
    practice.name != null
      ? ` — ${practice.name}${practice.timezone != null ? ` (${practice.timezone})` : ''}`
      : practice.timezone != null
        ? ` (${practice.timezone})`
        : ''
  return `Suno practice ${practice.id}${mid}. Enter this id as the org EHR practice id, then Test connection again.`
}

function peelTrailingTimezone(rest: string): { name?: string; timezone?: string } {
  const tz = /^(.*) \(([^)]+)\)$/.exec(rest)
  if (tz?.[2] != null) {
    const name = tz[1]
    return {
      ...(name != null && name.length > 0 ? { name } : {}),
      timezone: tz[2],
    }
  }
  return rest.length > 0 ? { name: rest } : {}
}

/** Inverse of `formatUnboundLastTestError`. Last `(…)` on the name segment is timezone. */
export function parseUnboundPracticeFromError(
  error: string | null,
): OrgEhrObservedPractice | null {
  if (error == null || !error.startsWith('Suno practice ')) return null
  const withName = /^Suno practice (\S+) — (.+)\. Enter this id/.exec(error)
  if (withName?.[1] != null && withName[2] != null) {
    return { id: withName[1], ...peelTrailingTimezone(withName[2]) }
  }
  const tzOnly = /^Suno practice (\S+) \(([^)]+)\)\. Enter this id/.exec(error)
  if (tzOnly?.[1] != null && tzOnly[2] != null) {
    return { id: tzOnly[1], timezone: tzOnly[2] }
  }
  const idOnly = /^Suno practice (\S+)\. Enter this id/.exec(error)
  if (idOnly?.[1] == null) return null
  return { id: idOnly[1] }
}

export function classifyPracticeBinding(
  observedId: string,
  orgEhrPracticeId: string | null | undefined,
): 'unbound' | 'match' | 'mismatch' {
  const expected = orgEhrPracticeId?.trim() ?? ''
  if (expected.length === 0) return 'unbound'
  return expected === observedId.trim() ? 'match' : 'mismatch'
}

export function formatMismatchError(
  practice: SunoObservedPractice,
  expectedPracticeId: string,
  probes: SunoConnectionProbes,
): string {
  return `Token practice ${practice.id} does not match this org’s EHR practice id ${expectedPracticeId.trim()}. ${formatProbeSummary(probes)}`
}
