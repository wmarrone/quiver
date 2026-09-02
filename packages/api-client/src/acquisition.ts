import type {
  AcquisitionDealBoardResponse,
  AcquisitionDealDetail,
  AcquisitionInviteResponse,
  CreateAcquisitionDealRequest,
  CreateAcquisitionRofrRequest,
  PatchAcquisitionDdStepRequest,
  PatchAcquisitionDealRequest,
  PatchAcquisitionRofrRequest,
  SetAcquisitionDealStatusRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type AcquisitionApi = {
  listBoard(): Promise<AcquisitionDealBoardResponse>
  createDeal(body: CreateAcquisitionDealRequest): Promise<AcquisitionDealDetail>
  getDeal(slug: string): Promise<AcquisitionDealDetail>
  patchDeal(slug: string, body: PatchAcquisitionDealRequest): Promise<AcquisitionDealDetail>
  advance(slug: string): Promise<AcquisitionDealDetail>
  moveBack(slug: string): Promise<AcquisitionDealDetail>
  setStatus(slug: string, body: SetAcquisitionDealStatusRequest): Promise<AcquisitionDealDetail>
  addRofr(slug: string, body: CreateAcquisitionRofrRequest): Promise<AcquisitionDealDetail>
  patchRofr(
    slug: string,
    rofrSlug: string,
    body: PatchAcquisitionRofrRequest,
  ): Promise<AcquisitionDealDetail>
  patchDdStep(
    slug: string,
    stepSlug: string,
    body: PatchAcquisitionDdStepRequest,
  ): Promise<AcquisitionDealDetail>
  inviteApex(slug: string): Promise<AcquisitionInviteResponse & { deal: AcquisitionDealDetail }>
  revokeApex(slug: string): Promise<AcquisitionDealDetail>
}

export function createAcquisitionApi(client: ApiRequester): AcquisitionApi {
  return {
    listBoard: () => client.request('GET', '/api/acquisition-deals/board'),
    createDeal: (body) => client.request('POST', '/api/acquisition-deals', { body }),
    getDeal: (slug) => client.request('GET', `/api/acquisition-deals/${slug}`),
    patchDeal: (slug, body) => client.request('PATCH', `/api/acquisition-deals/${slug}`, { body }),
    advance: (slug) => client.request('POST', `/api/acquisition-deals/${slug}/advance`),
    moveBack: (slug) => client.request('POST', `/api/acquisition-deals/${slug}/move-back`),
    setStatus: (slug, body) =>
      client.request('POST', `/api/acquisition-deals/${slug}/status`, { body }),
    addRofr: (slug, body) =>
      client.request('POST', `/api/acquisition-deals/${slug}/rofrs`, { body }),
    patchRofr: (slug, rofrSlug, body) =>
      client.request('PATCH', `/api/acquisition-deals/${slug}/rofrs/${rofrSlug}`, { body }),
    patchDdStep: (slug, stepSlug, body) =>
      client.request('PATCH', `/api/acquisition-deals/${slug}/dd-steps/${stepSlug}`, { body }),
    inviteApex: (slug) => client.request('POST', `/api/acquisition-deals/${slug}/apex-invite`),
    revokeApex: (slug) =>
      client.request('POST', `/api/acquisition-deals/${slug}/apex-invite/revoke`),
  }
}
