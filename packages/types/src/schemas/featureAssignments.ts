import { z } from 'zod'
import {
  ACCESS_VISIBILITY_PLAIN_REASONS,
  FEATURE_ASSIGNMENT_CHANNELS,
  FEATURE_ASSIGNMENT_REASON_CODES,
  FEATURE_ASSIGNMENT_REVOKE_CHANNELS,
} from '../api/featureAssignments.js'
import { FEATURE_KEYS, type FeatureKey } from '../featureCatalog.js'
import { ROLE_KEYS, type RoleKey } from '../userRoles.js'

const featureKeySchema = z.enum(FEATURE_KEYS as unknown as [FeatureKey, ...FeatureKey[]])
const roleKeySchema = z.enum(ROLE_KEYS as unknown as [RoleKey, ...RoleKey[]])

const SLUG_RE = /^[A-Za-z0-9]{1,24}$/
const slugStringSchema = z.string().trim().regex(SLUG_RE, 'Invalid slug')

export const featureAssignmentReasonCodeSchema = z.enum(FEATURE_ASSIGNMENT_REASON_CODES)
export const featureAssignmentChannelSchema = z.enum(FEATURE_ASSIGNMENT_CHANNELS)
export const featureAssignmentRevokeChannelSchema = z.enum(FEATURE_ASSIGNMENT_REVOKE_CHANNELS)

export const assignmentPracticesInputSchema = z.union([
  z.literal('all'),
  z
    .array(slugStringSchema)
    .min(1, 'Select at least one practice or choose "all"')
    .max(500)
    .refine((arr) => new Set(arr).size === arr.length, 'Duplicate practice slugs are not allowed'),
])

const optionalNoteSchema = z
  .union([
    z
      .string()
      .trim()
      .max(500, 'Note must be 500 characters or fewer')
      .transform((s) => (s.length === 0 ? null : s)),
    z.null(),
  ])
  .optional()

export const createFeatureAssignmentRequestSchema = z
  .object({
    featureKey: featureKeySchema,
    practices: assignmentPracticesInputSchema,
    reasonCode: featureAssignmentReasonCodeSchema,
    note: optionalNoteSchema,
  })
  .strict()

export const patchFeatureAssignmentRequestSchema = z
  .object({
    practices: assignmentPracticesInputSchema,
  })
  .strict()

const namedSlugRefSchema = z.object({
  slug: z.string(),
  name: z.string(),
})

const actorRefSchema = z.object({
  slug: z.string(),
  name: z.string(),
})

export const featureAssignmentResponseSchema = z.object({
  slug: z.string(),
  userSlug: z.string(),
  orgSlug: z.string(),
  featureKey: featureKeySchema,
  allPractices: z.boolean(),
  practices: z.array(namedSlugRefSchema),
  reasonCode: featureAssignmentReasonCodeSchema,
  note: z.string().nullable(),
  grantedBy: actorRefSchema.nullable(),
  grantedAt: z.string(),
  grantedVia: featureAssignmentChannelSchema,
  revokedAt: z.string().nullable(),
  revokedBy: actorRefSchema.nullable(),
  revokedVia: featureAssignmentRevokeChannelSchema.nullable(),
})

export const membershipFeatureAssignmentsResponseSchema = z.object({
  userSlug: z.string(),
  orgSlug: z.string(),
  orgName: z.string(),
  assignments: z.array(featureAssignmentResponseSchema),
  networkPractices: z.array(namedSlugRefSchema),
  eligibleFeatureKeys: z.array(featureKeySchema),
  assignmentScope: z.enum(['practice-list', 'whole-organization']),
})

const featureDenyReasonSchema = z.enum([
  'not-granted',
  'not-assigned',
  'practice-not-assigned',
  'phi-restricted',
  'org-type-not-applicable',
  'scope-none',
  'no-operational-scope',
])

const accessVisibilityPlainReasonSchema = z.enum(ACCESS_VISIBILITY_PLAIN_REASONS)

const userAccessAssignmentDetailSchema = z.object({
  slug: z.string(),
  allPractices: z.boolean(),
  practices: z.array(namedSlugRefSchema),
  scopeLabel: z.string(),
  reasonCode: featureAssignmentReasonCodeSchema,
  grantedBy: actorRefSchema.nullable(),
  grantedAt: z.string(),
  grantedVia: featureAssignmentChannelSchema,
})

const userAccessFeatureEntrySchema = z.object({
  featureKey: featureKeySchema,
  label: z.string(),
  granted: z.boolean(),
  reason: featureDenyReasonSchema.optional(),
  plainReason: accessVisibilityPlainReasonSchema,
  assignment: userAccessAssignmentDetailSchema.optional(),
})

const userAccessHatEntrySchema = z.object({
  org: z.object({
    slug: z.string(),
    name: z.string(),
    type: z.number().int(),
    isPracticeGroup: z.boolean(),
  }),
  isHomeOrg: z.boolean(),
  isAdmin: z.boolean(),
  isProvider: z.boolean(),
  roleKeys: z.array(roleKeySchema),
  roleLabel: z.string(),
  nonclinicalScope: z.object({
    scope: z.enum(['none', 'practice', 'units', 'unrestricted']),
    operatingUnits: z.array(namedSlugRefSchema),
  }),
  features: z.array(userAccessFeatureEntrySchema),
})

export const userAccessResponseSchema = z.object({
  userSlug: z.string(),
  displayName: z.string(),
  email: z.string(),
  hats: z.array(userAccessHatEntrySchema),
})

const orgFeatureHolderItemSchema = z.object({
  userSlug: z.string(),
  displayName: z.string(),
  email: z.string(),
  roleKeys: z.array(roleKeySchema),
  roleLabel: z.string(),
  source: z.enum(['role', 'assignment']),
  allPractices: z.boolean(),
  practices: z.array(namedSlugRefSchema),
  assignmentSlug: z.string().nullable(),
})

const orgMemberFeatureSummaryItemSchema = z.object({
  userSlug: z.string(),
  displayName: z.string(),
  email: z.string(),
  roleKeys: z.array(roleKeySchema),
  roleLabel: z.string(),
  grantedFeatures: z.array(
    z.object({
      featureKey: featureKeySchema,
      source: z.enum(['role', 'assignment']),
      allPractices: z.boolean(),
      practices: z.array(namedSlugRefSchema),
    }),
  ),
})

export const orgFeatureHoldersResponseSchema = z.object({
  orgSlug: z.string(),
  orgName: z.string(),
  orgType: z.number().int(),
  isPracticeGroup: z.boolean(),
  featureKey: featureKeySchema.nullable(),
  practiceSlug: z.string().nullable(),
  holders: z.array(orgFeatureHolderItemSchema),
  members: z.array(orgMemberFeatureSummaryItemSchema).optional(),
  countsByFeature: z.record(z.string(), z.number().int().nonnegative()),
  networkPractices: z.array(namedSlugRefSchema).optional(),
})

export const userAccessHistoryItemSchema = z.object({
  id: z.string(),
  action: z.string(),
  createdAt: z.string(),
  orgSlug: z.string().nullable(),
  orgName: z.string().nullable(),
  actorUserSlug: z.string().nullable(),
  actorName: z.string().nullable(),
  channel: z.enum(['web', 'assistant', 'system']),
  details: z.record(z.string(), z.unknown()),
})

export const userAccessHistoryResponseSchema = z.object({
  userSlug: z.string(),
  items: z.array(userAccessHistoryItemSchema),
  nextCursor: z.string().nullable(),
})

export const vcpBindTargetsResponseSchema = z.object({
  locations: z.array(
    z.object({
      id: z.number().int(),
      slug: z.string(),
      orgId: z.number().int(),
      ownerOrgSlug: z.string(),
      ownerName: z.string(),
      name: z.string(),
    }),
  ),
  operatingUnits: z.array(
    z.object({
      id: z.number().int(),
      slug: z.string(),
      orgId: z.number().int(),
      ownerOrgSlug: z.string(),
      ownerName: z.string(),
      name: z.string(),
    }),
  ),
})

export const userWorkLocationOptionSchema = z.object({
  id: z.number().int(),
  slug: z.string(),
  name: z.string(),
  deactivatedAt: z.string().nullable(),
})

export const userWorkLocationOptionsResponseSchema = z.array(userWorkLocationOptionSchema)
