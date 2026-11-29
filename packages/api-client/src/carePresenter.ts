import { z } from 'zod'
import {
  carePresenterSessionRecordsResponseSchema,
  carePresenterSessionSchema,
  carePresenterSessionWithLabelSchema,
  carePresenterShownScreenSchema,
  type CarePresenterClientEndReason,
  type CarePresenterReadiness,
  type CarePresenterSession,
  type CarePresenterSessionRecordsResponse,
  type CarePresenterSessionWithLabel,
  type CarePresenterShownScreen,
} from '@quiver/types'
import type { ApiRequester, RequestOptions } from './client.js'
import { parseWithSchema } from './parseResponse.js'

const sessionEnvelopeSchema = z.object({ session: carePresenterSessionSchema })
const activeEnvelopeSchema = z.object({ session: carePresenterSessionSchema.nullable() })
const screenEnvelopeSchema = z.object({
  screen: carePresenterShownScreenSchema.nullable(),
  deduped: z.boolean(),
})

/**
 * Options for a call that must still complete while the page is going away (tab close, reload).
 * `keepalive` lets the browser finish the request after `pagehide`.
 */
export type CarePresenterCallOptions = { keepalive?: boolean }

export type CarePresenterApi = {
  /** Starts a session for one patient and visit. 409 carries `existingSessionSlug`. */
  start(
    body: { patientSlug: string; visitSlug: string },
    xOrgContext?: string,
  ): Promise<CarePresenterSessionWithLabel>
  /** The caller's open session in this org, if any. */
  getActive(xOrgContext?: string): Promise<CarePresenterSession | null>
  resume(slug: string, xOrgContext?: string): Promise<CarePresenterSessionWithLabel>
  heartbeat(slug: string, xOrgContext?: string): Promise<CarePresenterSession>
  recordScreen(
    slug: string,
    body: {
      kind: 'shown'
      screenKey: string
      readiness: CarePresenterReadiness
      isTestScreen: boolean
    },
    xOrgContext?: string,
  ): Promise<{ screen: CarePresenterShownScreen | null; deduped: boolean }>
  /** Closes the open shown-screens row. The wall was not showing it (disconnect, patient change). */
  recordHidden(
    slug: string,
    xOrgContext?: string,
  ): Promise<{ screen: CarePresenterShownScreen | null; deduped: boolean }>
  changeVisit(slug: string, visitSlug: string, xOrgContext?: string): Promise<CarePresenterSession>
  suspend(
    slug: string,
    xOrgContext?: string,
    options?: CarePresenterCallOptions,
  ): Promise<CarePresenterSession>
  end(
    slug: string,
    reason: CarePresenterClientEndReason,
    xOrgContext?: string,
    options?: CarePresenterCallOptions,
  ): Promise<CarePresenterSession>
  listForPatient(
    patientSlug: string,
    query?: { visitSlug?: string },
    xOrgContext?: string,
  ): Promise<CarePresenterSessionRecordsResponse>
}

function ctx(xOrgContext?: string, options?: CarePresenterCallOptions): RequestOptions {
  return {
    ...(xOrgContext != null ? { xOrgContext } : {}),
    ...(options?.keepalive === true ? { keepalive: true } : {}),
  }
}

export function createCarePresenterApi(client: ApiRequester): CarePresenterApi {
  const base = '/api/cdr/presenter-sessions'
  const one = (slug: string) => `${base}/${encodeURIComponent(slug)}`
  return {
    async start(body, xOrgContext) {
      const raw = await client.request<unknown>('POST', base, { ...ctx(xOrgContext), body })
      return parseWithSchema(
        carePresenterSessionWithLabelSchema,
        raw,
        'CarePresenterSessionWithLabel',
      )
    },
    async getActive(xOrgContext) {
      const raw = await client.request<unknown>('GET', `${base}/active`, ctx(xOrgContext))
      return parseWithSchema(activeEnvelopeSchema, raw, 'CarePresenterActive').session
    },
    async resume(slug, xOrgContext) {
      const raw = await client.request<unknown>('POST', `${one(slug)}/resume`, ctx(xOrgContext))
      return parseWithSchema(
        carePresenterSessionWithLabelSchema,
        raw,
        'CarePresenterSessionWithLabel',
      )
    },
    async heartbeat(slug, xOrgContext) {
      const raw = await client.request<unknown>('POST', `${one(slug)}/heartbeat`, ctx(xOrgContext))
      return parseWithSchema(sessionEnvelopeSchema, raw, 'CarePresenterSession').session
    },
    async recordScreen(slug, body, xOrgContext) {
      const raw = await client.request<unknown>('POST', `${one(slug)}/screens`, {
        ...ctx(xOrgContext),
        body,
      })
      return parseWithSchema(screenEnvelopeSchema, raw, 'CarePresenterRecordScreen')
    },
    async recordHidden(slug, xOrgContext) {
      const raw = await client.request<unknown>('POST', `${one(slug)}/screens`, {
        ...ctx(xOrgContext),
        body: { kind: 'hidden' },
      })
      return parseWithSchema(screenEnvelopeSchema, raw, 'CarePresenterRecordScreen')
    },
    async changeVisit(slug, visitSlug, xOrgContext) {
      const raw = await client.request<unknown>('PATCH', `${one(slug)}/visit`, {
        ...ctx(xOrgContext),
        body: { visitSlug },
      })
      return parseWithSchema(sessionEnvelopeSchema, raw, 'CarePresenterSession').session
    },
    async suspend(slug, xOrgContext, options) {
      const raw = await client.request<unknown>(
        'POST',
        `${one(slug)}/suspend`,
        ctx(xOrgContext, options),
      )
      return parseWithSchema(sessionEnvelopeSchema, raw, 'CarePresenterSession').session
    },
    async end(slug, reason, xOrgContext, options) {
      const raw = await client.request<unknown>('POST', `${one(slug)}/end`, {
        ...ctx(xOrgContext, options),
        body: { reason },
      })
      return parseWithSchema(sessionEnvelopeSchema, raw, 'CarePresenterSession').session
    },
    async listForPatient(patientSlug, query, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/cdr/patients/${encodeURIComponent(patientSlug)}/presenter-sessions`,
        {
          ...ctx(xOrgContext),
          ...(query?.visitSlug != null ? { query: { visit: query.visitSlug } } : {}),
        },
      )
      return parseWithSchema(
        carePresenterSessionRecordsResponseSchema,
        raw,
        'CarePresenterSessionRecordsResponse',
      )
    },
  }
}
