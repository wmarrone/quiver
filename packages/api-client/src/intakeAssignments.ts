import {
  orgIntakeAssignmentResponseSchema,
  proposeIntakeAssignmentResponseSchema,
  type OrgIntakeAssignmentResponse,
  type ProposeIntakeAssignmentRequest,
  type ProposeIntakeAssignmentResponse,
  type UpsertIntakeAssignmentRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'
import { parseWithSchema } from './parseResponse.js'

export type IntakeAssignmentsApi = {
  get(orgSlug: string, options?: { signal?: AbortSignal }): Promise<OrgIntakeAssignmentResponse>
  propose(
    orgSlug: string,
    body: ProposeIntakeAssignmentRequest,
  ): Promise<ProposeIntakeAssignmentResponse>
  upsert(orgSlug: string, body: UpsertIntakeAssignmentRequest): Promise<OrgIntakeAssignmentResponse>
  deactivate(orgSlug: string): Promise<void>
}

export function createIntakeAssignmentsApi(client: ApiRequester): IntakeAssignmentsApi {
  return {
    async get(orgSlug, options) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/orgs/${encodeURIComponent(orgSlug)}/intake-assignment`,
        { signal: options?.signal },
      )
      return parseWithSchema(orgIntakeAssignmentResponseSchema, raw, 'OrgIntakeAssignmentResponse')
    },
    async propose(orgSlug, body) {
      const raw = await client.request<unknown>(
        'POST',
        `/api/orgs/${encodeURIComponent(orgSlug)}/intake-assignment/propose`,
        { body },
      )
      return parseWithSchema(
        proposeIntakeAssignmentResponseSchema,
        raw,
        'ProposeIntakeAssignmentResponse',
      )
    },
    async upsert(orgSlug, body) {
      const raw = await client.request<unknown>(
        'PUT',
        `/api/orgs/${encodeURIComponent(orgSlug)}/intake-assignment`,
        { body },
      )
      return parseWithSchema(orgIntakeAssignmentResponseSchema, raw, 'OrgIntakeAssignmentResponse')
    },
    async deactivate(orgSlug) {
      await client.request<void>(
        'DELETE',
        `/api/orgs/${encodeURIComponent(orgSlug)}/intake-assignment`,
      )
    },
  }
}
