import { describe, expect, it } from 'vitest'
import { logInfo, logLine, logSafeError, operationalDetail, safeErrorFields } from './log.js'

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

  it('prints an operational reason and hides a cell value', () => {
    expect(operationalDetail('unclassified table org')).toBe('unclassified table org')
    expect(operationalDetail('orphan foreign key audit_log.actor_org_id count=24')).toBe(
      'orphan foreign key audit_log.actor_org_id count=24',
    )
    expect(operationalDetail('empty id map audit_log.actor_org_id')).toBe(
      'empty id map audit_log.actor_org_id',
    )
    expect(operationalDetail('clear on required column note.org_id')).toBe(
      'clear on required column note.org_id',
    )
    expect(operationalDetail('dangling foreign key audit_log.actor_org_id')).toBe(
      'dangling foreign key audit_log.actor_org_id',
    )
    expect(operationalDetail('cleared foreign key audit_log.actor_user_id')).toBe(
      'cleared foreign key audit_log.actor_user_id',
    )
    expect(operationalDetail('dropped json path cdr_patient_measure.data.<other>')).toBe(
      'dropped json path cdr_patient_measure.data.<other>',
    )
    expect(operationalDetail('dropped json path cdr_patient_measure.data.ears[].<other>')).toBe(
      'dropped json path cdr_patient_measure.data.ears[].<other>',
    )
    expect(operationalDetail('dropped json path cdr_patient_measure.data.<raw>')).toBeUndefined()
    expect(operationalDetail('unmapped json path cdr_patient_measure.data.stub')).toBe(
      'unmapped json path cdr_patient_measure.data.stub',
    )
    expect(operationalDetail('unmapped json path cdr_patient_measure.data.ears[].surprise')).toBe(
      'unmapped json path cdr_patient_measure.data.ears[].surprise',
    )
    expect(operationalDetail('map table absent rpt_org_cohort_recompute_lock')).toBe(
      'map table absent rpt_org_cohort_recompute_lock',
    )
    expect(operationalDetail('local mode requires SANITIZE_DATABASE')).toBe(
      'local mode requires SANITIZE_DATABASE',
    )
    for (const token of [
      'quiver-sanitize',
      'quiver:local',
      'sha-256',
      '@@aurora_server_id',
      'abcdef12',
      'a'.repeat(40),
      'ab'.repeat(32),
      '20261031-abcd1234',
      'expert-determination.yaml',
      'yyyy-mm-dd',
      'schema_mismatch',
      'safe_column_unknown',
    ]) {
      expect(operationalDetail(token)).toBe(token)
    }
    expect(
      operationalDetail('mysqldump --version must contain 8.0. (saw mysqldump  Ver 8.4.1 for mac)'),
    ).toBe('mysqldump --version must contain 8.0.')
    expect(operationalDetail('unmapped json path cdr_patient_measure.data.Jordan')).toBeUndefined()
    expect(operationalDetail('patient.date_of_birth count=3')).toBe('patient.date_of_birth count=3')
    expect(operationalDetail('Jane Doe count=3')).toBeUndefined()
    expect(operationalDetail('bad value addendum is not pinned')).toBe(
      'bad value addendum is not pinned',
    )
    expect(operationalDetail('bad Jordan Hale')).toBeUndefined()
    expect(operationalDetail('missing jane-doe')).toBeUndefined()

    const spawned = Object.assign(new Error('spawn mysqldump ENOENT'), {
      code: 'ENOENT',
      errno: -2,
      syscall: 'spawn',
    })
    expect(safeErrorFields(spawned)).toEqual({
      error: 'Error',
      detail: 'spawn mysqldump ENOENT',
      code: 'ENOENT',
      errno: -2,
    })

    const opened = Object.assign(
      new Error("ENOENT: no such file or directory, open '/tmp/jane-doe.sql'"),
      { code: 'ENOENT', errno: -2, syscall: 'open', path: '/tmp/jane-doe.sql' },
    )
    const fields = safeErrorFields(opened)
    expect(fields).toEqual({ error: 'Error', detail: 'open ENOENT', code: 'ENOENT', errno: -2 })
    expect(JSON.stringify(fields)).not.toContain('jane')

    const refused = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:3306'), {
      code: 'ECONNREFUSED',
    })
    const refusedFields = safeErrorFields(refused)
    expect(refusedFields).toEqual({
      error: 'Error',
      detail: 'ECONNREFUSED',
      code: 'ECONNREFUSED',
    })
    expect(JSON.stringify(refusedFields)).not.toContain('127.0.0.1')
  })
})
