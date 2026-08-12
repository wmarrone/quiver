import type {
  AddAssignmentItemRequest,
  CompleteAssignmentResponse,
  CreateWorkflowAssignmentRequest,
  IssueGrantRequest,
  IssueGrantResponse,
  KioskGrantResponse,
  RemindResponse,
  WorkflowAssignmentDetail,
  WorkflowAssignmentItemResponse,
  WorkflowDefinitionSummary,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type WorkflowsApi = {
  listDefinitions(): Promise<{ definitions: WorkflowDefinitionSummary[] }>
  listAssignments(): Promise<{
    assignments: Array<{
      slug: string
      recipientName: string
      status: string
      expiresAt: string
      completedAt: string | null
    }>
  }>
  createAssignment(
    body: CreateWorkflowAssignmentRequest,
    opts?: { xOrgContext?: string },
  ): Promise<WorkflowAssignmentDetail>
  getAssignment(slug: string, opts?: { xOrgContext?: string }): Promise<WorkflowAssignmentDetail>
  patchAssignment(
    slug: string,
    body: Partial<CreateWorkflowAssignmentRequest>,
    opts?: { xOrgContext?: string },
  ): Promise<WorkflowAssignmentDetail>
  issueGrant(
    slug: string,
    body?: IssueGrantRequest,
    opts?: { xOrgContext?: string },
  ): Promise<IssueGrantResponse>
  remind(slug: string, opts?: { xOrgContext?: string }): Promise<RemindResponse>
  completeAssignment(
    slug: string,
    opts?: { xOrgContext?: string },
  ): Promise<CompleteAssignmentResponse>
  addAssignmentItem(
    slug: string,
    body: AddAssignmentItemRequest,
    opts?: { xOrgContext?: string },
  ): Promise<WorkflowAssignmentDetail>
  removeAssignmentItem(
    slug: string,
    itemId: number,
    opts?: { xOrgContext?: string },
  ): Promise<WorkflowAssignmentDetail>
  kioskGrant(slug: string, opts?: { xOrgContext?: string }): Promise<KioskGrantResponse>
  revokeGrant(slug: string, grantId: number, opts?: { xOrgContext?: string }): Promise<void>
  getAssignmentItemResponse(
    slug: string,
    itemId: number,
    opts?: { xOrgContext?: string },
  ): Promise<WorkflowAssignmentItemResponse>
}

export function createWorkflowsApi(client: ApiRequester): WorkflowsApi {
  return {
    listDefinitions: () => client.request('GET', '/api/workflows/definitions'),
    listAssignments: () => client.request('GET', '/api/workflows/assignments'),
    createAssignment: (body, opts) =>
      client.request('POST', '/api/workflows/assignments', { body, ...opts }),
    getAssignment: (slug, opts) =>
      client.request('GET', `/api/workflows/assignments/${slug}`, opts),
    patchAssignment: (slug, body, opts) =>
      client.request('PATCH', `/api/workflows/assignments/${slug}`, { body, ...opts }),
    issueGrant: (slug, body, opts) =>
      client.request('POST', `/api/workflows/assignments/${slug}/grants`, { body, ...opts }),
    remind: (slug, opts) =>
      client.request('POST', `/api/workflows/assignments/${slug}/remind`, opts),
    completeAssignment: (slug, opts) =>
      client.request('POST', `/api/workflows/assignments/${slug}/complete`, opts),
    addAssignmentItem: (slug, body, opts) =>
      client.request('POST', `/api/workflows/assignments/${slug}/items`, { body, ...opts }),
    removeAssignmentItem: (slug, itemId, opts) =>
      client.request('DELETE', `/api/workflows/assignments/${slug}/items/${itemId}`, opts),
    kioskGrant: (slug, opts) =>
      client.request('POST', `/api/workflows/assignments/${slug}/kiosk`, opts),
    getAssignmentItemResponse: (slug, itemId, opts) =>
      client.request('GET', `/api/workflows/assignments/${slug}/items/${itemId}/response`, opts),
    async revokeGrant(slug, grantId, opts) {
      await client.request('POST', `/api/workflows/assignments/${slug}/grants/${grantId}/revoke`, {
        ...opts,
        parseJson: false,
      })
    },
  }
}
