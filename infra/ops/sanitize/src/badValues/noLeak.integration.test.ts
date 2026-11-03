import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { gunzipSync, gzipSync } from 'node:zlib'
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { GetCallerIdentityCommand, STSClient } from '@aws-sdk/client-sts'
import { mockClient } from 'aws-sdk-client-mock'
import { beforeEach, describe, expect, it } from 'vitest'
import '../testSetup/localOnly.js'
import { fetchPack, type FetchDeps } from '../fetch/fetchPack.js'
import { extractPack, reportFrame } from '../pack/packArchive.js'
import { edgeCaseReport } from './ledger.js'

const RUN_ID = '20261028-abcd1234'
const s3 = mockClient(S3Client)
const sts = mockClient(STSClient)

function body(bytes: Buffer) {
  return Object.assign(Readable.from([bytes]), {
    transformToByteArray: async () => new Uint8Array(bytes),
  }) as never
}

function deps(): FetchDeps {
  return {
    s3: new S3Client({}),
    sts: new STSClient({}),
    audit: { write: async () => undefined },
    bucket: 'packs-bucket',
    now: () => Date.UTC(2026, 9, 29, 12, 0, 0),
  }
}

describe('edge-case report delivery (AC 2, AC 3)', () => {
  beforeEach(() => {
    s3.reset()
    sts.reset()
    sts
      .on(GetCallerIdentityCommand)
      .resolves({ Arn: 'arn:aws:sts::1:assumed-role/sanitize-operator/s1' })
  })

  it('fetches the pack and keeps raw values out of the report', async () => {
    const report = JSON.stringify(
      edgeCaseReport([
        {
          table: 'patient',
          column: 'date_of_birth',
          reason_code: 'dob_unreadable',
          action: 'blanked_to_null',
          rows_affected: 1,
          non_null_rows: 1,
          share: 1,
          high_share: false,
          where_found: 'preflight',
          description: 'date of birth was not a calendar date and was blanked',
        },
      ]),
    )
    const gzipped = gzipSync(
      Buffer.concat([reportFrame(report), Buffer.from('CREATE TABLE patient (id int);\n')]),
    )
    const sha = createHash('sha256').update(gzipped).digest('hex')
    s3.on(GetObjectCommand).callsFake((input: { Key: string }) => {
      if (input.Key.endsWith('.manifest.json')) {
        return Promise.resolve({
          Body: body(
            Buffer.from(JSON.stringify({ run_id: RUN_ID, source: 'prod-clone', sha256: sha })),
          ),
        })
      }
      return Promise.resolve({ Body: body(gzipped) })
    })
    const outDir = mkdtempSync(join(tmpdir(), 'sanitize-noleak-'))
    const fetched = await fetchPack(deps(), {
      runId: RUN_ID,
      purpose: 'QA walk of the audiology report',
      outDir,
    })
    const unpacked = extractPack(gunzipSync(readFileSync(fetched.packPath)))
    expect(fetched.sha256).toBe(sha)
    expect(unpacked.report).toContain('dob_unreadable')
    expect(unpacked.report).not.toContain('hash')
    expect(unpacked.sql.toString('utf8')).toContain('CREATE TABLE')
    expect(unpacked.report).not.toMatch(/\d{4}-\d{2}-\d{2}/)
  })

  it('refuses a pack whose hash does not match', async () => {
    const pack = gzipSync(Buffer.from('CREATE TABLE patient (id int);\n'))
    s3.on(GetObjectCommand).callsFake((input: { Key: string }) => {
      if (input.Key.endsWith('.manifest.json')) {
        return Promise.resolve({
          Body: body(
            Buffer.from(
              JSON.stringify({ run_id: RUN_ID, source: 'prod-clone', sha256: 'a'.repeat(64) }),
            ),
          ),
        })
      }
      return Promise.resolve({ Body: body(pack) })
    })
    const outDir = mkdtempSync(join(tmpdir(), 'sanitize-noleak-'))
    await expect(
      fetchPack(deps(), { runId: RUN_ID, purpose: 'QA walk of the audiology report', outDir }),
    ).rejects.toThrow(/hash does not match/)
  })
})
