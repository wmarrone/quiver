import { describe, expect, it } from 'vitest'
import { logInfo, logLine, logSafeError, safeErrorFields } from './log.js'

describe('log redaction (QVR-19-AC45)', () => {
  it('redacts connection passwords and the listed keys, including Authorization', () => {
    const secret = 's3cret-password'
    const pepper = 'appendix-test-pepper'
    const line = logLine('connect', {
      url: `mysql://root:${secret}@127.0.0.1:3306/quiver_sanitize`,
      password: secret,
      pepper,
      authorization: 'Bearer abc',
      Authorization: 'Bearer xyz',
      token: 'tok-1',
      table: 'cdr_patient',
    })
    expect(line).toContain('***')
    expect(line).not.toContain(secret)
    expect(line).not.toContain(pepper)
    expect(line).not.toContain('Bearer abc')
    expect(line).not.toContain('Bearer xyz')
    expect(line).not.toContain('tok-1')
    expect(line).toContain('cdr_patient')
  })

  it('writes the redacted line to stdout', () => {
    const chunks: string[] = []
    const original = process.stdout.write
    process.stdout.write = ((chunk: string | Uint8Array) => {
      chunks.push(String(chunk))
      return true
    }) as typeof process.stdout.write
    try {
      logInfo('mysql://user:hidden-pass@localhost/db', { note: 'ok' })
    } finally {
      process.stdout.write = original
    }
    const text = chunks.join('')
    expect(text).toContain('***')
    expect(text).not.toContain('hidden-pass')
    expect(text).toContain('ok')
  })

  it('logs a driver error as a name, code, and errno, never the message', () => {
    const email = 'patient@example.com'
    const name = 'Jordan Hale'
    const run = '5551234567'
    const error = Object.assign(new Error(`dup ${email} ${name} ${run}`), {
      code: 'ER_DUP_ENTRY',
      errno: 1062,
      sql: `INSERT INTO t VALUES ('${email}')`,
      sqlMessage: `${email} ${name} ${run}`,
    })
    const plain = new Error(`bad ${email} ${name} ${run}`)
    const stdout: string[] = []
    const stderr: string[] = []
    const out = process.stdout.write
    const err = process.stderr.write
    process.stdout.write = ((chunk: string | Uint8Array) => {
      stdout.push(String(chunk))
      return true
    }) as typeof process.stdout.write
    process.stderr.write = ((chunk: string | Uint8Array) => {
      stderr.push(String(chunk))
      return true
    }) as typeof process.stderr.write
    try {
      logSafeError('sanitize command failed', error)
      logSafeError('sanitize command failed', plain)
    } finally {
      process.stdout.write = out
      process.stderr.write = err
    }
    const text = `${stdout.join('')}\n${stderr.join('')}`
    expect(text).not.toContain(email)
    expect(text).not.toContain(name)
    expect(text).not.toContain(run)
    expect(stdout.join('')).toContain('ER_DUP_ENTRY')
    expect(stdout.join('')).toContain('1062')
    expect(stdout.join('')).toContain('sql error')
    expect(safeErrorFields(new Error('smoke fail cdr_patient.email count=3'))).toEqual({
      error: 'Error',
      detail: 'smoke fail cdr_patient.email count=3',
    })
  })
})
