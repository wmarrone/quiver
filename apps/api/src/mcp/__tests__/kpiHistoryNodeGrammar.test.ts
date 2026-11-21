import { KPI_HISTORY_GROUPS } from '@quiver/definitions'
import { getKpiHistoryInputSchema } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { parseOrgScopeNodeId } from '../../services/orgScope/buildOrgScopeTree'

const schema = getKpiHistoryInputSchema(
  KPI_HISTORY_GROUPS.map((group) => group.id) as [string, ...string[]],
)

const samples = [
  'root',
  'granted',
  'network:north',
  'practice:north-clinic',
  'ou:unit-1',
  'loc:clinic',
  'unattributed:north',
  'practice:Not',
  'practice:has_underscore',
  'practice:',
  'foo:bar',
  'loc:a--b',
  'network:a.b',
]

describe('KPI history node grammar', () => {
  it('accepts a node in the tool only when the server accepts it', () => {
    expect(schema.safeParse({ kpiIds: KPI_HISTORY_GROUPS.map((group) => group.id) }).success).toBe(
      true,
    )
    for (const id of samples) {
      const server = parseOrgScopeNodeId(id) != null
      const tool = schema.safeParse({ nodes: [id] }).success
      expect(tool, id).toBe(server)
    }
  })
})
