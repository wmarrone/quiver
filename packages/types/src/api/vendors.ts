/** HTTP API DTOs for `/api/vendors`. */
export type VendorResponse = {
  id: number
  slug: string
  orgId: number
  name: string
  website: string | null
  phone: string | null
  phoneExt: string | null
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  state: string | null
  postalCode: string | null
  country: string
  notes: string | null
  defaultContactSlug: string | null
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateVendorRequest = {
  name: string
  website?: string | null
  phone?: string | null
  phoneExt?: string | null
  addressLine1?: string | null
  addressLine2?: string | null
  city?: string | null
  state?: string | null
  postalCode?: string | null
  country?: string
  notes?: string | null
  defaultContactSlug?: string | null
  orgId?: never
}

export type PatchVendorRequest = {
  name?: string
  website?: string | null
  phone?: string | null
  phoneExt?: string | null
  addressLine1?: string | null
  addressLine2?: string | null
  city?: string | null
  state?: string | null
  postalCode?: string | null
  country?: string
  notes?: string | null
  defaultContactSlug?: string | null
  orgId?: never
}
