import type { IncomingMessage } from 'node:http'
import { describe, expect, it } from 'vitest'
import type { Principal } from '../../types/principal'
import {
  executeGetKpiScopeTree,
  GET_KPI_SCOPE_TREE_DESCRIPTION,
  GET_KPI_SCOPE_TREE_REJECTED,
} from '../getKpiScopeTreeTool'
import { KPI_HISTORY_UNREADABLE } from '../mapComposedRead'

function stamp(req: IncomingMessage): void {
  ;(req as IncomingMessage & { principal?: Principal }).principal = {
    effectiveOrgId: 4,
    effectiveOrgSlug: 'home',
  } as Principal
}

describe('executeGetKpiScopeTree', () => {
  const base = {
    authorization: 'Bearer tok',
    remoteAddress: '203.0.113.8',
    actingOrgId: 9,
    effectiveActingOrgId: 9,
  }

  it('rejects extra keys and does not assume an operating unit', async () => {
    expect(GET_KPI_SCOPE_TREE_DESCRIPTION).not.toMatch(/Unassigned|create an operating unit/i)
    let calls = 0
    const outcome = await executeGetKpiScopeTree({
      ...base,
      input: { practiceSlug: 'home' },
      handle: () => {
        calls += 1
      },
    })
    expect(outcome).toEqual({ kind: 'invalid', detail: GET_KPI_SCOPE_TREE_REJECTED })
    expect(calls).toBe(0)
    const omitted = await executeGetKpiScopeTree({
      ...base,
      input: undefined,
      handle: (req, res) => {
        stamp(req)
        res.statusCode = 200
        res.end(JSON.stringify({ nodes: [], defaultSelection: [] }))
      },
    })
    expect(omitted.kind).toBe('ok')
  })

  it('returns the tree and does not send X-Org-Context', async () => {
    let header: unknown
    const tree = {
      nodes: [
        {
          id: 'root',
          kind: 'root',
          name: 'Home',
          slug: null,
          parentId: null,
          inactive: false,
        },
      ],
      defaultSelection: ['root'],
    }
    const outcome = await executeGetKpiScopeTree({
      ...base,
      input: { orgSlug: 'north' },
      handle: (req, res) => {
        stamp(req)
        header = req.headers['x-org-context']
        expect(req.url).toBe('/api/vcp/kpi-history/tree')
        res.statusCode = 200
        res.end(JSON.stringify(tree))
      },
    })
    expect(header).toBeUndefined()
    expect(outcome).toEqual({
      kind: 'ok',
      principal: { effectiveOrgId: 4, effectiveOrgSlug: 'home' },
      body: tree,
    })
    const unread = await executeGetKpiScopeTree({
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        res.statusCode = 200
        res.end(JSON.stringify({ nodes: [{ id: 1 }] }))
      },
    })
    expect(unread).toEqual({ kind: 'invalid', detail: KPI_HISTORY_UNREADABLE })
    const denied = await executeGetKpiScopeTree({
      ...base,
      input: {},
      handle: (_req, res) => {
        res.statusCode = 401
        res.end('{}')
      },
    })
    expect(denied.kind).toBe('unauthorized')
  })
})
