import { BaseSequencer } from 'vitest/node'

type Spec = { moduleId: string }

function isProof(spec: Spec): boolean {
  const id = spec.moduleId.replaceAll('\\', '/')
  return (
    id.endsWith('/qvr188/workerMarker.test.ts') || id.endsWith('/qvr188/workerOther.test.ts')
  )
}

/** Keep the two scratch proofs on one shard and start them on the two workers. */
export class IsolationSequencer extends BaseSequencer {
  async shard(files: Spec[]): Promise<Spec[]> {
    const index = this.ctx.config.shard?.index
    const picked = (await super.shard(files as never)) as Spec[]
    if (index === 1) {
      const have = new Set(picked)
      const extra = files.filter((file) => isProof(file) && !have.has(file))
      return [...extra, ...picked]
    }
    if (index != null) return picked.filter((file) => !isProof(file))
    return picked
  }

  async sort(files: Spec[]): Promise<Spec[]> {
    const sorted = (await super.sort(files as never)) as Spec[]
    const proofs = sorted.filter((file) => isProof(file))
    const rest = sorted.filter((file) => !isProof(file))
    return [...proofs, ...rest]
  }
}
