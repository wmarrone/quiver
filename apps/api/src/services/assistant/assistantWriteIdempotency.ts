import { createHash } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import { PROBLEM_TYPES } from '../../middleware/problemJson'
import type { IwmsWriteIdempotency, IwmsWriteResult } from '../../mcp/iwmsWriteTool'

export const IDEMPOTENCY_WINDOW_MS = 10 * 60 * 1000

export const IDEMPOTENCY_IN_PROGRESS: IwmsWriteResult = {
  body: {
    status: 409,
    problem: {
      type: PROBLEM_TYPES.idempotencyInProgress,
      title:
        'Create already in progress. Retry later with the same idempotency key and never start a new create.',
      status: 409,
    },
  },
  isError: true,
}

export const IDEMPOTENCY_MISMATCH: IwmsWriteResult = {
  body: {
    status: 422,
    problem: {
      type: PROBLEM_TYPES.idempotencyMismatch,
      title: 'Idempotency key does not match this create',
      status: 422,
    },
  },
  isError: true,
}

export type IdempotencyClaim =
  | { kind: 'claimed' }
  | { kind: 'replay'; result: IwmsWriteResult }
  | { kind: 'refused'; result: IwmsWriteResult }

type StoredRow = {
  resource: string
  dataHash: string
  resultJson: string | null
  createdAt: Date
}

/** Stable JSON so key order does not change the hash. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  if (value != null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record).sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

export type IdempotencyBinding = {
  actingOrgId: number
  userId: number
  grantId: number
  resource: string
}

/** Folds the acting org, user, grant, and resource into the data hash. No new column. */
export function hashIdempotencyData(data: unknown, binding: IdempotencyBinding): string {
  return createHash('sha256')
    .update(
      canonicalJson({
        actingOrgId: binding.actingOrgId,
        userId: binding.userId,
        grantId: binding.grantId,
        resource: binding.resource,
        data,
      }),
    )
    .digest('hex')
}

export function decideIdempotencyRow(
  row: StoredRow,
  resource: string,
  dataHash: string,
): IdempotencyClaim {
  if (row.resultJson == null) return { kind: 'refused', result: IDEMPOTENCY_IN_PROGRESS }
  if (row.resource !== resource || row.dataHash !== dataHash) {
    return { kind: 'refused', result: IDEMPOTENCY_MISMATCH }
  }
  const parsed = JSON.parse(row.resultJson) as IwmsWriteResult
  return { kind: 'replay', result: parsed }
}

export type AssistantWriteIdempotencyStore = {
  claim(input: {
    userId: number
    key: string
    resource: string
    dataHash: string
  }): Promise<IdempotencyClaim>
  store(input: { userId: number; key: string; result: IwmsWriteResult }): Promise<void>
  release(input: { userId: number; key: string }): Promise<void>
}

export function bindWriteIdempotency(
  store: AssistantWriteIdempotencyStore,
  input: { userId: number; key: string; resource: string; dataHash: string },
): IwmsWriteIdempotency {
  return {
    claim: () => store.claim(input),
    store: (result) => store.store({ userId: input.userId, key: input.key, result }),
    release: () => store.release({ userId: input.userId, key: input.key }),
  }
}

type MemoryRow = StoredRow & { userId: number; key: string }

/** Test double. The unique key matches the table. */
export class MemoryWriteIdempotency implements AssistantWriteIdempotencyStore {
  private readonly rows = new Map<string, MemoryRow>()

  constructor(private readonly now: () => Date = () => new Date()) {}

  async claim(input: {
    userId: number
    key: string
    resource: string
    dataHash: string
  }): Promise<IdempotencyClaim> {
    const cutoff = this.now().getTime() - IDEMPOTENCY_WINDOW_MS
    for (const [id, row] of this.rows) {
      if (row.userId === input.userId && row.createdAt.getTime() < cutoff) this.rows.delete(id)
    }
    const id = `${input.userId}:${input.key}`
    const existing = this.rows.get(id)
    if (existing != null) return decideIdempotencyRow(existing, input.resource, input.dataHash)
    this.rows.set(id, {
      userId: input.userId,
      key: input.key,
      resource: input.resource,
      dataHash: input.dataHash,
      resultJson: null,
      createdAt: this.now(),
    })
    return { kind: 'claimed' }
  }

  async store(input: { userId: number; key: string; result: IwmsWriteResult }): Promise<void> {
    const row = this.rows.get(`${input.userId}:${input.key}`)
    if (row != null && row.resultJson == null) row.resultJson = JSON.stringify(input.result)
  }

  async release(input: { userId: number; key: string }): Promise<void> {
    const id = `${input.userId}:${input.key}`
    const row = this.rows.get(id)
    if (row != null && row.resultJson == null) this.rows.delete(id)
  }
}

function isDuplicate(err: unknown): boolean {
  return (
    err != null &&
    typeof err === 'object' &&
    'code' in err &&
    (err as { code?: string }).code === 'ER_DUP_ENTRY'
  )
}

export class TypeOrmWriteIdempotency implements AssistantWriteIdempotencyStore {
  constructor(
    private readonly dataSource: DataSource,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async claim(input: {
    userId: number
    key: string
    resource: string
    dataHash: string
  }): Promise<IdempotencyClaim> {
    return this.dataSource.transaction((manager) => this.claimIn(manager, input))
  }

  async store(input: { userId: number; key: string; result: IwmsWriteResult }): Promise<void> {
    await this.dataSource.query(
      `UPDATE \`assistant_write_idempotency\`
       SET \`result_json\` = ?
       WHERE \`user_id\` = ? AND \`idempotency_key\` = ? AND \`result_json\` IS NULL`,
      [JSON.stringify(input.result), input.userId, input.key],
    )
  }

  async release(input: { userId: number; key: string }): Promise<void> {
    await this.dataSource.query(
      `DELETE FROM \`assistant_write_idempotency\`
       WHERE \`user_id\` = ? AND \`idempotency_key\` = ? AND \`result_json\` IS NULL`,
      [input.userId, input.key],
    )
  }

  private async claimIn(
    manager: EntityManager,
    input: { userId: number; key: string; resource: string; dataHash: string },
  ): Promise<IdempotencyClaim> {
    const now = this.now()
    const cutoff = new Date(now.getTime() - IDEMPOTENCY_WINDOW_MS)
    await manager.query(
      `DELETE FROM \`assistant_write_idempotency\` WHERE \`user_id\` = ? AND \`created_at\` < ?`,
      [input.userId, cutoff],
    )
    // A duplicate whose row is gone was released between our insert and read. Try once more.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await manager.query(
          `INSERT INTO \`assistant_write_idempotency\`
           (\`user_id\`, \`idempotency_key\`, \`resource\`, \`data_hash\`, \`result_json\`, \`created_at\`)
           VALUES (?, ?, ?, ?, NULL, ?)`,
          [input.userId, input.key, input.resource, input.dataHash, now],
        )
        return { kind: 'claimed' }
      } catch (err) {
        if (!isDuplicate(err)) throw err
      }
      const rows = (await manager.query(
        `SELECT \`resource\`, \`data_hash\` AS dataHash, \`result_json\` AS resultJson, \`created_at\` AS createdAt
         FROM \`assistant_write_idempotency\`
         WHERE \`user_id\` = ? AND \`idempotency_key\` = ?`,
        [input.userId, input.key],
      )) as StoredRow[]
      const row = rows[0]
      if (row != null) return decideIdempotencyRow(row, input.resource, input.dataHash)
    }
    return { kind: 'refused', result: IDEMPOTENCY_IN_PROGRESS }
  }
}
