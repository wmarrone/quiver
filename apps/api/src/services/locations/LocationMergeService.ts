import type { DataSource, EntityTarget, ObjectLiteral } from 'typeorm'
import { In, IsNull } from 'typeorm'
import {
  CDR_IMPORT_MECHANISM_BY_KEY,
  DOCUMENT_HOST_TYPE_BY_KEY,
  EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY,
} from '@quiver/types'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrPayment } from '../../entities/CdrPayment'
import { CdrVisit } from '../../entities/CdrVisit'
import { Document } from '../../entities/Document'
import { EquipmentLocation } from '../../entities/EquipmentLocation'
import { ExternalCredential } from '../../entities/ExternalCredential'
import { Location } from '../../entities/Location'
import { LocationEhrLink } from '../../entities/LocationEhrLink'
import { LocationHours } from '../../entities/LocationHours'
import { LocationTagAssignment } from '../../entities/LocationTagAssignment'
import { OperatingUnitMemberLocation } from '../../entities/OperatingUnitMemberLocation'
import { OpsLicense } from '../../entities/OpsLicense'
import { OpsLicenseLocation } from '../../entities/OpsLicenseLocation'
import type { Org } from '../../entities/Org'
import { UserLocation } from '../../entities/UserLocation'
import { VcpPlanUnit } from '../../entities/VcpPlanUnit'
import { VendorContract } from '../../entities/VendorContract'
import { VendorContractLocation } from '../../entities/VendorContractLocation'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import {
  assertAcceptingNewIngest,
  assertNoRunningIngestForOrg,
} from '../cdr/ingestRunRegistry'
import { launchAttendedIngestWork, type AttendedIngestLease } from '../cdr/orgIngestLease'

const CHUNK = 500

export class LocationMergeLaunchError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LocationMergeLaunchError'
  }
}

export type LocationMergeCounts = Record<string, number>

export class LocationMergeService {
  constructor(private readonly dataSource: DataSource) {}

  async launchMerge(opts: {
    org: Org
    source: Location
    survivor: Location
    actorUserId: number | null
  }): Promise<{ runSlug: string }> {
    this.assertLaunchAllowed(opts.org, opts.source, opts.survivor)
    await this.assertNoSamePlanVcpUnits(opts.source.id, opts.survivor.id)

    assertAcceptingNewIngest()
    await assertNoRunningIngestForOrg(this.dataSource, opts.org.id)

    const runRepo = this.dataSource.getRepository(CdrIngestionRun)
    const run = await launchAttendedIngestWork({
      dataSource: this.dataSource,
      orgId: opts.org.id,
      createRun: async () => {
        const created = runRepo.create({
          orgId: opts.org.id,
          ehrSystem: opts.org.ehrSystem,
          importMechanism: CDR_IMPORT_MECHANISM_BY_KEY.get('location_merge')!.code,
          sourceRef: 'location-merge',
          actorUserId: opts.actorUserId,
          startedAt: new Date(),
          status: 'running',
        })
        await runRepo.save(created)
        return created
      },
      awaitCompletion: false,
      work: (held, lease) =>
        this.executeMerge(opts.org, opts.source, opts.survivor, held as CdrIngestionRun, lease),
      onUnhandledError: (err) => {
        console.error('Location merge background failed', err)
      },
    })
    return { runSlug: (run as CdrIngestionRun).slug }
  }

  private assertLaunchAllowed(org: Org, source: Location, survivor: Location): void {
    if (source.orgId !== org.id || survivor.orgId !== org.id) {
      throw new LocationMergeLaunchError('Locations must belong to the same organization')
    }
    if (source.id === survivor.id) {
      throw new LocationMergeLaunchError('Source and survivor must be different locations')
    }
    if (survivor.deactivatedAt != null) {
      throw new LocationMergeLaunchError('Survivor location must be active')
    }
  }

  private async assertNoSamePlanVcpUnits(sourceId: number, survivorId: number): Promise<void> {
    const units = await this.dataSource.getRepository(VcpPlanUnit).find({
      where: [
        { locationId: sourceId, deactivatedAt: IsNull() },
        { locationId: survivorId, deactivatedAt: IsNull() },
      ],
    })
    const sourcePlans = new Set(
      units.filter((u) => u.locationId === sourceId).map((u) => u.planId),
    )
    if (units.some((u) => u.locationId === survivorId && sourcePlans.has(u.planId))) {
      throw new LocationMergeLaunchError(
        'Both locations are units on the same VCP plan; unbind one first',
      )
    }
  }

  private async executeMerge(
    org: Org,
    source: Location,
    survivor: Location,
    run: CdrIngestionRun,
    lease: AttendedIngestLease,
  ): Promise<void> {
    const counts: LocationMergeCounts = {}
    try {
      counts.cdr_visit = await this.chunkRepoint(
        CdrVisit,
        'locationId',
        source.id,
        survivor.id,
        lease,
      )
      counts.cdr_invoice = await this.chunkRepoint(
        CdrInvoice,
        'locationId',
        source.id,
        survivor.id,
        lease,
      )
      counts.cdr_payment = await this.chunkRepoint(
        CdrPayment,
        'locationId',
        source.id,
        survivor.id,
        lease,
      )
      counts.location_ehr_link = await this.mergeEhrLinks(source.id, survivor.id, lease)
      counts.user_location = await this.unionComposite(
        UserLocation,
        'userId',
        source.id,
        survivor.id,
      )
      counts.equipment_location = await this.unionComposite(
        EquipmentLocation,
        'equipmentId',
        source.id,
        survivor.id,
      )
      counts.vendor_contract_location = await this.unionComposite(
        VendorContractLocation,
        'vendorContractId',
        source.id,
        survivor.id,
      )
      counts.ops_license_location = await this.unionComposite(
        OpsLicenseLocation,
        'opsLicenseId',
        source.id,
        survivor.id,
      )
      counts.location_tag_assignment = await this.unionComposite(
        LocationTagAssignment,
        'locationTagId',
        source.id,
        survivor.id,
      )
      counts.location_hours = await this.dropSourceHours(source.id)
      counts.document = await this.repointDocuments(org.id, source.id, survivor.id, lease)
      counts.external_credential = await this.repointCredentials(org.id, source.id, survivor.id)
      counts.vendor_contract = await this.repointNullableLocation(VendorContract, source.id, survivor.id)
      counts.ops_license = await this.repointNullableLocation(OpsLicense, source.id, survivor.id)
      counts.operating_unit_member_location = await this.keepSurvivorMember(source.id, survivor.id)
      if (
        source.internalCode != null &&
        survivor.internalCode != null &&
        source.internalCode === survivor.internalCode
      ) {
        source.internalCode = null
      }
      source.deactivatedAt = new Date()
      await this.dataSource.getRepository(Location).save(source)
      counts.location_deactivated = 1

      await this.dataSource.getRepository(CdrIngestionRun).update(run.id, {
        finishedAt: new Date(),
        status: 'succeeded',
        recordsWritten: Object.values(counts).reduce((a, b) => a + b, 0),
        errorsSummary: { sourceRef: 'location-merge', row_counts: counts },
      })
      await appendAuditEvent(this.dataSource, {
        action: 'LOCATION_MERGED',
        actorUserId: run.actorUserId,
        actorOrgId: org.id,
        effectiveOrgId: org.id,
        resourceType: 'location',
        resourceId: survivor.id,
        details: {
          sourceSlug: source.slug,
          survivorSlug: survivor.slug,
          rowCounts: counts,
        },
        ipAddress: '127.0.0.1',
        requestPath: '/api/orgs/locations/merge',
        requestMethod: 'POST',
      })
    } catch (e) {
      await this.dataSource.getRepository(CdrIngestionRun).update(run.id, {
        finishedAt: new Date(),
        status: 'failed',
        errorsSummary: {
          fatal: e instanceof Error ? e.message : String(e),
          sourceRef: 'location-merge',
        },
      })
      throw e
    }
  }

  private async chunkRepoint(
    entity: EntityTarget<ObjectLiteral>,
    field: 'locationId',
    sourceId: number,
    survivorId: number,
    lease: AttendedIngestLease,
  ): Promise<number> {
    const repo = this.dataSource.getRepository(entity)
    let moved = 0
    for (;;) {
      const rows = await repo.find({
        where: { [field]: sourceId } as object,
        select: ['id'],
        take: CHUNK,
      })
      if (rows.length === 0) break
      const ids = rows.map((r) => (r as { id: string | number }).id)
      await repo.update({ id: In(ids) } as object, { [field]: survivorId } as object)
      moved += ids.length
      await lease.renew()
    }
    return moved
  }

  private async mergeEhrLinks(
    sourceId: number,
    survivorId: number,
    lease: AttendedIngestLease,
  ): Promise<number> {
    const repo = this.dataSource.getRepository(LocationEhrLink)
    const sourceLinks = await repo.find({ where: { locationId: sourceId } })
    let changed = 0
    for (const link of sourceLinks) {
      const survivorHas = await repo.findOne({
        where: {
          orgId: link.orgId,
          ehrSystem: link.ehrSystem,
          ehrId: link.ehrId,
          locationId: survivorId,
        },
      })
      if (survivorHas != null) {
        await repo.remove(link)
      } else {
        link.locationId = survivorId
        await repo.save(link)
      }
      changed++
      await lease.renew()
    }
    return changed
  }

  private async unionComposite(
    entity: EntityTarget<ObjectLiteral>,
    ownerField: string,
    sourceId: number,
    survivorId: number,
  ): Promise<number> {
    const repo = this.dataSource.getRepository(entity)
    const sourceRows = await repo.find({ where: { locationId: sourceId } as object })
    const survivorRows = await repo.find({ where: { locationId: survivorId } as object })
    const survivorKeys = new Set(
      survivorRows.map((r) => String((r as Record<string, unknown>)[ownerField])),
    )
    let moved = 0
    for (const row of sourceRows) {
      const key = String((row as Record<string, unknown>)[ownerField])
      if (survivorKeys.has(key)) {
        await repo.remove(row)
      } else {
        ;(row as Record<string, unknown>).locationId = survivorId
        await repo.save(row)
        moved++
      }
    }
    return moved
  }

  private async dropSourceHours(sourceId: number): Promise<number> {
    const repo = this.dataSource.getRepository(LocationHours)
    const rows = await repo.find({ where: { locationId: sourceId } })
    if (rows.length === 0) return 0
    await repo.remove(rows)
    return rows.length
  }

  private async repointDocuments(
    orgId: number,
    sourceId: number,
    survivorId: number,
    lease: AttendedIngestLease,
  ): Promise<number> {
    const hostType = DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code
    const repo = this.dataSource.getRepository(Document)
    let moved = 0
    for (;;) {
      const rows = await repo.find({
        where: { orgId, hostType, hostId: sourceId },
        take: CHUNK,
      })
      if (rows.length === 0) break
      const ids = rows.map((r) => r.id)
      await repo.update({ id: In(ids) }, { hostId: survivorId })
      moved += ids.length
      await lease.renew()
    }
    return moved
  }

  private async repointCredentials(
    orgId: number,
    sourceId: number,
    survivorId: number,
  ): Promise<number> {
    const hostType = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get('location')!.code
    const result = await this.dataSource
      .getRepository(ExternalCredential)
      .update({ orgId, hostType, hostId: sourceId }, { hostId: survivorId })
    return result.affected ?? 0
  }

  private async repointNullableLocation(
    entity: EntityTarget<ObjectLiteral>,
    sourceId: number,
    survivorId: number,
  ): Promise<number> {
    const result = await this.dataSource
      .getRepository(entity)
      .update({ locationId: sourceId } as object, { locationId: survivorId } as object)
    return result.affected ?? 0
  }

  private async keepSurvivorMember(sourceId: number, survivorId: number): Promise<number> {
    const repo = this.dataSource.getRepository(OperatingUnitMemberLocation)
    const sourceRows = await repo.find({ where: { locationId: sourceId } })
    const survivorRows = await repo.find({ where: { locationId: survivorId } })
    if (sourceRows.length === 0) return 0
    if (survivorRows.length > 0) {
      await repo.remove(sourceRows)
      return sourceRows.length
    }
    for (const row of sourceRows) {
      row.locationId = survivorId
      await repo.save(row)
    }
    return sourceRows.length
  }
}

export async function loadMergeRun(
  dataSource: DataSource,
  orgId: number,
  runSlug: string,
): Promise<CdrIngestionRun | null> {
  const mergeCode = CDR_IMPORT_MECHANISM_BY_KEY.get('location_merge')!.code
  return dataSource.getRepository(CdrIngestionRun).findOne({
    where: { orgId, slug: runSlug, importMechanism: mergeCode },
  })
}
