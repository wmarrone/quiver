import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import {
  currentRent,
  generateSlug,
  nextRentStepDate,
  projectedAnnualSpendCents,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { VendorContract } from '../../entities/VendorContract'
import { Location } from '../../entities/Location'
import { VendorContractRentStep } from '../../entities/VendorContractRentStep'
import type { Principal } from '../../types/principal'
import {
  adminPrincipal,
  closeIntegrationDb,
  orgPrincipal,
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
const NOT_ON_CONTRACT = 'That rent step does not belong to this contract.'
const FACILITIES_SENTENCE =
  'Full access to the target practice is required to create or update operational records there'
const CLOCK = new Date('2026-06-15T12:00:00.000Z')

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
    const { network, practice, other, vendor } = await world('Move')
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
    const foreign = new VendorContractRentStep()
    foreign.slug = generateSlug()
    foreign.orgId = network.id
    foreign.vendorContractId = created.body.id
    foreign.effectiveDate = '2027-08-01'
    foreign.amountCents = '170000'
    foreign.note = null
    foreign.deactivatedAt = null
    await AppDataSource.getRepository(VendorContractRentStep).save(foreign)
    const visible = await request(app).get(`/api/vendor-contracts/${created.body.slug}`)
    expect(visible.status).toBe(200)
    const visibleSlugs = (visible.body.steps as { slug: string }[]).map((step) => step.slug)
    expect(visibleSlugs).not.toContain(foreign.slug)
    const listed = await request(app).get('/api/vendor-contracts')
    const listedRow = listed.body.find((item: { slug: string }) => item.slug === created.body.slug)
    expect((listedRow.steps as { slug: string }[]).map((step) => step.slug)).not.toContain(
      foreign.slug,
    )
    const named = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({
        steps: [{ slug: foreign.slug, effectiveDate: '2027-08-01', amountCents: '170000' }],
      })
    expect(named.status).toBe(400)
    expect(named.body.detail).toBe(NOT_ON_CONTRACT)
    const foreignAfter = await AppDataSource.getRepository(VendorContractRentStep).findOneByOrFail({
      slug: foreign.slug,
    })
    expect(foreignAfter.orgId).toBe(network.id)
    expect(foreignAfter.deactivatedAt).toBeNull()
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
    const belonging = rows.filter((step) => step.slug !== foreign.slug)
    expect(belonging).toHaveLength(2)
    expect(belonging.every((step) => step.orgId === other.id)).toBe(true)
    const foreignStayed = rows.find((step) => step.slug === foreign.slug)
    expect(foreignStayed?.orgId).toBe(network.id)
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
    expect(
      await AppDataSource.getRepository(VendorContractRentStep).count({
        where: { orgId: practice.id },
      }),
    ).toBe(0)
  })

  it('QVR-200-AC1 leaves renewal and auto-renew unchanged when steps are saved', async () => {
    const { practice, vendor } = await world('Renewal')
    const created = await request(app)
      .post('/api/vendor-contracts')
      .send(
        createBody(vendor.slug, practice.slug, {
          autoRenew: true,
          renewalDate: '2027-09-01',
          steps: [],
        }),
      )
    expect(created.status).toBe(201)
    const patched = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({
        steps: [
          { effectiveDate: '2027-01-01', amountCents: '120000' },
          { effectiveDate: '2028-01-01', amountCents: '130000' },
        ],
      })
    expect(patched.status).toBe(200)
    expect(patched.body.renewalDate).toBe('2027-09-01')
    expect(patched.body.autoRenew).toBe(true)
    expect(patched.body.amountCents).toBe('100000')
    const audit = await latestAudit(created.body.id)
    expect(audit?.details.changed).toEqual(['steps'])
    expect(JSON.stringify(audit?.details)).not.toContain('autoRenew')
  })

  it('QVR-200-AC4 refuses a step with no date or a non-positive amount and writes nothing', async () => {
    const { practice, vendor } = await world('Invalid step')
    for (const steps of [
      [{ amountCents: '120000' }],
      [{ effectiveDate: '2027-01-01' }],
      [{ effectiveDate: '2027-01-01', amountCents: '0' }],
      [{ effectiveDate: '2027-01-01', amountCents: '-1' }],
    ]) {
      const denied = await request(app)
        .post('/api/vendor-contracts')
        .send(createBody(vendor.slug, practice.slug, { steps }))
      expect(denied.status).toBe(400)
    }
    expect(
      await AppDataSource.getRepository(VendorContract).count({ where: { orgId: practice.id } }),
    ).toBe(0)
    const created = await request(app)
      .post('/api/vendor-contracts')
      .send(
        createBody(vendor.slug, practice.slug, {
          steps: [{ effectiveDate: '2027-01-01', amountCents: '120000' }],
        }),
      )
    expect(created.status).toBe(201)
    for (const steps of [
      [{ slug: created.body.steps[0].slug, amountCents: '130000' }],
      [{ slug: created.body.steps[0].slug, effectiveDate: '2027-02-01' }],
      [{ effectiveDate: '2027-03-01', amountCents: '0' }],
    ]) {
      const denied = await request(app)
        .patch(`/api/vendor-contracts/${created.body.slug}`)
        .send({ steps })
      expect(denied.status).toBe(400)
    }
    const rows = await AppDataSource.getRepository(VendorContractRentStep).find({
      where: { vendorContractId: created.body.id },
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]?.amountCents).toBe('120000')
    expect(rows[0]?.effectiveDate).toBe('2027-01-01')
  })

  it('QVR-200-AC6 audits a step amount change once and skips an identical resend', async () => {
    const { practice, vendor } = await world('Audit step')
    const created = await request(app)
      .post('/api/vendor-contracts')
      .send(
        createBody(vendor.slug, practice.slug, {
          steps: [{ effectiveDate: '2027-01-01', amountCents: '120000', note: 'January note' }],
        }),
      )
    expect(created.status).toBe(201)
    const stepSlug = created.body.steps[0].slug as string
    const changed = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({
        steps: [{ slug: stepSlug, effectiveDate: '2027-01-01', amountCents: '125000' }],
      })
    expect(changed.status).toBe(200)
    const audit = await latestAudit(created.body.id)
    expect(audit?.action).toBe('VENDOR_CONTRACT_UPDATED')
    expect(audit?.details.changed).toEqual(['steps'])
    expect(audit?.details.stepSlugs).toEqual({
      added: [],
      updated: [stepSlug],
      deactivated: [],
    })
    const text = JSON.stringify(audit?.details)
    expect(text).not.toContain('125000')
    expect(text).not.toContain('120000')
    expect(text).not.toContain('January note')
    expect(text).not.toContain('2027-01-01')
    const before = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'VENDOR_CONTRACT_UPDATED', resourceId: created.body.id },
    })
    const resent = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({
        steps: [{ slug: stepSlug, effectiveDate: '2027-01-01', amountCents: '125000' }],
      })
    expect(resent.status).toBe(200)
    expect(
      await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'VENDOR_CONTRACT_UPDATED', resourceId: created.body.id },
      }),
    ).toBe(before)
  })

  it('QVR-200-AC7 changes end, renewal, and auto-renew without touching steps', async () => {
    const { practice, vendor } = await world('Dates')
    const created = await request(app)
      .post('/api/vendor-contracts')
      .send(
        createBody(vendor.slug, practice.slug, {
          steps: [{ effectiveDate: '2027-01-01', amountCents: '120000', note: 'keep' }],
        }),
      )
    expect(created.status).toBe(201)
    const before = await AppDataSource.getRepository(VendorContractRentStep).findOneByOrFail({
      vendorContractId: created.body.id,
    })
    const patched = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({ endDate: '2028-01-01', renewalDate: '2027-09-01', autoRenew: true })
    expect(patched.status).toBe(200)
    expect(patched.body.endDate).toBe('2028-01-01')
    expect(patched.body.renewalDate).toBe('2027-09-01')
    expect(patched.body.autoRenew).toBe(true)
    const after = await AppDataSource.getRepository(VendorContractRentStep).findOneByOrFail({
      id: before.id,
    })
    expect(after.slug).toBe(before.slug)
    expect(after.effectiveDate).toBe(before.effectiveDate)
    expect(after.amountCents).toBe(before.amountCents)
    expect(after.note).toBe(before.note)
    expect(after.deactivatedAt).toBeNull()
  })

  it('QVR-200-AC9 refuses a step slug from another contract in the same org', async () => {
    const { practice, vendor } = await world('Other contract')
    const first = await request(app)
      .post('/api/vendor-contracts')
      .send(
        createBody(vendor.slug, practice.slug, {
          steps: [{ effectiveDate: '2027-01-01', amountCents: '120000' }],
        }),
      )
    const second = await request(app)
      .post('/api/vendor-contracts')
      .send(
        createBody(vendor.slug, practice.slug, {
          steps: [{ effectiveDate: '2027-02-01', amountCents: '130000' }],
        }),
      )
    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    const before = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'VENDOR_CONTRACT_UPDATED', resourceId: first.body.id },
    })
    const denied = await request(app)
      .patch(`/api/vendor-contracts/${first.body.slug}`)
      .send({
        steps: [
          {
            slug: second.body.steps[0].slug,
            effectiveDate: '2027-02-01',
            amountCents: '130000',
          },
        ],
      })
    expect(denied.status).toBe(400)
    expect(denied.body.detail).toBe(NOT_ON_CONTRACT)
    const rows = await AppDataSource.getRepository(VendorContractRentStep).find({
      where: { vendorContractId: first.body.id },
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]?.amountCents).toBe('120000')
    const other = await AppDataSource.getRepository(VendorContractRentStep).find({
      where: { vendorContractId: second.body.id },
    })
    expect(other[0]?.amountCents).toBe('130000')
    expect(other[0]?.deactivatedAt).toBeNull()
    expect(
      await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'VENDOR_CONTRACT_UPDATED', resourceId: first.body.id },
      }),
    ).toBe(before)
  })

  it('QVR-200-AC14 replaces the active set and leaves steps alone when the key is absent', async () => {
    const { practice, vendor } = await world('Replace')
    const created = await request(app)
      .post('/api/vendor-contracts')
      .send(
        createBody(vendor.slug, practice.slug, {
          steps: [
            { effectiveDate: '2026-01-01', amountCents: '110000' },
            { effectiveDate: '2027-01-01', amountCents: '120000' },
            { effectiveDate: '2028-01-01', amountCents: '130000' },
          ],
        }),
      )
    expect(created.status).toBe(201)
    const [past, kept, dropped] = created.body.steps as { slug: string }[]
    const untouched = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({ description: 'Suite lease' })
    expect(untouched.status).toBe(200)
    expect(untouched.body.steps).toHaveLength(3)
    const replaced = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({
        steps: [
          { slug: past.slug, effectiveDate: '2026-01-01', amountCents: '115000' },
          { effectiveDate: '2029-01-01', amountCents: '140000' },
        ],
      })
    expect(replaced.status).toBe(200)
    const slugs = (replaced.body.steps as { slug: string; amountCents: string }[]).map(
      (step) => step.slug,
    )
    expect(slugs).toContain(past.slug)
    expect(slugs).not.toContain(kept.slug)
    expect(slugs).not.toContain(dropped.slug)
    expect(replaced.body.steps).toHaveLength(2)
    expect(
      (replaced.body.steps as { slug: string; amountCents: string }[]).find(
        (step) => step.slug === past.slug,
      )?.amountCents,
    ).toBe('115000')
    const cleared = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({ steps: [] })
    expect(cleared.status).toBe(200)
    expect(cleared.body.steps).toEqual([])
  })

  it('QVR-200 swaps two step dates and moves one onto a date being removed', async () => {
    const { practice, vendor } = await world('Swap')
    const created = await request(app)
      .post('/api/vendor-contracts')
      .send(
        createBody(vendor.slug, practice.slug, {
          steps: [
            { effectiveDate: '2027-01-01', amountCents: '120000' },
            { effectiveDate: '2027-06-01', amountCents: '130000' },
          ],
        }),
      )
    expect(created.status).toBe(201)
    const [january, june] = created.body.steps as { slug: string }[]
    const swapped = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({
        steps: [
          { slug: january.slug, effectiveDate: '2027-06-01', amountCents: '120000' },
          { slug: june.slug, effectiveDate: '2027-01-01', amountCents: '130000' },
        ],
      })
    expect(swapped.status).toBe(200)
    expect(swapped.body.steps).toEqual([
      expect.objectContaining({ slug: june.slug, effectiveDate: '2027-01-01' }),
      expect.objectContaining({ slug: january.slug, effectiveDate: '2027-06-01' }),
    ])
    const moved = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({
        steps: [{ slug: january.slug, effectiveDate: '2027-01-01', amountCents: '120000' }],
      })
    expect(moved.status).toBe(200)
    expect(moved.body.steps).toEqual([
      expect.objectContaining({ slug: january.slug, effectiveDate: '2027-01-01' }),
    ])
  })

  it('QVR-200-AC16 projects current rent from the latest step on or before today', async () => {
    const { practice, vendor } = await world('Project')
    const created = await request(app)
      .post('/api/vendor-contracts')
      .send(createBody(vendor.slug, practice.slug, { steps: [] }))
    expect(created.status).toBe(201)
    const first = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({ steps: [{ effectiveDate: '2027-01-01', amountCents: '130000' }] })
    expect(first.status).toBe(200)
    const later = first.body.steps[0].slug as string
    const second = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({
        steps: [
          { slug: later, effectiveDate: '2027-01-01', amountCents: '130000' },
          { effectiveDate: '2026-06-01', amountCents: '110000' },
        ],
      })
    expect(second.status).toBe(200)
    expect(currentRent(second.body, CLOCK).amountCents).toBe('110000')
    expect(nextRentStepDate(second.body, CLOCK)).toBe('2027-01-01')
    expect(projectedAnnualSpendCents(second.body, CLOCK)).toBe(1428493)
    const sooner = (second.body.steps as { slug: string; effectiveDate: string }[]).find(
      (step) => step.effectiveDate === '2026-06-01',
    )
    const third = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({
        steps: [{ slug: later, effectiveDate: '2027-01-01', amountCents: '130000' }],
      })
    expect(third.status).toBe(200)
    expect(currentRent(third.body, CLOCK).amountCents).toBe('100000')
    expect(sooner).toBeDefined()
  })

  it('QVR-200-AC17 hides a contract from the wrong org and from outside its unit', async () => {
    const { practice, vendor } = await world('Scope')
    const site = await AppDataSource.getRepository(Location).save(
      Object.assign(new Location(), {
        orgId: practice.id,
        name: 'In unit',
        type: 'physical',
        operatingUnitId: null,
        deactivatedAt: null,
      }),
    )
    const elsewhere = await AppDataSource.getRepository(Location).save(
      Object.assign(new Location(), {
        orgId: practice.id,
        name: 'Out of unit',
        type: 'physical',
        operatingUnitId: null,
        deactivatedAt: null,
      }),
    )
    const created = await request(app)
      .post('/api/vendor-contracts')
      .send(
        createBody(vendor.slug, practice.slug, {
          appliesToLocationSlugs: [site.slug],
          steps: [{ effectiveDate: '2027-01-01', amountCents: '120000' }],
        }),
      )
    expect(created.status).toBe(201)
    const home = principal
    const outsiderOrg = await makeOrg('Scope outsider', practiceType)
    principal = adminPrincipal((await makeUser(outsiderOrg, true)).id, outsiderOrg)
    const hidden = await request(app).get(`/api/vendor-contracts/${created.body.slug}`)
    expect(hidden.status).toBe(404)
    const hiddenWrite = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({ description: 'nope' })
    expect(hiddenWrite.status).toBe(404)
    principal = orgPrincipal((home as { userId: number }).userId, practice, true, {
      nonclinicalScope: {
        kind: 'units',
        operatingUnitIds: [],
        operatingUnitSlugs: [],
        locationIds: [elsewhere.id],
      },
    })
    const outOfUnit = await request(app).get(`/api/vendor-contracts/${created.body.slug}`)
    expect(outOfUnit.status).toBe(404)
    const outWrite = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({ description: 'nope' })
    expect(outWrite.status).toBe(404)
    principal = home
    const still = await AppDataSource.getRepository(VendorContract).findOneByOrFail({
      id: created.body.id,
    })
    expect(still.description).toBeNull()
  })

  it('QVR-200-AC17 lets a read-level caller see steps and refuses the write', async () => {
    const practice = await makeOrg('Read practice', practiceType)
    const network = await makeOrg('Read network', networkType)
    await linkPortfolio(network, practice)
    const writer = await makeUser(practice, true)
    const vendor = await makeVendor(practice, 'Read vendor')
    principal = adminPrincipal(writer.id, practice)
    const created = await request(app)
      .post('/api/vendor-contracts')
      .send(
        createBody(vendor.slug, practice.slug, {
          steps: [{ effectiveDate: '2027-01-01', amountCents: '120000' }],
        }),
      )
    expect(created.status).toBe(201)
    const reader = await makeUser(network, false)
    principal = orgPrincipal(reader.id, network, false)
    const seen = await request(app).get(`/api/vendor-contracts/${created.body.slug}`)
    expect(seen.status).toBe(200)
    expect(seen.body.steps).toEqual([
      expect.objectContaining({ effectiveDate: '2027-01-01', amountCents: '120000' }),
    ])
    const denied = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({ description: 'nope' })
    expect(denied.status).toBe(403)
    expect(denied.body.detail).toBe(FACILITIES_SENTENCE)
    const row = await AppDataSource.getRepository(VendorContractRentStep).findOneByOrFail({
      vendorContractId: created.body.id,
    })
    expect(row.amountCents).toBe('120000')
    expect(row.deactivatedAt).toBeNull()
  })

  it('QVR-200-AC18 refuses steps without a recurring base and keeps a step amount when the base changes', async () => {
    const { practice, vendor } = await world('Base')
    for (const extra of [
      { billingFrequency: 'one_time' },
      { billingFrequency: null },
      { amountCents: null },
    ]) {
      const denied = await request(app)
        .post('/api/vendor-contracts')
        .send(
          createBody(vendor.slug, practice.slug, {
            ...extra,
            steps: [{ effectiveDate: '2027-01-01', amountCents: '120000' }],
          }),
        )
      expect(denied.status).toBe(400)
      expect(denied.body.detail).toBe(ADD_SENTENCE)
    }
    const created = await request(app)
      .post('/api/vendor-contracts')
      .send(
        createBody(vendor.slug, practice.slug, {
          steps: [{ effectiveDate: '2027-01-01', amountCents: '120000' }],
        }),
      )
    expect(created.status).toBe(201)
    const cleared = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({ amountCents: null, steps: [] })
    expect(cleared.status).toBe(400)
    expect(cleared.body.detail).toBe(FREQUENCY_SENTENCE)
    const raised = await request(app)
      .patch(`/api/vendor-contracts/${created.body.slug}`)
      .send({
        amountCents: '110000',
        steps: [
          {
            slug: created.body.steps[0].slug,
            effectiveDate: '2027-01-01',
            amountCents: '120000',
          },
        ],
      })
    expect(raised.status).toBe(200)
    expect(raised.body.amountCents).toBe('110000')
    expect(raised.body.steps[0].amountCents).toBe('120000')
  })
})
