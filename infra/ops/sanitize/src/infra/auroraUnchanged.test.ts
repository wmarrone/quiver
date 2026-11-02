import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const auroraPath = new URL('../../../../../infra/envs/prod/aurora.tf', import.meta.url)

describe('prod Aurora is unchanged (QVR-19-AC1)', () => {
  const text = readFileSync(auroraPath, 'utf8')

  it('keeps ingress, deletion protection, and the writer plus reader', () => {
    expect(text).toContain(
      'allowed_security_group_ids = [module.ecs_service.task_security_group_id]',
    )
    expect(text).toMatch(/deletion_protection\s*=\s*true/)
    expect(text).toMatch(/instance_count\s*=\s*2/)
    expect(text).not.toContain('sanitize')
  })
})
