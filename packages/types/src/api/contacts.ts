/** HTTP API DTOs for `/api/contacts`. */
export type ContactResponse = {
  id: number
  slug: string
  orgId: number
  prefix: string | null
  firstName: string
  lastName: string
  suffix: string | null
  /** Computed from prefix/firstName/lastName/suffix. */
  displayName: string
  email: string | null
  phone: string | null
  phoneExt: string | null
  title: string | null
  notes: string | null
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateContactRequest = {
  prefix?: string | null
  firstName: string
  lastName: string
  suffix?: string | null
  email?: string | null
  phone?: string | null
  phoneExt?: string | null
  title?: string | null
  notes?: string | null
  orgId?: never
}

export type PatchContactRequest = {
  prefix?: string | null
  firstName?: string
  lastName?: string
  suffix?: string | null
  email?: string | null
  phone?: string | null
  phoneExt?: string | null
  title?: string | null
  notes?: string | null
  orgId?: never
}
