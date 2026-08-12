import type {
  CreateQuestionnaireDraftRequest,
  CreateTestAssignmentRequest,
  CreateTestAssignmentResponse,
  DeprecateQuestionnaireRequest,
  PublishQuestionnaireRequest,
  QuestionnaireDetail,
  QuestionnaireListResponse,
  QuestionnaireResponseDetail,
  QuestionnaireResponsesListResponse,
  SubmitTestQuestionnaireRequest,
  SubmitTestQuestionnaireResponse,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type QuestionnairesApi = {
  list(): Promise<QuestionnaireListResponse>
  get(slug: string, version: number): Promise<QuestionnaireDetail>
  createDraft(body: CreateQuestionnaireDraftRequest): Promise<QuestionnaireDetail>
  publish(slug: string, body?: PublishQuestionnaireRequest): Promise<QuestionnaireDetail>
  deprecate(
    slug: string,
    version: number,
    body?: DeprecateQuestionnaireRequest,
  ): Promise<QuestionnaireDetail>
  listResponses(
    slug: string,
    opts: { orgSlug: string; includeTest?: boolean },
  ): Promise<QuestionnaireResponsesListResponse>
  getResponse(id: number, orgSlug: string): Promise<QuestionnaireResponseDetail>
  deleteTestResponse(id: number, orgSlug: string): Promise<void>
  submitTestResponse(
    slug: string,
    version: number,
    body: SubmitTestQuestionnaireRequest,
  ): Promise<SubmitTestQuestionnaireResponse>
  createTestAssignment(body: CreateTestAssignmentRequest): Promise<CreateTestAssignmentResponse>
}

export function createQuestionnairesApi(client: ApiRequester): QuestionnairesApi {
  return {
    list: () => client.request('GET', '/api/questionnaires'),
    get: (slug, version) => client.request('GET', `/api/questionnaires/${slug}/${version}`),
    createDraft: (body) => client.request('POST', '/api/questionnaires', { body }),
    publish: (slug, body) =>
      client.request('POST', `/api/questionnaires/${slug}/publish`, { body }),
    deprecate: (slug, version, body) =>
      client.request('POST', `/api/questionnaires/${slug}/${version}/deprecate`, { body }),
    listResponses: (slug, opts) =>
      client.request('GET', `/api/questionnaires/${slug}/responses`, {
        query: {
          orgSlug: opts.orgSlug,
          ...(opts.includeTest != null ? { includeTest: opts.includeTest } : {}),
        },
      }),
    getResponse: (id, orgSlug) =>
      client.request('GET', `/api/questionnaires/responses/${id}`, { query: { orgSlug } }),
    deleteTestResponse: (id, orgSlug) =>
      client.request('DELETE', `/api/questionnaires/responses/${id}`, {
        query: { orgSlug },
        parseJson: false,
      }),
    submitTestResponse: (slug, version, body) =>
      client.request('POST', `/api/questionnaires/${slug}/${version}/test-response`, { body }),
    createTestAssignment: (body) =>
      client.request('POST', '/api/questionnaires/test-assignment', { body }),
  }
}
