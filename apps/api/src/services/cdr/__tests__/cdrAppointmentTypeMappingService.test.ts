import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { CdrAppointmentType } from '../../../entities/CdrAppointmentType'
import { createCdrAppointmentTypeMappingService } from '../cdrAppointmentTypeMappingService'

function serviceWith(types: Partial<CdrAppointmentType>[]) {
  const find = vi.fn().mockResolvedValue(types)
  const findOne = vi.fn().mockResolvedValue(types[0] ?? null)
  const save = vi.fn(async (row: CdrAppointmentType) => row)
  const dataSource = {
    getRepository: () => ({ find, findOne, save }),
  } as unknown as DataSource
  return { service: createCdrAppointmentTypeMappingService(dataSource), find, save }
}

describe('CdrAppointmentTypeMappingService', () => {
  it('counts mapped rows and leaves an omitted channel unset', async () => {
    const existing = {
      slug: 'typeslugtypeslugtypeslug',
      name: 'Eval',
      color: null,
      defaultDurationSeconds: null,
      quiverAppointmentTypeKey: null,
      payerChannel: null,
    } as CdrAppointmentType
    const mapped = {
      ...existing,
      slug: 'mappedmappedmappedmapped',
      quiverAppointmentTypeKey: 'testing',
      payerChannel: 'insurance',
    } as CdrAppointmentType
    const { service, save } = serviceWith([existing, mapped])
    const listed = await service.listForOrg(4)
    expect(listed.totalCount).toBe(2)
    expect(listed.mappedCount).toBe(1)

    const row = await service.applyMapping(existing, { quiverAppointmentTypeKey: 'testing' })
    expect(row.quiverAppointmentTypeKey).toBe('testing')
    expect(row.payerChannel).toBeNull()
    expect(save).toHaveBeenCalledOnce()
  })

  it('updates only the payer channel when the type key is omitted', async () => {
    const existing = {
      slug: 'typeslugtypeslugtypeslug',
      name: 'Eval',
      color: '#fff',
      defaultDurationSeconds: 1800,
      quiverAppointmentTypeKey: 'testing',
      payerChannel: null,
    } as CdrAppointmentType
    const { service } = serviceWith([existing])
    const row = await service.applyMapping(existing, { payerChannel: 'private_pay' })
    expect(row.payerChannel).toBe('private_pay')
    expect(row.quiverAppointmentTypeKey).toBe('testing')
    expect(row.color).toBe('#fff')
  })
})
