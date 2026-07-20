/** HTTP API DTOs for `/api/contacts`. */
export type ContactResponse = {
  id: number
  slug: string
  orgId: number
  name: string
  email: string | null
  phone: string | null
  title: string | null
  notes: string | null
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateContactRequest = {
  name: string
  email?: string | null
  phone?: string | null
  title?: string | null
  notes?: string | null
  orgId?: never
}

export type PatchContactRequest = {
  name?: string
  email?: string | null
  phone?: string | null
  title?: string | null
  notes?: string | null
  orgId?: never
}
