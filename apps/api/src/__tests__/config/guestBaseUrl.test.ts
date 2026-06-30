import { afterEach, describe, expect, it } from 'vitest'
import { getGuestApexBaseUrl, getGuestCareBaseUrl } from '../../config/env'

describe('guest delivery base URLs', () => {
  const prevEnv = process.env.QUIVER_ENV
  const prevCare = process.env.GUEST_CARE_BASE_URL
  const prevApex = process.env.GUEST_APEX_BASE_URL
  const prevOrigins = process.env.GUEST_APP_ORIGINS

  afterEach(() => {
    if (prevEnv == null) delete process.env.QUIVER_ENV
    else process.env.QUIVER_ENV = prevEnv
    if (prevCare == null) delete process.env.GUEST_CARE_BASE_URL
    else process.env.GUEST_CARE_BASE_URL = prevCare
    if (prevApex == null) delete process.env.GUEST_APEX_BASE_URL
    else process.env.GUEST_APEX_BASE_URL = prevApex
    if (prevOrigins == null) delete process.env.GUEST_APP_ORIGINS
    else process.env.GUEST_APP_ORIGINS = prevOrigins
  })

  it('uses localhost in dev even when prod origins are configured', () => {
    process.env.QUIVER_ENV = 'dev'
    process.env.GUEST_APP_ORIGINS =
      'https://care.arwaud.com,https://apex.arwaud.com,http://localhost:3002,http://localhost:3003'
    expect(getGuestCareBaseUrl()).toBe('http://localhost:3002')
    expect(getGuestApexBaseUrl()).toBe('http://localhost:3003')
  })

  it('uses configured production origins outside dev/test', () => {
    process.env.QUIVER_ENV = 'prod'
    process.env.GUEST_APP_ORIGINS = 'https://care.arwaud.com,https://apex.arwaud.com'
    expect(getGuestCareBaseUrl()).toBe('https://care.arwaud.com')
    expect(getGuestApexBaseUrl()).toBe('https://apex.arwaud.com')
  })

  it('uses GUEST_APP_ORIGINS in test when base URL overrides are unset', () => {
    process.env.QUIVER_ENV = 'test'
    process.env.GUEST_APP_ORIGINS = 'https://care.arwaud.com,https://apex.arwaud.com'
    expect(getGuestCareBaseUrl()).toBe('https://care.arwaud.com')
    expect(getGuestApexBaseUrl()).toBe('https://apex.arwaud.com')
  })

  it('honors explicit GUEST_*_BASE_URL overrides in test (Terraform)', () => {
    process.env.QUIVER_ENV = 'test'
    process.env.GUEST_CARE_BASE_URL = 'https://care.arwaud.com'
    process.env.GUEST_APEX_BASE_URL = 'https://apex.arwaud.com'
    expect(getGuestCareBaseUrl()).toBe('https://care.arwaud.com')
    expect(getGuestApexBaseUrl()).toBe('https://apex.arwaud.com')
  })

  it('honors explicit GUEST_*_BASE_URL overrides in dev', () => {
    process.env.QUIVER_ENV = 'dev'
    process.env.GUEST_CARE_BASE_URL = 'http://127.0.0.1:4002'
    process.env.GUEST_APEX_BASE_URL = 'http://127.0.0.1:4003'
    expect(getGuestCareBaseUrl()).toBe('http://127.0.0.1:4002')
    expect(getGuestApexBaseUrl()).toBe('http://127.0.0.1:4003')
  })
})
