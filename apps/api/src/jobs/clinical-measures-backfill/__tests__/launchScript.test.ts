import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('clinical measures backfill launch script', () => {
  const script = readFileSync(
    join(__dirname, '../../../../../../scripts/cd/run-clinical-measures-backfill-task.sh'),
    'utf8',
  )

  it('pins private subnets and a disabled public IP and does not register a task', () => {
    expect(script).toContain('assignPublicIp')
    expect(script).toContain('DISABLED')
    expect(script).not.toContain('ENABLED')
    expect(script).toContain('private_subnet_ids')
    expect(script).toContain('task_security_group_id')
    expect(script).not.toContain('register-task-definition')
    expect(script).not.toMatch(/subnet-[0-9a-f]/)
    expect(script).toContain('--org')
    expect(script).toContain('CLINICAL_MEASURES_BACKFILL_DRY_RUN')
    expect(script).toContain('${CLINICAL_MEASURES_BACKFILL_DRY_RUN:-true}')
    expect(script).toContain('CLINICAL_MEASURES_BACKFILL_OPERATOR')
    expect(script).toContain('QUIVER_COMMIT_SHA')
    expect(script).not.toContain('DB_PASSWORD')
    expect(script).not.toContain('DB_HOST')
    expect(script).not.toContain('valueFrom')
  })
})
