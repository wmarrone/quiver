import type { DataSource } from 'typeorm'
import { NoahEsConnection } from '../../entities/NoahEsConnection'
import type { NoahEsFieldCipher } from './noahEsConnectionService'
import {
  NOAH_ES_CHALLENGE_MAX_CHARS,
  NOAH_ES_EVENT_FIELD_LIMITS,
  NOAH_ES_WEBHOOK_IP_MAX,
  NOAH_ES_WEBHOOK_IP_WINDOW_MS,
} from './noahEsEventConstants'
import { noahEsSelfHref } from './noahEsEventHref'
import {
  parseMergeSurvivorGuid,
  parseNoahReferenceIds,
  parseNoahTransmission,
} from './noahEsReferenceIds'
import { noahEsWebhookSignatureMatches } from './noahEsWebhookSignature'
import type { TypeOrmNoahEsStore } from './noahEsStore'

const CONNECTED = new Set(['connected_full', 'connected_partial'])

export type NoahEsWebhookReceipt =
  | { status: 200; accepted: number }
  | { status: 400 }
  | { status: 401 }
  | { status: 415 }
  | { status: 429 }
  | { status: 503 }

export class NoahEsWebhookService {
  constructor(
    private readonly deps: {
      dataSource: DataSource
      store: TypeOrmNoahEsStore
      cipher: NoahEsFieldCipher
      webhookMaxPerConnectionHour: () => Promise<number>
    },
  ) {}

  async challenge(input: {
    ip: string
    connectionSlug: string
    challenge: string
  }): Promise<{ status: 200; body: string } | { status: 400 } | { status: 401 } | { status: 429 }> {
    const allowed = await this.deps.store.consumeRate(
      `noah-es-webhook-ip:${input.ip}`,
      NOAH_ES_WEBHOOK_IP_MAX,
      NOAH_ES_WEBHOOK_IP_WINDOW_MS,
    )
    if (!allowed) return { status: 429 }
    if (input.challenge.length === 0 || input.challenge.length > NOAH_ES_CHALLENGE_MAX_CHARS) {
      return { status: 400 }
    }
    const connection = await this.deps.dataSource.getRepository(NoahEsConnection).findOne({
      where: { slug: input.connectionSlug },
    })
    if (connection == null) return { status: 401 }
    return { status: 200, body: input.challenge }
  }

  /**
   * IP limit, then signature, then per-connection limit, then one insert.
   * 200 only after the insert commits. Unknown slug and a bad signature are both 401.
   */
  async receive(input: {
    ip: string
    connectionSlug: string
    contentType: string
    rawBody: Buffer
    signatureHeader: string | undefined
  }): Promise<NoahEsWebhookReceipt> {
    const ipAllowed = await this.deps.store.consumeRate(
      `noah-es-webhook-ip:${input.ip}`,
      NOAH_ES_WEBHOOK_IP_MAX,
      NOAH_ES_WEBHOOK_IP_WINDOW_MS,
    )
    if (!ipAllowed) return { status: 429 }
    if (!input.contentType.toLowerCase().includes('application/json')) return { status: 415 }

    const connection = await this.deps.dataSource.getRepository(NoahEsConnection).findOne({
      where: { slug: input.connectionSlug },
    })
    if (connection == null || connection.eventNotificationSecretCiphertext == null) {
      return { status: 401 }
    }
    let secret: string
    try {
      secret = await this.deps.cipher.decrypt(
        connection.eventNotificationSecretCiphertext,
        'noah_es_connection.event_notification_secret',
        connection.slug,
      )
    } catch {
      return { status: 401 }
    }
    if (!noahEsWebhookSignatureMatches(input.rawBody, input.signatureHeader, secret)) {
      return { status: 401 }
    }

    const hourly = await this.deps.webhookMaxPerConnectionHour()
    const connectionAllowed = await this.deps.store.consumeRate(
      `noah-es-webhook:${connection.id}`,
      hourly,
      60 * 60 * 1000,
    )
    if (!connectionAllowed) return { status: 429 }

    let parsed: unknown
    try {
      parsed = JSON.parse(input.rawBody.toString('utf8'))
    } catch {
      return { status: 400 }
    }
    if (!Array.isArray(parsed)) return { status: 400 }

    const ingesting = CONNECTED.has(connection.operatorStatus) && connection.deactivatedAt == null
    if (!ingesting) return { status: 200, accepted: 0 }

    const rows = parsed.flatMap((entry) => normalizeEvent(entry))
    const dropped = parsed.length - rows.length
    if (dropped > 0) {
      console.error(
        `[noah-es] webhook dropped ${dropped} notice(s) with no id or type reason=missing_id_or_type`,
      )
    }
    try {
      const accepted = await insertEvents(this.deps.dataSource, connection.id, rows)
      if (accepted > 0 || rows.length > 0) {
        await this.deps.dataSource
          .getRepository(NoahEsConnection)
          .update({ id: connection.id }, { lastEventReceivedAt: new Date() })
      }
      return { status: 200, accepted }
    } catch (err) {
      console.error('NOAH ES webhook insert failed', err instanceof Error ? err.name : 'error')
      return { status: 503 }
    }
  }
}

export type NoahEsIncomingEvent = {
  notificationEventId: string
  eventType: string
  resourceId: string | null
  href: string | null
  correlationId: string | null
  tenantId: string | null
  transmissionAt: Date | null
  mergeSurvivorGuid: string | null
  referenceIdsJson: string | null
}

export function normalizeEvent(entry: unknown): NoahEsIncomingEvent[] {
  if (entry == null || typeof entry !== 'object') return []
  const record = entry as Record<string, unknown>
  const id = stringField(record, 'NotificationEventId', 'notificationEventId')
  const eventType = stringField(record, 'EventType', 'eventType')
  if (id == null || eventType == null) return []
  // ResourceId and References live on Event. Top-level copies apply only when Event is absent.
  const payload = eventBody(record) ?? record
  const references = parseNoahReferenceIds(payload.References ?? payload.references)
  return [
    {
      notificationEventId: id,
      eventType,
      resourceId: stringField(payload, 'ResourceId', 'resourceId'),
      href: noahEsSelfHref(payload.References ?? payload.references),
      correlationId: stringField(record, 'CorrelationId', 'correlationId'),
      tenantId: stringField(record, 'TenantId', 'tenantId'),
      transmissionAt: parseNoahTransmission(record.TransmissionDate ?? record.transmissionDate),
      mergeSurvivorGuid: parseMergeSurvivorGuid(eventType, references),
      referenceIdsJson: references.length > 0 ? JSON.stringify(references) : null,
    },
  ]
}

function eventBody(record: Record<string, unknown>): Record<string, unknown> | null {
  const nested = record.Event ?? record.event
  if (nested == null || typeof nested !== 'object' || Array.isArray(nested)) return null
  return nested as Record<string, unknown>
}

function eventFits(row: NoahEsIncomingEvent): boolean {
  const limits = NOAH_ES_EVENT_FIELD_LIMITS
  if (row.notificationEventId.length > limits.notificationEventId) return false
  if (row.eventType.length > limits.eventType) return false
  if (row.resourceId != null && row.resourceId.length > limits.resourceId) return false
  if (row.href != null && row.href.length > limits.href) return false
  if (row.correlationId != null && row.correlationId.length > limits.correlationId) return false
  if (row.tenantId != null && row.tenantId.length > limits.tenantId) return false
  return true
}

function stringField(record: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  }
  return null
}

async function insertEvents(
  dataSource: DataSource,
  connectionId: number,
  rows: readonly NoahEsIncomingEvent[],
): Promise<number> {
  if (rows.length === 0) return 0
  const now = new Date()
  const placeholders: string[] = []
  const params: unknown[] = []
  let skipped = 0
  for (const row of rows) {
    if (!eventFits(row)) {
      skipped += 1
      continue
    }
    placeholders.push('(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    params.push(
      connectionId,
      row.notificationEventId,
      row.eventType,
      'pending',
      0,
      now,
      row.resourceId,
      row.href,
      row.correlationId,
      row.tenantId,
      row.transmissionAt,
      row.mergeSurvivorGuid,
      row.referenceIdsJson,
    )
  }
  if (skipped > 0) {
    console.error(
      `[noah-es] webhook skipped ${skipped} notice(s) over a column limit reason=over_length`,
    )
  }
  if (placeholders.length === 0) return 0
  const ids = rows.filter(eventFits).map((row) => row.notificationEventId)
  const existing = (await dataSource.query(
    `SELECT notification_event_id AS notificationEventId
      FROM noah_es_event
      WHERE connection_id = ? AND notification_event_id IN (${ids.map(() => '?').join(', ')})`,
    [connectionId, ...ids],
  )) as Array<{ notificationEventId?: string }>
  const known = new Set(
    (Array.isArray(existing) ? existing : [])
      .map((row) => row.notificationEventId)
      .filter((id): id is string => typeof id === 'string'),
  )
  await dataSource.query(
    `
    INSERT INTO noah_es_event (
      connection_id, notification_event_id, event_type, status, attempt, available_at,
      resource_id, href, correlation_id, tenant_id, transmission_at,
      merge_survivor_guid, reference_ids_json
    ) VALUES ${placeholders.join(', ')}
    ON DUPLICATE KEY UPDATE id = id
    `,
    params,
  )
  return ids.filter((id) => !known.has(id)).length
}
