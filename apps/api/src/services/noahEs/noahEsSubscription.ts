import { createHash, randomBytes } from 'node:crypto'
import { getApiPublicBaseUrl, getNoahEsHimsaTarget } from '../../config/env'
import type { NoahEsConnection } from '../../entities/NoahEsConnection'
import { NoahEsClientCredentialsRejected, NoahEsUpstreamError } from './NoahEsApiClient'
import type { NoahEsApiClientPort } from './NoahEsApiClient'
import type { NoahEsFieldCipher } from './noahEsConnectionService'
import { NOAH_ES_SUBSCRIBED_EVENT_TYPES } from './noahEsEventConstants'
import type { NoahEsStore } from './noahEsStore'

const CONNECTED = new Set(['connected_full', 'connected_partial'])

export function noahEsWebhookEndpoint(connectionSlug: string): string {
  const origin = getApiPublicBaseUrl().replace(/\/$/, '')
  return `${origin}/webhooks/noah-es/${connectionSlug}`
}

export function noahEsWebhookOriginIsPublicHttps(endpoint: string): boolean {
  try {
    return new URL(endpoint).protocol === 'https:'
  } catch {
    return false
  }
}

export function noahEsSubscribedEventsHash(): string {
  return createHash('sha256')
    .update([...NOAH_ES_SUBSCRIBED_EVENT_TYPES].sort().join('\n'))
    .digest('hex')
}

/** One subscription per connection. HIMSA limits the name to 2–50 characters. */
export function noahEsSubscriptionName(connectionSlug: string): string {
  return `quiver-${connectionSlug}`
}

/** `CreateEventSubscriptionRequest` in the QA swagger. HIMSA rejects unknown properties. */
export function noahEsSubscriptionBody(
  name: string,
  endpoint: string,
  secret: string,
): Record<string, unknown> {
  return {
    name,
    eventNotificationEndpointUrl: endpoint,
    eventNotificationSecret: secret,
    webhookVersion: 'V2',
    maxEventsPerWebhookRequest: 10,
    eventSubscriptions: NOAH_ES_SUBSCRIBED_EVENT_TYPES.map((type) => ({
      type,
      eventApi: true,
      rtmApi: false,
    })),
  }
}

/**
 * Register, update, or delete the HIMSA subscription.
 * A failed call does not fail Refresh grant. The secret is generated once.
 */
export async function syncNoahEsEventSubscription(input: {
  connection: NoahEsConnection
  apiBaseUrl: string
  store: NoahEsStore
  cipher: NoahEsFieldCipher
  api: NoahEsApiClientPort
}): Promise<void> {
  const { connection, api } = input
  const connected = CONNECTED.has(connection.operatorStatus)
  if (!connected) {
    await deleteSubscription(input)
    return
  }
  if (!getNoahEsHimsaTarget().eventSubscriptions) {
    if (connection.eventSubscriptionState !== 'not_registered') {
      connection.eventSubscriptionState = 'not_registered'
      connection.subscriptionLastError = null
      await input.store.saveConnection(connection)
    }
    return
  }
  if (api.upsertEventSubscription == null) return
  const endpoint = noahEsWebhookEndpoint(connection.slug)
  if (!noahEsWebhookOriginIsPublicHttps(endpoint)) {
    connection.eventSubscriptionState = 'not_registered'
    connection.subscriptionLastError = null
    await input.store.saveConnection(connection)
    return
  }
  try {
    const secret = await ensureSecret(input)
    const eventsHash = noahEsSubscribedEventsHash()
    const urlChanged = connection.eventSubscriptionEndpointUrl !== endpoint
    const typesChanged = connection.eventSubscriptionEventsHash !== eventsHash
    const missing =
      connection.eventSubscriptionId == null || connection.eventSubscriptionState === 'missing'
    if (
      !missing &&
      !urlChanged &&
      !typesChanged &&
      connection.eventSubscriptionState === 'active'
    ) {
      return
    }
    const name = noahEsSubscriptionName(connection.slug)
    const body = noahEsSubscriptionBody(name, endpoint, secret)
    const post = (subscriptionId: string | null) =>
      api.upsertEventSubscription!({
        apiBaseUrl: input.apiBaseUrl,
        tenantId: connection.tenantId ?? '',
        subscriptionId,
        name,
        body,
      })
    let posted: { subscriptionId: string; endpointUrl: string | null }
    try {
      posted = await post(missing ? null : connection.eventSubscriptionId)
    } catch (err) {
      if (!missing && err instanceof NoahEsUpstreamError && err.status === 404) {
        posted = await post(null)
      } else {
        throw err
      }
    }
    connection.eventSubscriptionId = posted.subscriptionId
    connection.eventSubscriptionEndpointUrl = endpoint
    connection.eventSubscriptionEventsHash = eventsHash
    connection.eventSubscriptionState = 'active'
    connection.subscriptionCheckedAt = new Date()
    connection.subscriptionLastError = null
    await input.store.saveConnection(connection)
  } catch (err) {
    connection.eventSubscriptionState = 'failed'
    connection.subscriptionLastError = subscriptionErrorCode(err)
    await input.store.saveConnection(connection)
    console.error('NOAH ES subscription registration failed', connection.subscriptionLastError)
  }
}

async function ensureSecret(input: {
  connection: NoahEsConnection
  store: NoahEsStore
  cipher: NoahEsFieldCipher
}): Promise<string> {
  if (input.connection.eventNotificationSecretCiphertext != null) {
    return input.cipher.decrypt(
      input.connection.eventNotificationSecretCiphertext,
      'noah_es_connection.event_notification_secret',
      input.connection.slug,
    )
  }
  const secret = randomBytes(32).toString('base64url')
  input.connection.eventNotificationSecretCiphertext = await input.cipher.encrypt(
    secret,
    'noah_es_connection.event_notification_secret',
    input.connection.slug,
  )
  await input.store.saveConnection(input.connection)
  return secret
}

async function deleteSubscription(input: {
  connection: NoahEsConnection
  apiBaseUrl: string
  store: NoahEsStore
  api: NoahEsApiClientPort
}): Promise<void> {
  const id = input.connection.eventSubscriptionId
  if (
    id == null ||
    input.api.deleteEventSubscription == null ||
    input.connection.tenantId == null
  ) {
    return
  }
  try {
    await input.api.deleteEventSubscription({
      apiBaseUrl: input.apiBaseUrl,
      tenantId: input.connection.tenantId,
      subscriptionId: id,
    })
    input.connection.eventSubscriptionId = null
    input.connection.eventSubscriptionEndpointUrl = null
    input.connection.eventSubscriptionEventsHash = null
    input.connection.eventSubscriptionState = 'not_registered'
    input.connection.subscriptionLastError = null
    await input.store.saveConnection(input.connection)
  } catch (err) {
    console.error('NOAH ES subscription delete failed', err instanceof Error ? err.name : 'error')
  }
}

function subscriptionErrorCode(err: unknown): string {
  if (err instanceof NoahEsClientCredentialsRejected) return 'credentials_rejected'
  if (err instanceof NoahEsUpstreamError) return 'upstream'
  return 'subscription_failed'
}
