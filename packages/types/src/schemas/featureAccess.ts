import { z } from 'zod'
import { FEATURE_KEYS } from '../featureCatalog.js'
import { ROLE_KEYS, type RoleKey } from '../userRoles.js'

const featureKeySchema = z.enum(FEATURE_KEYS as unknown as [string, ...string[]])

/** Canonical role keys for `feature_default` rows. */
export const roleKeySchema = z.enum(ROLE_KEYS as unknown as [RoleKey, ...RoleKey[]])

/** @deprecated Wildcard role is retired; grants are per-role only. Kept for parse compatibility. */
export const roleKeyOrWildcardSchema = z.union([roleKeySchema, z.literal('*')])

const featureDefaultRowSchema = z
  .object({
    orgType: z.number().int().min(0).max(255),
    roleKey: roleKeySchema,
    featureKey: featureKeySchema,
    enabled: z.boolean(),
  })
  .strict()

/** Platform admin: replace all `feature_default` rows. */
export const putFeatureAccessDefaultsRequestSchema = z
  .object({
    featureDefaults: z.array(featureDefaultRowSchema),
  })
  .strict()

const orgOverrideRowSchema = z
  .object({
    roleKey: roleKeySchema,
    enabled: z.boolean(),
  })
  .strict()

const orgFeatureOverrideRowSchema = orgOverrideRowSchema
  .extend({ featureKey: featureKeySchema })
  .strict()

/** Platform admin: replace all overrides for one organization. */
export const putOrgFeatureAccessOverridesRequestSchema = z
  .object({
    featureOverrides: z.array(orgFeatureOverrideRowSchema),
  })
  .strict()

export const applyFeatureTemplateRequestSchema = z
  .object({
    orgSlugs: z.array(z.string().min(1)).min(1),
  })
  .strict()
