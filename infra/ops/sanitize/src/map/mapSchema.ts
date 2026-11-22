import { z } from 'zod'

export const actions = [
  'keep',
  'scrub_fake',
  'structural_remap',
  'secrets_null',
  'non_phi',
  'delete_rows',
] as const

export const semanticRoles = [
  'direct_identifier',
  'quasi_identifier',
  'external_person_key',
  'external_catalog_key',
  'quiver_surrogate',
  'clinical_measurement',
  'clinical_chronology',
  'free_text',
  'secret',
  'session_or_token',
  'env_bound_config',
  'already_non_phi',
  'operational_metadata',
  'audit_metadata',
] as const

export const identifiesValues = [
  'patient',
  'staff_user',
  'contact_or_physician',
  'organization',
  'location',
  'patient_device',
  'inventory_device',
  'environment',
  'none',
] as const

export const generalizeValues = ['dob_month_cap90', 'zip3_min_pop'] as const

export const guardValues = [
  'min_count_5_or_fake',
  'redact_error_line_200',
  'plain_path_segments',
  'errors_summary_counts',
  'open_map_scalars_or_short_codes',
  'vcp_monthly_override_map',
  'option_weights_number_map',
  'subscales_number_map',
] as const

export const rewriteValues = ['auth_domain_impersonation'] as const

/** A flat object whose children are finite numbers or arrays of finite numbers. */
export const shapeValues = ['numeric_object'] as const

export const classValues = ['safe', 'phi', 'delete_rows'] as const

/** Unknown JSON keys on a phi column. Omit means fail. */
export const unmappedValues = ['drop', 'fail'] as const

/** `ignore`: the walk does not read this column and it is copied as stored. */
export const jsonWalkValues = ['ignore'] as const

export const fakeFormats = [
  'guid',
  'email',
  'email_org_domain',
  'phone',
  'phone_ext',
  'name_part',
  'short_label',
  'name_full',
  'address',
  'city',
  'free_text',
  'ip',
  'opaque',
  'serial',
  'tax_id',
  'url',
] as const

export type FakeFormat = (typeof fakeFormats)[number]

export const remapFormats = [
  'surrogate_int',
  'sentinel_location',
  'slug',
  'scope_key',
  'trigger_key',
  'idempotency_key',
  'run_id',
  'host_id',
  'resource_id',
] as const

export const compositeRemapFormats = new Set<string>([
  'scope_key',
  'trigger_key',
  'idempotency_key',
  'run_id',
])

const EntryObject = z
  .object({
    table: z.string().min(1),
    column: z.string().min(1).optional(),
    path: z.string().min(1).optional(),
    action: z.enum(actions),
    semantic_role: z.enum(semanticRoles),
    identifies: z.enum(identifiesValues),
    notes: z.string().min(1),
    generalize: z.enum(generalizeValues).optional(),
    guard: z.enum(guardValues).optional(),
    rewrite: z.enum(rewriteValues).optional(),
    fake_format: z.enum(fakeFormats).optional(),
    remap_format: z.enum(remapFormats).optional(),
    remap_domain: z.string().min(1).optional(),
    shape: z.enum(shapeValues).optional(),
    class: z.enum(classValues).optional(),
    unmapped: z.enum(unmappedValues).optional(),
    /** Copy the whole JSON column as stored. Allowed only on a column the allowlist names. */
    json_walk: z.enum(jsonWalkValues).optional(),
    orphan_policy: z.enum(['fail', 'clear', 'delete_row']).optional(),
    orphan_limit: z.number().int().positive().optional(),
    reason: z.string().min(1).optional(),
    sources: z
      .array(z.enum(['prod-clone', 'local']))
      .min(1)
      .optional(),
  })
  .strict()
  .superRefine((entry, ctx) => {
    if (entry.orphan_limit !== undefined && entry.reason === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'orphan_limit needs a reason',
      })
    }
  })

export type MapEntry = z.infer<typeof EntryObject>

const ScrubRef = z
  .object({
    table: z.string().min(1),
    column: z.string().min(1),
    fake_format: z.enum(fakeFormats),
  })
  .strict()

const SecretRef = z
  .object({
    table: z.string().min(1),
    column: z.string().min(1),
  })
  .strict()

const KeyRemapRef = z
  .object({
    table: z.string().min(1),
    column: z.string().min(1),
    remap_format: z.enum(remapFormats),
    remap_domain: z.string().min(1).optional(),
    semantic_role: z.enum(semanticRoles),
    identifies: z.enum(identifiesValues),
    notes: z.string().min(1),
  })
  .strict()

const WaiverRef = z
  .object({
    table: z.string().min(1),
    column: z.string().min(1),
    reason: z.string().min(1),
  })
  .strict()

const KeyPathRef = z
  .object({
    table: z.string().min(1),
    path: z.string().min(1),
    action: z.enum(['structural_remap', 'keep']),
    remap_format: z.enum(remapFormats).optional(),
    remap_domain: z.string().min(1).optional(),
    shape: z.enum(shapeValues).optional(),
    semantic_role: z.enum(semanticRoles),
    identifies: z.enum(identifiesValues),
    notes: z.string().min(1),
  })
  .strict()
  .superRefine((row, ctx) => {
    if (row.shape !== undefined && row.action !== 'keep') {
      ctx.addIssue({ code: 'custom', message: 'shape is only allowed on a keep path' })
    }
  })

const AuditResourceRule = z
  .object({
    resource_type: z.string().min(1).optional(),
    action: z.enum(['keep', 'lookup']),
    notes: z.string().min(1),
    when_action: z.string().min(1).optional(),
    when_value: z.enum(['zero']).optional(),
    lookup: z.string().min(1).optional(),
    else_lookup: z.string().min(1).optional(),
  })
  .strict()

export type WaiverRef = z.infer<typeof WaiverRef>
export type KeyRemapRef = z.infer<typeof KeyRemapRef>
export type KeyPathRef = z.infer<typeof KeyPathRef>
export type AuditResourceRule = z.infer<typeof AuditResourceRule>

export const MapFile = z
  .object({
    map_version: z.number().int().positive(),
    contact_scrub: z.array(ScrubRef).optional(),
    free_text_scrub: z.array(ScrubRef).optional(),
    safe_secrets_null: z.array(SecretRef).optional(),
    key_remap: z.array(KeyRemapRef).optional(),
    key_path_remap: z.array(KeyPathRef).optional(),
    safe_table_waivers: z.array(WaiverRef).optional(),
    audit_resource_id: z.array(AuditResourceRule).optional(),
    entries: z.array(EntryObject).min(1),
  })
  .strict()

export type MapFile = z.infer<typeof MapFile>

export const Determination = z
  .object({
    map_version: z.number().int().positive(),
    map_sha256: z.string().regex(/^[0-9a-f]{64}$/),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    determiner: z.string().min(1),
    role: z.string().min(1),
    rationale: z.string().min(20),
    /** Set only when the privacy officer pins the bad-value addendum. Absent until then. */
    bad_value_addendum_sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
  })
  .strict()

export const DeterminationFile = z
  .object({
    determinations: z.array(Determination).min(1),
  })
  .strict()

export type DeterminationFile = z.infer<typeof DeterminationFile>
