import type {
  CreateEquipmentRequest,
  EquipmentImportRequest,
  EquipmentResponse,
  ImportBatchResponse,
  PatchEquipmentRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type EquipmentListQuery = {
  includeDeactivated?: boolean
  category?: string
}

export type EquipmentGetQuery = {
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type EquipmentApi = {
  list(query?: EquipmentListQuery, xOrgContext?: string): Promise<EquipmentResponse[]>
  create(body: CreateEquipmentRequest, xOrgContext?: string): Promise<EquipmentResponse>
  get(slug: string, query?: EquipmentGetQuery, xOrgContext?: string): Promise<EquipmentResponse>
  update(
    slug: string,
    body: PatchEquipmentRequest,
    xOrgContext?: string,
  ): Promise<EquipmentResponse>
  remove(slug: string, xOrgContext?: string): Promise<void>
  importBulk(body: EquipmentImportRequest, xOrgContext?: string): Promise<ImportBatchResponse>
}

export function createEquipmentApi(client: ApiRequester): EquipmentApi {
  return {
    list(query, xOrgContext) {
      return client.request<EquipmentResponse[]>('GET', '/api/equipment', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
          ...(query?.category != null ? { category: query.category } : {}),
        },
      })
    },

    create(body, xOrgContext) {
      return client.request<EquipmentResponse>('POST', '/api/equipment', {
        ...ctx(xOrgContext),
        body,
      })
    },

    get(slug, query, xOrgContext) {
      return client.request<EquipmentResponse>(
        'GET',
        `/api/equipment/${encodeURIComponent(slug)}`,
        {
          ...ctx(xOrgContext),
          query:
            query?.includeDeactivated != null
              ? { includeDeactivated: query.includeDeactivated }
              : undefined,
        },
      )
    },

    update(slug, body, xOrgContext) {
      return client.request<EquipmentResponse>(
        'PATCH',
        `/api/equipment/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },

    remove(slug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/equipment/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },

    importBulk(body, xOrgContext) {
      return client.request<ImportBatchResponse>('POST', '/api/equipment/import', {
        ...ctx(xOrgContext),
        body,
      })
    },
  }
}
