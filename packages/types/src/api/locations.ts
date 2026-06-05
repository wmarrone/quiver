import type { LocationType } from '../locationType.js'

/** HTTP API DTOs for `/api/locations`. */
export type LocationResponse = {
  id: number
  slug: string
  orgId: number
  name: string
  type: LocationType
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  state: string | null
  postalCode: string | null
  country: string
  phone: string | null
  openedOn: string | null
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateLocationRequest = {
  name: string
  type: LocationType
  addressLine1?: string | null
  addressLine2?: string | null
  city?: string | null
  state?: string | null
  postalCode?: string | null
  country?: string
  phone?: string | null
  openedOn?: string | null
  orgId?: number
}

export type PatchLocationRequest = {
  name?: string
  type?: LocationType
  addressLine1?: string | null
  addressLine2?: string | null
  city?: string | null
  state?: string | null
  postalCode?: string | null
  country?: string
  phone?: string | null
  openedOn?: string | null
  orgId?: never
}
