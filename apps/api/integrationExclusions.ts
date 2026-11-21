export type IntegrationExclusion = {
  file: string
  reason: string
}

const QVR85_REASON_TAIL =
  'including it unchanged breaks the migrate-once-per-shard rule. QVR-85 moves it to `describeDb`, drops the migration, and adds it to the integration path list.'

function qvr85Reason(item: number, extra?: string): string {
  const reason = `QVR-85 item ${item}: runs its own \`runMigrations()\` and private \`describeOrSkip\`; ${QVR85_REASON_TAIL}`
  if (extra == null || extra.length === 0) return reason
  return `${reason} ${extra}`
}

/** Database-gated files that the CI integration include does not select. */
export const INTEGRATION_EXCLUSIONS: readonly IntegrationExclusion[] = [
  {
    file: 'apps/api/src/__tests__/users/users.api.integration.test.ts',
    reason: qvr85Reason(3),
  },
  {
    file: 'apps/api/src/__tests__/opsScope/opsPortfolioScoping.api.integration.test.ts',
    reason: qvr85Reason(2),
  },
  {
    file: 'apps/api/src/__tests__/operatingUnits/operatingUnits.api.integration.test.ts',
    reason: qvr85Reason(7),
  },
  {
    file: 'apps/api/src/__tests__/orgProfile/orgProfile.api.integration.test.ts',
    reason: qvr85Reason(8),
  },
  {
    file: 'apps/api/src/__tests__/locationTags/locationTags.api.integration.test.ts',
    reason: qvr85Reason(9),
  },
  {
    file: 'apps/api/src/__tests__/locations/locations.api.integration.test.ts',
    reason: qvr85Reason(12),
  },
  {
    file: 'apps/api/src/__tests__/migrations/retireFranchiseAndBuyingGroup.integration.test.ts',
    reason: qvr85Reason(13),
  },
  {
    file: 'apps/api/src/__tests__/operatingUnits/groupMembershipCascade.integration.test.ts',
    reason: qvr85Reason(14),
  },
  {
    file: 'apps/api/src/__tests__/orgs/practiceGroupFlip.integration.test.ts',
    reason: qvr85Reason(15),
  },
  {
    file: 'apps/api/src/__tests__/entities/entity.integration.test.ts',
    reason: qvr85Reason(16, 'The in-memory block moves to `entity.unit.test.ts` first.'),
  },
  {
    file: 'apps/api/src/__tests__/cdr/ehrLists.api.test.ts',
    reason: qvr85Reason(17),
  },
  {
    file: 'apps/api/src/__tests__/cdr/ehrUsers.api.test.ts',
    reason: qvr85Reason(18),
  },
  {
    file: 'apps/api/src/__tests__/auth/authRateLimit.test.ts',
    reason: 'env stub, no DB',
  },
  {
    file: 'apps/api/src/__tests__/support/integrationDbGuard.test.ts',
    reason: 'env stub, no DB',
  },
]
