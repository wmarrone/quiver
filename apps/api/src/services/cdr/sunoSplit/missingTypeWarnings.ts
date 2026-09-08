import {
  SUNO_FEED_KINDS,
  nightKeyFromDeliveryId,
  type CdrInboundMissingTypeWarning,
  type SunoFeedKind,
  type SunoInboundDropKind,
} from '@quiver/types'

export const SUNO_EXPECTED_JOB_HOUR_UTC = 2

export type DropNightKindRef = {
  deliveryId: string | null
  receivedAt: Date
  kind: SunoInboundDropKind
}

function nightKeyFromDate(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function previousUtcDate(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - 1))
}

/** Start of yesterday UTC — SQL lookback for warning drops. */
export function warningLookbackStartUtc(now: Date): Date {
  return previousUtcDate(now)
}

export function warningNightKeys(now: Date): [string, string] {
  return [nightKeyFromDate(previousUtcDate(now)), nightKeyFromDate(now)]
}

function graceDeadlineUtc(nightKey: string, graceHours: number): Date {
  const [y, m, day] = nightKey.split('-').map((p) => Number(p))
  return new Date(Date.UTC(y!, m! - 1, day!, SUNO_EXPECTED_JOB_HOUR_UTC + graceHours, 0, 0))
}

function nightKeyForDrop(drop: { deliveryId: string | null; receivedAt: Date }): string | null {
  return drop.deliveryId != null ? nightKeyFromDeliveryId(drop.deliveryId) : nightKeyFromDate(drop.receivedAt)
}

function isFeedKind(kind: SunoInboundDropKind): kind is SunoFeedKind {
  return (SUNO_FEED_KINDS as readonly string[]).includes(kind)
}

/**
 * Warnings for today UTC and yesterday UTC after grace.
 * Omit is disproved: a missing kind after grace is a warning. `noDrop` only
 * when no feed kind arrived. A header-only `ok` drop still counts as present.
 */
export function computeMissingTypeWarnings(opts: {
  drops: readonly DropNightKindRef[]
  now: Date
  graceHours: number
}): CdrInboundMissingTypeWarning[] {
  const watched = new Set(warningNightKeys(opts.now))
  const kindsPresent = new Map<string, Set<SunoFeedKind>>()
  for (const drop of opts.drops) {
    const night = nightKeyForDrop(drop)
    if (night == null || !watched.has(night)) continue
    if (!isFeedKind(drop.kind)) continue
    let set = kindsPresent.get(night)
    if (set == null) {
      set = new Set()
      kindsPresent.set(night, set)
    }
    set.add(drop.kind)
  }

  const warnings: CdrInboundMissingTypeWarning[] = []
  for (const nightKey of [...watched].sort()) {
    const deadline = graceDeadlineUtc(nightKey, opts.graceHours)
    if (opts.now < deadline) continue
    const have = kindsPresent.get(nightKey) ?? new Set()
    const missingKinds = SUNO_FEED_KINDS.filter((k) => !have.has(k))
    if (missingKinds.length === 0) continue
    warnings.push({
      nightKey,
      missingKinds,
      noDrop: have.size === 0,
    })
  }
  return warnings
}
