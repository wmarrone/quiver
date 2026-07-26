import { z } from 'zod'
import { isBillingFrequencyKey } from '../billingFrequencies.js'
import { isContractStatusKey } from '../contractStatuses.js'
import { isContractTypeKey } from '../contractTypes.js'
import { isInsuranceTypeKey } from '../insuranceTypes.js'
import { isOpsScopeKey } from '../opsScopes.js'
import { slugField } from './_fields.js'

const isoDateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD')

const scopeField = z.string().refine((v) => isOpsScopeKey(v), {
  message: 'scope is not a valid ops scope',
})

const contractTypeField = z.string().refine((v) => isContractTypeKey(v), {
  message: 'contractType is not a valid contract type',
})

const insuranceTypeField = z.string().refine((v) => isInsuranceTypeKey(v), {
  message: 'insuranceType is not a valid insurance type',
})

const billingFrequencyField = z.string().refine((v) => isBillingFrequencyKey(v), {
  message: 'billingFrequency is not a valid billing frequency',
})

const contractStatusField = z.string().refine((v) => isContractStatusKey(v), {
  message: 'status is not a valid contract status',
})

const moneyField = z
  .number()
  .finite('must be a finite number')
  .min(0, 'must be >= 0')
  .max(999_999_999.99, 'must be <= 999999999.99')

const optionalNullableString = z.union([z.string().max(255), z.null()]).optional()
const optionalNullableNotes = z.union([z.string().max(10000), z.null()]).optional()
const optionalNullableDate = z.union([isoDateField, z.null()]).optional()
const optionalNullableMoney = z.union([moneyField, z.null()]).optional()
const optionalNullablePortalUrl = z.union([z.string().max(2048), z.null()]).optional()
const optionalNullableSlug = z.union([slugField, z.null()]).optional()
const optionalNullableInsurance = z.union([insuranceTypeField, z.null()]).optional()
const optionalNullableBilling = z.union([billingFrequencyField, z.null()]).optional()
const optionalNullableStatus = z.union([contractStatusField, z.null()]).optional()
const optionalNullableNoticeDays = z.union([z.number().int().min(0).max(3650), z.null()]).optional()
const appliesToLocationSlugsField = z.array(slugField).max(100)
const appliesToPracticeSlugsField = z.array(slugField).max(100)

function refineScopeAndInsurance<
  T extends {
    scope?: string
    locationSlug?: string | null
    appliesToLocationSlugs?: string[]
    appliesToPracticeSlugs?: string[]
    contractType?: string
    insuranceType?: string | null
  },
>(
  v: T,
  ctx: z.RefinementCtx,
  /** When set, used as the effective scope (create always has scope). */
  effectiveScope: string | undefined,
  /** When set, used as the effective contract type for insurance checks. */
  effectiveContractType: string | undefined,
  /**
   * Require `locationSlug` for scope=location. True for create; false for patch,
   * where the controller resolves the location against the existing row when the
   * field is omitted.
   */
  requireLocation: boolean,
): void {
  const scope = effectiveScope
  if (scope === 'location') {
    if (requireLocation && (v.locationSlug == null || v.locationSlug === '')) {
      ctx.addIssue({
        code: 'custom',
        message: 'locationSlug is required when scope is location',
        path: ['locationSlug'],
      })
    }
    if (v.appliesToLocationSlugs != null && v.appliesToLocationSlugs.length > 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'appliesToLocationSlugs is only allowed when scope is practice',
        path: ['appliesToLocationSlugs'],
      })
    }
    if (v.appliesToPracticeSlugs != null && v.appliesToPracticeSlugs.length > 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'appliesToPracticeSlugs is only allowed when scope is network',
        path: ['appliesToPracticeSlugs'],
      })
    }
  }
  if (scope === 'practice') {
    if (v.locationSlug != null) {
      ctx.addIssue({
        code: 'custom',
        message: 'locationSlug is only allowed when scope is location',
        path: ['locationSlug'],
      })
    }
    if (v.appliesToPracticeSlugs != null && v.appliesToPracticeSlugs.length > 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'appliesToPracticeSlugs is only allowed when scope is network',
        path: ['appliesToPracticeSlugs'],
      })
    }
  }
  if (scope === 'network') {
    if (v.locationSlug != null) {
      ctx.addIssue({
        code: 'custom',
        message: 'locationSlug is only allowed when scope is location',
        path: ['locationSlug'],
      })
    }
    if (v.appliesToLocationSlugs != null && v.appliesToLocationSlugs.length > 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'appliesToLocationSlugs is only allowed when scope is practice',
        path: ['appliesToLocationSlugs'],
      })
    }
  }

  const contractType = effectiveContractType
  if (contractType != null && contractType !== 'insurance' && v.insuranceType != null) {
    ctx.addIssue({
      code: 'custom',
      message: 'insuranceType is only allowed when contractType is insurance',
      path: ['insuranceType'],
    })
  }
  if (contractType === 'insurance' && (v.insuranceType == null || v.insuranceType === '')) {
    ctx.addIssue({
      code: 'custom',
      message: 'insuranceType is required when contractType is insurance',
      path: ['insuranceType'],
    })
  }
}

const createVendorContractShape = {
  scope: scopeField,
  ownerPracticeSlug: optionalNullableSlug.default(null),
  locationSlug: optionalNullableSlug.default(null),
  vendorSlug: slugField,
  contractType: contractTypeField,
  insuranceType: optionalNullableInsurance.default(null),
  description: optionalNullableNotes.default(null),
  amount: optionalNullableMoney.default(null),
  billingFrequency: optionalNullableBilling.default(null),
  startDate: optionalNullableDate.default(null),
  endDate: optionalNullableDate.default(null),
  renewalDate: optionalNullableDate.default(null),
  autoRenew: z.boolean().default(false),
  cancellationNoticeDays: optionalNullableNoticeDays.default(null),
  accountNumber: optionalNullableString.default(null),
  contactSlug: optionalNullableSlug.default(null),
  portalUrl: optionalNullablePortalUrl.default(null),
  status: optionalNullableStatus.default(null),
  notes: optionalNullableNotes.default(null),
  appliesToLocationSlugs: appliesToLocationSlugsField.default([]),
  appliesToPracticeSlugs: appliesToPracticeSlugsField.default([]),
}

/**
 * POST /api/vendor-contracts — strict; orgId is set from organization context / ownerPracticeSlug.
 */
export const createVendorContractRequestSchema = z
  .object(createVendorContractShape)
  .strict()
  .superRefine((v, ctx) => {
    refineScopeAndInsurance(v, ctx, v.scope, v.contractType, true)
  })

const patchVendorContractShape = {
  scope: scopeField.optional(),
  ownerPracticeSlug: optionalNullableSlug,
  locationSlug: optionalNullableSlug,
  vendorSlug: slugField.optional(),
  contractType: contractTypeField.optional(),
  insuranceType: optionalNullableInsurance,
  description: optionalNullableNotes,
  amount: optionalNullableMoney,
  billingFrequency: optionalNullableBilling,
  startDate: optionalNullableDate,
  endDate: optionalNullableDate,
  renewalDate: optionalNullableDate,
  autoRenew: z.boolean().optional(),
  cancellationNoticeDays: optionalNullableNoticeDays,
  accountNumber: optionalNullableString,
  contactSlug: optionalNullableSlug,
  portalUrl: optionalNullablePortalUrl,
  status: optionalNullableStatus,
  notes: optionalNullableNotes,
  appliesToLocationSlugs: appliesToLocationSlugsField.optional(),
  appliesToPracticeSlugs: appliesToPracticeSlugsField.optional(),
}

/**
 * PATCH /api/vendor-contracts/:slug — at least one field; strict.
 * Cross-field scope/insurance checks that need the existing row are enforced
 * in the controller when only one side of the pair is patched.
 */
export const patchVendorContractRequestSchema = z
  .object(patchVendorContractShape)
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })
  .superRefine((v, ctx) => {
    if (v.scope != null || v.contractType != null) {
      refineScopeAndInsurance(v, ctx, v.scope, v.contractType, false)
    }
  })

export const vendorContractFormSchema = z
  .object({
    scope: z.string().min(1, 'Scope is required'),
    ownerPracticeSlug: z.string().optional(),
    locationSlug: z.string().optional(),
    vendorSlug: z.string().min(1, 'Vendor is required'),
    contractType: z.string().min(1, 'Contract type is required'),
    insuranceType: z.string().optional(),
    description: z.string().optional(),
    amount: z.string().optional(),
    billingFrequency: z.string().optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    renewalDate: z.string().optional(),
    autoRenew: z.boolean(),
    cancellationNoticeDays: z.string().optional(),
    accountNumber: z.string().optional(),
    contactSlug: z.string().optional(),
    portalUrl: z.string().optional(),
    status: z.string().optional(),
    notes: z.string().optional(),
    appliesToLocationSlugs: z.array(z.string()),
    appliesToPracticeSlugs: z.array(z.string()),
  })
  .superRefine((v, ctx) => {
    if (v.scope === 'location' && (v.locationSlug == null || v.locationSlug.trim() === '')) {
      ctx.addIssue({
        code: 'custom',
        message: 'Location is required when scope is a single location',
        path: ['locationSlug'],
      })
    }
    if (
      v.contractType === 'insurance' &&
      (v.insuranceType == null || v.insuranceType.trim() === '')
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Insurance type is required when contract type is insurance',
        path: ['insuranceType'],
      })
    }
  })
