import { DEFINITION_VERSION } from '@quiver/definitions'

export const NIGHTLY_TRAILING_MONTHS = 13

const BARE_FLAGS = new Set(['--dry-run', '--recompute-visit-dates'])
const VALUE_FLAGS = new Set(['--org', '--trailing-months'])

export type PrecomputeInvocation =
  | { ok: true; mode: 'nightly'; trailingMonths: number; dryRun: false }
  | {
      ok: true
      mode: 'manual'
      trailingMonths: number
      dryRun: boolean
      orgRaw: string | undefined
      recomputeVisitDates: boolean
      definitionVersion: number
    }
  | { ok: false; reason: string }

/**
 * Empty argv is the nightly writer: 13 months and the build constant.
 * Any other argv is a manual run, or a closed failure. Environment values
 * are not read.
 */
export function decidePrecomputeInvocation(argv: readonly string[]): PrecomputeInvocation {
  const parsed = parseArgs(argv)
  if (!parsed.ok) return parsed
  if (!parsed.manual) {
    return { ok: true, mode: 'nightly', trailingMonths: NIGHTLY_TRAILING_MONTHS, dryRun: false }
  }
  return {
    ok: true,
    mode: 'manual',
    trailingMonths: parsed.trailingMonths,
    dryRun: parsed.dryRun,
    orgRaw: parsed.orgRaw,
    recomputeVisitDates: parsed.recomputeVisitDates,
    definitionVersion: DEFINITION_VERSION,
  }
}

type Parsed =
  | { ok: false; reason: string }
  | {
      ok: true
      manual: false
    }
  | {
      ok: true
      manual: true
      trailingMonths: number
      dryRun: boolean
      orgRaw: string | undefined
      recomputeVisitDates: boolean
    }

function parseArgs(argv: readonly string[]): Parsed {
  let dryRun = false
  let recomputeVisitDates = false
  let orgRaw: string | undefined
  let trailingMonths = NIGHTLY_TRAILING_MONTHS
  let sawTrailing = false
  let sawFlag = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (!arg.startsWith('--') || arg === '--') {
      return { ok: false, reason: 'unknown argument' }
    }
    const eq = arg.indexOf('=')
    const name = eq === -1 ? arg : arg.slice(0, eq)
    const inline = eq === -1 ? undefined : arg.slice(eq + 1)
    if (BARE_FLAGS.has(name)) {
      if (inline !== undefined) return { ok: false, reason: 'unknown argument' }
      if (name === '--dry-run') {
        if (dryRun) return { ok: false, reason: 'repeated --dry-run' }
        dryRun = true
      } else {
        if (recomputeVisitDates) return { ok: false, reason: 'repeated --recompute-visit-dates' }
        recomputeVisitDates = true
      }
      sawFlag = true
      continue
    }
    if (!VALUE_FLAGS.has(name)) return { ok: false, reason: 'unknown argument' }
    const value = inline ?? argv[i + 1]
    if (value == null || value.length === 0 || value.startsWith('-')) {
      return { ok: false, reason: `bad ${name}` }
    }
    if (inline === undefined) i++
    if (name === '--org') {
      if (orgRaw !== undefined) return { ok: false, reason: 'repeated --org' }
      orgRaw = value
    } else {
      if (sawTrailing) return { ok: false, reason: 'repeated --trailing-months' }
      const parsed = Number.parseInt(value, 10)
      if (!Number.isFinite(parsed) || parsed <= 0 || String(parsed) !== value) {
        return { ok: false, reason: 'bad --trailing-months' }
      }
      sawTrailing = true
      trailingMonths = parsed
    }
    sawFlag = true
  }

  if (!sawFlag) return { ok: true, manual: false }
  return {
    ok: true,
    manual: true,
    trailingMonths,
    dryRun,
    orgRaw,
    recomputeVisitDates,
  }
}
