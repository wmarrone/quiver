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

function envFlag(value: string | undefined): boolean {
  if (value == null || value.length === 0) return false
  const lower = value.toLowerCase()
  return lower !== 'false' && lower !== '0'
}

/**
 * Command is `node dist/jobs/clinical-measures-backfill/run.js --org <slug>`.
 * Dry run, operator, and commit SHA are environment overrides, not extra flags.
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
    commitSha: commitSha.length > 0 ? commitSha : null,
    markGoUrl: markGoUrl.length > 0 ? markGoUrl : null,
  }
}

export type ActiveOperator = { id: number; slug: string }

/**
 * Operator must be a real user.slug with deactivatedAt null.
 * Callers exit before the vendor call and before inserting a run row.
 */
export async function requireActiveOperator(
  findActiveBySlug: (slug: string) => Promise<ActiveOperator | null>,
  slug: string,
): Promise<ActiveOperator> {
  const user = await findActiveBySlug(slug)
  if (user == null) {
    throw new Error('clinical measures backfill operator is not an active user')
  }
  return user
}
