import { randomBytes } from 'node:crypto'
import type { Response } from 'express'
import type { DataSource, EntityManager } from 'typeorm'
import { IsNull } from 'typeorm'
import type {
  ImportBatchResponse,
  ImportChangedField,
  ImportDuplicateCandidate,
  ImportFieldIssue,
  ImportRowResult,
  LocationImportRequest,
  LocationImportRow,
} from '@quiver/types'
import {
  CLINIC_TYPE_BY_KEY,
  LOCATION_TENURE_BY_KEY,
  OPERATING_SCHEDULE_BY_KEY,
  OPERATIONAL_STATUS_BY_KEY,
  PHONE_TYPE_BY_KEY,
  emailField,
  normalizeEin,
  normalizeText,
  normalizeTrimmed,
  normalizeUrl,
  normalizeUsFax,
  normalizeUsPhone,
  normalizeUsPostalCode,
  normalizeUsState,
} from '@quiver/types'
import { Location } from '../../entities/Location'
import { LocationTag } from '../../entities/LocationTag'
import { LocationTagAssignment } from '../../entities/LocationTagAssignment'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { PROBLEM_TYPES, sendProblem } from '../../middleware/problemJson'
import type { AuditLogEvent } from '../audit/AuditLogWriter'
import type { Principal } from '../../types/principal'
import { isMysqlDuplicateKeyError } from '../../util/mysqlErrors'
import { applyPatchFields } from '../../util/patch'
import { deleteDirectGroupMembershipsForLocations } from './expandOperatingUnit'
import { locationUnitMoveFields, type LocationUnitMoveFields } from './locationUnitMoveAudit'
import { resolveOpsWriteTarget, type OpsWriteTarget } from './opsScopeWriteTarget'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export type LocationImportAuditLog = {
  log: (event: AuditLogEvent, principal?: Principal | null) => Promise<void>
}

/** Normalized location row ready for create/update (enum keys, not codes). */
export type NormalizedLocationImport = {
  name: string
  type: 'physical' | 'virtual'
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  state: string | null
  postalCode: string | null
  country: string
  phone: string | null
  phoneExt: string | null
  phoneType: string | null
  email: string | null
  fax: string | null
  website: string | null
  taxId: string | null
  openedOn: string | null
  clinicType: string | null
  squareFootage: number | null
  treatmentRoomCount: number | null
  internalCode: string | null
  timeZone: string | null
  tenure: string | null
  hasMortgage: boolean | null
  occupiedSince: string | null
  operatingSchedule: string | null
  operationalStatus: string | null
  acquiredDate: string | null
  /**
   * Operating unit ref (slug, code, or name). Null when empty/omitted.
   * Resolved to `operatingUnitId` during prepare against the write-target practice.
   */
  operatingUnit: string | null
  /** True when the paste included the operatingUnit column (even if empty → clear). */
  operatingUnitProvided: boolean
  /** Resolved operating unit id; null clears; undefined when not provided. */
  operatingUnitId: number | null | undefined
  /**
   * Raw location-tags cell (comma/semicolon-separated refs). Null when empty/omitted.
   * Resolved to `locationTagIds` during prepare against the write-target practice.
   */
  locationTags: string | null
  /** True when the paste included the locationTags column (even if empty → clear). */
  locationTagsProvided: boolean
  /** Resolved tag ids for replace-semantics; undefined when not provided. */
  locationTagIds: number[] | undefined
  /** Per-row practice slug hint (not persisted on Location). */
  practice: string | null
  /**
   * True when the paste included a non-empty country cell.
   * Create still defaults missing country to US; update omits country unless provided.
   */
  countryProvided: boolean
}

type DedupLocation = Pick<
  Location,
  'id' | 'slug' | 'name' | 'internalCode' | 'addressLine1' | 'postalCode'
>

const STRING_PATCH_FIELDS = [
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'postalCode',
  'country',
  'phone',
  'phoneExt',
  'email',
  'fax',
  'website',
  'taxId',
  'internalCode',
  'timeZone',
] as const

function enumKeyToCode(
  key: string | null | undefined,
  byKey: ReadonlyMap<string, { code: number }>,
): number | null | undefined {
  if (key === undefined) return undefined
  if (key === null) return null
  return byKey.get(key)?.code ?? null
}

function originalString(raw: string | null | undefined): string {
  if (raw == null) return ''
  return String(raw)
}

function pushChanged(
  changedFields: ImportChangedField[],
  field: string,
  original: string,
  normalized: string,
): void {
  changedFields.push({ field, original, normalized })
}

function applyTextNorm(
  field: string,
  raw: string | null | undefined,
  changedFields: ImportChangedField[],
  issues: ImportFieldIssue[],
): string | null {
  const r = normalizeText(raw)
  if (!r.ok) {
    issues.push({ field, message: r.message ?? `${field} is invalid` })
    return null
  }
  if (r.changed && r.value != null) {
    pushChanged(changedFields, field, originalString(raw), r.value)
  } else if (r.changed && r.value == null && originalString(raw).length > 0) {
    pushChanged(changedFields, field, originalString(raw), '')
  }
  return r.value
}

function applyIsoDate(
  field: string,
  raw: string | null | undefined,
  issues: ImportFieldIssue[],
): string | null {
  if (raw == null) return null
  if (!ISO_DATE_RE.test(raw)) {
    issues.push({ field, message: 'date must be YYYY-MM-DD' })
    return null
  }
  return raw
}

/**
 * Normalize a paste import row with pure normalizers; collect changedFields + issues.
 * Exported for unit tests.
 */
export function normalizeLocationImportRow(row: LocationImportRow): {
  normalized: NormalizedLocationImport | null
  changedFields: ImportChangedField[]
  issues: ImportFieldIssue[]
} {
  const changedFields: ImportChangedField[] = []
  const issues: ImportFieldIssue[] = []

  const nameR = normalizeText(row.name)
  if (!nameR.ok || nameR.value == null) {
    issues.push({ field: 'name', message: nameR.message ?? 'name is required' })
  } else if (nameR.changed) {
    pushChanged(changedFields, 'name', row.name, nameR.value)
  }
  const name = nameR.value

  const addressLine1 = applyTextNorm('addressLine1', row.addressLine1, changedFields, issues)
  const addressLine2 = applyTextNorm('addressLine2', row.addressLine2, changedFields, issues)
  const city = applyTextNorm('city', row.city, changedFields, issues)

  const countryProvided = row.country != null
  let country: string
  if (row.country == null) {
    // Create default; update patch omits country when !countryProvided.
    country = 'US'
  } else {
    const trimmed = row.country.trim().toUpperCase()
    if (trimmed.length !== 2) {
      issues.push({ field: 'country', message: 'country must be a two-letter ISO code' })
      country = trimmed
    } else {
      country = trimmed
      if (trimmed !== row.country) {
        pushChanged(changedFields, 'country', row.country, trimmed)
      }
    }
  }

  let state: string | null = null
  let postalCode: string | null = null
  if (country === 'US') {
    if (row.state != null) {
      const r = normalizeUsState(row.state)
      if (!r.ok) {
        issues.push({
          field: 'state',
          message: r.message ?? 'state is not a valid US state or territory',
        })
      } else {
        state = r.value
        if (r.changed && r.value != null) {
          pushChanged(changedFields, 'state', row.state, r.value)
        }
      }
    }
    if (row.postalCode != null) {
      const r = normalizeUsPostalCode(row.postalCode)
      if (!r.ok) {
        issues.push({
          field: 'postalCode',
          message: r.message ?? 'postal code must be a 5-digit ZIP or ZIP+4',
        })
      } else {
        postalCode = r.value
        if (r.changed && r.value != null) {
          pushChanged(changedFields, 'postalCode', row.postalCode, r.value)
        }
      }
    }
  } else {
    state = applyTextNorm('state', row.state, changedFields, issues)
    postalCode =
      row.postalCode == null
        ? null
        : (() => {
            const r = normalizeTrimmed(row.postalCode)
            if (!r.ok) {
              issues.push({ field: 'postalCode', message: r.message ?? 'postalCode is invalid' })
              return null
            }
            if (r.changed && r.value != null) {
              pushChanged(changedFields, 'postalCode', row.postalCode, r.value)
            }
            return r.value
          })()
  }

  let phone: string | null = null
  let phoneExt: string | null = null
  let inlinePhoneExt: string | null = null
  if (row.phone != null) {
    const r = normalizeUsPhone(row.phone)
    if (!r.ok) {
      issues.push({ field: 'phone', message: r.message ?? 'phone is not a valid US number' })
    } else if (r.value != null) {
      phone = r.value.e164
      inlinePhoneExt = r.value.ext
      if (r.changed) {
        pushChanged(changedFields, 'phone', row.phone, r.value.e164)
      }
    }
  }
  // Explicit phoneExt wins when present (non-null after cellString); else promote inline.
  if (row.phoneExt != null) {
    const extTrim = row.phoneExt.trim()
    if (!/^\d{1,10}$/.test(extTrim)) {
      issues.push({ field: 'phoneExt', message: 'phone extension must be 1–10 digits' })
    } else {
      phoneExt = extTrim
      if (extTrim !== row.phoneExt) {
        pushChanged(changedFields, 'phoneExt', row.phoneExt, extTrim)
      }
    }
  } else if (inlinePhoneExt != null) {
    phoneExt = inlinePhoneExt
    pushChanged(changedFields, 'phoneExt', '', inlinePhoneExt)
  }

  let email: string | null = null
  if (row.email != null) {
    const lowered = row.email.trim().toLowerCase()
    const parsed = emailField.safeParse(lowered)
    if (!parsed.success) {
      issues.push({ field: 'email', message: 'email is not a valid address' })
    } else {
      email = parsed.data
      if (email !== row.email) {
        pushChanged(changedFields, 'email', row.email, email)
      }
    }
  }

  let fax: string | null = null
  if (row.fax != null) {
    const r = normalizeUsFax(row.fax)
    if (!r.ok) {
      issues.push({ field: 'fax', message: r.message ?? 'fax is not a valid US number' })
    } else {
      fax = r.value
      if (r.changed && r.value != null) {
        pushChanged(changedFields, 'fax', row.fax, r.value)
      }
    }
  }

  let website: string | null = null
  if (row.website != null) {
    const r = normalizeUrl(row.website)
    if (!r.ok) {
      issues.push({ field: 'website', message: r.message ?? 'must be a valid URL' })
    } else {
      website = r.value
      if (r.changed && r.value != null) {
        pushChanged(changedFields, 'website', row.website, r.value)
      }
    }
  }

  let taxId: string | null = null
  if (row.taxId != null) {
    const r = normalizeEin(row.taxId)
    if (!r.ok) {
      issues.push({ field: 'taxId', message: r.message ?? 'tax ID must be a 9-digit EIN' })
    } else {
      taxId = r.value
      if (r.changed && r.value != null) {
        pushChanged(changedFields, 'taxId', row.taxId, r.value)
      }
    }
  }

  let internalCode: string | null = null
  if (row.internalCode != null) {
    const r = normalizeTrimmed(row.internalCode)
    if (!r.ok) {
      issues.push({ field: 'internalCode', message: r.message ?? 'internalCode is invalid' })
    } else {
      internalCode = r.value
      if (r.changed && r.value != null) {
        pushChanged(changedFields, 'internalCode', row.internalCode, r.value)
      }
    }
  }

  const openedOn = applyIsoDate('openedOn', row.openedOn, issues)
  const occupiedSince = applyIsoDate('occupiedSince', row.occupiedSince, issues)
  const acquiredDate = applyIsoDate('acquiredDate', row.acquiredDate, issues)

  if (issues.length > 0 || name == null) {
    return { normalized: null, changedFields, issues }
  }

  const operatingUnitProvided = row.operatingUnit !== undefined
  const operatingUnit = row.operatingUnit ?? null
  const locationTagsProvided = row.locationTags !== undefined
  const locationTags = row.locationTags ?? null

  const normalized: NormalizedLocationImport = {
    name,
    type: row.type,
    addressLine1,
    addressLine2,
    city,
    state,
    postalCode,
    country,
    phone,
    phoneExt,
    phoneType: row.phoneType ?? null,
    email,
    fax,
    website,
    taxId,
    openedOn,
    clinicType: row.clinicType ?? null,
    squareFootage: row.squareFootage ?? null,
    treatmentRoomCount: row.treatmentRoomCount ?? null,
    internalCode,
    timeZone: row.timeZone ?? null,
    tenure: row.tenure ?? null,
    hasMortgage: row.hasMortgage ?? null,
    occupiedSince,
    operatingSchedule: row.operatingSchedule ?? null,
    operationalStatus: row.operationalStatus ?? null,
    acquiredDate,
    operatingUnit,
    operatingUnitProvided,
    operatingUnitId: undefined,
    locationTags,
    locationTagsProvided,
    locationTagIds: undefined,
    practice: row.practice ?? null,
    countryProvided,
  }

  return { normalized, changedFields, issues }
}

/**
 * Dedup against existing practice locations.
 * Exported for unit tests.
 */
export function findLocationDuplicateCandidates(
  normalized: NormalizedLocationImport,
  existing: DedupLocation[],
): ImportDuplicateCandidate[] {
  if (normalized.internalCode != null) {
    const hit = existing.find((l) => l.internalCode === normalized.internalCode)
    if (hit != null) {
      return [{ slug: hit.slug, name: hit.name, reason: 'internalCode' }]
    }
    return []
  }

  const bySlug = new Map<string, ImportDuplicateCandidate>()
  const nameKey = normalized.name.trim().toLowerCase()
  for (const l of existing) {
    if (l.name.trim().toLowerCase() === nameKey) {
      bySlug.set(l.slug, { slug: l.slug, name: l.name, reason: 'name' })
    }
  }
  if (normalized.addressLine1 != null && normalized.postalCode != null) {
    const addr = normalized.addressLine1.trim().toLowerCase()
    const postal = normalized.postalCode.trim().toLowerCase()
    for (const l of existing) {
      if (
        l.addressLine1 != null &&
        l.postalCode != null &&
        l.addressLine1.trim().toLowerCase() === addr &&
        l.postalCode.trim().toLowerCase() === postal
      ) {
        if (!bySlug.has(l.slug)) {
          bySlug.set(l.slug, { slug: l.slug, name: l.name, reason: 'address' })
        }
      }
    }
  }
  return [...bySlug.values()]
}

/**
 * Resolve an operating-unit ref within a practice.
 * Priority: exact slug → unique code → unique name. Ambiguous code/name → error.
 * Empty/null ref clears. Returns undefined when not provided.
 */
export async function resolveOperatingUnitRef(
  dataSource: DataSource,
  ownerOrgId: number,
  ref: string | null,
  provided: boolean,
): Promise<{ id: number | null | undefined; error: string | null }> {
  if (!provided) return { id: undefined, error: null }
  if (ref == null || ref === '') return { id: null, error: null }
  const trimmed = ref.trim()
  if (trimmed.length === 0) return { id: null, error: null }

  const repo = dataSource.getRepository(OperatingUnit)
  const bySlug = await repo.findOne({
    where: { orgId: ownerOrgId, slug: trimmed, deactivatedAt: IsNull() },
  })
  if (bySlug != null) return { id: bySlug.id, error: null }

  const byCode = await repo.find({
    where: { orgId: ownerOrgId, code: trimmed, deactivatedAt: IsNull() },
  })
  if (byCode.length === 1) return { id: byCode[0]!.id, error: null }
  if (byCode.length > 1) {
    return {
      id: undefined,
      error: `operatingUnit code "${trimmed}" matches multiple active units in the practice`,
    }
  }

  const byName = await repo.find({
    where: { orgId: ownerOrgId, name: trimmed, deactivatedAt: IsNull() },
  })
  if (byName.length === 1) return { id: byName[0]!.id, error: null }
  if (byName.length > 1) {
    return {
      id: undefined,
      error: `operatingUnit name "${trimmed}" matches multiple active units in the practice`,
    }
  }

  return {
    id: undefined,
    error: 'operatingUnit must match an active operating unit slug, code, or name in the practice',
  }
}

function parseTagRefs(raw: string | null): string[] {
  if (raw == null || raw.trim().length === 0) return []
  return [
    ...new Set(
      raw
        .split(/[,;]/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0),
    ),
  ]
}

/**
 * Resolve location-tag refs (slug or name) within a practice. Replace semantics:
 * empty/null when provided → []. Ambiguous name → error.
 */
export async function resolveLocationTagRefs(
  dataSource: DataSource,
  ownerOrgId: number,
  raw: string | null,
  provided: boolean,
): Promise<{ ids: number[] | undefined; error: string | null }> {
  if (!provided) return { ids: undefined, error: null }
  const refs = parseTagRefs(raw)
  if (refs.length === 0) return { ids: [], error: null }

  const ids: number[] = []
  for (const ref of refs) {
    const bySlug = await dataSource.getRepository(LocationTag).findOne({
      where: { orgId: ownerOrgId, slug: ref, deactivatedAt: IsNull() },
    })
    if (bySlug != null) {
      ids.push(bySlug.id)
      continue
    }
    const byName = await dataSource.getRepository(LocationTag).find({
      where: { orgId: ownerOrgId, name: ref, deactivatedAt: IsNull() },
    })
    if (byName.length === 1) {
      ids.push(byName[0]!.id)
      continue
    }
    if (byName.length > 1) {
      return {
        ids: undefined,
        error: `locationTags name "${ref}" matches multiple active tags in the practice`,
      }
    }
    return {
      ids: undefined,
      error: `locationTags must match active tag slugs or names in the practice (unknown: ${ref})`,
    }
  }
  return { ids: [...new Set(ids)], error: null }
}

async function replaceLocationTagAssignments(
  em: DataSource | EntityManager,
  locationId: number,
  tagIds: number[],
): Promise<void> {
  await em.getRepository(LocationTagAssignment).delete({ locationId })
  if (tagIds.length === 0) return
  const repo = em.getRepository(LocationTagAssignment)
  await repo.save(tagIds.map((locationTagId) => repo.create({ locationTagId, locationId })))
}

/**
 * Build patch payload for location update: non-null fields only; country only when
 * the paste provided a non-empty country cell. Exported for unit tests.
 */
export function patchPayloadFromNormalized(n: NormalizedLocationImport): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const maybe = (key: keyof NormalizedLocationImport) => {
    if (
      key === 'practice' ||
      key === 'countryProvided' ||
      key === 'operatingUnit' ||
      key === 'operatingUnitProvided' ||
      key === 'operatingUnitId' ||
      key === 'locationTags' ||
      key === 'locationTagsProvided' ||
      key === 'locationTagIds'
    ) {
      return
    }
    const v = n[key]
    if (v !== null && v !== undefined) {
      out[key] = v
    }
  }
  maybe('name')
  maybe('type')
  maybe('addressLine1')
  maybe('addressLine2')
  maybe('city')
  maybe('state')
  maybe('postalCode')
  if (n.countryProvided) {
    maybe('country')
  }
  maybe('phone')
  maybe('phoneExt')
  maybe('phoneType')
  maybe('email')
  maybe('fax')
  maybe('website')
  maybe('taxId')
  maybe('openedOn')
  maybe('clinicType')
  maybe('squareFootage')
  maybe('treatmentRoomCount')
  maybe('internalCode')
  maybe('timeZone')
  maybe('tenure')
  maybe('hasMortgage')
  maybe('occupiedSince')
  maybe('operatingSchedule')
  maybe('operationalStatus')
  maybe('acquiredDate')
  return out
}

async function loadActiveLocationsForOrg(
  dataSource: DataSource,
  orgId: number,
): Promise<DedupLocation[]> {
  return dataSource.getRepository(Location).find({
    where: { orgId, deactivatedAt: IsNull() },
    select: ['id', 'slug', 'name', 'internalCode', 'addressLine1', 'postalCode'],
  })
}

/**
 * Dry-run / commit bulk location import. Returns null when a batch-level problem
 * was already sent via `sendProblem` (write-target resolve failure).
 */
export async function runLocationImport(
  dataSource: DataSource,
  principal: Principal,
  res: Response,
  body: LocationImportRequest,
  auditLog: LocationImportAuditLog | null | undefined,
): Promise<ImportBatchResponse | null> {
  const importBatchId = randomBytes(16).toString('hex')
  const targetCache = new Map<string, OpsWriteTarget>()
  const locsByOrg = new Map<number, DedupLocation[]>()

  const resolveTarget = async (
    practiceSlug: string | null | undefined,
  ): Promise<OpsWriteTarget | null> => {
    const key = practiceSlug ?? ''
    const cached = targetCache.get(key)
    if (cached != null) return cached
    const target = await resolveOpsWriteTarget(dataSource, principal, {
      ownerPracticeSlug: practiceSlug ?? null,
      featureKeys: ['org-admin.locations.manage', 'operational.facilities.manage'],
      res,
    })
    if (target == null) return null
    if (!target.isPractice) {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid request',
        'Locations must be owned by a practice (set ownerPracticeSlug when operating as a Network)',
      )
      return null
    }
    targetCache.set(key, target)
    return target
  }

  const getLocs = async (orgId: number): Promise<DedupLocation[]> => {
    const cached = locsByOrg.get(orgId)
    if (cached != null) return cached
    const rows = await loadActiveLocationsForOrg(dataSource, orgId)
    locsByOrg.set(orgId, rows)
    return rows
  }

  // Pre-resolve distinct write targets so batch fails early if any practice is invalid.
  const practiceKeys = new Set<string>()
  for (const row of body.rows) {
    practiceKeys.add(row.practice ?? body.ownerPracticeSlug ?? '')
  }
  for (const key of practiceKeys) {
    const t = await resolveTarget(key === '' ? null : key)
    if (t == null) return null
  }

  type Prepared = {
    rowIndex: number
    raw: LocationImportRow
    changedFields: ImportChangedField[]
    issues: ImportFieldIssue[]
    normalized: NormalizedLocationImport | null
    duplicateCandidates: ImportDuplicateCandidate[]
    target: OpsWriteTarget
  }

  // Within-batch internalCode collisions: orgId:code → first rowIndex
  const batchInternalCodes = new Map<string, number>()

  const prepared: Prepared[] = []
  for (let i = 0; i < body.rows.length; i++) {
    const raw = body.rows[i]!
    const practiceSlug = raw.practice ?? body.ownerPracticeSlug ?? null
    const target = (await resolveTarget(practiceSlug))!
    const { normalized, changedFields, issues } = normalizeLocationImportRow(raw)
    let duplicateCandidates: ImportDuplicateCandidate[] = []
    if (normalized != null) {
      const ouResolved = await resolveOperatingUnitRef(
        dataSource,
        target.ownerOrgId,
        normalized.operatingUnit,
        normalized.operatingUnitProvided,
      )
      if (ouResolved.error != null) {
        issues.push({ field: 'operatingUnit', message: ouResolved.error })
      } else {
        normalized.operatingUnitId = ouResolved.id
      }
      const tagsResolved = await resolveLocationTagRefs(
        dataSource,
        target.ownerOrgId,
        normalized.locationTags,
        normalized.locationTagsProvided,
      )
      if (tagsResolved.error != null) {
        issues.push({ field: 'locationTags', message: tagsResolved.error })
      } else {
        normalized.locationTagIds = tagsResolved.ids
      }
      const existing = await getLocs(target.ownerOrgId)
      duplicateCandidates = findLocationDuplicateCandidates(normalized, existing)
      if (normalized.internalCode != null) {
        const batchKey = `${target.ownerOrgId}:${normalized.internalCode}`
        const earlier = batchInternalCodes.get(batchKey)
        if (earlier != null) {
          duplicateCandidates = [
            ...duplicateCandidates,
            {
              slug: `batch-row-${earlier}`,
              name: `Row ${earlier + 1} (same internalCode in this batch)`,
              reason: 'internalCode',
            },
          ]
        } else {
          batchInternalCodes.set(batchKey, i)
        }
      }
    }
    prepared.push({
      rowIndex: i,
      raw,
      changedFields,
      issues,
      normalized,
      duplicateCandidates,
      target,
    })
  }

  const rowResults: ImportRowResult[] = prepared.map((p) => {
    const status =
      p.issues.length > 0 ? 'error' : p.duplicateCandidates.length > 0 ? 'duplicate' : 'ok'
    return {
      rowIndex: p.rowIndex,
      status,
      normalized: p.normalized as Record<string, unknown> | null,
      changedFields: p.changedFields,
      issues: p.issues,
      duplicateCandidates: p.duplicateCandidates,
    }
  })

  if (body.dryRun) {
    return {
      importBatchId,
      dryRun: true,
      rows: rowResults,
      summary: summarize(rowResults),
    }
  }

  const actions = body.actions ?? []
  const actionByIndex = new Map(actions.map((a) => [a.rowIndex, a]))

  let created = 0
  let updated = 0
  let skipped = 0

  for (const p of prepared) {
    const action = actionByIndex.get(p.rowIndex)
    if (action == null) {
      rowResults[p.rowIndex] = {
        ...rowResults[p.rowIndex]!,
        status: 'error',
        issues: [...p.issues, { field: '_action', message: 'missing action for row' }],
        action: undefined,
      }
      continue
    }

    if (action.action === 'skip') {
      skipped++
      rowResults[p.rowIndex] = {
        ...rowResults[p.rowIndex]!,
        status: p.issues.length > 0 ? 'error' : rowResults[p.rowIndex]!.status,
        action: 'skip',
      }
      continue
    }

    if (p.normalized == null || p.issues.length > 0) {
      rowResults[p.rowIndex] = {
        ...rowResults[p.rowIndex]!,
        status: 'error',
        action: action.action,
      }
      continue
    }

    const n = p.normalized

    if (action.action === 'create') {
      try {
        const saved = await dataSource.transaction(async (em) => {
          const repo = em.getRepository(Location)
          const l = repo.create({
            orgId: p.target.ownerOrgId,
            name: n.name,
            type: n.type,
            addressLine1: n.addressLine1,
            addressLine2: n.addressLine2,
            city: n.city,
            state: n.state,
            postalCode: n.postalCode,
            country: n.country,
            phone: n.phone,
            phoneExt: n.phoneExt ?? null,
            phoneType: enumKeyToCode(n.phoneType, PHONE_TYPE_BY_KEY) ?? null,
            email: n.email ?? null,
            clinicType: enumKeyToCode(n.clinicType, CLINIC_TYPE_BY_KEY) ?? null,
            fax: n.fax ?? null,
            website: n.website ?? null,
            taxId: n.taxId ?? null,
            squareFootage: n.squareFootage ?? null,
            treatmentRoomCount: n.treatmentRoomCount ?? null,
            internalCode: n.internalCode ?? null,
            timeZone: n.timeZone ?? null,
            tenure: enumKeyToCode(n.tenure, LOCATION_TENURE_BY_KEY) ?? null,
            hasMortgage: n.hasMortgage ?? null,
            occupiedSince: n.occupiedSince ?? null,
            operatingSchedule:
              enumKeyToCode(n.operatingSchedule, OPERATING_SCHEDULE_BY_KEY) ?? null,
            operationalStatus:
              enumKeyToCode(n.operationalStatus, OPERATIONAL_STATUS_BY_KEY) ?? null,
            acquiredDate: n.acquiredDate ?? null,
            openedOn: n.openedOn ?? null,
            operatingUnitId: n.operatingUnitId ?? null,
            deactivatedAt: null,
          })
          return repo.save(l)
        })
        if (n.locationTagsProvided && n.locationTagIds !== undefined) {
          await replaceLocationTagAssignments(dataSource, saved.id, n.locationTagIds)
        }
        created++
        // Keep dedup cache current for later rows in the same batch.
        const cache = locsByOrg.get(p.target.ownerOrgId)
        if (cache != null) {
          cache.push({
            id: saved.id,
            slug: saved.slug,
            name: saved.name,
            internalCode: saved.internalCode,
            addressLine1: saved.addressLine1,
            postalCode: saved.postalCode,
          })
        }
        const createdMove =
          n.operatingUnitId != null
            ? await locationUnitMoveFields(dataSource.manager, {
                locationIds: [saved.id],
                previousUnitId: null,
                nextUnitId: n.operatingUnitId,
              })
            : undefined
        if (auditLog) {
          await auditLog.log(
            {
              action: 'LOCATION_CREATED',
              resourceType: 'location',
              resourceId: saved.id,
              details: {
                source: 'import',
                importBatchId,
                name: saved.name,
                type: saved.type,
                slug: saved.slug,
                ownerOrgSlug: p.target.ownerOrgSlug,
                targetPracticeSlug: n.practice ?? body.ownerPracticeSlug ?? null,
                ...(createdMove != null
                  ? {
                      operatingUnit: createdMove.operatingUnit,
                      removedGroupUnitSlugs: createdMove.removedGroupUnitSlugs,
                    }
                  : {}),
              },
            },
            principal,
          )
        }
        rowResults[p.rowIndex] = {
          ...rowResults[p.rowIndex]!,
          status: 'ok',
          slug: saved.slug,
          action: 'create',
          duplicateCandidates: [],
        }
      } catch (e) {
        if (isMysqlDuplicateKeyError(e)) {
          rowResults[p.rowIndex] = {
            ...rowResults[p.rowIndex]!,
            status: 'error',
            action: 'create',
            issues: [
              ...p.issues,
              {
                field: 'internalCode',
                message: 'duplicate internal code for this practice',
              },
            ],
          }
          continue
        }
        throw e
      }
      continue
    }

    // update
    const targetSlug = action.targetSlug
    if (targetSlug == null || targetSlug === '') {
      rowResults[p.rowIndex] = {
        ...rowResults[p.rowIndex]!,
        status: 'error',
        action: 'update',
        issues: [
          ...p.issues,
          { field: 'targetSlug', message: 'targetSlug is required for update' },
        ],
      }
      continue
    }

    try {
      const result = await dataSource.transaction(async (em) => {
        const repo = em.getRepository(Location)
        const l = await repo.findOne({
          where: {
            slug: targetSlug,
            orgId: p.target.ownerOrgId,
            deactivatedAt: IsNull(),
          },
        })
        if (l == null) return null

        const patch = patchPayloadFromNormalized(n)
        const ch: string[] = []
        if (typeof patch.name === 'string') {
          l.name = patch.name
          ch.push('name')
        }
        if (typeof patch.type === 'string') {
          l.type = patch.type
          ch.push('type')
        }
        applyPatchFields(l, patch as Partial<Location>, STRING_PATCH_FIELDS, 'ifKeyInSource', ch)
        if ('openedOn' in patch) {
          l.openedOn = (patch.openedOn as string | null) ?? null
          ch.push('openedOn')
        }
        if ('clinicType' in patch) {
          l.clinicType = enumKeyToCode(patch.clinicType as string, CLINIC_TYPE_BY_KEY) ?? null
          ch.push('clinicType')
        }
        if ('phoneType' in patch) {
          l.phoneType = enumKeyToCode(patch.phoneType as string, PHONE_TYPE_BY_KEY) ?? null
          ch.push('phoneType')
        }
        if ('squareFootage' in patch) {
          l.squareFootage = (patch.squareFootage as number | null) ?? null
          ch.push('squareFootage')
        }
        if ('treatmentRoomCount' in patch) {
          l.treatmentRoomCount = (patch.treatmentRoomCount as number | null) ?? null
          ch.push('treatmentRoomCount')
        }
        if ('tenure' in patch) {
          l.tenure = enumKeyToCode(patch.tenure as string, LOCATION_TENURE_BY_KEY) ?? null
          ch.push('tenure')
        }
        if ('hasMortgage' in patch) {
          l.hasMortgage = (patch.hasMortgage as boolean | null) ?? null
          ch.push('hasMortgage')
        }
        if ('occupiedSince' in patch) {
          l.occupiedSince = (patch.occupiedSince as string | null) ?? null
          ch.push('occupiedSince')
        }
        if ('operatingSchedule' in patch) {
          l.operatingSchedule =
            enumKeyToCode(patch.operatingSchedule as string, OPERATING_SCHEDULE_BY_KEY) ?? null
          ch.push('operatingSchedule')
        }
        if ('operationalStatus' in patch) {
          l.operationalStatus =
            enumKeyToCode(patch.operationalStatus as string, OPERATIONAL_STATUS_BY_KEY) ?? null
          ch.push('operationalStatus')
        }
        if ('acquiredDate' in patch) {
          l.acquiredDate = (patch.acquiredDate as string | null) ?? null
          ch.push('acquiredDate')
        }
        let unitMove: LocationUnitMoveFields | undefined
        if (n.operatingUnitProvided && n.operatingUnitId !== undefined) {
          if (n.operatingUnitId !== l.operatingUnitId) {
            unitMove = await locationUnitMoveFields(em, {
              locationIds: [l.id],
              previousUnitId: l.operatingUnitId,
              nextUnitId: n.operatingUnitId,
            })
            l.operatingUnitId = n.operatingUnitId
            ch.push('operatingUnit')
            if (n.operatingUnitId != null) {
              await deleteDirectGroupMembershipsForLocations(em, [l.id])
            }
          }
        }
        const row = await repo.save(l)
        if (n.locationTagsProvided && n.locationTagIds !== undefined) {
          await replaceLocationTagAssignments(em, row.id, n.locationTagIds)
          ch.push('locationTags')
        }
        return { row, ch, unitMove }
      })

      if (result == null) {
        rowResults[p.rowIndex] = {
          ...rowResults[p.rowIndex]!,
          status: 'error',
          action: 'update',
          issues: [
            ...p.issues,
            { field: 'targetSlug', message: `Location not found: ${targetSlug}` },
          ],
        }
        continue
      }

      updated++
      if (auditLog && result.ch.length > 0) {
        await auditLog.log(
          {
            action: 'LOCATION_UPDATED',
            resourceType: 'location',
            resourceId: result.row.id,
            details: {
              source: 'import',
              importBatchId,
              slug: result.row.slug,
              changed: result.ch,
              ...(result.unitMove != null
                ? {
                    operatingUnit: result.unitMove.operatingUnit,
                    removedGroupUnitSlugs: result.unitMove.removedGroupUnitSlugs,
                  }
                : {}),
            },
          },
          principal,
        )
      }
      rowResults[p.rowIndex] = {
        ...rowResults[p.rowIndex]!,
        status: 'ok',
        slug: result.row.slug,
        action: 'update',
        duplicateCandidates: [],
      }
    } catch (e) {
      if (isMysqlDuplicateKeyError(e)) {
        rowResults[p.rowIndex] = {
          ...rowResults[p.rowIndex]!,
          status: 'error',
          action: 'update',
          issues: [
            ...p.issues,
            {
              field: 'internalCode',
              message: 'duplicate internal code for this practice',
            },
          ],
        }
        continue
      }
      throw e
    }
  }

  const summary = {
    ...summarize(rowResults),
    created,
    updated,
    skipped,
  }

  if (auditLog) {
    await auditLog.log(
      {
        action: 'LOCATION_IMPORT_COMMITTED',
        resourceType: 'location',
        resourceId: 0,
        details: {
          source: 'import',
          importBatchId,
          ...summary,
        },
      },
      principal,
    )
  }

  return {
    importBatchId,
    dryRun: false,
    rows: rowResults,
    summary,
  }
}

function summarize(rows: ImportRowResult[]): ImportBatchResponse['summary'] {
  let ok = 0
  let error = 0
  let duplicate = 0
  for (const r of rows) {
    if (r.status === 'ok') ok++
    else if (r.status === 'error') error++
    else duplicate++
  }
  return { total: rows.length, ok, error, duplicate }
}
