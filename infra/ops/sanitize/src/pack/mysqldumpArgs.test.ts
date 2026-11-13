import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap } from '../map/loadMap.js'
import type { MapFile } from '../map/mapSchema.js'
import {
  deleteRowsTables,
  ignoreTables,
  PASS1_FLAG_STRING,
  pass1Args,
  pass2Args,
  pass2FlagString,
  tlsClientArgs,
} from './mysqldumpArgs.js'

const map: MapFile = {
  map_version: 5,
  entries: [
    {
      table: 'express_session',
      action: 'delete_rows',
      semantic_role: 'session_or_token',
      identifies: 'none',
      notes: 'session rows are deleted and the empty table is packed in pass 2',
    },
  ],
}

describe('mysqldump args (QVR-20-AC8)', () => {
  it('builds pass 1 with ignores and pass 2 without them', () => {
    const ignore = ignoreTables(map, ['_sanitize_idmap', 'cdr_patient'])
    expect(ignore).toEqual(['express_session', '_sanitize_idmap'])
    const pass1 = pass1Args('quiver_sanitize', ignore).join(' ')
    expect(pass1.startsWith('--single-transaction --routines --triggers --events=false')).toBe(true)
    expect(pass1).toContain('--ignore-table=quiver_sanitize.express_session')
    expect(pass1).toContain('--ignore-table=quiver_sanitize._sanitize_idmap')
    const pass2 = pass2Args('quiver_sanitize', ['express_session'])
    expect(pass2).not.toContain('--routines')
    expect(pass2.some((arg) => arg.startsWith('--ignore-table'))).toBe(false)
    expect(pass2).toContain('--no-data')
    expect(pass2.at(-1)).toBe('express_session')
    expect(PASS1_FLAG_STRING).toBe(
      '--single-transaction --routines --triggers --events=false --set-gtid-purged=OFF --no-tablespaces --hex-blob --default-character-set=utf8mb4 --skip-comments',
    )
    expect(pass2FlagString()).toBe(
      '--single-transaction --triggers --events=false --set-gtid-purged=OFF --no-tablespaces --hex-blob --default-character-set=utf8mb4 --skip-comments --no-data',
    )
    const previous = process.env.DB_SSL_CA_PATH
    delete process.env.DB_SSL_CA_PATH
    expect(tlsClientArgs()).toEqual([])
    process.env.DB_SSL_CA_PATH = '/opt/aws-rds/global-bundle.pem'
    expect(tlsClientArgs()).toEqual([
      '--ssl-mode=VERIFY_CA',
      '--ssl-ca=/opt/aws-rds/global-bundle.pem',
    ])
    expect(tlsClientArgs('/opt/ca.pem', 'VERIFY_IDENTITY')).toEqual([
      '--ssl-mode=VERIFY_IDENTITY',
      '--ssl-ca=/opt/ca.pem',
    ])
    if (previous === undefined) delete process.env.DB_SSL_CA_PATH
    else process.env.DB_SSL_CA_PATH = previous
  })

  it('the real map ignore list is the delete_rows tables then the helper tables (QVR-20-AC22)', () => {
    const loaded = loadMap(fileURLToPath(new URL('../../classification-map.yaml', import.meta.url)))
    const deleteRows = [
      'assistant_deactivate_token',
      'assistant_oauth_grant',
      'assistant_oauth_transaction',
      'assistant_write_idempotency',
      'attestation_review',
      'auth_otp_attempt',
      'cohort_recompute_receipt',
      'consent_approval',
      'consent_decision',
      'consent_document_version',
      'consent_served',
      'consent_withdrawal',
      'express_session',
      'guest_verification_attempt',
      'marketing_guest_otp_attempt',
      'questionnaire_attestation',
      'rate_limit_hit',
      'rpt_org_cohort_recompute_lock',
    ]
    expect(deleteRowsTables(loaded.map)).toEqual(deleteRows)
    const ignored = ignoreTables(loaded.map, [
      'typeorm_migrations',
      '_sanitize_slugmap',
      '_sanitize_idmap',
      '_sanitize_clone_watermark',
    ])
    expect(ignored.slice(0, deleteRows.length)).toEqual(deleteRows)
    expect(ignored.slice(deleteRows.length)).toEqual([
      '_sanitize_clone_watermark',
      '_sanitize_idmap',
      '_sanitize_slugmap',
    ])
    expect(ignored).not.toContain('typeorm_migrations')
  })
})
