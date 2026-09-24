import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { isCustomerClinicalPath } from './clinicalRoutes'

const here = dirname(fileURLToPath(import.meta.url))

describe('C6 — marketing is not a customer clinical path', () => {
  it('does not treat /marketing as a clinical practice-gate path', () => {
    expect(isCustomerClinicalPath('/marketing/lists')).toBe(false)
    expect(isCustomerClinicalPath('/marketing/lists/abc')).toBe(false)
  })

  it('does not add /marketing to isCustomerClinicalPath source', () => {
    const src = readFileSync(join(here, 'clinicalRoutes.ts'), 'utf8')
    expect(src).not.toContain('/marketing')
  })
})
