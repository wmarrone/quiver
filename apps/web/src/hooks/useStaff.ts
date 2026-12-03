import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type {
  CreateStaffLicenseRequest,
  PatchStaffLicenseRequest,
  PatchStaffProfileRequest,
  StaffLicenseRenewalsQuery,
  StaffListQuery,
} from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useStaffList(query: StaffListQuery = {}) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['staff', 'list', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.staff.list(query, xOrgContext),
  })
}

export function useStaffRenewals(query: StaffLicenseRenewalsQuery = {}) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['staff', 'renewals', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.staff.listRenewals(query, xOrgContext),
  })
}

export function useStaffProviderDetail(
  userSlug: string | undefined,
  opts?: { includeDeactivated?: boolean },
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const includeDeactivated = opts?.includeDeactivated ?? false
  return useQuery({
    queryKey: [
      'staff',
      'detail',
      userSlug ?? null,
      { includeDeactivated, xOrgContext: xOrgContext ?? null },
    ],
    enabled: userSlug != null && userSlug.length > 0,
    queryFn: () => client.staff.getProvider(userSlug!, { includeDeactivated }, xOrgContext),
  })
}

export function useUpdateStaffProfileMutation(userSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: PatchStaffProfileRequest) =>
      client.staff.updateProfile(userSlug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['staff'] })
    },
  })
}

export function useCreateStaffLicenseMutation(userSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: CreateStaffLicenseRequest) =>
      client.staff.createLicense(userSlug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['staff'] })
    },
  })
}

export function useUpdateStaffLicenseMutation(userSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({ licenseSlug, body }: { licenseSlug: string; body: PatchStaffLicenseRequest }) =>
      client.staff.updateLicense(userSlug, licenseSlug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['staff'] })
    },
  })
}

export function useDeactivateStaffLicenseMutation(userSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (licenseSlug: string) =>
      client.staff.deactivateLicense(userSlug, licenseSlug, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['staff'] })
    },
  })
}
