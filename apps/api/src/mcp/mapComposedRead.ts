import type { Principal } from '../types/principal'
import { isActiveOrgUnavailable, isCrossOrgDenied } from './composedGet'
import type { McpToolOutcome } from './mcpToolContract'
import { projectToolProblem } from './mcpToolProblem'

export const KPI_HISTORY_UNREADABLE = 'The KPI history could not be read.'

type Composed = {
  status: number
  body: unknown
  principal: Principal | null
}

export type MappedComposedRead =
  | { kind: 'body'; principal: Principal; body: unknown }
  | Exclude<McpToolOutcome, { kind: 'ok' }>

/** Status mapping shared by the KPI history tools. */
export function mapComposedRead(listed: Composed): MappedComposedRead {
  if (listed.status === 401) return { kind: 'unauthorized' }
  if (
    isCrossOrgDenied(listed.status, listed.body) ||
    isActiveOrgUnavailable(listed.status, listed.body)
  ) {
    return {
      kind: 'denied',
      principal: listed.principal,
      ...(isActiveOrgUnavailable(listed.status, listed.body) ? { unavailable: true } : {}),
    }
  }
  if (listed.principal == null || listed.principal.effectiveOrgSlug.length === 0) {
    return { kind: 'internal' }
  }
  if (listed.status !== 200) {
    return {
      kind: 'failed',
      principal: listed.principal,
      body: projectToolProblem(listed.status, listed.body),
    }
  }
  return { kind: 'body', principal: listed.principal, body: listed.body }
}
