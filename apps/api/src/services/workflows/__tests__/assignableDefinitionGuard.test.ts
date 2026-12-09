import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import {
  NonAssignableDefinitionError,
  RENDER_ONLY_DEFINITION_SLUGS,
  assertAssignmentDefinitionsAssignable,
  assertDefinitionAssignable,
  isDefinitionAssignable,
  isRenderOnlyDefinitionSlug,
  resolveIsAssignableForNewDraft,
} from '../assignableDefinitionGuard'

function mockDefRepo(latest: { slug: string; version: number; isAssignable: boolean } | null) {
  const findOne = vi.fn().mockResolvedValue(latest)
  return {
    findOne,
    dataSource: {
      getRepository: () => ({ findOne }),
    } as unknown as DataSource,
  }
}

function mockAssignmentItemsDs(
  items: Array<{ workflowDefinition: { slug: string; isAssignable: boolean } }>,
) {
  const getMany = vi.fn().mockResolvedValue(items)
  const qb = {
    innerJoinAndSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    getMany,
  }
  return {
    qb,
    dataSource: {
      getRepository: () => ({ createQueryBuilder: () => qb }),
    } as unknown as DataSource,
  }
}

describe('assignableDefinitionGuard (QVR-45 / BH45R-1 / BH45P-1)', () => {
  it('reserves arrow-patient-intake as render-only even if isAssignable is true', () => {
    expect(RENDER_ONLY_DEFINITION_SLUGS.has('arrow-patient-intake')).toBe(true)
    expect(isRenderOnlyDefinitionSlug('arrow-patient-intake')).toBe(true)
    expect(isRenderOnlyDefinitionSlug('stub-consulting')).toBe(false)

    expect(isDefinitionAssignable({ slug: 'arrow-patient-intake', isAssignable: true })).toBe(false)
    expect(isDefinitionAssignable({ slug: 'arrow-patient-intake', isAssignable: false })).toBe(
      false,
    )
    expect(isDefinitionAssignable({ slug: 'custom-render-only', isAssignable: false })).toBe(false)
    expect(isDefinitionAssignable({ slug: 'stub-consulting', isAssignable: true })).toBe(true)
  })

  it('throws NonAssignableDefinitionError with slug when definition is non-assignable', () => {
    expect(() =>
      assertDefinitionAssignable({ slug: 'arrow-patient-intake', isAssignable: false }),
    ).toThrow(NonAssignableDefinitionError)

    try {
      assertDefinitionAssignable({ slug: 'arrow-patient-intake', isAssignable: false })
    } catch (error) {
      expect(error).toBeInstanceOf(NonAssignableDefinitionError)
      expect((error as NonAssignableDefinitionError).slug).toBe('arrow-patient-intake')
      expect((error as Error).name).toBe('NonAssignableDefinitionError')
    }

    expect(() =>
      assertDefinitionAssignable({ slug: 'stub-consulting', isAssignable: true }),
    ).not.toThrow()
  })

  it('BH45P-1: resolveIsAssignableForNewDraft keeps render-only and inherited non-assignable slugs false on v2+', async () => {
    // Reserved render-only slug returns false without hitting DB
    const reserved = mockDefRepo(null)
    await expect(
      resolveIsAssignableForNewDraft(reserved.dataSource, 'arrow-patient-intake'),
    ).resolves.toBe(false)
    expect(reserved.findOne).not.toHaveBeenCalled()

    // Non-reserved slug whose v1 was non-assignable stays non-assignable on v2
    const inherited = mockDefRepo({ slug: 'custom-readonly', version: 1, isAssignable: false })
    await expect(
      resolveIsAssignableForNewDraft(inherited.dataSource, 'custom-readonly'),
    ).resolves.toBe(false)
    expect(inherited.findOne).toHaveBeenCalledWith({
      where: { slug: 'custom-readonly' },
      order: { version: 'DESC' },
    })

    // Assignable prior version stays assignable
    const assignablePrior = mockDefRepo({ slug: 'thi', version: 1, isAssignable: true })
    await expect(resolveIsAssignableForNewDraft(assignablePrior.dataSource, 'thi')).resolves.toBe(
      true,
    )

    // Brand-new non-reserved slug defaults assignable
    const brandNew = mockDefRepo(null)
    await expect(resolveIsAssignableForNewDraft(brandNew.dataSource, 'new-form')).resolves.toBe(
      true,
    )
  })

  it('assertAssignmentDefinitionsAssignable checks every joined definition in one query', async () => {
    const ok = mockAssignmentItemsDs([
      { workflowDefinition: { slug: 'thi', isAssignable: true } },
      { workflowDefinition: { slug: 'dhi', isAssignable: true } },
    ])
    await expect(assertAssignmentDefinitionsAssignable(ok.dataSource, 42)).resolves.toBeUndefined()
    expect(ok.qb.where).toHaveBeenCalledWith('item.workflowAssignmentId = :assignmentId', {
      assignmentId: 42,
    })

    const blocked = mockAssignmentItemsDs([
      { workflowDefinition: { slug: 'thi', isAssignable: true } },
      { workflowDefinition: { slug: 'arrow-patient-intake', isAssignable: false } },
    ])
    await expect(assertAssignmentDefinitionsAssignable(blocked.dataSource, 42)).rejects.toThrow(
      NonAssignableDefinitionError,
    )
  })
})
