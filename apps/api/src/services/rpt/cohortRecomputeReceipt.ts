import { DEFINITION_VERSION } from '@quiver/definitions'
import { generateSlug } from '@quiver/types'
import { affectedRows } from '../../util/affectedRows'

export const RECEIPT_TTL_MS = 24 * 60 * 60 * 1000
export const OPERATOR_PRECOMPUTE_TRAILING_MONTHS = 13

export type ReceiptChannel = 'cli' | 'operator'

export class CohortReceiptRequiredError extends Error {
  constructor() {
    super('cohort recompute receipt required')
    this.name = 'CohortReceiptRequiredError'
  }
}

type ReceiptDb = {
  query: (sql: string, parameters?: unknown[]) => Promise<unknown>
}

export async function insertCohortReceipt(
  dataSource: ReceiptDb,
  input: {
    channel: ReceiptChannel
    orgId: number
    trailingMonths: number
    requestedByUserId: number | null
    actingAsUserId: number | null
    now?: Date
  },
): Promise<{ slug: string; expiresAt: Date }> {
  const now = input.now ?? new Date()
  const expiresAt = new Date(now.getTime() + RECEIPT_TTL_MS)
  const slug = generateSlug()
  await dataSource.query(
    `
    INSERT INTO cohort_recompute_receipt (
      slug, channel, org_id, trailing_months, definition_version,
      requested_by_user_id, acting_as_user_id, created_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      slug,
      input.channel,
      input.orgId,
      input.trailingMonths,
      DEFINITION_VERSION,
      input.requestedByUserId,
      input.actingAsUserId,
      now,
      expiresAt,
    ],
  )
  return { slug, expiresAt }
}

/** Marks one unused, unexpired receipt used. A second use, or a mismatch, fails. */
export async function consumeCohortReceipt(
  dataSource: ReceiptDb,
  input: {
    slug: string
    channel: ReceiptChannel
    orgId: number
    trailingMonths: number
    requestedByUserId: number | null
    now?: Date
  },
): Promise<void> {
  const now = input.now ?? new Date()
  const updated = await dataSource.query(
    `
    UPDATE cohort_recompute_receipt
      SET used_at = ?
      WHERE slug = ? AND channel = ? AND org_id = ? AND trailing_months = ?
        AND definition_version = ? AND requested_by_user_id <=> ?
        AND used_at IS NULL AND expires_at > ?
    `,
    [
      now,
      input.slug,
      input.channel,
      input.orgId,
      input.trailingMonths,
      DEFINITION_VERSION,
      input.requestedByUserId,
      now,
    ],
  )
  if (affectedRows(updated) !== 1) throw new CohortReceiptRequiredError()
}

/** Uses the newest matching receipt. The CLI has no slug of its own. */
export async function consumeLatestCohortReceipt(
  dataSource: ReceiptDb,
  input: {
    channel: ReceiptChannel
    orgId: number
    trailingMonths: number
    requestedByUserId: number | null
    now?: Date
  },
): Promise<string> {
  const now = input.now ?? new Date()
  const rows = (await dataSource.query(
    `
    SELECT slug FROM cohort_recompute_receipt
      WHERE channel = ? AND org_id = ? AND trailing_months = ?
        AND definition_version = ? AND requested_by_user_id <=> ?
        AND used_at IS NULL AND expires_at > ?
      ORDER BY id DESC
      LIMIT 1
    `,
    [
      input.channel,
      input.orgId,
      input.trailingMonths,
      DEFINITION_VERSION,
      input.requestedByUserId,
      now,
    ],
  )) as Array<{ slug: string }>
  const slug = rows[0]?.slug
  if (slug == null) throw new CohortReceiptRequiredError()
  await consumeCohortReceipt(dataSource, { ...input, slug, now })
  return slug
}
