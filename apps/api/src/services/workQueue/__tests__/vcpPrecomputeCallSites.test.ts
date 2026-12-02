import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { VCP_PRECOMPUTE_ORIGINS } from '../scheduledWorkQueue'

const src = join(__dirname, '../../../')

function files(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === '__tests__' || name === 'node_modules') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...files(path))
    else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) out.push(path)
  }
  return out
}

function rel(path: string): string {
  return relative(src, path)
}

describe('vcp.precompute call sites', () => {
  const sources = files(src)

  it('allows the planner origins, including concession mapping', () => {
    expect([...VCP_PRECOMPUTE_ORIGINS]).toEqual([
      'timezone-save',
      'operator',
      'operator-follow-on',
      'concession-mapping',
      'concession-mapping-reconcile',
      'mapping-change',
    ])
  })

  it('calls enqueueVcpPrecompute only from the named writers', () => {
    const hits = sources
      .filter((file) => readFileSync(file, 'utf8').includes('enqueueVcpPrecompute('))
      .map(rel)
      .sort()
    expect(hits).toEqual(
      [
        join('controllers', 'cdrAdjustmentTypeMappingController.ts'),
        join('controllers', 'cdrAppointmentTypeController.ts'),
        join('controllers', 'cdrFeeMappingController.ts'),
        join('controllers', 'operatorBackgroundWorkController.ts'),
        join('services', 'vcp', 'concessionMappingRevision.ts'),
        join('services', 'workQueue', 'scheduledWorkHandlers.ts'),
        join('services', 'workQueue', 'scheduledWorkQueue.ts'),
      ].sort(),
    )
  })

  it('keeps the reconcile origin in the queue, the revision service, the handler, and the nightly job', () => {
    const hits = sources
      .filter((file) => readFileSync(file, 'utf8').includes('concession-mapping-reconcile'))
      .map(rel)
      .sort()
    expect(hits).toEqual(
      [
        join('services', 'vcp', 'concessionMappingRevision.ts'),
        join('services', 'workQueue', 'scheduledWorkHandlers.ts'),
        join('services', 'workQueue', 'scheduledWorkQueue.ts'),
      ].sort(),
    )
  })

  it('imports reconcileAll only from the nightly job', () => {
    const hits = sources
      .filter((file) => readFileSync(file, 'utf8').includes('reconcileAll'))
      .map(rel)
      .sort()
    expect(hits).toEqual(
      [
        join('jobs', 'precompute', 'run.ts'),
        join('services', 'vcp', 'concessionMappingRevision.ts'),
      ].sort(),
    )
  })

  it('queues a time-zone save only from the location controller', () => {
    const hits = sources
      .filter((file) => readFileSync(file, 'utf8').includes('enqueueLocationTimeZoneChange('))
      .map(rel)
      .sort()
    expect(hits).toEqual(
      [
        join('controllers', 'locationController.ts'),
        join('services', 'workQueue', 'scheduledWorkQueue.ts'),
      ].sort(),
    )
  })

  it('inserts scheduled_work_item only from the queue', () => {
    const hits = sources
      .filter((file) => /INSERT INTO [`]?scheduled_work_item/i.test(readFileSync(file, 'utf8')))
      .map(rel)
      .sort()
    expect(hits).toEqual([join('services', 'workQueue', 'scheduledWorkQueue.ts')])
  })

  it('does not put origin on a payload object', () => {
    const hits = sources
      .filter((file) => /payload\s*:\s*\{[^}]*\borigin\b/s.test(readFileSync(file, 'utf8')))
      .map(rel)
    expect(hits).toEqual([])
  })
})
