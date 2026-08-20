import { type DataSource, type EntityTarget } from 'typeorm'
import { OrgFeatureGrant } from '../../../entities/OrgFeatureGrant'

function isInOperator(v: unknown): v is { _type: string; _value: unknown[] } {
  return (
    v != null &&
    typeof v === 'object' &&
    '_type' in v &&
    (v as { _type: string })._type === 'in' &&
    '_value' in v &&
    Array.isArray((v as { _value: unknown })._value)
  )
}

function matchesRoleKey(whereRoleKey: unknown, rowRoleKey: string): boolean {
  if (isInOperator(whereRoleKey)) {
    return (whereRoleKey._value as string[]).includes(rowRoleKey)
  }
  return whereRoleKey === rowRoleKey
}

export type GrantRow = { orgId: number; roleKey: string; featureKey: string; enabled: boolean }

/** In-memory `OrgFeatureGrant` repository for resolver unit tests. */
export function makeGrantDataSource(grants: GrantRow[]): DataSource {
  return {
    getRepository: (e: EntityTarget<object>) => {
      if (e === OrgFeatureGrant) {
        return {
          find: async (opts: { where: Record<string, unknown> }) =>
            grants.filter((row) => {
              for (const [k, v] of Object.entries(opts.where)) {
                if (k === 'roleKey') {
                  if (!matchesRoleKey(v, row.roleKey)) return false
                  continue
                }
                if (k === 'enabled' && row.enabled !== v) return false
                if ((row as Record<string, unknown>)[k] !== v) return false
              }
              return true
            }),
        }
      }
      throw new Error(`unexpected entity ${String(e)}`)
    },
  } as unknown as DataSource
}
