import type { UserConfig } from 'vitest/config'

/** Excludes tests and migrations. Measure mode must not inherit a package's CI thresholds. */
export const COVERAGE_EXCLUDE = [
  '**/*.{test,spec}.{ts,tsx}',
  '**/__tests__/**',
  '**/migrations/**',
  '**/*.d.ts',
]

export type MeasureCoverageOptions = {
  reportsDirectory: string
  include: string[]
  /** Used when the source config does not set `root` (unit configs). */
  packageRoot: string
}

/**
 * Copy a Vitest config and replace only `test.coverage`.
 * Object spread, not `mergeConfig`, so source thresholds cannot leak into the copy
 * and the source object is not mutated.
 */
export function applyMeasureCoverage(
  source: UserConfig,
  options: MeasureCoverageOptions,
): UserConfig {
  const test = source.test ?? {}
  return {
    ...source,
    root: source.root ?? options.packageRoot,
    test: {
      ...test,
      coverage: {
        enabled: true,
        provider: 'v8',
        include: options.include,
        exclude: COVERAGE_EXCLUDE,
        thresholds: {},
        reporter: ['json', 'json-summary', 'text-summary'],
        reportsDirectory: options.reportsDirectory,
      },
    },
  }
}
