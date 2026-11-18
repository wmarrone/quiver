import { getCommitSha, getEnvName } from '../../config/env'
import type { AudgBackfillCounts } from './audgBackfillAccounting'

/**
 * Start options for the clinical-measures backfill.
 * `uiConfirmed` is set only by the org EHR controller after a typed confirm.
 * Callers must not copy it from a request body.
 */
export type ClinicalMeasuresBackfillOptions = {
  dryRun?: boolean
  operatorSlug?: string | null
  markGoUrl?: string | null
  commitSha?: string | null
  /** CLI waits for the walk. The HTTP handler leaves this unset. */
  awaitCompletion?: boolean
  /** Server-side waiver for a confirmed UI write. Never taken from the body. */
  uiConfirmed?: boolean
}

export type ResolvedClinicalMeasuresBackfill = {
  dryRun: boolean
  operatorSlug: string | null
  markGoUrl: string | null
  commitSha: string | null
  environment: string
  uiConfirmed: boolean
}

const COMMIT_SHA_PATTERN = /^[0-9a-f]{40}$/
const MARK_GO_HOSTS = new Set(['github.com', 'linear.app'])

const MARK_GO_URL_ERROR =
  'clinical measures backfill mark go URL must be https on github.com or linear.app'

/** Empty stays unset. A present value must be 40 hex characters. */
export function parseClinicalMeasuresCommitSha(raw: string | null | undefined): string | null {
  const sha = raw?.trim().toLowerCase() ?? ''
  if (sha.length === 0) return null
  if (!COMMIT_SHA_PATTERN.test(sha)) {
    throw new Error('clinical measures backfill commit SHA must be 40 hex characters')
  }
  return sha
}

/** Empty stays unset. A present value must be https on github.com or linear.app. */
export function parseClinicalMeasuresMarkGoUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim() ?? ''
  if (value.length === 0) return null
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new Error(MARK_GO_URL_ERROR)
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username.length > 0 ||
    parsed.password.length > 0 ||
    !MARK_GO_HOSTS.has(parsed.hostname)
  ) {
    throw new Error(MARK_GO_URL_ERROR)
  }
  return value
}

export function resolveClinicalMeasuresBackfillOptions(
  options?: ClinicalMeasuresBackfillOptions,
): ResolvedClinicalMeasuresBackfill {
  const operator = options?.operatorSlug?.trim() ?? ''
  return {
    dryRun: options?.dryRun === true,
    operatorSlug: operator.length > 0 ? operator : null,
    markGoUrl: parseClinicalMeasuresMarkGoUrl(options?.markGoUrl),
    commitSha: parseClinicalMeasuresCommitSha(options?.commitSha ?? getCommitSha()),
    environment: getEnvName(),
    uiConfirmed: options?.uiConfirmed === true,
  }
}

export function clinicalMeasuresProjectionCountName(
  dryRun: boolean,
): 'audg_projection_would_change' | 'audg_projection_changed' {
  return dryRun ? 'audg_projection_would_change' : 'audg_projection_changed'
}

/**
 * Count fields on `patient_measure_backfill` for both the dry run and the write.
 * Status, level-unit, and collection-only integers keep one name on both.
 * The projection integer is the only field that changes name.
 */
export function clinicalMeasuresAudgSummaryCounts(
  dryRun: boolean,
  audg: AudgBackfillCounts,
): Record<string, number> {
  return {
    missingStimulusBefore: audg.missingStimulusBefore,
    missingStimulusAfter: audg.missingStimulusAfter,
    audg_stimulus_undetermined: audg.audg_stimulus_undetermined,
    audg_tone_status_unrecognized: audg.audg_tone_status_unrecognized,
    audg_level_unit_spl: audg.audg_level_unit_spl,
    audg_level_unit_unknown: audg.audg_level_unit_unknown,
    audg_spl_converted: audg.audg_spl_converted,
    audg_spl_left_as_spl: audg.audg_spl_left_as_spl,
    audg_table_version_changed: audg.audg_table_version_changed,
    audg_conversion_held: audg.audg_conversion_held,
    audg_conversion_downgraded: audg.audg_conversion_downgraded,
    audg_weber_only_created: audg.audg_weber_only_created,
    audg_masking_only_created: audg.audg_masking_only_created,
    audg_weber_and_masking_only_created: audg.audg_weber_and_masking_only_created,
    [clinicalMeasuresProjectionCountName(dryRun)]: audg.projectionCount,
  }
}

/**
 * Prod refuses to start when the commit SHA or the operator is missing.
 * Those are separate throws so dropping one check does not hide behind the other.
 * `environment` is `getEnvName()`, already `prod` here, so an empty environment
 * is not a third clause. A dry run does not need Mark's go link. A writing run
 * needs that link unless the UI set `uiConfirmed` after the operator typed the
 * org slug.
 */
export function assertClinicalMeasuresBackfillStart(
  backfill: ResolvedClinicalMeasuresBackfill,
): void {
  if (getEnvName() !== 'prod') return
  if (backfill.commitSha == null) {
    throw new Error('Prod clinical measures backfill requires the commit SHA')
  }
  if (backfill.operatorSlug == null) {
    throw new Error('Prod clinical measures backfill requires the operator')
  }
  if (!backfill.dryRun && !backfill.uiConfirmed && backfill.markGoUrl == null) {
    throw new Error("Prod clinical measures writing run requires a link to Mark's go")
  }
}
