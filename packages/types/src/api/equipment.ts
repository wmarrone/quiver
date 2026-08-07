import type { AudiologyEquipmentTypeKey } from '../audiologyEquipmentTypes.js'
import type { BusinessEquipmentTypeKey } from '../businessEquipmentTypes.js'
import type { EquipmentCategoryKey } from '../equipmentCategories.js'
import type { EquipmentConditionKey } from '../equipmentConditions.js'

/** HTTP API DTOs for `/api/equipment`. */
export type EquipmentResponse = {
  id: number
  slug: string
  orgId: number
  /** Owning org slug (practice or network). */
  ownerOrgSlug: string
  /** Owning org display name. */
  ownerName: string
  category: EquipmentCategoryKey
  equipmentType: AudiologyEquipmentTypeKey | BusinessEquipmentTypeKey
  make: string | null
  model: string | null
  serialNumber: string | null
  /** Signed integer USD cents (TypeORM bigint string; matches CDR). */
  purchaseCostCents: string | null
  /** Signed integer USD cents (TypeORM bigint string; matches CDR). */
  currentValueCents: string | null
  purchaseDate: string | null
  warrantyExpiration: string | null
  condition: EquipmentConditionKey | null
  isSpare: boolean
  notes: string | null
  calibrationDate: string | null
  calibrationDueDate: string | null
  assignedToUserSlug: string | null
  locationSlugs: string[]
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateEquipmentRequest = {
  category: EquipmentCategoryKey
  equipmentType: AudiologyEquipmentTypeKey | BusinessEquipmentTypeKey
  /**
   * Target practice (or omit for network-owned equipment) when creating from a network context.
   */
  ownerPracticeSlug?: string | null
  make?: string | null
  model?: string | null
  serialNumber?: string | null
  purchaseCostCents?: string | null
  currentValueCents?: string | null
  purchaseDate?: string | null
  warrantyExpiration?: string | null
  condition?: EquipmentConditionKey | null
  isSpare?: boolean
  notes?: string | null
  calibrationDate?: string | null
  calibrationDueDate?: string | null
  assignedToUserSlug?: string | null
  locationSlugs?: string[]
  orgId?: never
}

export type PatchEquipmentRequest = {
  category?: EquipmentCategoryKey
  equipmentType?: AudiologyEquipmentTypeKey | BusinessEquipmentTypeKey
  ownerPracticeSlug?: string | null
  make?: string | null
  model?: string | null
  serialNumber?: string | null
  purchaseCostCents?: string | null
  currentValueCents?: string | null
  purchaseDate?: string | null
  warrantyExpiration?: string | null
  condition?: EquipmentConditionKey | null
  isSpare?: boolean
  notes?: string | null
  calibrationDate?: string | null
  calibrationDueDate?: string | null
  assignedToUserSlug?: string | null
  locationSlugs?: string[]
  orgId?: never
}
