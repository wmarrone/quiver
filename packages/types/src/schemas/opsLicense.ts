import { z } from 'zod'
import { isLicenseStatusKey } from '../licenseStatuses.js'
import { isLicenseTypeKey } from '../licenseTypes.js'
import { isOpsScopeKey } from '../opsScopes.js'
import {
  isoDateField,
  slugField,
  trimmedIdentifierFieldNullable,
  trimmedTextFieldNullable,
  urlFieldNullable,
} from './_fields.js'

const scopeField = z.string().refine((v) => isOpsScopeKey(v), {
  message: 'scope is not a valid ops scope',
})

const licenseTypeField = z.string().refine((v) => isLicenseTypeKey(v), {
  message: 'licenseType is not a valid license type',
})

const licenseStatusField = z.string().refine((v) => isLicenseStatusKey(v), {
  message: 'status is not a valid license status',
})

const optionalNullableIssuingAuthority = trimmedTextFieldNullable(255)
const optionalNullableLicenseNumber = trimmedIdentifierFieldNullable(255)
const optionalNullableNotes = z.union([z.string().max(10000), z.null()]).optional()
const optionalNullableDate = z.union([isoDateField, z.null()]).optional()
const optionalNullablePortalUrl = urlFieldNullable(2048)
const optionalNullableSlug = z.union([slugField, z.null()]).optional()
const optionalNullableStatus = z.union([licenseStatusField, z.null()]).optional()
const appliesToLocationSlugsField = z.array(slugField).max(100)
const appliesToPracticeSlugsField = z.array(slugField).max(100)

function refineScope<
  T extends {
    scope?: string
    locationSlug?: string | null
    appliesToLocationSlugs?: string[]
    appliesToPracticeSlugs?: string[]
  },
>(
  v: T,
  ctx: z.RefinementCtx,
  effectiveScope: string | undefined,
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
}

const createOpsLicenseShape = {
  scope: scopeField,
  ownerPracticeSlug: optionalNullableSlug.default(null),
  locationSlug: optionalNullableSlug.default(null),
  licenseType: licenseTypeField,
  issuingAuthority: optionalNullableIssuingAuthority.default(null),
  licenseNumber: z
    .string()
    .transform((raw, ctx) => {
      const t = raw.trim()
      if (t.length === 0) {
        ctx.addIssue({ code: 'custom', message: 'licenseNumber is required' })
        return z.NEVER
      }
      if (t.length > 255) {
        ctx.addIssue({ code: 'custom', message: 'must be at most 255 characters' })
        return z.NEVER
      }
      return t
    }),
  issuedDate: optionalNullableDate.default(null),
  expirationDate: optionalNullableDate.default(null),
  renewalDate: optionalNullableDate.default(null),
  status: optionalNullableStatus.default(null),
  contactSlug: optionalNullableSlug.default(null),
  portalUrl: optionalNullablePortalUrl.default(null),
  notes: optionalNullableNotes.default(null),
  appliesToLocationSlugs: appliesToLocationSlugsField.default([]),
  appliesToPracticeSlugs: appliesToPracticeSlugsField.default([]),
}

/**
 * POST /api/ops-licenses — strict; orgId is set from organization context / ownerPracticeSlug.
 */
export const createOpsLicenseRequestSchema = z
  .object(createOpsLicenseShape)
  .strict()
  .superRefine((v, ctx) => {
    refineScope(v, ctx, v.scope, true)
  })

const patchOpsLicenseShape = {
  scope: scopeField.optional(),
  ownerPracticeSlug: optionalNullableSlug,
  locationSlug: optionalNullableSlug,
  licenseType: licenseTypeField.optional(),
  issuingAuthority: optionalNullableIssuingAuthority,
  licenseNumber: optionalNullableLicenseNumber,
  issuedDate: optionalNullableDate,
  expirationDate: optionalNullableDate,
  renewalDate: optionalNullableDate,
  status: optionalNullableStatus,
  contactSlug: optionalNullableSlug,
  portalUrl: optionalNullablePortalUrl,
  notes: optionalNullableNotes,
  appliesToLocationSlugs: appliesToLocationSlugsField.optional(),
  appliesToPracticeSlugs: appliesToPracticeSlugsField.optional(),
}

/**
 * PATCH /api/ops-licenses/:slug — at least one field; strict.
 * Cross-field scope checks that need the existing row are enforced in the
 * controller when only one side of the pair is patched.
 */
export const patchOpsLicenseRequestSchema = z
  .object(patchOpsLicenseShape)
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })
  .superRefine((v, ctx) => {
    if (v.scope != null) {
      refineScope(v, ctx, v.scope, false)
    }
  })

export const opsLicenseFormSchema = z
  .object({
    scope: z.string().min(1, 'Scope is required'),
    ownerPracticeSlug: z.string().optional(),
    locationSlug: z.string().optional(),
    licenseType: z.string().min(1, 'License type is required'),
    issuingAuthority: z.string().optional(),
    licenseNumber: z.string().min(1, 'License number is required'),
    issuedDate: z.string().optional(),
    expirationDate: z.string().optional(),
    renewalDate: z.string().optional(),
    status: z.string().optional(),
    contactSlug: z.string().optional(),
    portalUrl: urlFieldNullable(2048),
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
  })
