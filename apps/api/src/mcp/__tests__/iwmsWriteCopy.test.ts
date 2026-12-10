import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONTRACT_TYPES, INSURANCE_TYPES, LICENSE_TYPES } from '@quiver/types'
import { CREATE_IWMS_RECORD_DESCRIPTION } from '../createIwmsRecordTool'
import { GET_IWMS_RECORD_DESCRIPTION } from '../getIwmsRecordTool'
import { catalogKeyList, TYPE_KEY_LISTS } from '../iwmsWriteCopy'
import { LIST_IWMS_RECORDS_DESCRIPTION } from '../listIwmsRecordsTool'
import { UPDATE_IWMS_RECORD_DESCRIPTION } from '../updateIwmsRecordTool'

describe('agent field docs publish catalog keys', () => {
  it('generates the allowed-key list from the catalogs', () => {
    const source = readFileSync(path.join(__dirname, '../iwmsWriteCopy.ts'), 'utf8')
    expect(source).toContain("catalogKeyList('contractType', CONTRACT_TYPES)")
    expect(source).toContain("catalogKeyList('insuranceType', INSURANCE_TYPES)")
    expect(source).toContain("catalogKeyList('licenseType', LICENSE_TYPES)")
    for (const key of [
      'payer_agreement',
      'directors_officers',
      'consumer_credit',
      'debt_financing',
      'oem_supply',
      'alarm_permit',
    ]) {
      expect(source).not.toContain(key)
    }

    const contractKeys = catalogKeyList('contractType', CONTRACT_TYPES)
    const insuranceKeys = catalogKeyList('insuranceType', INSURANCE_TYPES)
    const licenseKeys = catalogKeyList('licenseType', LICENSE_TYPES)
    expect(TYPE_KEY_LISTS).toBe([contractKeys, insuranceKeys, licenseKeys].join(' '))
    for (const text of [CREATE_IWMS_RECORD_DESCRIPTION, UPDATE_IWMS_RECORD_DESCRIPTION]) {
      expect(text).toContain(contractKeys)
      expect(text).toContain(insuranceKeys)
      expect(text).toContain(licenseKeys)
    }
    expect(contractKeys).toContain('payer_agreement')
    expect(contractKeys.endsWith('other.')).toBe(true)
    expect(insuranceKeys).toContain('directors_officers')
    expect(licenseKeys).toContain('alarm_permit')
  })

  it('QVR-200-AC19 names base rent on every contract tool and steps on the writes', () => {
    for (const text of [
      CREATE_IWMS_RECORD_DESCRIPTION,
      UPDATE_IWMS_RECORD_DESCRIPTION,
      GET_IWMS_RECORD_DESCRIPTION,
      LIST_IWMS_RECORDS_DESCRIPTION,
    ]) {
      expect(text).toContain('amountCents is the base rent')
    }
    for (const text of [CREATE_IWMS_RECORD_DESCRIPTION, UPDATE_IWMS_RECORD_DESCRIPTION]) {
      expect(text).toContain('steps')
    }
  })
})
