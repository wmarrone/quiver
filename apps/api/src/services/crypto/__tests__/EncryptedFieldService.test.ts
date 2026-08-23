import { DecryptCommand, EncryptCommand, type KMSClient } from '@aws-sdk/client-kms'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  buildEncryptionContext,
  CiphertextCorruptError,
  EncryptedFieldService,
  FieldDecryptFailedError,
  MAX_PLAINTEXT_BYTES,
  PlaintextTooLargeError,
  type FieldRef,
} from '../EncryptedFieldService'

function createMockKms(): KMSClient {
  const store = new Map<string, { plaintext: Buffer; context: Record<string, string> }>()
  return {
    send: async (cmd: unknown) => {
      if (cmd instanceof EncryptCommand) {
        const id = randomUUID()
        const context = { ...(cmd.input.EncryptionContext ?? {}) }
        const plaintext = Buffer.from(cmd.input.Plaintext as Uint8Array)
        store.set(id, { plaintext, context })
        return { CiphertextBlob: Buffer.from(id, 'utf8') }
      }
      if (cmd instanceof DecryptCommand) {
        const id = Buffer.from(cmd.input.CiphertextBlob as Uint8Array).toString('utf8')
        const entry = store.get(id)
        if (entry == null) {
          throw new Error('InvalidCiphertextException')
        }
        const provided = cmd.input.EncryptionContext ?? {}
        for (const key of Object.keys(entry.context)) {
          if (provided[key] !== entry.context[key]) {
            throw new Error('InvalidCiphertextException: encryption context mismatch')
          }
        }
        for (const key of Object.keys(provided)) {
          if (entry.context[key] !== provided[key]) {
            throw new Error('InvalidCiphertextException: encryption context mismatch')
          }
        }
        return { Plaintext: entry.plaintext }
      }
      throw new Error(`Unexpected command: ${String(cmd)}`)
    },
  } as unknown as KMSClient
}

describe('EncryptedFieldService', () => {
  const env = 'test'
  const ref: FieldRef = {
    purpose: 'external_credential.password',
    subject: 'cred-slug-1',
  }

  it('round-trips plaintext', async () => {
    const svc = new EncryptedFieldService({
      kms: createMockKms(),
      keyArn: 'arn:aws:kms:us-east-2:123:key/test',
      env,
    })
    const ciphertext = await svc.encrypt('secret-password', ref)
    expect(ciphertext.startsWith('v1:')).toBe(true)
    await expect(svc.decrypt(ciphertext, ref)).resolves.toBe('secret-password')
  })

  it('fails decrypt when subject differs', async () => {
    const svc = new EncryptedFieldService({
      kms: createMockKms(),
      keyArn: 'arn:aws:kms:us-east-2:123:key/test',
      env,
    })
    const ciphertext = await svc.encrypt('secret-password', ref)
    await expect(
      svc.decrypt(ciphertext, { ...ref, subject: 'other-slug' }),
    ).rejects.toBeInstanceOf(FieldDecryptFailedError)
  })

  it('fails decrypt when purpose differs', async () => {
    const svc = new EncryptedFieldService({
      kms: createMockKms(),
      keyArn: 'arn:aws:kms:us-east-2:123:key/test',
      env,
    })
    const ciphertext = await svc.encrypt('secret-password', ref)
    await expect(
      svc.decrypt(ciphertext, {
        purpose: 'org_ehr_connection.bearer_token',
        subject: ref.subject,
      }),
    ).rejects.toBeInstanceOf(FieldDecryptFailedError)
  })

  it('fails decrypt when env differs', async () => {
    // Rule 2 binds env + purpose + subject; subject and purpose are covered above.
    const kms = createMockKms()
    const encryptSvc = new EncryptedFieldService({
      kms,
      keyArn: 'arn:aws:kms:us-east-2:123:key/test',
      env: 'test',
    })
    const decryptSvc = new EncryptedFieldService({
      kms,
      keyArn: 'arn:aws:kms:us-east-2:123:key/test',
      env: 'prod',
    })
    const ciphertext = await encryptSvc.encrypt('secret-password', ref)
    await expect(decryptSvc.decrypt(ciphertext, ref)).rejects.toBeInstanceOf(
      FieldDecryptFailedError,
    )
  })

  it('throws CiphertextCorruptError for malformed ciphertext (never empty string)', async () => {
    const svc = new EncryptedFieldService({
      kms: createMockKms(),
      keyArn: 'arn:aws:kms:us-east-2:123:key/test',
      env,
    })
    await expect(svc.decrypt('not-v1-ciphertext', ref)).rejects.toBeInstanceOf(
      CiphertextCorruptError,
    )
    await expect(svc.decrypt('', ref)).rejects.toBeInstanceOf(CiphertextCorruptError)
    await expect(svc.decrypt('legacy-plaintext', ref)).rejects.toBeInstanceOf(
      CiphertextCorruptError,
    )
  })

  it('throws PlaintextTooLargeError when over the byte cap', async () => {
    const svc = new EncryptedFieldService({
      kms: createMockKms(),
      keyArn: 'arn:aws:kms:us-east-2:123:key/test',
      env,
    })
    const oversized = 'x'.repeat(MAX_PLAINTEXT_BYTES + 1)
    await expect(svc.encrypt(oversized, ref)).rejects.toBeInstanceOf(PlaintextTooLargeError)
  })

  it('throws on construction with empty keyArn', () => {
    expect(
      () =>
        new EncryptedFieldService({
          kms: createMockKms(),
          keyArn: '',
          env,
        }),
    ).toThrow(/APP_FIELDS_KMS_KEY_ARN/)
  })

  it('buildEncryptionContext binds env, purpose, and subject', () => {
    expect(buildEncryptionContext(env, ref)).toEqual({
      env,
      purpose: ref.purpose,
      subject: ref.subject,
    })
  })
})
