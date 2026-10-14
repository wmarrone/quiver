import { CDR_LIST_DEFAULT_PAGE_SIZE, CDR_LIST_MAX_PAGE_SIZE } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { offsetSkip, parseOffsetListQuery } from '../offsetListQuery'

const allowlist = ['familyName', 'ehrId'] as const

describe('parseOffsetListQuery', () => {
  it('defaults page to 1 and limit to 25', () => {
    const parsed = parseOffsetListQuery({}, allowlist, { sort: 'familyName', order: 'ASC' })
    expect(parsed).toEqual({
      ok: true,
      value: { page: 1, pageSize: CDR_LIST_DEFAULT_PAGE_SIZE, sort: 'familyName', order: 'ASC' },
    })
  })

  it('caps limit at 100', () => {
    const parsed = parseOffsetListQuery(
      { limit: '500' },
      allowlist,
      { sort: 'familyName', order: 'ASC' },
    )
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(parsed.value.pageSize).toBe(CDR_LIST_MAX_PAGE_SIZE)
  })

  it('rejects an unlisted sort key', () => {
    const parsed = parseOffsetListQuery(
      { sort: 'dateOfBirth' },
      allowlist,
      { sort: 'familyName', order: 'ASC' },
    )
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) expect(parsed.message).toMatch(/sort must be one of/)
  })

  it('rejects a non-positive page', () => {
    const parsed = parseOffsetListQuery(
      { page: '0' },
      allowlist,
      { sort: 'familyName', order: 'ASC' },
    )
    expect(parsed.ok).toBe(false)
  })

  it('accepts limit=all only when allowAll is set, and does not cap the page', () => {
    const denied = parseOffsetListQuery({ limit: 'all' }, allowlist, {
      sort: 'familyName',
      order: 'ASC',
    })
    expect(denied.ok).toBe(false)
    const allowed = parseOffsetListQuery(
      { limit: 'ALL', page: '4' },
      allowlist,
      { sort: 'familyName', order: 'ASC' },
      { allowAll: true },
    )
    expect(allowed).toEqual({
      ok: true,
      value: { page: 1, pageSize: 0, sort: 'familyName', order: 'ASC', all: true },
    })
  })
})

describe('offsetSkip', () => {
  it('is zero on page 1 and pageSize * (page-1) after that', () => {
    expect(offsetSkip(1, 25)).toBe(0)
    expect(offsetSkip(3, 25)).toBe(50)
  })
})
