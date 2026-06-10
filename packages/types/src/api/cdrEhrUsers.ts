/** HTTP API DTOs for `/api/cdr/ehr-users`. */
export type CdrEhrUserResponse = {
  id: number
  slug: string
  givenName: string | null
  familyName: string | null
  fullName: string | null
  email: string | null
  title: string | null
  roleCode: string | null
  isProvider: boolean
  isProviderOverridden: boolean
  deactivatedAt: string | null
  ehrUpdatedAt: string | null
}

export type PatchCdrEhrUserRequest = {
  isProvider: boolean
}
