import { describe, expect, it, vi } from 'vitest'
import { checkPacketCompletion } from '../../services/guest/workflowGrantService'
import type { DataSource } from 'typeorm'
import { WorkflowAssignmentItem } from '../../entities/WorkflowAssignmentItem'

describe('checkPacketCompletion', () => {
  it('returns false when there are no required items', async () => {
    const dataSource = {
      getRepository: () => ({
        find: vi.fn().mockResolvedValue([
          { isRequired: false, status: 'submitted' },
          { isRequired: false, status: 'pending' },
        ]),
      }),
    } as unknown as DataSource
    await expect(checkPacketCompletion(dataSource, 1)).resolves.toBe(false)
  })

  it('returns true when all required items are submitted', async () => {
    const dataSource = {
      getRepository: (entity: unknown) => {
        if (entity === WorkflowAssignmentItem) {
          return {
            find: vi.fn().mockResolvedValue([
              { isRequired: true, status: 'submitted' },
              { isRequired: false, status: 'pending' },
            ]),
          }
        }
        throw new Error('unexpected entity')
      },
    } as unknown as DataSource
    await expect(checkPacketCompletion(dataSource, 1)).resolves.toBe(true)
  })
})
