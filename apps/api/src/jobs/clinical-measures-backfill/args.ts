import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import {
  parseClinicalMeasuresCommitSha,
  parseClinicalMeasuresMarkGoUrl,
} from '../../services/cdr/clinicalMeasuresBackfillGate'

export type ClinicalMeasuresBackfillJobArgs = {
  orgSlug: string
  dryRun: boolean
  operatorSlug: string
  commitSha: string | null
  markGoUrl: string | null
}

function readFlag(argv: readonly string[], name: string): string | undefined {
  const eqPrefix = `${name}=`
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === name) return argv[i + 1]
    if (arg.startsWith(eqPrefix)) return arg.slice(eqPrefix.length)
  }
  return undefined
}

/** Unset or empty is a dry run. Only `false` and `0` start a writing run. */
function envFlag(value: string | undefined): boolean {
  if (value == null || value.length === 0) return true
  const lower = value.toLowerCase()
  return lower !== 'false' && lower !== '0'
}

/**
 * Command is `node dist/jobs/clinical-measures-backfill/run.js --org <slug>`.
 * Dry run, operator, commit SHA, and Mark's go link are environment overrides.
 * A present SHA must be 40 hex characters. A present go link must be https
 * on github.com or linear.app. Empty values stay unset.
 */
export function parseClinicalMeasuresBackfillArgs(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
): ClinicalMeasuresBackfillJobArgs {
  const orgSlug = readFlag(argv, '--org')?.trim() ?? ''
  const operatorSlug = env.CLINICAL_MEASURES_BACKFILL_OPERATOR?.trim() ?? ''
  const commitSha = env.QUIVER_COMMIT_SHA?.trim() ?? ''
  const markGoUrl = env.CLINICAL_MEASURES_BACKFILL_MARK_GO_URL?.trim() ?? ''
  if (orgSlug.length === 0) {
    throw new Error('clinical measures backfill requires --org <org-slug>')
  }
  if (operatorSlug.length === 0) {
    throw new Error('clinical measures backfill requires CLINICAL_MEASURES_BACKFILL_OPERATOR')
  }
  return {
    orgSlug,
    dryRun: envFlag(env.CLINICAL_MEASURES_BACKFILL_DRY_RUN),
    operatorSlug,
    commitSha: commitSha.length > 0 ? parseClinicalMeasuresCommitSha(commitSha) : null,
    markGoUrl: markGoUrl.length > 0 ? parseClinicalMeasuresMarkGoUrl(markGoUrl) : null,
  }
}

export type ActiveOperator = {
  id: number
  slug: string
  isAdmin: boolean
  cognitoSub: string | null
  homeOrgType: number
}

/**
 * CLI stand-in for `isOperator`. A task has no session, so there is no
 * `actingAsUserId` to reject. The slug is self-declared; the RunTask principal
 * in CloudTrail is the authoritative actor. The row must still be an active
 * platform-org admin with a cognito subject. Callers run this before the
 * vendor call and before inserting a run row.
 */
export async function requireActiveOperator(
  findActiveBySlug: (slug: string) => Promise<ActiveOperator | null>,
  slug: string,
): Promise<ActiveOperator> {
  const user = await findActiveBySlug(slug)
  if (user == null) {
    throw new Error('clinical measures backfill operator is not an active user')
  }
  const cognitoSub = user.cognitoSub?.trim() ?? ''
  if (!user.isAdmin || user.homeOrgType !== PLATFORM_ORG_TYPE_CODE || cognitoSub.length === 0) {
    throw new Error(
      'clinical measures backfill operator must be a platform org admin with a cognito subject',
    )
  }
  return user
}
