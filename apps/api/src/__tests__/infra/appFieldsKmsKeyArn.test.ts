/**
 * Guard: IAM Resource matching ignores KMS alias ARNs, and Decrypt sends no
 * KeyId, so APP_FIELDS_KMS_KEY_ARN and the task-role policy must use the key
 * ARN (`…:key/<uuid>`). An alias here makes every encrypt/decrypt AccessDenied.
 * @see docs/adr/0005-application-field-encryption.md
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// __tests__/infra → src → api → apps → repo root
const repoRoot = path.resolve(__dirname, '../../../../../')

function readAppFieldsLocal(env: 'test' | 'prod'): string {
  const mainTf = fs.readFileSync(path.join(repoRoot, 'infra', 'envs', env, 'main.tf'), 'utf8')
  const match = /app_fields_kms_key_arn\s*=\s*"([^"]+)"/.exec(mainTf)
  if (match == null) {
    throw new Error(`infra/envs/${env}/main.tf has no app_fields_kms_key_arn local`)
  }
  return match[1]!
}

describe('app_fields_kms_key_arn in env compositions', () => {
  for (const env of ['test', 'prod'] as const) {
    it(`${env} uses a key ARN, never an alias ARN`, () => {
      const arn = readAppFieldsLocal(env)
      expect(arn).toContain(':key/')
      expect(arn).not.toContain(':alias/')
      expect(arn.startsWith('arn:aws:kms:us-east-2:')).toBe(true)
    })
  }
})
