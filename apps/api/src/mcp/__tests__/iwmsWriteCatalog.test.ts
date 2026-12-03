import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  argumentRejectionDetail,
  IWMS_WRITES,
  parseRouteData,
  targetPracticeSlug,
} from '../iwmsWriteCatalog'

describe('IWMS write catalog helpers', () => {
  it('keeps route-parsed data only when it is an object', () => {
    expect(parseRouteData(z.object({ name: z.string() }), { name: 'North' })).toEqual({
      name: 'North',
    })
    expect(parseRouteData(z.object({ name: z.string() }), { name: 1 })).toBeNull()
    expect(parseRouteData(z.string(), 'North')).toBeNull()
    expect(parseRouteData(z.array(z.string()), ['North'])).toBeNull()
    expect(parseRouteData(z.null(), null)).toBeNull()
  })

  it('reads ownerPracticeSlug only when the route schema left a string', () => {
    expect(targetPracticeSlug({ ownerPracticeSlug: 'practice1' })).toBe('practice1')
    expect(targetPracticeSlug({ ownerPracticeSlug: null })).toBeUndefined()
    expect(targetPracticeSlug({})).toBeUndefined()
  })

  it('builds a path when the slug is missing and names every rejected field', () => {
    expect(IWMS_WRITES.location_tag.update.path()).toBe('/api/location-tags/')
    expect(IWMS_WRITES.operating_unit_members.update.path()).toBe('/api/operating-units//members')

    const parsed = z
      .object({ name: z.string() })
      .strict()
      .safeParse({ name: 'North', color: 'red', size: 'l' })
    expect(parsed.success).toBe(false)
    if (!parsed.success) {
      expect(argumentRejectionDetail(parsed.error, 'The arguments were rejected.')).toBe(
        'color, size are not fields on this resource.',
      )
    }
    expect(argumentRejectionDetail(new z.ZodError([]), 'The arguments were rejected.')).toBe(
      'The arguments were rejected.',
    )
  })

  it('rejects hostType=staff in IWMS_WRITES.document.create schema (QVR-152-UNIT-07)', () => {
    const res = IWMS_WRITES.document.create.schema.safeParse({
      hostType: 'staff',
      hostSlug: 'uAb12',
      documentType: 'license',
      title: 'License Copy',
      fileName: 'license.pdf',
      contentType: 'application/pdf',
      byteSize: 1024,
    })
    expect(res.success).toBe(false)

    const allowed = IWMS_WRITES.document.create.schema.safeParse({
      hostType: 'location',
      hostSlug: 'loc1',
      documentType: 'license',
      title: 'Clinic Permit',
      fileName: 'permit.pdf',
      contentType: 'application/pdf',
      byteSize: 1024,
    })
    expect(allowed.success).toBe(true)
  })
})
