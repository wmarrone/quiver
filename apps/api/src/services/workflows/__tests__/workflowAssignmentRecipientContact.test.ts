import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { Principal } from '../../../types/principal'
import type { WorkflowAssignment } from '../../../entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../../../entities/WorkflowAssignmentItem'
import { WorkflowDefinition } from '../../../entities/WorkflowDefinition'
import { CdrPatient } from '../../../entities/CdrPatient'
import { createAssignment, patchAssignment } from '../workflowAssignmentService'

function mockPrincipal(): Principal {
  return {
    userId: 1,
    orgId: 10,
    effectiveOrgId: 10,
  } as unknown as Principal
}

function createSaveDataSource(saved: Record<string, unknown>[]): DataSource {
  return {
    getRepository: (entity: unknown) => {
      if (entity === WorkflowDefinition) {
        return {
          findOne: vi.fn().mockResolvedValue({
            id: 1,
            slug: 'test-all-types',
            version: 1,
            status: 'published',
          }),
        }
      }
      if (entity === WorkflowAssignmentItem) {
        return {
          create: (row: object) => row,
          save: vi.fn(async (row: object) => row),
        }
      }
      return {
        create: (row: object) => row,
        save: vi.fn(async (row: Record<string, unknown>) => {
          saved.push(row)
          return { ...row, id: 42, slug: 'asg1' }
        }),
      }
    },
  } as unknown as DataSource
}

describe('workflowAssignmentService recipient contact normalization', () => {
  it('createAssignment normalizes messy phone and email to E.164 / lowercase', async () => {
    const saved: Record<string, unknown>[] = []
    await createAssignment(createSaveDataSource(saved), mockPrincipal(), {
      recipientName: 'Pat Patient',
      recipientEmail: 'Pat.Patient@Example.COM',
      recipientPhone: '(614) 555-1234',
      items: [{ definitionSlug: 'test-all-types' }],
    })

    expect(saved[0]?.recipientEmail).toBe('pat.patient@example.com')
    expect(saved[0]?.recipientPhone).toBe('+16145551234')
  })

  it('createAssignment rejects unparseable phone', async () => {
    const dataSource = {
      getRepository: () => ({
        create: (row: object) => row,
        save: vi.fn(),
        findOne: vi.fn(),
      }),
    } as unknown as DataSource

    await expect(
      createAssignment(dataSource, mockPrincipal(), {
        recipientName: 'Pat',
        recipientPhone: '123',
        items: [{ definitionSlug: 'test-all-types' }],
      }),
    ).rejects.toThrow(/phone/i)
  })

  it('patchAssignment normalizes a messy phone to E.164', async () => {
    const assignment = {
      recipientName: 'Pat',
      recipientEmail: 'a@b.co',
      recipientPhone: null,
      expiresAt: new Date(),
      verificationPolicy: 'none',
      subjectPatientId: null,
      status: 'draft',
      ownerOrgId: 10,
    } as unknown as WorkflowAssignment

    const save = vi.fn(async (row: WorkflowAssignment) => row)
    const dataSource = {
      getRepository: () => ({ save }),
    } as unknown as DataSource

    const updated = await patchAssignment(dataSource, assignment, {
      recipientPhone: '(614) 555-9999',
    })
    expect(updated.recipientPhone).toBe('+16145559999')
  })

  it('patchAssignment clears phone with null and rejects bad email', async () => {
    const assignment = {
      recipientName: 'Pat',
      recipientEmail: 'a@b.co',
      recipientPhone: '+16145551234',
      expiresAt: new Date(),
      verificationPolicy: 'none',
      subjectPatientId: null,
      status: 'draft',
      ownerOrgId: 10,
    } as unknown as WorkflowAssignment

    const save = vi.fn(async (row: WorkflowAssignment) => row)
    const dataSource = {
      getRepository: () => ({ save }),
    } as unknown as DataSource

    const cleared = await patchAssignment(dataSource, { ...assignment } as WorkflowAssignment, {
      recipientPhone: null,
    })
    expect(cleared.recipientPhone).toBeNull()

    await expect(
      patchAssignment(dataSource, assignment, { recipientEmail: 'not-an-email' }),
    ).rejects.toThrow(/email/i)
  })

  it('createAssignment rejects knowledge policy without a subject patient', async () => {
    const saved: Record<string, unknown>[] = []
    await expect(
      createAssignment(createSaveDataSource(saved), mockPrincipal(), {
        recipientName: 'Pat',
        verificationPolicy: 'knowledge',
        items: [{ definitionSlug: 'test-all-types' }],
      }),
    ).rejects.toThrow(/subject patient/i)
    expect(saved).toHaveLength(0)
  })

  it('patchAssignment sets subject patient on draft via slug', async () => {
    const assignment = {
      recipientName: 'Pat',
      recipientEmail: 'a@b.co',
      recipientPhone: null,
      expiresAt: new Date(),
      verificationPolicy: 'knowledge',
      subjectPatientId: 11,
      status: 'draft',
      ownerOrgId: 10,
    } as unknown as WorkflowAssignment

    const save = vi.fn(async (row: WorkflowAssignment) => row)
    const findOne = vi.fn().mockResolvedValue({ id: 77, slug: 'patslug123456789012345' })
    const dataSource = {
      getRepository: (entity: unknown) => {
        if (entity === CdrPatient) return { findOne }
        return { save }
      },
    } as unknown as DataSource

    const updated = await patchAssignment(dataSource, assignment, {
      subjectPatientSlug: 'patslug123456789012345',
    })
    expect(findOne).toHaveBeenCalled()
    expect(updated.subjectPatientId).toBe(77)
  })

  it('patchAssignment rejects subject patient change when not draft', async () => {
    const assignment = {
      recipientName: 'Pat',
      recipientEmail: 'a@b.co',
      recipientPhone: null,
      expiresAt: new Date(),
      verificationPolicy: 'knowledge',
      subjectPatientId: 11,
      status: 'issued',
      ownerOrgId: 10,
    } as unknown as WorkflowAssignment

    const dataSource = {
      getRepository: () => ({ save: vi.fn() }),
    } as unknown as DataSource

    await expect(
      patchAssignment(dataSource, assignment, { subjectPatientSlug: 'patslug123456789012345' }),
    ).rejects.toThrow(/draft/i)
  })
})
