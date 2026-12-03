import {
  orgSlugField,
  createContactRequestSchema,
  createEquipmentRequestSchema,
  createLocationRequestSchema,
  createLocationTagRequestSchema,
  createOperatingUnitRequestSchema,
  createOpsLicenseRequestSchema,
  createVendorContractRequestSchema,
  createVendorRequestSchema,
  patchContactRequestSchema,
  patchEquipmentRequestSchema,
  patchLocationRequestSchema,
  patchLocationTagRequestSchema,
  patchOperatingUnitRequestSchema,
  patchOpsLicenseRequestSchema,
  createDocumentRequestSchema,
  patchDocumentRequestSchema,
  patchOrgProfileRequestSchema,
  patchVendorContractRequestSchema,
  patchVendorRequestSchema,
  putOperatingUnitMembersRequestSchema,
  SLUG_MAX,
} from '@quiver/types'
import { z, type ZodError } from 'zod'

/**
 * Create resources, in the order `tools/list` advertises.
 * Update adds `org_profile` and `operating_unit_members` after these.
 */
export const CREATE_IWMS_RESOURCES = [
  'location_tag',
  'location',
  'operating_unit',
  'contact',
  'vendor',
  'equipment',
  'vendor_contract',
  'ops_license',
  'document',
] as const

export const UPDATE_IWMS_RESOURCES = [
  ...CREATE_IWMS_RESOURCES,
  'org_profile',
  'operating_unit_members',
] as const

export type IwmsCreateResource = (typeof CREATE_IWMS_RESOURCES)[number]
export type IwmsUpdateResource = (typeof UPDATE_IWMS_RESOURCES)[number]

export type IwmsWriteSlug = 'required' | 'forbidden'

export type IwmsCatalogRoute = {
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  path: string
  slug: boolean
  suffix?: 'members' | 'confirm'
}

type WriteBinding = {
  method: 'POST' | 'PATCH' | 'PUT'
  /** Allowlist path, without the slug or suffix. */
  basePath: string
  path: (slug?: string) => string
  schema: z.ZodType
  slug: IwmsWriteSlug
  suffix?: 'members' | 'confirm'
}

type DeactivateBinding = {
  method: 'DELETE'
  basePath: string
  path: (slug: string) => string
}

export type IwmsWriteEntry = {
  resource: IwmsUpdateResource
  create?: { path: string; schema: z.ZodType }
  update: WriteBinding
  deactivate?: DeactivateBinding
}

type CreateWriteEntry = IwmsWriteEntry & {
  create: { path: string; schema: z.ZodType }
}

type IwmsWriteMap = {
  [R in IwmsCreateResource]: CreateWriteEntry
} & {
  [R in Exclude<IwmsUpdateResource, IwmsCreateResource>]: IwmsWriteEntry
}

const idempotencyKeyField = z
  .string()
  .regex(/^[A-Za-z0-9]{1,64}$/, 'idempotencyKey must be 1–64 alphanumeric characters')
  .optional()

/** Same slug rule the read tools use, so `tools/list` can still emit it. */
const practiceSlugField = z
  .string()
  .min(1, 'slug must be 1–24 alphanumeric characters')
  .max(SLUG_MAX, 'slug must be 1–24 alphanumeric characters')
  .regex(/^[a-z0-9]+$/i, 'slug must be 1–24 alphanumeric characters')
  .toLowerCase()

function atSlug(base: string, suffix?: 'members'): (slug?: string) => string {
  return (slug) => `${base}/${slug ?? ''}${suffix != null ? `/${suffix}` : ''}`
}

function patchAt(base: string, schema: z.ZodType): WriteBinding {
  return { method: 'PATCH', basePath: base, path: atSlug(base), schema, slug: 'required' }
}

function postAt(path: string, schema: z.ZodType): { path: string; schema: z.ZodType } {
  return { path, schema }
}

function deleteAt(base: string): DeactivateBinding {
  return { method: 'DELETE', basePath: base, path: (slug) => `${base}/${slug}` }
}

export const IWMS_WRITES: IwmsWriteMap = {
  location_tag: {
    resource: 'location_tag',
    create: postAt('/api/location-tags', createLocationTagRequestSchema),
    update: patchAt('/api/location-tags', patchLocationTagRequestSchema),
    deactivate: deleteAt('/api/location-tags'),
  },
  location: {
    resource: 'location',
    create: postAt('/api/locations', createLocationRequestSchema),
    update: patchAt('/api/locations', patchLocationRequestSchema),
  },
  operating_unit: {
    resource: 'operating_unit',
    create: postAt('/api/operating-units', createOperatingUnitRequestSchema),
    update: patchAt('/api/operating-units', patchOperatingUnitRequestSchema),
  },
  contact: {
    resource: 'contact',
    create: postAt('/api/contacts', createContactRequestSchema),
    update: patchAt('/api/contacts', patchContactRequestSchema),
    deactivate: deleteAt('/api/contacts'),
  },
  vendor: {
    resource: 'vendor',
    create: postAt('/api/vendors', createVendorRequestSchema),
    update: patchAt('/api/vendors', patchVendorRequestSchema),
    deactivate: deleteAt('/api/vendors'),
  },
  equipment: {
    resource: 'equipment',
    create: postAt('/api/equipment', createEquipmentRequestSchema),
    update: patchAt('/api/equipment', patchEquipmentRequestSchema),
    deactivate: deleteAt('/api/equipment'),
  },
  vendor_contract: {
    resource: 'vendor_contract',
    create: postAt('/api/vendor-contracts', createVendorContractRequestSchema),
    update: patchAt('/api/vendor-contracts', patchVendorContractRequestSchema),
    deactivate: deleteAt('/api/vendor-contracts'),
  },
  ops_license: {
    resource: 'ops_license',
    create: postAt('/api/ops-licenses', createOpsLicenseRequestSchema),
    update: patchAt('/api/ops-licenses', patchOpsLicenseRequestSchema),
    deactivate: deleteAt('/api/ops-licenses'),
  },
  org_profile: {
    resource: 'org_profile',
    update: {
      method: 'PATCH',
      basePath: '/api/org-profile',
      path: () => '/api/org-profile',
      schema: patchOrgProfileRequestSchema,
      slug: 'forbidden',
    },
  },
  operating_unit_members: {
    resource: 'operating_unit_members',
    update: {
      method: 'PUT',
      basePath: '/api/operating-units',
      path: atSlug('/api/operating-units', 'members'),
      schema: putOperatingUnitMembersRequestSchema,
      slug: 'required',
      suffix: 'members',
    },
  },
  document: {
    resource: 'document',
    create: postAt(
      '/api/documents',
      createDocumentRequestSchema.refine((v) => v.hostType !== 'staff', {
        message: 'Staff documents are not available to assistant tools',
        path: ['hostType'],
      }),
    ),
    update: patchAt('/api/documents', patchDocumentRequestSchema),
    deactivate: deleteAt('/api/documents'),
  },
}

/**
 * One route per catalog create and update, then the deactivations.
 * Document metadata PATCH and DELETE are last, after the ops-license DELETE.
 * The allowlist must equal this.
 */
export function catalogWriteRoutes(): IwmsCatalogRoute[] {
  const routes: IwmsCatalogRoute[] = []
  for (const resource of UPDATE_IWMS_RESOURCES) {
    if (resource === 'document') continue
    const entry = IWMS_WRITES[resource]
    if (entry.create != null) {
      routes.push({ method: 'POST', path: entry.create.path, slug: false })
    }
    routes.push({
      method: entry.update.method,
      path: entry.update.basePath,
      slug: entry.update.slug === 'required',
      ...(entry.update.suffix != null ? { suffix: entry.update.suffix } : {}),
    })
  }
  for (const resource of DEACTIVATE_IWMS_RESOURCES) {
    if (resource === 'document') continue
    const entry = IWMS_WRITES[resource].deactivate
    if (entry == null) continue
    routes.push({ method: 'DELETE', path: entry.basePath, slug: true })
  }
  const document = IWMS_WRITES.document
  if (document.create != null) {
    routes.push({ method: 'POST', path: document.create.path, slug: false })
  }
  routes.push({ method: 'POST', path: '/api/documents', slug: true, suffix: 'confirm' })
  routes.push({
    method: document.update.method,
    path: document.update.basePath,
    slug: document.update.slug === 'required',
  })
  const documentDelete = document.deactivate
  if (documentDelete != null) {
    routes.push({ method: 'DELETE', path: documentDelete.basePath, slug: true })
  }
  return routes
}

export const DEACTIVATE_IWMS_RESOURCES = [
  'location_tag',
  'contact',
  'vendor',
  'equipment',
  'vendor_contract',
  'ops_license',
  'document',
] as const

export type DeactivateIwmsResource = (typeof DEACTIVATE_IWMS_RESOURCES)[number]

const confirmTokenField = z
  .string()
  .regex(/^[a-f0-9]{64}$/, 'confirmToken must be 64 lowercase hex characters')

export const previewIwmsDeactivationInputSchema = z
  .object({
    resource: z.enum(DEACTIVATE_IWMS_RESOURCES),
    slug: practiceSlugField,
    orgSlug: orgSlugField.optional(),
  })
  .strict()

export const deactivateIwmsRecordInputSchema = z
  .object({
    resource: z.enum(DEACTIVATE_IWMS_RESOURCES),
    slug: practiceSlugField,
    confirmToken: confirmTokenField,
    orgSlug: orgSlugField.optional(),
  })
  .strict()

export const IWMS_WRITE_DATA_CAP_BYTES = 16 * 1024

/** Flat root. The route schema runs in the handler, keyed by `resource`. */
export const createIwmsRecordInputSchema = z
  .object({
    resource: z.enum(CREATE_IWMS_RESOURCES),
    data: z.record(z.string(), z.unknown()),
    idempotencyKey: idempotencyKeyField,
    orgSlug: orgSlugField.optional(),
  })
  .strict()

export const updateIwmsRecordInputSchema = z
  .object({
    resource: z.enum(UPDATE_IWMS_RESOURCES),
    slug: practiceSlugField.optional(),
    data: z.record(z.string(), z.unknown()),
    orgSlug: orgSlugField.optional(),
  })
  .strict()

export type CreateIwmsRecordInput = z.infer<typeof createIwmsRecordInputSchema>
export type UpdateIwmsRecordInput = z.infer<typeof updateIwmsRecordInputSchema>

function issueText(issue: ZodError['issues'][number]): string {
  if (issue.code === 'unrecognized_keys') {
    const names = issue.keys.join(', ')
    return issue.keys.length === 1
      ? `${names} is not a field on this resource.`
      : `${names} are not fields on this resource.`
  }
  const path = issue.path.map((part) => String(part)).join('.')
  return path.length > 0 ? `${path}: ${issue.message}` : issue.message
}

/** Names the first rejected fields. A bare "arguments were rejected" does not tell an agent what to change. */
export function argumentRejectionDetail(error: ZodError, fallback: string): string {
  const detail = error.issues
    .slice(0, 3)
    .map(issueText)
    .filter((part) => part.length > 0)
    .join(' ')
  return detail.length > 0 ? detail : fallback
}

export function parseRouteData(schema: z.ZodType, data: unknown): Record<string, unknown> | null {
  const parsed = readRouteData(schema, data, 'The arguments were rejected.')
  return parsed.ok ? parsed.data : null
}

export function readRouteData(
  schema: z.ZodType,
  data: unknown,
  fallback: string,
): { ok: true; data: Record<string, unknown> } | { ok: false; detail: string } {
  const parsed = schema.safeParse(data)
  if (!parsed.success) return { ok: false, detail: argumentRejectionDetail(parsed.error, fallback) }
  const value = parsed.data
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, detail: 'data must be an object.' }
  }
  return { ok: true, data: value as Record<string, unknown> }
}

/** Owner practice named inside route-parsed `data`. Absent when the field is null or missing. */
export function targetPracticeSlug(data: Record<string, unknown>): string | undefined {
  const slug = data.ownerPracticeSlug
  return typeof slug === 'string' ? slug : undefined
}
