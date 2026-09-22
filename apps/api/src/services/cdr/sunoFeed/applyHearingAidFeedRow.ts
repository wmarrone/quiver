import type { EntityManager } from 'typeorm'
import { SUNO_HEARING_AID_FEED_CAPTURE_KIND } from '@quiver/types'
import { CdrInvoice } from '../../../entities/CdrInvoice'
import { CdrLineItem } from '../../../entities/CdrLineItem'
import { CdrPatientDevice } from '../../../entities/CdrPatientDevice'
import { upsertCdrSourceCapture } from '../CdrCaptureUpsert'
import { CDR_PATIENT_DEVICE_CSV_OWNED_KEYS } from './deviceCsvOwnedKeys'
import type { HearingAidFeedProjected } from './projectHearingAidFeed'

export async function resolveInvoiceIdForOrg(
  manager: EntityManager,
  orgId: number,
  ehrSystem: number,
  saleEhrId: string,
): Promise<string | null> {
  const row = await manager.getRepository(CdrInvoice).findOne({
    where: { orgId, ehrSystem, ehrId: saleEhrId },
    select: { id: true },
  })
  return row?.id ?? null
}

export async function resolveLineItemIdForOrg(
  manager: EntityManager,
  orgId: number,
  ehrSystem: number,
  saleItemEhrId: string,
): Promise<string | null> {
  const row = await manager.getRepository(CdrLineItem).findOne({
    where: { orgId, ehrSystem, ehrId: saleItemEhrId },
    select: { id: true },
  })
  return row?.id ?? null
}

function uniqueColumnPatch(
  incoming: HearingAidFeedProjected,
  invoiceId: string | null,
  lineItemId: string | null,
): Partial<CdrPatientDevice> {
  const patch: Partial<CdrPatientDevice> = {}
  for (const key of CDR_PATIENT_DEVICE_CSV_OWNED_KEYS) {
    if (key === 'invoiceId' || key === 'lineItemId') continue
    if (incoming[key] !== undefined) {
      ;(patch as Record<string, unknown>)[key] = incoming[key]
    }
  }
  const bothIdsEmpty = incoming.saleEhrId == null && incoming.saleItemEhrId == null
  if (incoming.saleEhrId != null) patch.invoiceId = invoiceId
  else if (bothIdsEmpty) patch.invoiceId = null
  if (incoming.saleItemEhrId != null) patch.lineItemId = lineItemId
  else if (bothIdsEmpty) patch.lineItemId = null
  return patch
}

export async function applyHearingAidFeedRow(opts: {
  manager: EntityManager
  orgId: number
  ehrSystem: number
  runId: string
  patientId: number
  invoiceId: string | null
  lineItemId: string | null
  hash: { hex: string; hashVersion: number }
  rawPayload: Record<string, string>
  incoming: HearingAidFeedProjected
}): Promise<{ wasNewCapture: boolean; applied: boolean }> {
  const ehrId = opts.incoming.ehrId
  const capture = await upsertCdrSourceCapture(opts.manager, {
    orgId: opts.orgId,
    ehrSystem: opts.ehrSystem,
    ehrRecordKind: SUNO_HEARING_AID_FEED_CAPTURE_KIND,
    ehrRecordId: ehrId,
    payloadHash: opts.hash.hex,
    hashVersion: opts.hash.hashVersion,
    rawPayload: opts.rawPayload,
    runId: opts.runId,
  })
  if (!capture.wasNew) {
    return { wasNewCapture: false, applied: false }
  }

  const repo = opts.manager.getRepository(CdrPatientDevice)
  const existing = await repo.findOne({
    where: { orgId: opts.orgId, ehrSystem: opts.ehrSystem, ehrId },
  })
  const patch = uniqueColumnPatch(opts.incoming, opts.invoiceId, opts.lineItemId)

  if (existing != null) {
    Object.assign(existing, patch)
    await repo.save(existing)
    return { wasNewCapture: true, applied: true }
  }

  const created = repo.create({
    ...patch,
    orgId: opts.orgId,
    ehrSystem: opts.ehrSystem,
    ehrId,
    patientId: opts.patientId,
    sourceCaptureId: capture.captureId,
  })
  await repo.save(created)
  return { wasNewCapture: true, applied: true }
}
