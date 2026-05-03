import { z } from 'zod'
import { APP_KEYS, FEATURE_KEYS } from '../featureCatalog.js'
import { ROLE_KEYS, type RoleKey } from '../userRoles.js'

const appKeySchema = z.enum(APP_KEYS as unknown as [string, ...string[]])
const featureKeySchema = z.enum(FEATURE_KEYS as unknown as [string, ...string[]])

/** Canonical role keys for `app_default` / `feature_default` rows. */
export const roleKeySchema = z.enum(ROLE_KEYS as unknown as [RoleKey, ...RoleKey[]])

/** Override rows: a role key or org-wide `*`. */
export const roleKeyOrWildcardSchema = z.union([roleKeySchema, z.literal('*')])

const appDefaultRowSchema = z
  .object({
    orgType: z.number().int().min(0).max(255),
    roleKey: roleKeySchema,
    appKey: appKeySchema,
    enabled: z.boolean(),
  })
  .strict()

const featureDefaultRowSchema = z
  .object({
    orgType: z.number().int().min(0).max(255),
    roleKey: roleKeySchema,
    featureKey: featureKeySchema,
    enabled: z.boolean(),
  })
  .strict()

/** Platform admin: replace all `app_default` + `feature_default` rows. */
export const putFeatureAccessDefaultsRequestSchema = z
  .object({
    appDefaults: z.array(appDefaultRowSchema),
    featureDefaults: z.array(featureDefaultRowSchema),
  })
  .strict()

const orgOverrideRowSchema = z
  .object({
    roleKey: roleKeyOrWildcardSchema,
    enabled: z.boolean(),
  })
  .strict()

const orgAppOverrideRowSchema = orgOverrideRowSchema.extend({ appKey: appKeySchema }).strict()
const orgFeatureOverrideRowSchema = orgOverrideRowSchema
  .extend({ featureKey: featureKeySchema })
  .strict()

/** Platform admin: replace all overrides for one organization. */
export const putOrgFeatureAccessOverridesRequestSchema = z
  .object({
    appOverrides: z.array(orgAppOverrideRowSchema),
    featureOverrides: z.array(orgFeatureOverrideRowSchema),
  })
  .strict()
