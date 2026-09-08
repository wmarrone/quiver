import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  getFileRelayBackend,
  getFileRelayRoot,
  tryGetFileRelayBucket,
  readSunoInboundStabilityMsOverride,
} from '../env'

const KEYS = [
  'FILE_RELAY_BACKEND',
  'FILE_RELAY_ROOT',
  'FILE_RELAY_BUCKET',
  'SUNO_INBOUND_STABILITY_MS',
] as const

describe('file-relay env getters', () => {
  const snapshot: Record<string, string | undefined> = {}

  beforeEach(() => {
    for (const key of KEYS) {
      snapshot[key] = process.env[key]
    }
  })

  afterEach(() => {
    for (const key of KEYS) {
      const value = snapshot[key]
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  function setEnv(partial: Partial<Record<(typeof KEYS)[number], string | undefined>>): void {
    for (const [key, value] of Object.entries(partial)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }

  it('defaults FILE_RELAY_BACKEND to s3 and rejects unknown values', () => {
    setEnv({ FILE_RELAY_BACKEND: undefined })
    expect(getFileRelayBackend()).toBe('s3')
    setEnv({ FILE_RELAY_BACKEND: 'minio' })
    expect(() => getFileRelayBackend()).toThrow('FILE_RELAY_BACKEND must be s3 or fs')
  })

  it('accepts stability 0 and fails loud on invalid or negative', () => {
    setEnv({ SUNO_INBOUND_STABILITY_MS: undefined })
    expect(readSunoInboundStabilityMsOverride()).toBeUndefined()
    setEnv({ SUNO_INBOUND_STABILITY_MS: '0' })
    expect(readSunoInboundStabilityMsOverride()).toBe(0)
    setEnv({ SUNO_INBOUND_STABILITY_MS: '90' })
    expect(readSunoInboundStabilityMsOverride()).toBe(90)
    setEnv({ SUNO_INBOUND_STABILITY_MS: '-1' })
    expect(() => readSunoInboundStabilityMsOverride()).toThrow('integer >= 0')
    setEnv({ SUNO_INBOUND_STABILITY_MS: '1.5' })
    expect(() => readSunoInboundStabilityMsOverride()).toThrow('integer >= 0')
  })

  it('returns FILE_RELAY_ROOT only when set', () => {
    setEnv({ FILE_RELAY_ROOT: undefined })
    expect(getFileRelayRoot()).toBeUndefined()
    setEnv({ FILE_RELAY_ROOT: '/tmp/file-relay-root' })
    expect(getFileRelayRoot()).toBe('/tmp/file-relay-root')
  })

  it('tryGetFileRelayBucket is null when unset so the API inbox can stay empty', () => {
    setEnv({ FILE_RELAY_BUCKET: undefined })
    expect(tryGetFileRelayBucket()).toBeNull()
    setEnv({ FILE_RELAY_BUCKET: 'local-file-relay' })
    expect(tryGetFileRelayBucket()).toBe('local-file-relay')
  })
})
