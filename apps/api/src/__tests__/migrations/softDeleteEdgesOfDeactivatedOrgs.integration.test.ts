import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { SoftDeleteEdgesOfDeactivatedOrgs1745645100126 } from '../../migrations/1745645100126-SoftDeleteEdgesOfDeactivatedOrgs'
import {
  ORG_RELATIONSHIP_EDGE_BACKFILL_ACTOR,
  emptyEdgeDeactivationCounts,
} from '../../services/orgRelationships/edgeDeactivationCounts'
import { CrossOrgAccessResolver } from '../../services/authz/CrossOrgAccessResolver'
import { resolveOpsScope } from '../../services/operational/resolveOpsScope'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

async function saveOrg(name: string, type: number, deactivatedAt: Date | null): Promise<Org> {
  const org = new Org()
  org.name = name
  org.type = type
  org.isHipaaCe = false
  org.isPracticeGroup = false
  org.deactivatedAt = deactivatedAt
  return AppDataSource.getRepository(Org).save(org)
}

async function saveEdge(
  sourceOrgId: number,
  targetOrgId: number,
  context: number,
  deactivatedAt: Date | null,
): Promise<OrgRelationship> {
  const edge = new OrgRelationship()
  edge.sourceOrgId = sourceOrgId
  edge.targetOrgId = targetOrgId
  edge.context = context
  edge.isHipaaBa = false
  edge.deactivatedAt = deactivatedAt
  return AppDataSource.getRepository(OrgRelationship).save(edge)
}

describeOrSkip(
  'SoftDeleteEdgesOfDeactivatedOrgs migration (set QUIVER_INTEGRATION_DB=1, MySQL required)',
  () => {
    beforeAll(async () => {
      if (!AppDataSource.isInitialized) {
        await AppDataSource.initialize()
      }
      await AppDataSource.runMigrations()
    })

    afterAll(async () => {
      if (AppDataSource.isInitialized) {
        await AppDataSource.destroy()
      }
    })

    it('backfills every active edge on a deactivated org, records counts, and stays off after reactivation', async () => {
      const network = await saveOrg(`Backfill net ${generateSlug()}`, 1, null)
      const practice = await saveOrg(`Backfill practice ${generateSlug()}`, 2, null)
      const dead = await saveOrg(
        `Backfill dead ${generateSlug()}`,
        2,
        new Date('2020-01-01T00:00:00.000Z'),
      )
      const liveEdge = await saveEdge(network.id, practice.id, 0, null)
      const incoming = await saveEdge(network.id, dead.id, 0, null)
      const outgoing = await saveEdge(dead.id, network.id, 1, null)
      const alreadyOff = await saveEdge(
        network.id,
        practice.id,
        7,
        new Date('2019-06-01T00:00:00.000Z'),
      )
      const alreadyOffAt = (
        await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({ id: alreadyOff.id })
      ).deactivatedAt

      const before = (await AppDataSource.query(
        `SELECT r.context AS context, COUNT(*) AS cnt
         FROM org_relationship r
         INNER JOIN org s ON s.id = r.source_org_id
         INNER JOIN org t ON t.id = r.target_org_id
         WHERE r.deactivated_at IS NULL
           AND (s.deactivated_at IS NOT NULL OR t.deactivated_at IS NOT NULL)
         GROUP BY r.context`,
      )) as Array<{ context: number; cnt: number | string }>
      const expected = emptyEdgeDeactivationCounts()
      for (const row of before) {
        expected[String(row.context)] = Number(row.cnt)
      }
      const touched = (await AppDataSource.query(
        `SELECT DISTINCT o.id AS id
         FROM org o
         WHERE o.deactivated_at IS NOT NULL
           AND (
             EXISTS (
               SELECT 1 FROM org_relationship r
               WHERE r.deactivated_at IS NULL AND r.source_org_id = o.id
             )
             OR EXISTS (
               SELECT 1 FROM org_relationship r
               WHERE r.deactivated_at IS NULL AND r.target_org_id = o.id
             )
           )`,
      )) as Array<{ id: number }>
      const touchedIds = touched.map((row) => Number(row.id))
      expect(touchedIds).toContain(dead.id)
      expect(touchedIds).not.toContain(network.id)
      expect(touchedIds).not.toContain(practice.id)
      expect(expected['0']).toBeGreaterThanOrEqual(1)
      expect(expected['1']).toBeGreaterThanOrEqual(1)

      const auditsBefore = await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'ORG_RELATIONSHIP_EDGE_BACKFILL' },
      })

      const qr = AppDataSource.createQueryRunner()
      await qr.connect()
      try {
        await new SoftDeleteEdgesOfDeactivatedOrgs1745645100126().up(qr)
      } finally {
        await qr.release()
      }

      const incomingAfter = await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({
        id: incoming.id,
      })
      const outgoingAfter = await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({
        id: outgoing.id,
      })
      const liveAfter = await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({
        id: liveEdge.id,
      })
      const alreadyAfter = await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({
        id: alreadyOff.id,
      })
      expect(incomingAfter.deactivatedAt).not.toBeNull()
      expect(outgoingAfter.deactivatedAt).not.toBeNull()
      expect(liveAfter.deactivatedAt).toBeNull()
      expect(alreadyAfter.deactivatedAt?.getTime()).toBe(alreadyOffAt?.getTime())

      const [left] = (await AppDataSource.query(
        `SELECT COUNT(*) AS remaining
         FROM org_relationship r
         INNER JOIN org s ON s.id = r.source_org_id
         INNER JOIN org t ON t.id = r.target_org_id
         WHERE r.deactivated_at IS NULL
           AND (s.deactivated_at IS NOT NULL OR t.deactivated_at IS NOT NULL)`,
      )) as [{ remaining: number | string }]
      expect(Number(left.remaining)).toBe(0)

      const audits = await AppDataSource.getRepository(AuditLog).find({
        where: { action: 'ORG_RELATIONSHIP_EDGE_BACKFILL' },
        order: { id: 'DESC' },
        take: 1,
      })
      expect(audits).toHaveLength(1)
      const details = audits[0].details as {
        edgesDeactivated: Record<string, number>
        orgsTouched: number
        systemActor: string
      }
      expect(details.edgesDeactivated).toEqual(expected)
      expect(details.orgsTouched).toBe(touchedIds.length)
      expect(details.systemActor).toBe(ORG_RELATIONSHIP_EDGE_BACKFILL_ACTOR)
      expect(JSON.stringify(details)).not.toContain(incoming.slug)
      const auditCount = await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'ORG_RELATIONSHIP_EDGE_BACKFILL' },
      })
      expect(auditCount).toBe(auditsBefore + 1)

      const stamped = incomingAfter.deactivatedAt?.getTime()
      const again = AppDataSource.createQueryRunner()
      await again.connect()
      try {
        await new SoftDeleteEdgesOfDeactivatedOrgs1745645100126().up(again)
      } finally {
        await again.release()
      }
      const incomingSecond = await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({
        id: incoming.id,
      })
      expect(incomingSecond.deactivatedAt?.getTime()).toBe(stamped)
      const auditCountAfter = await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'ORG_RELATIONSHIP_EDGE_BACKFILL' },
      })
      expect(auditCountAfter).toBe(auditCount)

      dead.deactivatedAt = null
      await AppDataSource.getRepository(Org).save(dead)
      const afterRevive = await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({
        id: incoming.id,
      })
      expect(afterRevive.deactivatedAt).not.toBeNull()
      const scope = await resolveOpsScope(AppDataSource, network.id)
      expect(scope?.scopeOrgIds).not.toContain(dead.id)
      const grants = await new CrossOrgAccessResolver(AppDataSource).resolveAccess(
        network.id,
        dead.id,
        { isAdmin: true, isPlatformAdmin: false },
      )
      expect(grants).toEqual([])
    })
  },
)
