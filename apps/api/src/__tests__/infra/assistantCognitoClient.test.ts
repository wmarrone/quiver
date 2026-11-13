import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '../../../../../')

describe('assistant Cognito client terraform', () => {
  it('keeps quiver/api.read off the SPA client and leaves assistant write attributes empty', () => {
    const main = fs.readFileSync(path.join(repoRoot, 'infra/modules/cognito/main.tf'), 'utf8')
    const spaStart = main.indexOf('resource "aws_cognito_user_pool_client" "app"')
    const assistantStart = main.indexOf('resource "aws_cognito_user_pool_client" "assistant"')
    expect(spaStart).toBeGreaterThan(-1)
    expect(assistantStart).toBeGreaterThan(spaStart)
    const spa = main.slice(spaStart, assistantStart)
    const assistant = main.slice(assistantStart)
    expect(spa).not.toContain('quiver/api.read')
    expect(spa).not.toContain('quiver/api.write')
    expect(assistant).toContain('quiver/api.read')
    expect(assistant).toContain('quiver/api.write')
    expect(assistant).toContain('write_attributes = []')
    expect(assistant).toContain('read_attributes  = ["email"]')
    const secrets = fs.readFileSync(path.join(repoRoot, 'infra/modules/secrets/main.tf'), 'utf8')
    expect(secrets).toContain('cognito-assistant-app-client')
    const policy = fs.readFileSync(
      path.join(repoRoot, 'docs/iam/api-task-role.policy.json'),
      'utf8',
    )
    expect(policy).toContain('cognito-assistant-app-client-*')
    const observability = fs.readFileSync(
      path.join(repoRoot, 'infra/modules/observability/main.tf'),
      'utf8',
    )
    expect(observability).toContain('assistant_cognito_revoke_pending')
    expect(observability).toContain('AssistantCognitoRevokePending')
  })
})
