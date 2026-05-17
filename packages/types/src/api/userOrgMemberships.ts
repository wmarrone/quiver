export type UserOrgMembershipResponse = {
  orgId: number
  orgSlug: string
  orgName: string
  orgType: number
  isAdmin: boolean
  isProvider: boolean
  createdAt: string
  updatedAt: string
  deactivatedAt: string | null
}

export type UserOrgMembershipListResponse = {
  memberships: UserOrgMembershipResponse[]
}

export type MyOrgMembershipResponse = {
  orgId: number
  orgSlug: string
  orgName: string
  orgType: number
  isAdmin: boolean
  isProvider: boolean
}

export type MyOrgsResponse = {
  orgs: MyOrgMembershipResponse[]
}

export type SetActiveOrgRequest = {
  orgSlug: string
}

export type CreateUserOrgMembershipRequest = {
  orgSlug: string
  isAdmin?: boolean
  isProvider?: boolean
}

export type PatchUserOrgMembershipRequest = {
  isAdmin?: boolean
  isProvider?: boolean
}
