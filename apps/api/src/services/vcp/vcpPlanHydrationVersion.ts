/** Output version of planner hydration. Bump when the hydrated base changes. */
export const PLAN_HYDRATION_VERSION = 1

/**
 * ADR-0012 lets the nightly job re-hydrate and re-freeze only these versions.
 * A later bump needs its own amendment before it is added here.
 */
export const ONE_TIME_REHYDRATE_VERSIONS = [1, 2] as const
