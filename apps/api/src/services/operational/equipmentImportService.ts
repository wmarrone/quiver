import { randomBytes } from 'node:crypto'
import type { Response } from 'express'
import type { DataSource, EntityManager } from 'typeorm'
import { IsNull } from 'typeorm'
import type {
  EquipmentCategoryKey,
  EquipmentImportRequest,
  EquipmentImportRow,
  ImportBatchResponse,
  ImportChangedField,
  ImportDuplicateCandidate,
  ImportFieldIssue,
  ImportRowResult,
} from '@quiver/types'
import {
  AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY,
  BUSINESS_EQUIPMENT_TYPE_BY_KEY,
  EQUIPMENT_CATEGORY_BY_KEY,
  EQUIPMENT_CONDITION_BY_KEY,
  normalizeDollarsToCents,
  normalizeText,
  normalizeTrimmed,
  splitLocationRefs,
} from '@quiver/types'
import { Equipment } from '../../entities/Equipment'
import { EquipmentLocation } from '../../entities/EquipmentLocation'
import { User } from '../../entities/User'
import type { AuditLogEvent } from '../audit/AuditLogWriter'
import type { Principal } from '../../types/principal'
import { isMysqlDuplicateKeyError } from '../../util/mysqlErrors'
import {
  lookupLocationIdsByReference,
  resolveOpsWriteTarget,
  type OpsWriteTarget,
} from './opsScopeWriteTarget'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** Optional paste columns that participate in patch-style update. */
const OPTIONAL_EQUIPMENT_KEYS = [
  'make',
  'model',
  'serialNumber',
  'purchaseCost',
  'currentValue',
  'purchaseDate',
  'warrantyExpiration',
  'condition',
  'isSpare',
  'notes',
  'calibrationDate',
  'calibrationDueDate',
  'assignedToUserSlug',
  'locations',
  'practice',
] as const

export type EquipmentImportAuditLog = {
  log: (event: AuditLogEvent, principal?: Principal | null) => Promise<void>
}

export type NormalizedEquipmentImport = {
  category: EquipmentCategoryKey
  equipmentType: string
  make: string | null
  model: string | null
  serialNumber: string | null
  purchaseCostCents: string | null
  currentValueCents: string | null
  purchaseDate: string | null
  warrantyExpiration: string | null
  condition: string | null
  isSpare: boolean
  notes: string | null
  calibrationDate: string | null
  calibrationDueDate: string | null
  assignedToUserSlug: string | null
  locationRefs: string[]
  locationSlugs: string[]
  locationIds: number[]
  practice: string | null
  /** Paste keys with a non-empty cell (empty = omit on update). */
  providedKeys: ReadonlySet<string>
}

/**
 * A paste key is "provided" when Zod left a non-null value (empty cells → null → omit).
 * Exported for unit tests.
 */
export function collectEquipmentProvidedKeys(row: EquipmentImportRow): Set<string> {
  const keys = new Set<string>(['category', 'equipmentType'])
  for (const key of OPTIONAL_EQUIPMENT_KEYS) {
    const v = row[key]
    if (v !== undefined && v !== null) {
      keys.add(key)
    }
  }
  return keys
}

function equipmentTypeCode(category: EquipmentCategoryKey, key: string): number | null {
  if (category === 'audiology') {
    return AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY.get(key)?.code ?? null
  }
  return BUSINESS_EQUIPMENT_TYPE_BY_KEY.get(key)?.code ?? null
}

function pushChanged(
  changedFields: ImportChangedField[],
  field: string,
  original: string,
  normalized: string,
): void {
  changedFields.push({ field, original, normalized })
}

function applyText(
  field: string,
  raw: string | null | undefined,
  changedFields: ImportChangedField[],
  issues: ImportFieldIssue[],
  collapse: boolean,
): string | null {
  const r = collapse ? normalizeText(raw) : normalizeTrimmed(raw)
  if (!r.ok) {
    issues.push({ field, message: r.message ?? `${field} is invalid` })
    return null
  }
  if (r.changed && r.value != null) {
    pushChanged(changedFields, field, raw ?? '', r.value)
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

function applyMoney(
  field: string,
  raw: string | null | undefined,
  changedFields: ImportChangedField[],
  issues: ImportFieldIssue[],
): string | null {
  if (raw == null) return null
  const r = normalizeDollarsToCents(raw)
  if (!r.ok) {
    issues.push({ field, message: r.message ?? 'invalid dollar amount' })
    return null
  }
  if (r.changed && r.value != null) {
    pushChanged(changedFields, field, raw, r.value)
  }
  return r.value
}

/**
 * Normalize an equipment paste row (money → cents, text trim). Location refs are
 * resolved separately against the owner org.
 */
export function normalizeEquipmentImportRow(row: EquipmentImportRow): {
  normalized: Omit<NormalizedEquipmentImport, 'locationIds' | 'locationSlugs'> | null
  changedFields: ImportChangedField[]
  issues: ImportFieldIssue[]
} {
  const changedFields: ImportChangedField[] = []
  const issues: ImportFieldIssue[] = []
  const providedKeys = collectEquipmentProvidedKeys(row)

  const category = row.category as EquipmentCategoryKey
  const equipmentType = row.equipmentType

  const make = applyText('make', row.make, changedFields, issues, true)
  const model = applyText('model', row.model, changedFields, issues, true)
  const serialNumber = applyText('serialNumber', row.serialNumber, changedFields, issues, false)
  const purchaseCostCents = applyMoney('purchaseCost', row.purchaseCost, changedFields, issues)
  const currentValueCents = applyMoney('currentValue', row.currentValue, changedFields, issues)
  const purchaseDate = applyIsoDate('purchaseDate', row.purchaseDate, issues)
  const warrantyExpiration = applyIsoDate('warrantyExpiration', row.warrantyExpiration, issues)
  const calibrationDate = applyIsoDate('calibrationDate', row.calibrationDate, issues)
  const calibrationDueDate = applyIsoDate('calibrationDueDate', row.calibrationDueDate, issues)

  let notes: string | null = null
  if (row.notes != null) {
    const t = row.notes.trim()
    notes = t.length === 0 ? null : t
    if (notes !== row.notes) {
      pushChanged(changedFields, 'notes', row.notes, notes ?? '')
    }
  }

  // Create default: omitted isSpare → false. Update uses providedKeys.
  const isSpare = row.isSpare ?? false
  const condition = row.condition ?? null
  const assignedToUserSlug = row.assignedToUserSlug ?? null
  const locationRefs = splitLocationRefs(row.locations)
  if (row.locations != null && locationRefs.join(', ') !== row.locations.trim()) {
    pushChanged(changedFields, 'locations', row.locations, locationRefs.join(', '))
  }

  if (issues.length > 0) {
    return { normalized: null, changedFields, issues }
  }

  return {
    normalized: {
      category,
      equipmentType,
      make,
      model,
      serialNumber,
      purchaseCostCents,
      currentValueCents,
      purchaseDate,
      warrantyExpiration,
      condition,
      isSpare,
      notes,
      calibrationDate: category === 'audiology' ? calibrationDate : null,
      calibrationDueDate: category === 'audiology' ? calibrationDueDate : null,
      assignedToUserSlug,
      locationRefs,
      practice: row.practice ?? null,
      providedKeys,
    },
    changedFields,
    issues,
  }
}

async function replaceLocations(
  em: EntityManager,
  equipmentId: number,
  locationIds: number[],
): Promise<void> {
  await em.getRepository(EquipmentLocation).delete({ equipmentId })
  if (locationIds.length === 0) return
  const repo = em.getRepository(EquipmentLocation)
  await repo.save(locationIds.map((locationId) => repo.create({ equipmentId, locationId })))
}

async function resolveAssignedUserIdQuiet(
  dataSource: DataSource,
  orgId: number,
  userSlug: string | null,
): Promise<{ ok: true; userId: number | null } | { ok: false; message: string }> {
  if (userSlug == null) return { ok: true, userId: null }
  const u = await dataSource.getRepository(User).findOne({
    where: { slug: userSlug, orgId },
  })
  if (u == null || u.deactivatedAt != null) {
    return { ok: false, message: 'Assigned user not found' }
  }
  return { ok: true, userId: u.id }
}

function summarize(rows: ImportRowResult[]) {
  return {
    total: rows.length,
    ok: rows.filter((r) => r.status === 'ok').length,
    error: rows.filter((r) => r.status === 'error').length,
    duplicate: rows.filter((r) => r.status === 'duplicate').length,
  }
}

/**
 * Dry-run / commit bulk equipment import. Returns null when a batch-level problem
 * was already sent via `sendProblem`.
 */
export async function runEquipmentImport(
  dataSource: DataSource,
  principal: Principal,
  res: Response,
  body: EquipmentImportRequest,
  auditLog: EquipmentImportAuditLog | null | undefined,
): Promise<ImportBatchResponse | null> {
  const importBatchId = randomBytes(16).toString('hex')
  const targetCache = new Map<string, OpsWriteTarget>()

  const resolveTarget = async (
    practiceSlug: string | null | undefined,
  ): Promise<OpsWriteTarget | null> => {
    const key = practiceSlug ?? ''
    const cached = targetCache.get(key)
    if (cached != null) return cached
    const target = await resolveOpsWriteTarget(dataSource, principal, {
      ownerPracticeSlug: practiceSlug ?? null,
      featureKeys: ['operational.equipment.manage'],
      res,
    })
    if (target == null) return null
    targetCache.set(key, target)
    return target
  }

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
    changedFields: ImportChangedField[]
    issues: ImportFieldIssue[]
    normalized: NormalizedEquipmentImport | null
    duplicateCandidates: ImportDuplicateCandidate[]
    target: OpsWriteTarget
  }

  // Within-batch serial collisions: orgId → serial → first rowIndex
  const batchSerials = new Map<string, number>()

  const prepared: Prepared[] = []
  for (let i = 0; i < body.rows.length; i++) {
    const raw = body.rows[i]!
    const practiceSlug = raw.practice ?? body.ownerPracticeSlug ?? null
    const target = (await resolveTarget(practiceSlug))!
    const { normalized: base, changedFields, issues } = normalizeEquipmentImportRow(raw)
    const rowIssues = [...issues]
    let normalized: NormalizedEquipmentImport | null = null
    const duplicateCandidates: ImportDuplicateCandidate[] = []

    if (base != null) {
      let locationIds: number[] = []
      let locationSlugs: string[] = []
      // Resolve location refs only when the locations column was provided with at least one ref.
      if (base.providedKeys.has('locations') && base.locationRefs.length > 0) {
        if (!target.isPractice) {
          rowIssues.push({
            field: 'locations',
            message: 'location references require a practice-owned equipment row (set practice)',
          })
        } else {
          const looked = await lookupLocationIdsByReference(
            dataSource,
            target.ownerOrgId,
            base.locationRefs,
          )
          if (!looked.ok) {
            rowIssues.push({ field: 'locations', message: looked.message })
          } else {
            locationIds = looked.ids
            locationSlugs = looked.slugs
          }
        }
      }

      if (base.providedKeys.has('assignedToUserSlug') && base.assignedToUserSlug != null) {
        const assigned = await resolveAssignedUserIdQuiet(
          dataSource,
          target.ownerOrgId,
          base.assignedToUserSlug,
        )
        if (!assigned.ok) {
          rowIssues.push({ field: 'assignedToUserSlug', message: assigned.message })
        }
      }

      if (base.serialNumber != null) {
        const batchKey = `${target.ownerOrgId}:${base.serialNumber}`
        const earlier = batchSerials.get(batchKey)
        if (earlier != null) {
          duplicateCandidates.push({
            slug: `batch-row-${earlier}`,
            name: `Row ${earlier + 1} (same serial in this batch)`,
            reason: 'serialNumber',
          })
        } else {
          batchSerials.set(batchKey, i)
        }

        const dup = await dataSource.getRepository(Equipment).find({
          where: {
            orgId: target.ownerOrgId,
            serialNumber: base.serialNumber,
            deactivatedAt: IsNull(),
          },
          select: ['slug', 'make', 'model', 'serialNumber'],
          take: 5,
        })
        for (const d of dup) {
          duplicateCandidates.push({
            slug: d.slug,
            name: [d.make, d.model, d.serialNumber].filter(Boolean).join(' ') || d.slug,
            reason: 'serialNumber',
          })
        }
      }

      if (rowIssues.length === 0) {
        normalized = { ...base, locationIds, locationSlugs }
      }
    }

    prepared.push({
      rowIndex: i,
      changedFields,
      issues: rowIssues,
      normalized,
      duplicateCandidates,
      target,
    })
  }

  const rowResults: ImportRowResult[] = prepared.map((p) => {
    const status =
      p.issues.length > 0 ? 'error' : p.duplicateCandidates.length > 0 ? 'duplicate' : 'ok'
    let normalizedOut: Record<string, unknown> | null = null
    if (p.normalized != null) {
      const { providedKeys, ...rest } = p.normalized
      normalizedOut = { ...rest, providedKeys: [...providedKeys] }
    }
    return {
      rowIndex: p.rowIndex,
      status,
      normalized: normalizedOut,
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
      }
      continue
    }

    if (action.action === 'skip') {
      skipped++
      rowResults[p.rowIndex] = { ...rowResults[p.rowIndex]!, action: 'skip' }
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
    const categoryDef = EQUIPMENT_CATEGORY_BY_KEY.get(n.category)
    const typeCode = equipmentTypeCode(n.category, n.equipmentType)
    if (categoryDef == null || typeCode == null) {
      rowResults[p.rowIndex] = {
        ...rowResults[p.rowIndex]!,
        status: 'error',
        action: action.action,
        issues: [...p.issues, { field: 'equipmentType', message: 'invalid category or type' }],
      }
      continue
    }

    const conditionCode =
      n.condition != null ? (EQUIPMENT_CONDITION_BY_KEY.get(n.condition)?.code ?? null) : null

    let assignedUserId: number | null = null
    if (action.action === 'create' || n.providedKeys.has('assignedToUserSlug')) {
      const assigned = await resolveAssignedUserIdQuiet(
        dataSource,
        p.target.ownerOrgId,
        n.assignedToUserSlug,
      )
      if (!assigned.ok) {
        rowResults[p.rowIndex] = {
          ...rowResults[p.rowIndex]!,
          status: 'error',
          action: action.action,
          issues: [...p.issues, { field: 'assignedToUserSlug', message: assigned.message }],
        }
        continue
      }
      assignedUserId = assigned.userId
    }

    if (action.action === 'create') {
      try {
        const saved = await dataSource.transaction(async (em) => {
          const repo = em.getRepository(Equipment)
          const row = repo.create({
            orgId: p.target.ownerOrgId,
            category: categoryDef.code,
            equipmentType: typeCode,
            make: n.make,
            model: n.model,
            serialNumber: n.serialNumber,
            purchaseCostCents: n.purchaseCostCents,
            currentValueCents: n.currentValueCents,
            purchaseDate: n.purchaseDate,
            warrantyExpiration: n.warrantyExpiration,
            condition: conditionCode,
            isSpare: n.isSpare,
            notes: n.notes,
            calibrationDate: n.calibrationDate,
            calibrationDueDate: n.calibrationDueDate,
            assignedToUserId: assignedUserId,
            deactivatedAt: null,
          })
          const createdRow = await repo.save(row)
          if (n.providedKeys.has('locations') && n.locationRefs.length > 0) {
            await replaceLocations(em, createdRow.id, n.locationIds)
          }
          return createdRow
        })
        created++
        if (auditLog) {
          await auditLog.log(
            {
              action: 'EQUIPMENT_CREATED',
              resourceType: 'equipment',
              resourceId: saved.id,
              details: {
                source: 'import',
                importBatchId,
                slug: saved.slug,
                category: n.category,
                equipmentType: n.equipmentType,
                ownerOrgSlug: p.target.ownerOrgSlug,
                targetPracticeSlug: n.practice ?? body.ownerPracticeSlug ?? null,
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
              { field: 'slug', message: 'could not allocate unique slug; retry' },
            ],
          }
          continue
        }
        throw e
      }
      continue
    }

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
      const saved = await dataSource.transaction(async (em) => {
        const repo = em.getRepository(Equipment)
        const row = await repo.findOne({
          where: {
            slug: targetSlug,
            orgId: p.target.ownerOrgId,
            deactivatedAt: IsNull(),
          },
        })
        if (row == null) return null
        const changed: string[] = []
        const pk = n.providedKeys

        row.category = categoryDef.code
        row.equipmentType = typeCode
        changed.push('category', 'equipmentType')

        if (pk.has('make')) {
          row.make = n.make
          changed.push('make')
        }
        if (pk.has('model')) {
          row.model = n.model
          changed.push('model')
        }
        if (pk.has('serialNumber')) {
          row.serialNumber = n.serialNumber
          changed.push('serialNumber')
        }
        if (pk.has('purchaseCost')) {
          row.purchaseCostCents = n.purchaseCostCents
          changed.push('purchaseCostCents')
        }
        if (pk.has('currentValue')) {
          row.currentValueCents = n.currentValueCents
          changed.push('currentValueCents')
        }
        if (pk.has('purchaseDate')) {
          row.purchaseDate = n.purchaseDate
          changed.push('purchaseDate')
        }
        if (pk.has('warrantyExpiration')) {
          row.warrantyExpiration = n.warrantyExpiration
          changed.push('warrantyExpiration')
        }
        if (pk.has('condition')) {
          row.condition = conditionCode
          changed.push('condition')
        }
        if (pk.has('isSpare')) {
          row.isSpare = n.isSpare
          changed.push('isSpare')
        }
        if (pk.has('notes')) {
          row.notes = n.notes
          changed.push('notes')
        }
        if (pk.has('calibrationDate')) {
          row.calibrationDate = n.calibrationDate
          changed.push('calibrationDate')
        }
        if (pk.has('calibrationDueDate')) {
          row.calibrationDueDate = n.calibrationDueDate
          changed.push('calibrationDueDate')
        }
        if (pk.has('assignedToUserSlug')) {
          row.assignedToUserId = assignedUserId
          changed.push('assignedToUserSlug')
        }

        await repo.save(row)

        // Only replace when locations column provided with at least one ref.
        // Empty / unmapped locations → leave existing links unchanged.
        if (pk.has('locations') && n.locationRefs.length > 0) {
          await replaceLocations(em, row.id, n.locationIds)
          changed.push('locations')
        }
        return { row, changed }
      })

      if (saved == null) {
        rowResults[p.rowIndex] = {
          ...rowResults[p.rowIndex]!,
          status: 'error',
          action: 'update',
          issues: [
            ...p.issues,
            { field: 'targetSlug', message: `Equipment not found: ${targetSlug}` },
          ],
        }
        continue
      }

      updated++
      if (auditLog && saved.changed.length > 0) {
        await auditLog.log(
          {
            action: 'EQUIPMENT_UPDATED',
            resourceType: 'equipment',
            resourceId: saved.row.id,
            details: {
              source: 'import',
              importBatchId,
              slug: saved.row.slug,
              changed: saved.changed,
            },
          },
          principal,
        )
      }
      rowResults[p.rowIndex] = {
        ...rowResults[p.rowIndex]!,
        status: 'ok',
        slug: saved.row.slug,
        action: 'update',
        duplicateCandidates: [],
      }
    } catch (e) {
      if (isMysqlDuplicateKeyError(e)) {
        rowResults[p.rowIndex] = {
          ...rowResults[p.rowIndex]!,
          status: 'error',
          action: 'update',
          issues: [...p.issues, { field: '_db', message: 'duplicate key conflict' }],
        }
        continue
      }
      throw e
    }
  }

  if (auditLog) {
    await auditLog.log(
      {
        action: 'EQUIPMENT_IMPORT_COMMITTED',
        resourceType: 'equipment',
        resourceId: 0,
        details: {
          source: 'import',
          importBatchId,
          created,
          updated,
          skipped,
          error: rowResults.filter((r) => r.status === 'error').length,
          total: rowResults.length,
        },
      },
      principal,
    )
  }

  return {
    importBatchId,
    dryRun: false,
    rows: rowResults,
    summary: {
      ...summarize(rowResults),
      created,
      updated,
      skipped,
    },
  }
}
