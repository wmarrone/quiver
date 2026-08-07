import { z } from 'zod'
import { isAudiologyEquipmentTypeKey } from '../audiologyEquipmentTypes.js'
import { isBusinessEquipmentTypeKey } from '../businessEquipmentTypes.js'
import { isEquipmentCategoryKey } from '../equipmentCategories.js'
import { isEquipmentConditionKey } from '../equipmentConditions.js'
import {
  isoDateField,
  optionalDollarFormField,
  optionalNullableMoneyCents,
  slugField,
  trimmedIdentifierFieldNullable,
  trimmedTextFieldNullable,
} from './_fields.js'

const categoryField = z.string().refine((v) => isEquipmentCategoryKey(v), {
  message: 'category is not a valid equipment category',
})

const equipmentTypeField = z
  .string()
  .refine((v) => isAudiologyEquipmentTypeKey(v) || isBusinessEquipmentTypeKey(v), {
    message: 'equipmentType is not a valid equipment type',
  })

const conditionField = z.string().refine((v) => isEquipmentConditionKey(v), {
  message: 'condition is not a valid equipment condition',
})

const optionalNullableMakeModel = trimmedTextFieldNullable(255)
const optionalNullableSerial = trimmedIdentifierFieldNullable(255)
const optionalNullableNotes = z.union([z.string().max(10000), z.null()]).optional()
const optionalNullableDate = z.union([isoDateField, z.null()]).optional()
const optionalNullableCondition = z.union([conditionField, z.null()]).optional()
const optionalNullableUserSlug = z.union([slugField, z.null()]).optional()
const locationSlugsField = z.array(slugField).max(100)

function equipmentTypeMatchesCategory(category: string, equipmentType: string): boolean {
  if (category === 'audiology') {
    return isAudiologyEquipmentTypeKey(equipmentType)
  }
  if (category === 'business') {
    return isBusinessEquipmentTypeKey(equipmentType)
  }
  return false
}

/** Shared create/import refinement for category↔type pairing and audiology-only calibration. */
export function refineCategoryTypeAndCalibration<
  T extends {
    category?: string
    equipmentType?: string
    calibrationDate?: string | null
    calibrationDueDate?: string | null
  },
>(
  v: T,
  ctx: z.RefinementCtx,
  /** When set, used as the effective category for type/calibration checks (create always has category). */
  effectiveCategory: string | undefined,
): void {
  const category = effectiveCategory
  const type = v.equipmentType
  if (category != null && type != null && !equipmentTypeMatchesCategory(category, type)) {
    ctx.addIssue({
      code: 'custom',
      message: `equipmentType is not valid for category ${category}`,
      path: ['equipmentType'],
    })
  }
  if (category === 'business') {
    if (v.calibrationDate != null) {
      ctx.addIssue({
        code: 'custom',
        message: 'calibrationDate is only allowed for audiology equipment',
        path: ['calibrationDate'],
      })
    }
    if (v.calibrationDueDate != null) {
      ctx.addIssue({
        code: 'custom',
        message: 'calibrationDueDate is only allowed for audiology equipment',
        path: ['calibrationDueDate'],
      })
    }
  }
}

const createEquipmentShape = {
  category: categoryField,
  equipmentType: equipmentTypeField,
  ownerPracticeSlug: optionalNullableUserSlug.default(null),
  make: optionalNullableMakeModel.default(null),
  model: optionalNullableMakeModel.default(null),
  serialNumber: optionalNullableSerial.default(null),
  purchaseCostCents: optionalNullableMoneyCents.default(null),
  currentValueCents: optionalNullableMoneyCents.default(null),
  purchaseDate: optionalNullableDate.default(null),
  warrantyExpiration: optionalNullableDate.default(null),
  condition: optionalNullableCondition.default(null),
  isSpare: z.boolean().default(false),
  notes: optionalNullableNotes.default(null),
  calibrationDate: optionalNullableDate.default(null),
  calibrationDueDate: optionalNullableDate.default(null),
  assignedToUserSlug: optionalNullableUserSlug.default(null),
  locationSlugs: locationSlugsField.default([]),
}

/**
 * POST /api/equipment — strict; orgId is set from organization context.
 */
export const createEquipmentRequestSchema = z
  .object(createEquipmentShape)
  .strict()
  .superRefine((v, ctx) => {
    refineCategoryTypeAndCalibration(v, ctx, v.category)
  })

const patchEquipmentShape = {
  category: categoryField.optional(),
  equipmentType: equipmentTypeField.optional(),
  ownerPracticeSlug: optionalNullableUserSlug,
  make: optionalNullableMakeModel,
  model: optionalNullableMakeModel,
  serialNumber: optionalNullableSerial,
  purchaseCostCents: optionalNullableMoneyCents,
  currentValueCents: optionalNullableMoneyCents,
  purchaseDate: optionalNullableDate,
  warrantyExpiration: optionalNullableDate,
  condition: optionalNullableCondition,
  isSpare: z.boolean().optional(),
  notes: optionalNullableNotes,
  calibrationDate: optionalNullableDate,
  calibrationDueDate: optionalNullableDate,
  assignedToUserSlug: optionalNullableUserSlug,
  locationSlugs: locationSlugsField.optional(),
}

/**
 * PATCH /api/equipment/:slug — at least one field; strict.
 * Cross-field category/type/calibration checks that need the existing row are
 * enforced in the controller when only one side of the pair is patched.
 */
export const patchEquipmentRequestSchema = z
  .object(patchEquipmentShape)
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })
  .superRefine((v, ctx) => {
    // Only fully check when category is present in the patch; otherwise controller merges.
    if (v.category != null) {
      refineCategoryTypeAndCalibration(v, ctx, v.category)
    } else if (v.equipmentType != null) {
      // Type alone: must be valid for at least one category (already enforced by equipmentTypeField).
      // Controller verifies against the row's category.
    }
  })

export const equipmentFormSchema = z.object({
  category: z.string().min(1, 'Category is required'),
  equipmentType: z.string().min(1, 'Type is required'),
  ownerPracticeSlug: z.string().optional(),
  make: z.string().optional(),
  model: z.string().optional(),
  serialNumber: z.string().optional(),
  purchaseCost: optionalDollarFormField,
  currentValue: optionalDollarFormField,
  purchaseDate: z.string().optional(),
  warrantyExpiration: z.string().optional(),
  condition: z.string().optional(),
  isSpare: z.boolean(),
  notes: z.string().optional(),
  calibrationDate: z.string().optional(),
  calibrationDueDate: z.string().optional(),
  assignedToUserSlug: z.string().optional(),
  locationSlugs: z.array(z.string()),
})
