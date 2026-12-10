import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { VendorContract } from '../../entities/VendorContract'
import { VendorContractRentStep } from '../../entities/VendorContractRentStep'
import type { Principal } from '../../types/principal'
import {
  adminPrincipal,
  closeIntegrationDb,
  linkPortfolio,
  makeOrg,
  makeTestApp,
  makeUser,
  makeVendor,
  networkType,
  openIntegrationDb,
  practiceType,
} from '../opsScope/opsScopeFixtures'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const TYPE_SENTENCE = "Remove the rent steps before changing this contract's type"
const FREQUENCY_SENTENCE =
  "Remove the rent steps before changing this contract's billing frequency or amount"
const ADD_SENTENCE =
  'Set the billing frequency to Monthly, Quarterly or Annual and enter a base rent greater than 0 before adding rent steps.'
const DATE_SENTENCE = 'Two active rent steps cannot share an effective date.'

describeOrSkip('vendor contract rent steps (set QUIVER_INTEGRATION_DB=1)', () => {
  let principal: Principal | undefined
  let opened = false
  const app = makeTestApp(() => principal)

  beforeAll(async () => {
    opened = await openIntegrationDb()
  })

  afterAll(async () => {
    await closeIntegrationDb(opened)
  })

  async function world(label: string) {
    const network = await makeOrg(`${label} network`, networkType, { isPracticeGroup: true })
    const practice = await makeOrg(`${label} practice`, practiceType)
    const other = await makeOrg(`${label} other`, practiceType)
    await linkPortfolio(network, practice)
    await linkPortfolio(network, other)
    const user = await makeUser(network, true)
    const vendor = await makeVendor(network, `${label} vendor`)
    principal = adminPrincipal(user.id, network)
    return { network, practice, other, vendor }
  }

  function createBody(
    vendorSlug: string,
    ownerPracticeSlug: string,
    extra: Record<string, unknown> = {},
  ) {
    return {
      scope: 'practice',
      ownerPracticeSlug,
      vendorSlug,
      contractType: 'rent',
      billingFrequency: 'monthly',
      amountCents: '100000',
      ...extra,
    }
  }

  async function latestAudit(resourceId: number) {
    return AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'VENDOR_CONTRACT_UPDATED', resourceId },
      order: { id: 'DESC' },
    })
  }

  it('QVR-200-AC1 stores steps, returns them sorted, and refuses a duplicate date', async () => {
    const { practice, vendor } = await world('Store')
    const created = await request(app)
      .post('/api/vendor-contracts')
      .send(
        createBody(vendor.slug, practice.slug, {
          steps: [
            { effectiveDate: '2026-12-15', amountCents: '120000', note: 'December' },
            { effectiveDate: '2026-09-01', amountCents: '110000' },
          ],
        }),
      )
    expect(created.status).toBe(201)
    expect(created.body.amountCents).toBe('100000')
    expect(created.body.steps.map((step: { effectiveDate: string }) => step.effectiveDate)).toEqual(
      ['2026-09-01', '2026-12-15'],
    )
    expect(created.body.steps[0]).toEqual({
      slug: created.body.steps[0].slug,
      effectiveDate: '2026-09-01',
      amountCents: '110000',
      note: null,
    })
    expect(created.body.steps[0]).not.toHaveProperty('orgId')
    expect(created.body.steps[0]).not.toHaveProperty('activeEffectiveDate')

    const listed = await request(app).get('/api/vendor-contracts')
    const row = listed.body.find((item: { slug: string }) => item.slug === created.body.slug)
    expect(row.steps).toHaveLength(2)

    const duplicate = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({
        steps: [
          { slug: created.body.steps[0].slug, effectiveDate: '2026-12-15', amountCents: '110000' },
          { slug: created.body.steps[1].slug, effectiveDate: '2026-12-15', amountCents: '120000' },
        ],
      })
    expect(duplicate.status).toBe(400)
    expect(duplicate.body.detail).toBe(DATE_SENTENCE)
    const stored = await AppDataSource.getRepository(VendorContractRentStep).find({
      where: { vendorContractId: created.body.id },
    })
    expect(stored.filter((step) => step.deactivatedAt == null)).toHaveLength(2)
  })

  it('QVR-200-AC3 and QVR-200-AC21 accept a clear and refuse a leftover step on type and frequency', async () => {
    const { practice, vendor } = await world('Clear')
    const created = await request(app)
      .post('/api/vendor-contracts')
      .send(
        createBody(vendor.slug, practice.slug, {
          steps: [{ effectiveDate: '2027-01-01', amountCents: '130000' }],
        }),
      )
    expect(created.status).toBe(201)
    const slug = created.body.slug as string
    const stepSlug = created.body.steps[0].slug as string

    const omittedType = await request(app)
      .patch(`/api/vendor-contracts/${slug}`)
      .send({ contractType: 'utilities' })
    expect(omittedType.status).toBe(400)
    expect(omittedType.body.detail).toBe(TYPE_SENTENCE)

    const listedType = await request(app)
      .patch(`/api/vendor-contracts/${slug}`)
      .send({
        contractType: 'utilities',
        steps: [{ slug: stepSlug, effectiveDate: '2027-01-01', amountCents: '130000' }],
      })
    expect(listedType.status).toBe(400)
    expect(listedType.body.detail).toBe(TYPE_SENTENCE)

    const clearedType = await request(app)
      .patch(`/api/vendor-contracts/${slug}`)
      .send({ contractType: 'utilities', steps: [] })
    expect(clearedType.status).toBe(200)
    expect(clearedType.body.contractType).toBe('utilities')
    expect(clearedType.body.steps).toEqual([])
    const typeAudit = await latestAudit(created.body.id)
    expect(typeAudit?.details.changed).toEqual(expect.arrayContaining(['contractType', 'steps']))
    expect(typeAudit?.details.stepSlugs).toEqual({
      added: [],
      updated: [],
      deactivated: [stepSlug],
    })
    expect(JSON.stringify(typeAudit?.details)).not.toContain('130000')

    const restored = await request(app)
      .patch(`/api/vendor-contracts/${slug}`)
      .send({
        contractType: 'rent',
        billingFrequency: 'monthly',
        amountCents: '100000',
        steps: [{ effectiveDate: '2027-02-01', amountCents: '140000' }],
      })
    expect(restored.status).toBe(200)
    const again = restored.body.steps[0].slug as string

    const recurring = await request(app)
      .patch(`/api/vendor-contracts/${slug}`)
      .send({
        billingFrequency: 'annual',
        steps: [{ slug: again, effectiveDate: '2027-02-01', amountCents: '140000' }],
      })
    expect(recurring.status).toBe(400)
    expect(recurring.body.detail).toBe(FREQUENCY_SENTENCE)

    const omittedFrequency = await request(app)
      .patch(`/api/vendor-contracts/${slug}`)
      .send({ billingFrequency: 'annual' })
    expect(omittedFrequency.status).toBe(400)
    expect(omittedFrequency.body.detail).toBe(FREQUENCY_SENTENCE)

    const clearedFrequency = await request(app)
      .patch(`/api/vendor-contracts/${slug}`)
      .send({ billingFrequency: 'annual', steps: [] })
    expect(clearedFrequency.status).toBe(200)
    expect(clearedFrequency.body.billingFrequency).toBe('annual')
    expect(clearedFrequency.body.steps).toEqual([])
    const frequencyAudit = await latestAudit(created.body.id)
    expect(frequencyAudit?.details.changed).toEqual(
      expect.arrayContaining(['billingFrequency', 'steps']),
    )
    const frequencySlugs = frequencyAudit?.details.stepSlugs as { deactivated: string[] }
    expect(frequencySlugs.deactivated).toEqual([again])
  })

  it('QVR-200-AC18 keeps the add-step sentence when a stored one-time step is sent back', async () => {
    const { practice, vendor } = await world('One time')
    const created = await request(app)
      .post('/api/vendor-contracts')
      .send(createBody(vendor.slug, practice.slug, { billingFrequency: 'one_time', steps: [] }))
    expect(created.status).toBe(201)
    const planted = new VendorContractRentStep()
    planted.slug = generateSlug()
    planted.orgId = practice.id
    planted.vendorContractId = created.body.id
    planted.effectiveDate = '2027-03-01'
    planted.amountCents = '90000'
    planted.note = null
    planted.deactivatedAt = null
    await AppDataSource.getRepository(VendorContractRentStep).save(planted)

    const resent = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({
        steps: [{ slug: planted.slug, effectiveDate: '2027-03-01', amountCents: '90000' }],
      })
    expect(resent.status).toBe(400)
    expect(resent.body.detail).toBe(ADD_SENTENCE)
  })

  it('QVR-200-AC10 and QVR-200-AC13 hide another org and move a deactivated step with the owner', async () => {
    const { practice, other, vendor } = await world('Move')
    const networkPrincipal = principal
    const created = await request(app)
      .post('/api/vendor-contracts')
      .send(
        createBody(vendor.slug, practice.slug, {
          steps: [
            { effectiveDate: '2027-04-01', amountCents: '150000' },
            { effectiveDate: '2027-05-01', amountCents: '160000' },
          ],
        }),
      )
    expect(created.status).toBe(201)
    const [keep, drop] = created.body.steps as { slug: string }[]
    const deactivated = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({
        steps: [{ slug: keep.slug, effectiveDate: '2027-04-01', amountCents: '150000' }],
      })
    expect(deactivated.status).toBe(200)
    expect(deactivated.body.steps).toHaveLength(1)

    const stranger = await makeUser(other, true)
    principal = adminPrincipal(stranger.id, other)
    const hidden = await request(app).get(`/api/vendor-contracts/${created.body.slug}`)
    expect(hidden.status).toBe(404)
    principal = networkPrincipal

    const moved = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({ scope: 'practice', ownerPracticeSlug: other.slug })
    expect(moved.status).toBe(200)
    expect(moved.body.steps).toEqual([
      expect.objectContaining({ slug: keep.slug, effectiveDate: '2027-04-01' }),
    ])
    const rows = await AppDataSource.getRepository(VendorContractRentStep).find({
      where: { vendorContractId: created.body.id },
    })
    expect(rows).toHaveLength(2)
    expect(rows.every((step) => step.orgId === other.id)).toBe(true)
    expect(moved.body.steps.some((step: { slug: string }) => step.slug === drop.slug)).toBe(false)
  })

  it('QVR-200-AC403 refuses a practice with no facilities grant and writes nothing', async () => {
    const practice = await makeOrg('No grant', practiceType, { featureKeys: [] })
    const user = await makeUser(practice, true)
    const vendor = await makeVendor(practice, 'No grant vendor')
    principal = adminPrincipal(user.id, practice)
    const denied = await request(app)
      .post('/api/vendor-contracts')
      .send({
        scope: 'practice',
        vendorSlug: vendor.slug,
        contractType: 'rent',
        steps: [{ effectiveDate: '2027-06-01', amountCents: '100' }],
      })
    expect(denied.status).toBe(403)
    expect(
      await AppDataSource.getRepository(VendorContract).count({ where: { orgId: practice.id } }),
    ).toBe(0)
  })
})
