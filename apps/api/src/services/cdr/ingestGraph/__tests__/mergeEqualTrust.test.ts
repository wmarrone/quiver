import { describe, expect, it } from 'vitest'
import { projectCdrLineItemFromSunoSaleItemV1 } from '../../../../cdr/adapters/suno/sunoSaleItemProjections'
import { projectCdrLineItemFromSunoFeedRow } from '../../sunoFeed/projectBillingFeed'
import { coerceRecordStamp, mergeEqualTrust } from '../mergeEqualTrust'

const T_OLD = new Date('2026-01-01T00:00:00.000Z')
const T_NEW = new Date('2026-06-01T00:00:00.000Z')

describe('mergeEqualTrust', () => {
  it('API cannot apply a csv-owned key including incoming null', () => {
    const result = mergeEqualTrust({
      entity: 'line_item',
      existing: {
        serialNumber: 'SN-1',
        deactivatedAt: new Date('2026-02-01T00:00:00.000Z'),
        sharedFieldsSourceUpdatedAt: T_OLD,
      },
      incoming: {
        serialNumber: null,
        deactivatedAt: null,
        description: 'newer',
      },
      channel: 'api',
      incomingT: T_NEW,
    })
    expect(result.outcome).toBe('applied')
    if (result.outcome !== 'applied') return
    expect(result.patch.serialNumber).toBeUndefined()
    expect(result.patch.deactivatedAt).toBeNull()
    expect(result.patch.description).toBe('newer')
    expect(result.patch.apiSourceUpdatedAt).toEqual(T_NEW)
    expect(result.patch.sharedFieldsSourceUpdatedAt).toEqual(T_NEW)
  })

  it('CSV cannot clear populated API-owned payer-split fields', () => {
    const result = mergeEqualTrust({
      entity: 'line_item',
      existing: {
        patientResponsibilityCents: '4000',
        insurerResponsibilityCents: '6000',
        billable: true,
        description: 'keep',
      },
      incoming: {
        patientResponsibilityCents: null,
        insurerResponsibilityCents: null,
        billable: false,
        description: 'from-csv',
      },
      channel: 'csv',
      incomingT: T_NEW,
    })
    expect(result.outcome).toBe('applied')
    if (result.outcome !== 'applied') return
    expect(result.patch.patientResponsibilityCents).toBeUndefined()
    expect(result.patch.insurerResponsibilityCents).toBeUndefined()
    expect(result.patch.billable).toBeUndefined()
    expect(result.patch.description).toBe('from-csv')
  })

  it('API cannot clear new csv-owned line-item columns', () => {
    const result = mergeEqualTrust({
      entity: 'line_item',
      existing: {
        itemType: 'Hearing Aid',
        assignedTags: 'promo',
        manufacturerWarrantyExpiration: '2028-01-01',
      },
      incoming: {
        itemType: null,
        assignedTags: null,
        manufacturerWarrantyExpiration: null,
        description: 'from-api',
      },
      channel: 'api',
      incomingT: T_NEW,
    })
    expect(result.outcome).toBe('applied')
    if (result.outcome !== 'applied') return
    expect(result.patch.itemType).toBeUndefined()
    expect(result.patch.assignedTags).toBeUndefined()
    expect(result.patch.manufacturerWarrantyExpiration).toBeUndefined()
    expect(result.patch.description).toBe('from-api')
    expect(result.patch.apiSourceUpdatedAt).toEqual(T_NEW)
    expect(result.patch.sharedFieldsSourceUpdatedAt).toEqual(T_NEW)
  })

  it('older API does not overwrite shared; csv-owned-only write does not advance shared stamp', () => {
    const older = mergeEqualTrust({
      entity: 'patient',
      existing: {
        givenName: 'Ada',
        sharedFieldsSourceUpdatedAt: T_NEW,
      },
      incoming: { givenName: 'Stale' },
      channel: 'api',
      incomingT: T_OLD,
    })
    expect(older.outcome).toBe('applied')
    if (older.outcome !== 'applied') return
    expect(older.patch.givenName).toBeUndefined()
    expect(older.patch.sharedFieldsSourceUpdatedAt).toBeUndefined()

    const csvOnly = mergeEqualTrust({
      entity: 'line_item',
      existing: {
        description: 'keep',
        sharedFieldsSourceUpdatedAt: T_OLD,
      },
      incoming: { serialNumber: 'SN-2' },
      channel: 'csv',
      incomingT: T_NEW,
    })
    expect(csvOnly.outcome).toBe('applied')
    if (csvOnly.outcome !== 'applied') return
    expect(csvOnly.patch.serialNumber).toBe('SN-2')
    expect(csvOnly.patch.description).toBeUndefined()
    expect(csvOnly.patch.sharedFieldsSourceUpdatedAt).toBeUndefined()
    expect(csvOnly.patch.csvSourceUpdatedAt).toEqual(T_NEW)
  })

  it('identityRequired always applies; identityFillNull does not clear a populated FK', () => {
    const result = mergeEqualTrust({
      entity: 'visit',
      existing: { patientId: 1, locationId: 9, appointmentTypeId: 3 },
      incoming: { patientId: 2, locationId: null, appointmentTypeId: null },
      channel: 'api',
      incomingT: T_NEW,
    })
    expect(result.outcome).toBe('applied')
    if (result.outcome !== 'applied') return
    expect(result.patch.patientId).toBe(2)
    expect(result.patch.locationId).toBeUndefined()
    expect(result.patch.appointmentTypeId).toBeUndefined()
  })

  it('UI-report never stamps the triplet, even when a later parser supplies T', () => {
    const result = mergeEqualTrust({
      entity: 'line_item',
      existing: {
        serialNumber: 'old',
        sharedFieldsSourceUpdatedAt: T_OLD,
      },
      incoming: {
        serialNumber: 'csv-new',
        description: 'csv-desc',
        ehrUpdatedAt: T_NEW,
      },
      channel: 'ui_report',
      incomingT: T_NEW,
    })
    expect(result.outcome).toBe('applied')
    if (result.outcome !== 'applied') return
    expect(result.patch.serialNumber).toBe('csv-new')
    expect(result.patch.description).toBe('csv-desc')
    expect(result.patch.csvSourceUpdatedAt).toBeUndefined()
    expect(result.patch.sharedFieldsSourceUpdatedAt).toBeUndefined()
  })

  it('treats a string datetime stamp as an instant, not a null shared watermark', () => {
    expect(coerceRecordStamp('2026-01-01T00:00:00.000Z')).toEqual(T_OLD)
    const result = mergeEqualTrust({
      entity: 'patient',
      existing: {
        givenName: 'Ada',
        sharedFieldsSourceUpdatedAt: '2026-06-01T00:00:00.000Z',
      },
      incoming: { givenName: 'Stale' },
      channel: 'api',
      incomingT: T_OLD,
    })
    expect(result.outcome).toBe('applied')
    if (result.outcome !== 'applied') return
    expect(result.patch.givenName).toBeUndefined()
    expect(result.patch.sharedFieldsSourceUpdatedAt).toBeUndefined()
  })

  it('UI-report missing T applies csv-owned and shared without stamping or inventing T', () => {
    const result = mergeEqualTrust({
      entity: 'line_item',
      existing: {
        serialNumber: 'old',
        description: 'old',
        apiSourceUpdatedAt: T_NEW,
      },
      incoming: {
        serialNumber: 'csv-new',
        description: 'csv-desc',
        deactivatedAt: null,
      },
      channel: 'ui_report',
      incomingT: null,
    })
    expect(result.outcome).toBe('applied')
    if (result.outcome !== 'applied') return
    expect(result.patch.serialNumber).toBe('csv-new')
    expect(result.patch.description).toBe('csv-desc')
    expect(result.patch.deactivatedAt).toBeNull()
    expect(result.patch.csvSourceUpdatedAt).toBeUndefined()
    expect(result.patch.sharedFieldsSourceUpdatedAt).toBeUndefined()
  })

  it('list/detail API missing T fails loud; nested hydrate skip is caller-specific', () => {
    expect(() =>
      mergeEqualTrust({
        entity: 'patient',
        existing: null,
        incoming: { givenName: 'Ada' },
        channel: 'api',
        incomingT: null,
      }),
    ).toThrow(/missing record stamp T/)

    const skipped = mergeEqualTrust({
      entity: 'patient',
      existing: null,
      incoming: { givenName: 'Ada' },
      channel: 'api',
      incomingT: null,
      onMissingT: 'skip',
    })
    expect(skipped).toEqual({ outcome: 'skipped' })
  })

  it('bootstrap: null triplet + first API write applies shared and api-owned', () => {
    const result = mergeEqualTrust({
      entity: 'patient',
      existing: null,
      incoming: { givenName: 'Ada', preferredClinicEhrId: '12', notes: undefined },
      channel: 'api',
      incomingT: T_NEW,
    })
    expect(result.outcome).toBe('applied')
    if (result.outcome !== 'applied') return
    expect(result.patch.givenName).toBe('Ada')
    expect(result.patch.preferredClinicEhrId).toBe('12')
    expect(result.patch.apiSourceUpdatedAt).toEqual(T_NEW)
    expect(result.patch.sharedFieldsSourceUpdatedAt).toEqual(T_NEW)
  })

  it('omitted CSV scheduledAt does not clear a populated API instant', () => {
    const result = mergeEqualTrust({
      entity: 'visit',
      existing: {
        scheduledAt: new Date('2024-10-03T14:30:00.000Z'),
        status: 'confirmed',
        sharedFieldsSourceUpdatedAt: T_OLD,
      },
      incoming: { status: 'completed' },
      channel: 'csv',
      incomingT: T_NEW,
    })
    expect(result.outcome).toBe('applied')
    if (result.outcome !== 'applied') return
    expect(result.patch.scheduledAt).toBeUndefined()
    expect(result.patch.status).toBe('completed')
  })

  it('undefined shared key does not count as present and does not advance the watermark', () => {
    const result = mergeEqualTrust({
      entity: 'patient',
      existing: {
        givenName: 'Ada',
        deactivatedAt: new Date('2026-03-01T00:00:00.000Z'),
        sharedFieldsSourceUpdatedAt: T_OLD,
      },
      incoming: { deactivatedAt: undefined },
      channel: 'api',
      incomingT: T_NEW,
    })
    expect(result.outcome).toBe('applied')
    if (result.outcome !== 'applied') return
    expect(result.patch.deactivatedAt).toBeUndefined()
    expect(result.patch.sharedFieldsSourceUpdatedAt).toBeUndefined()
  })

  it('CSV delivery date survives a later harvest that does not send delivered_at', () => {
    const csvHeaders = [
      'practice_id',
      'sale_item_id',
      'sale_id',
      'item_amount',
      'item_delivered_at',
      'item_updated_at',
      'item_discarded_at',
    ]
    const csv = projectCdrLineItemFromSunoFeedRow(csvHeaders, [
      '1663',
      '55',
      '9',
      '115.00',
      '05/01/2026',
      '2026-05-01T00:00:00+00:00',
      '',
    ])
    expect('error' in csv).toBe(false)
    if ('error' in csv) return
    expect(csv.deliveredAt?.toISOString()).toBe('2026-05-01T00:00:00.000Z')

    const first = mergeEqualTrust({
      entity: 'line_item',
      existing: null,
      incoming: csv,
      channel: 'csv',
      incomingT: csv.ehrUpdatedAt ?? T_OLD,
    })
    expect(first.outcome).toBe('applied')
    if (first.outcome !== 'applied') return
    expect(first.patch.deliveredAt).toEqual(csv.deliveredAt)

    const harvest = projectCdrLineItemFromSunoSaleItemV1({
      id: 55,
      description: 'Receiver',
      updated_at: '2026-06-01T00:00:00.000Z',
    })
    expect(harvest).not.toHaveProperty('deliveredAt')

    const second = mergeEqualTrust({
      entity: 'line_item',
      existing: {
        ...first.patch,
        deliveredAt: csv.deliveredAt,
        sharedFieldsSourceUpdatedAt: csv.ehrUpdatedAt ?? T_OLD,
      },
      incoming: harvest,
      channel: 'api',
      incomingT: harvest.ehrUpdatedAt ?? T_NEW,
    })
    expect(second.outcome).toBe('applied')
    if (second.outcome !== 'applied') return
    expect(second.patch.deliveredAt).toBeUndefined()
  })

  it('feed does not inherit UI-report undelete when deactivatedAt is omitted', () => {
    const result = mergeEqualTrust({
      entity: 'line_item',
      existing: { deactivatedAt: new Date('2026-03-01T00:00:00.000Z') },
      incoming: { serialNumber: 'SN' },
      channel: 'csv',
      incomingT: T_NEW,
    })
    expect(result.outcome).toBe('applied')
    if (result.outcome !== 'applied') return
    expect(result.patch.deactivatedAt).toBeUndefined()
  })

  it('a mapped feed label writes HAID and an unmapped label leaves an existing code', () => {
    const headers = [
      'practice_id',
      'sale_item_id',
      'sale_id',
      'item_amount',
      'item_type',
      'item_subtype',
      'item_updated_at',
      'item_discarded_at',
    ]
    const project = (itemType: string, itemSubtype: string) =>
      projectCdrLineItemFromSunoFeedRow(headers, [
        '1663',
        '1',
        '9',
        '115.00',
        itemType,
        itemSubtype,
        '2026-06-01T00:00:00+00:00',
        '',
      ])

    const mapped = project('Hearing Aid', '')
    expect('error' in mapped).toBe(false)
    if ('error' in mapped) return
    const created = mergeEqualTrust({
      entity: 'line_item',
      existing: null,
      incoming: mapped,
      channel: 'csv',
      incomingT: mapped.ehrUpdatedAt ?? T_NEW,
    })
    expect(created.outcome).toBe('applied')
    if (created.outcome !== 'applied') return
    expect(created.patch.typeCode).toBe('HAID')

    for (const itemType of ['Widget', '']) {
      const incoming = project(itemType, '')
      expect('error' in incoming).toBe(false)
      if ('error' in incoming) return
      const kept = mergeEqualTrust({
        entity: 'line_item',
        existing: { typeCode: 'HAID', csvSourceUpdatedAt: T_OLD },
        incoming,
        channel: 'csv',
        incomingT: incoming.ehrUpdatedAt ?? T_NEW,
      })
      expect(kept.outcome).toBe('applied')
      if (kept.outcome !== 'applied') return
      expect('typeCode' in kept.patch).toBe(false)
    }
  })
})
