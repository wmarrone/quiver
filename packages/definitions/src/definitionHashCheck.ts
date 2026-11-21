/**
 * Same-PR check for definition hashes. A computation fingerprint that differs
 * from the committed baseline must come with a higher DEFINITION_VERSION, and
 * the baseline file must be regenerated in the same change. A flagged id whose
 * computation changes must also change its scope-test file. The base-branch
 * read of this file is QVR-80 R21 and is not done here.
 *
 * Flagged ids live here, not on the definition entry. Paths and hashes live in
 * the baseline JSON.
 */
export const FLAGGED_SCOPE_TESTS = {
  'rule.countable-invoice': 'packages/definitions/src/__tests__/rules.test.ts',
  'rule.device-product-types': 'apps/api/src/services/metrics/__tests__/deliveredQuery.test.ts',
  'rule.serial-product-types': 'packages/definitions/src/__tests__/rules.test.ts',
  'rule.billing-queue-statuses':
    'apps/api/src/services/financial/__tests__/financialBillingQueue.test.ts',
  'rule.stuck-visit-statuses': 'packages/definitions/src/__tests__/catalog.test.ts',
  'rule.upcoming-opportunity-visit': 'tests/integration/financial/forecast.test.ts',
  'rule.unattributed-location':
    'apps/api/src/services/financial/__tests__/financialScopedAccess.test.ts',
  'rule.nonclinical-unit-grants':
    'apps/api/src/services/authz/__tests__/resolveNonclinicalScope.test.ts',
  'rule.price-concession-types': 'apps/api/src/services/metrics/__tests__/priceConcessions.test.ts',
  'datapoint.qualifying-hearing-test':
    'apps/api/src/services/vcp/__tests__/vcpPlannerTestAppointmentOutcomeActuals.test.ts',
  'rule.kept-visit-statuses':
    'apps/api/src/services/vcp/__tests__/vcpPlannerTestAppointmentOutcomeActuals.test.ts',
} as const

export type FlaggedDefinitionId = keyof typeof FLAGGED_SCOPE_TESTS

export type FlaggedHash = {
  entryHash: string
  scopeTest: string
  scopeTestHash: string
}

export type DefinitionHashBaseline = {
  definitionVersion: number
  fingerprint: string
  flagged: Readonly<Record<string, FlaggedHash>>
}

export function definitionHashErrors(input: {
  version: number
  baseline: DefinitionHashBaseline
  fingerprint: string
  flagged: Readonly<Record<string, { entryHash: string; scopeTestHash: string }>>
}): string[] {
  const errors: string[] = []
  const changed = input.fingerprint !== input.baseline.fingerprint
  if (changed && input.version <= input.baseline.definitionVersion) {
    errors.push('DEFINITION_VERSION was not bumped for a computation change')
  }
  if (!changed && input.version !== input.baseline.definitionVersion) {
    errors.push('DEFINITION_VERSION moved without a computation hash change')
  }

  const required = Object.keys(FLAGGED_SCOPE_TESTS)
  for (const id of required) {
    const expectedPath = FLAGGED_SCOPE_TESTS[id as FlaggedDefinitionId]
    const baseline = input.baseline.flagged[id]
    const current = input.flagged[id]
    if (baseline == null) {
      errors.push(`${id} is missing from the flagged baseline`)
      continue
    }
    if (current == null) {
      errors.push(`${id} flagged fingerprint was dropped`)
      continue
    }
    if (baseline.scopeTest !== expectedPath) {
      errors.push(`${id} scope test path moved`)
    }
    if (
      current.entryHash !== baseline.entryHash &&
      current.scopeTestHash === baseline.scopeTestHash
    ) {
      errors.push(`${id} flagged computation changed without its scope test`)
    }
  }
  for (const id of Object.keys(input.baseline.flagged)) {
    if (!(id in FLAGGED_SCOPE_TESTS)) {
      errors.push(`${id} is not a flagged definition`)
    }
  }
  return errors
}
