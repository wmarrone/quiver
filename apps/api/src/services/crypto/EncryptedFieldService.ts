import { DecryptCommand, EncryptCommand, type KMSClient } from '@aws-sdk/client-kms'

export type FieldPurpose =
  | 'external_credential.password'
  | 'org_ehr_connection.bearer_token'
  | 'auth_domain.oidc_client_secret'
  | 'noah_es_connection.grant_snapshot'
  | 'noah_es_connection.event_notification_secret'
  | 'marketing_support_list.webhook_header'
  | 'assistant_oauth_grant.cognito_refresh'
  | 'assistant_oauth_transaction.pkce_verifier'
  | 'assistant_oauth_transaction.cognito_refresh'

export type FieldRef = { purpose: FieldPurpose; subject: string }

export class PlaintextTooLargeError extends Error {
  readonly code = 'PLAINTEXT_TOO_LARGE'
  constructor(byteLength: number, maxBytes: number) {
    super(`Plaintext is ${byteLength} bytes; max for field encryption is ${maxBytes}`)
    this.name = 'PlaintextTooLargeError'
  }
}

export class CiphertextCorruptError extends Error {
  readonly code = 'CIPHERTEXT_CORRUPT'
  constructor(message = 'Ciphertext is malformed or not v1') {
    super(message)
    this.name = 'CiphertextCorruptError'
  }
}

export class FieldDecryptFailedError extends Error {
  readonly code = 'FIELD_DECRYPT_FAILED'
  constructor(cause?: unknown) {
    super('Failed to decrypt field')
    this.name = 'FieldDecryptFailedError'
    if (cause instanceof Error) this.cause = cause
  }
}

const PREFIX = 'v1:'

/** Under the KMS 4 KB plaintext cap with headroom; Zod schemas cap lower. */
export const MAX_PLAINTEXT_BYTES = 3072

export function buildEncryptionContext(env: string, ref: FieldRef): Record<string, string> {
  return {
    env,
    purpose: ref.purpose,
    subject: ref.subject,
  }
}

export type EncryptedFieldServiceDeps = {
  kms: KMSClient
  keyArn: string
  env: string
}

/**
 * Direct KMS Encrypt/Decrypt for org-scoped field ciphertext (`v1:` + base64).
 * @see docs/adr/0005-application-field-encryption.md
 */
export class EncryptedFieldService {
  private readonly kms: KMSClient
  private readonly keyArn: string
  private readonly env: string

  constructor(deps: EncryptedFieldServiceDeps) {
    if (deps.keyArn.length === 0) {
      throw new Error('APP_FIELDS_KMS_KEY_ARN is required for field encryption')
    }
    this.kms = deps.kms
    this.keyArn = deps.keyArn
    this.env = deps.env
  }

  async encrypt(plaintext: string, ref: FieldRef): Promise<string> {
    const byteLength = Buffer.byteLength(plaintext, 'utf8')
    if (byteLength > MAX_PLAINTEXT_BYTES) {
      throw new PlaintextTooLargeError(byteLength, MAX_PLAINTEXT_BYTES)
    }
    const EncryptionContext = buildEncryptionContext(this.env, ref)
    const out = await this.kms.send(
      new EncryptCommand({
        KeyId: this.keyArn,
        Plaintext: Buffer.from(plaintext, 'utf8'),
        EncryptionContext,
      }),
    )
    if (out.CiphertextBlob == null) {
      throw new Error('KMS Encrypt returned no CiphertextBlob')
    }
    return PREFIX + Buffer.from(out.CiphertextBlob).toString('base64')
  }

  async decrypt(ciphertext: string, ref: FieldRef): Promise<string> {
    if (!ciphertext.startsWith(PREFIX)) {
      throw new CiphertextCorruptError()
    }
    let blob: Buffer
    try {
      blob = Buffer.from(ciphertext.slice(PREFIX.length), 'base64')
    } catch {
      throw new CiphertextCorruptError()
    }
    if (blob.length === 0) {
      throw new CiphertextCorruptError()
    }
    const EncryptionContext = buildEncryptionContext(this.env, ref)
    try {
      const out = await this.kms.send(
        new DecryptCommand({
          CiphertextBlob: blob,
          EncryptionContext,
        }),
      )
      if (out.Plaintext == null) {
        throw new FieldDecryptFailedError(new Error('KMS Decrypt returned no Plaintext'))
      }
      return Buffer.from(out.Plaintext).toString('utf8')
    } catch (e) {
      if (e instanceof FieldDecryptFailedError) throw e
      throw new FieldDecryptFailedError(e)
    }
  }
}
