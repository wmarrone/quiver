import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { FeatureDefault } from '../../entities/FeatureDefault'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { RetireFranchiseAndBuyingGroup1745645100068 } from '../../migrations/1745645100068-RetireFranchiseAndBuyingGroup'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

describeOrSkip(
  'RetireFranchiseAndBuyingGroup migration (set QUIVER_INTEGRATION_DB=1, MySQL required)',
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

    it('soft-deletes retired edges, remaps leftover orgs, and backfills practice-group CE', async () => {
      const buying = new Org()
      buying.name = `Buying ${generateSlug()}`
      buying.type = 4
      buying.isHipaaCe = false
      buying.isPracticeGroup = false
      buying.deactivatedAt = null
      await AppDataSource.getRepository(Org).save(buying)

      const franchisor = new Org()
      franchisor.name = `Franchisor ${generateSlug()}`
      franchisor.type = 6
      franchisor.isHipaaCe = false
      franchisor.isPracticeGroup = false
      franchisor.deactivatedAt = null
      await AppDataSource.getRepository(Org).save(franchisor)

      const pg = new Org()
      pg.name = `PG ${generateSlug()}`
      pg.type = 1
      pg.isHipaaCe = false
      pg.isPracticeGroup = true
      pg.deactivatedAt = null
      await AppDataSource.getRepository(Org).save(pg)

      const edge = new OrgRelationship()
      edge.sourceOrgId = buying.id
      edge.targetOrgId = franchisor.id
      edge.context = 1
      edge.isHipaaBa = false
      edge.deactivatedAt = null
      edge.metadata = null
      await AppDataSource.getRepository(OrgRelationship).save(edge)

      const def = new FeatureDefault()
      def.orgType = 4
      def.roleKey = 'org_admin'
      def.featureKey = `retire-test.${generateSlug()}`
      def.enabled = true
      await AppDataSource.getRepository(FeatureDefault).save(def)

      const qr = AppDataSource.createQueryRunner()
      await qr.connect()
      try {
        await new RetireFranchiseAndBuyingGroup1745645100068().up(qr)
      } finally {
        await qr.release()
      }

      const remappedBuying = await AppDataSource.getRepository(Org).findOneByOrFail({ id: buying.id })
      const remappedFranchisor = await AppDataSource.getRepository(Org).findOneByOrFail({
        id: franchisor.id,
      })
      expect(remappedBuying.type).toBe(1)
      expect(remappedFranchisor.type).toBe(1)

      const soft = await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({ id: edge.id })
      expect(soft.deactivatedAt).not.toBeNull()

      const ce = await AppDataSource.getRepository(Org).findOneByOrFail({ id: pg.id })
      expect(ce.isHipaaCe).toBe(true)

      const leftoverDef = await AppDataSource.getRepository(FeatureDefault).findOne({
        where: { id: def.id },
      })
      expect(leftoverDef).toBeNull()
    })
  },
)
