import { FindOperator, type DataSource, type FindManyOptions, type ObjectLiteral } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { marketingListNameField } from '@quiver/types'
import { MarketingSupportList } from '../../../entities/MarketingSupportList'
import { MarketingSupportListDelivery } from '../../../entities/MarketingSupportListDelivery'
import { MarketingSupportListDownloadGrant } from '../../../entities/MarketingSupportListDownloadGrant'
import { MarketingSupportListMembership } from '../../../entities/MarketingSupportListMembership'
import { MarketingSupportListRun } from '../../../entities/MarketingSupportListRun'
import type { EncryptedFieldService } from '../../crypto/EncryptedFieldService'
import { createMarketingSupportListService } from '../marketingSupportListService.js'

const EMOJI = '😀'
const SOURCE_SLUG = 'listslugaaaaaaaaaaaaaa'

type Row = Record<string, unknown>

function operatorType(value: FindOperator<unknown>): string {
  return value.type
}

function matchesClause(expected: unknown, actual: unknown): boolean {
  if (expected instanceof FindOperator) {
    if (operatorType(expected) === 'isNull') return actual == null
    return true
  }
  return actual === expected
}

function duplicateFrom(name: string) {
  const rows: Row[] = [
    {
      id: 1,
      slug: SOURCE_SLUG,
      orgId: 7,
      name,
      description: null,
      status: 'active',
      streamDedupe: false,
      criteriaJson: { version: 1, all: [{ type: 'age_min', years: 18 }] },
      columnSelectionJson: ['patient.given_name'],
      plainEnglishCache: null,
      webhookUrl: null,
      webhookMethod: null,
      webhookTemplate: null,
      webhookHeadersJson: null,
      deactivatedAt: null,
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
      updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    },
  ]
  const repo = () => ({
    findOne: async (options?: FindManyOptions<ObjectLiteral>) => {
      const where = options?.where as ObjectLiteral | undefined
      return (
        rows.find((row) =>
          Object.entries(where ?? {}).every(([key, expected]) => matchesClause(expected, row[key])),
        ) ?? null
      )
    },
    create: (row: Row) => ({
      ...row,
      createdAt: new Date('2026-01-03T00:00:00.000Z'),
      updatedAt: new Date('2026-01-03T00:00:00.000Z'),
    }),
    save: async (row: Row) => {
      rows.push(row)
      return row
    },
    find: async () => [],
    count: async () => 0,
  })
  const dataSource = {
    getRepository: (entity: unknown) => {
      if (
        entity !== MarketingSupportList &&
        entity !== MarketingSupportListMembership &&
        entity !== MarketingSupportListRun &&
        entity !== MarketingSupportListDownloadGrant &&
        entity !== MarketingSupportListDelivery
      ) {
        throw new Error(`Unexpected repository: ${String(entity)}`)
      }
      return repo()
    },
  } as unknown as DataSource
  const fields = {
    encrypt: async (plain: string) => plain,
    decrypt: async (cipher: string) => cipher,
  } as unknown as EncryptedFieldService
  return createMarketingSupportListService(dataSource, fields).duplicate(7, SOURCE_SLUG, 1)
}

function hasLoneSurrogate(value: string): boolean {
  return /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value)
}

describe('duplicate list name', () => {
  it('keeps an emoji that sits on the 120-code-point boundary', async () => {
    const source = `${'a'.repeat(111)}${EMOJI}`
    expect(Array.from(source).length).toBe(112)
    const prefixed = `Copy of ${source}`
    expect(Array.from(prefixed).length).toBe(120)
    expect(prefixed.length).toBe(121)
    const sliced = prefixed.slice(0, 120)
    expect(hasLoneSurrogate(sliced)).toBe(true)

    const detail = await duplicateFrom(source)
    expect(detail.name).not.toBe(sliced)
    expect(detail.name.endsWith(EMOJI)).toBe(true)
    expect(Array.from(detail.name).length).toBeLessThanOrEqual(120)
    expect(hasLoneSurrogate(detail.name)).toBe(false)
    expect(marketingListNameField.parse(detail.name)).toBe(detail.name)
  })

  it('stores a parsable name for a normal list and a legacy name with a line break', async () => {
    const normal = await duplicateFrom('Hearing Aid Upgrades (2025+)')
    expect(normal.name).toBe('Copy of Hearing Aid Upgrades (2025+)')
    expect(marketingListNameField.parse(normal.name)).toBe(normal.name)

    const legacy = await duplicateFrom(`North\r\nClinic${EMOJI}`)
    expect(legacy.name).toBe(`Copy of NorthClinic${EMOJI}`)
    expect(legacy.name).not.toMatch(/[\r\n]/)
    expect(marketingListNameField.parse(legacy.name)).toBe(legacy.name)
  })
})
