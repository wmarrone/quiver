import { type DataSource, type EntityTarget } from 'typeorm'
import { OrgFeatureGrant } from '../../../entities/OrgFeatureGrant'
import { UserFeatureAssignment } from '../../../entities/UserFeatureAssignment'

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

export type AssignmentRow = {
  userId: number
  orgId: number
  featureKey: string
  allPractices: boolean
  revokedAt?: Date | null
}

function isNullOperator(v: unknown): boolean {
  if (v == null || typeof v !== 'object') return false
  const type = (v as { type?: string; _type?: string }).type ?? (v as { _type?: string })._type
  return type === 'isNull'
}

/** In-memory grants and person-assignment rows for resolver unit tests. */
export function makeGrantDataSource(
  grants: GrantRow[],
  assignments: AssignmentRow[] = [],
): DataSource {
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
      if (e === UserFeatureAssignment) {
        return {
          find: async (opts: { where: Record<string, unknown> }) =>
            assignments
              .filter((row) => {
                for (const [k, v] of Object.entries(opts.where)) {
                  if (k === 'revokedAt' && isNullOperator(v)) {
                    if (row.revokedAt != null) return false
                    continue
                  }
                  if ((row as Record<string, unknown>)[k] !== v) return false
                }
                return true
              })
              .map((row) => ({
                id: 1,
                featureKey: row.featureKey,
                allPractices: row.allPractices,
                revokedAt: row.revokedAt ?? null,
              })),
        }
      }
      throw new Error(`unexpected entity ${String(e)}`)
    },
  } as unknown as DataSource
}
