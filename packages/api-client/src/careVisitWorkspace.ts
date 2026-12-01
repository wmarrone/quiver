import {
  careVisitWorkspaceResponseSchema,
  patchCareVisitWorkspaceResponseSchema,
  type CareVisitWorkspaceResponse,
  type PatchCareVisitWorkspaceRequest,
  type PatchCareVisitWorkspaceResponse,
} from '@quiver/types'
import type { ApiRequester, RequestOptions } from './client.js'
import { parseWithSchema } from './parseResponse.js'

export type CareVisitWorkspaceApi = {
  get(
    patientSlug: string,
    visitSlug: string,
    xOrgContext?: string,
  ): Promise<CareVisitWorkspaceResponse>
  patchSection(
    patientSlug: string,
    visitSlug: string,
    body: PatchCareVisitWorkspaceRequest,
    xOrgContext?: string,
  ): Promise<PatchCareVisitWorkspaceResponse>
}

function workspacePath(patientSlug: string, visitSlug: string): string {
  return `/api/cdr/patients/${encodeURIComponent(patientSlug)}/visits/${encodeURIComponent(visitSlug)}/workspace`
}

function ctx(xOrgContext?: string): RequestOptions {
  return xOrgContext != null ? { xOrgContext } : {}
}

export function createCareVisitWorkspaceApi(client: ApiRequester): CareVisitWorkspaceApi {
  return {
    async get(patientSlug, visitSlug, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        workspacePath(patientSlug, visitSlug),
        ctx(xOrgContext),
      )
      return parseWithSchema(careVisitWorkspaceResponseSchema, raw, 'CareVisitWorkspaceResponse')
    },
    async patchSection(patientSlug, visitSlug, body, xOrgContext) {
      const raw = await client.request<unknown>('PATCH', workspacePath(patientSlug, visitSlug), {
        ...ctx(xOrgContext),
        body,
      })
      return parseWithSchema(
        patchCareVisitWorkspaceResponseSchema,
        raw,
        'PatchCareVisitWorkspaceResponse',
      )
    },
  }
}
