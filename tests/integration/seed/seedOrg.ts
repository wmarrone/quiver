import type { DataSource } from 'typeorm'
import { Org } from '../../../apps/api/src/entities/Org'

export async function seedOrg(
  ds: DataSource,
  p: { name: string; type: number; isHipaaCe?: boolean },
): Promise<Org> {
  const o = new Org()
  o.name = p.name
  o.type = p.type
  o.isHipaaCe = p.isHipaaCe ?? false
  o.deactivatedAt = null
  return ds.getRepository(Org).save(o)
}
