import type { EntityManager } from 'typeorm'
import { DOCUMENT_STATUS_BY_KEY } from '@quiver/types'

const USER_PENDING_CAP = 20
const ORG_PENDING_CAP = 200

function countOf(rows: Array<{ n?: number | string }>): number {
  return Number(rows[0]?.n ?? 0)
}

/** Active pending rows only. Deactivated rows never count. */
export async function pendingCapAllows(
  manager: EntityManager,
  userId: number,
  orgId: number,
): Promise<boolean> {
  const status = DOCUMENT_STATUS_BY_KEY.get('pending')!.code
  await manager.query('SELECT id FROM `org` WHERE id = ? FOR UPDATE', [orgId])
  const userRows = (await manager.query(
    `SELECT COUNT(*) AS n FROM \`document\`
     WHERE uploaded_by_user_id = ? AND status = ? AND deactivated_at IS NULL`,
    [userId, status],
  )) as Array<{ n?: number | string }>
  const orgRows = (await manager.query(
    `SELECT COUNT(*) AS n FROM \`document\`
     WHERE org_id = ? AND status = ? AND deactivated_at IS NULL`,
    [orgId, status],
  )) as Array<{ n?: number | string }>
  return countOf(userRows) < USER_PENDING_CAP && countOf(orgRows) < ORG_PENDING_CAP
}
