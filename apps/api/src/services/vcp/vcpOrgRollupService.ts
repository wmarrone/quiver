import { IsNull, type DataSource } from 'typeorm'
import { isPracticeOrgTypeCode } from '@quiver/types'
import { Org } from '../../entities/Org'
import { collectDownwardPractices } from '../operational/resolveOpsScope'

export type PracticeOrgRollup = {
  orgIds: number[]
  orgSlugs: string[]
}

export class VcpOrgRollupService {
  constructor(private readonly dataSource: DataSource) {}

  async resolvePracticeOrgs(focusOrgId: number): Promise<PracticeOrgRollup> {
    const focusOrg = await this.dataSource.getRepository(Org).findOne({
      where: { id: focusOrgId, deactivatedAt: IsNull() },
    })
    if (focusOrg == null) {
      return { orgIds: [], orgSlugs: [] }
    }

    if (isPracticeOrgTypeCode(focusOrg.type)) {
      return { orgIds: [focusOrg.id], orgSlugs: [focusOrg.slug] }
    }

    const practices = await collectDownwardPractices(this.dataSource, focusOrgId, 0)
    const sorted = [...practices].sort((a, b) => a.id - b.id)
    return {
      orgIds: sorted.map((practice) => practice.id),
      orgSlugs: sorted.map((practice) => practice.slug),
    }
  }
}

export function createVcpOrgRollupService(dataSource: DataSource): VcpOrgRollupService {
  return new VcpOrgRollupService(dataSource)
}
