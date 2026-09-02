import { afterEach, describe, expect, it } from 'vitest'
import { isCorsOriginAllowed } from '../../config/env'

describe('isCorsOriginAllowed', () => {
  const prevSpa = process.env.SPA_BASE_URL
  const prevGuest = process.env.GUEST_APP_ORIGINS

  afterEach(() => {
    if (prevSpa == null) delete process.env.SPA_BASE_URL
    else process.env.SPA_BASE_URL = prevSpa
    if (prevGuest == null) delete process.env.GUEST_APP_ORIGINS
    else process.env.GUEST_APP_ORIGINS = prevGuest
  })

  it('allows operator origin on /api routes only', () => {
    process.env.SPA_BASE_URL = 'https://app.example.com'
    process.env.GUEST_APP_ORIGINS = 'https://care.example.com,https://apex.example.com'
    expect(isCorsOriginAllowed('https://app.example.com', '/api/workflows/assignments')).toBe(true)
    expect(isCorsOriginAllowed('https://care.example.com', '/api/me')).toBe(false)
  })

  it('allows guest origins on /guest routes only', () => {
    process.env.SPA_BASE_URL = 'https://app.example.com'
    process.env.GUEST_APP_ORIGINS = 'https://care.example.com,https://apex.example.com'
    expect(isCorsOriginAllowed('https://care.example.com', '/guest/claim')).toBe(true)
    expect(isCorsOriginAllowed('https://app.example.com', '/guest/packet')).toBe(false)
  })

  it('allows Apex origin on /acq seller routes only', () => {
    process.env.SPA_BASE_URL = 'https://app.example.com'
    process.env.GUEST_APP_ORIGINS = 'https://care.example.com,https://apex.example.com'
    expect(isCorsOriginAllowed('https://apex.example.com', '/acq/claim')).toBe(true)
    expect(isCorsOriginAllowed('https://apex.example.com', '/api/acquisition-deals')).toBe(false)
    expect(isCorsOriginAllowed('https://app.example.com', '/acq/deal')).toBe(false)
  })
})
