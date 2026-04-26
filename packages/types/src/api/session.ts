/** Logged-in user from `GET /auth/session` (`principal` object). */
export type SessionPrincipal = {
  id: number
  slug: string
  email: string
  firstName: string
  lastName: string
  orgId: number
  isAdmin: boolean
  cognitoSub: string | null
}
