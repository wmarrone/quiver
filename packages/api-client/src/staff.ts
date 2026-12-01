import type {
  CreateStaffLicenseRequest,
  PatchStaffLicenseRequest,
  PatchStaffProfileRequest,
  StaffLicenseRenewalsQuery,
  StaffLicenseRenewalsResponse,
  StaffLicenseResponse,
  StaffListQuery,
  StaffListResponse,
  StaffProfilePatchResponse,
  StaffProviderDetailResponse,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type StaffIncludeDeactivatedQuery = {
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type StaffApi = {
  list(query?: StaffListQuery, xOrgContext?: string): Promise<StaffListResponse>
  listRenewals(
    query?: StaffLicenseRenewalsQuery,
    xOrgContext?: string,
  ): Promise<StaffLicenseRenewalsResponse>
  getProvider(
    userSlug: string,
    query?: StaffIncludeDeactivatedQuery,
    xOrgContext?: string,
  ): Promise<StaffProviderDetailResponse>
  updateProfile(
    userSlug: string,
    body: PatchStaffProfileRequest,
    xOrgContext?: string,
  ): Promise<StaffProfilePatchResponse>
  listProviderLicenses(
    userSlug: string,
    query?: StaffIncludeDeactivatedQuery,
    xOrgContext?: string,
  ): Promise<StaffLicenseResponse[]>
  createLicense(
    userSlug: string,
    body: CreateStaffLicenseRequest,
    xOrgContext?: string,
  ): Promise<StaffLicenseResponse>
  updateLicense(
    userSlug: string,
    licenseSlug: string,
    body: PatchStaffLicenseRequest,
    xOrgContext?: string,
  ): Promise<StaffLicenseResponse>
  deactivateLicense(userSlug: string, licenseSlug: string, xOrgContext?: string): Promise<void>
}

export function createStaffApi(client: ApiRequester): StaffApi {
  return {
    list(query, xOrgContext) {
      return client.request<StaffListResponse>('GET', '/api/staff', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.practiceSlug != null ? { practiceSlug: query.practiceSlug } : {}),
          ...(query?.locationSlug != null ? { locationSlug: query.locationSlug } : {}),
          ...(query?.q != null && query.q.length > 0 ? { q: query.q } : {}),
        },
      })
    },

    listRenewals(query, xOrgContext) {
      return client.request<StaffLicenseRenewalsResponse>('GET', '/api/staff/licenses', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.practiceSlug != null ? { practiceSlug: query.practiceSlug } : {}),
          ...(query?.locationSlug != null ? { locationSlug: query.locationSlug } : {}),
          ...(query?.state != null ? { state: query.state } : {}),
          ...(query?.windowDays != null ? { windowDays: query.windowDays } : {}),
          ...(query?.q != null && query.q.length > 0 ? { q: query.q } : {}),
        },
      })
    },

    getProvider(userSlug, query, xOrgContext) {
      return client.request<StaffProviderDetailResponse>(
        'GET',
        `/api/staff/${encodeURIComponent(userSlug)}`,
        {
          ...ctx(xOrgContext),
          query:
            query?.includeDeactivated != null
              ? { includeDeactivated: query.includeDeactivated }
              : undefined,
        },
      )
    },

    updateProfile(userSlug, body, xOrgContext) {
      return client.request<StaffProfilePatchResponse>(
        'PATCH',
        `/api/staff/${encodeURIComponent(userSlug)}/profile`,
        { ...ctx(xOrgContext), body },
      )
    },

    listProviderLicenses(userSlug, query, xOrgContext) {
      return client.request<StaffLicenseResponse[]>(
        'GET',
        `/api/staff/${encodeURIComponent(userSlug)}/licenses`,
        {
          ...ctx(xOrgContext),
          query:
            query?.includeDeactivated != null
              ? { includeDeactivated: query.includeDeactivated }
              : undefined,
        },
      )
    },

    createLicense(userSlug, body, xOrgContext) {
      return client.request<StaffLicenseResponse>(
        'POST',
        `/api/staff/${encodeURIComponent(userSlug)}/licenses`,
        { ...ctx(xOrgContext), body },
      )
    },

    updateLicense(userSlug, licenseSlug, body, xOrgContext) {
      return client.request<StaffLicenseResponse>(
        'PATCH',
        `/api/staff/${encodeURIComponent(userSlug)}/licenses/${encodeURIComponent(licenseSlug)}`,
        { ...ctx(xOrgContext), body },
      )
    },

    deactivateLicense(userSlug, licenseSlug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/staff/${encodeURIComponent(userSlug)}/licenses/${encodeURIComponent(licenseSlug)}`,
        ctx(xOrgContext),
      )
    },
  }
}
