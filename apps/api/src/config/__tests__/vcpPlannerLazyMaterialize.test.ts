import { afterEach, describe, expect, it } from 'vitest'
import { isVcpPlannerLazyMaterialize } from '../env'

const prior = {
  quiver: process.env.QUIVER_ENV,
  name: process.env.ENV_NAME,
  flag: process.env.VCP_PLANNER_LAZY_MATERIALIZE,
}

function restore(): void {
  if (prior.quiver == null) delete process.env.QUIVER_ENV
  else process.env.QUIVER_ENV = prior.quiver
  if (prior.name == null) delete process.env.ENV_NAME
  else process.env.ENV_NAME = prior.name
  if (prior.flag == null) delete process.env.VCP_PLANNER_LAZY_MATERIALIZE
  else process.env.VCP_PLANNER_LAZY_MATERIALIZE = prior.flag
}

describe('isVcpPlannerLazyMaterialize', () => {
  afterEach(() => {
    restore()
  })

  it('is off in prod when the flag is missing or unparseable, and on only for true', () => {
    process.env.QUIVER_ENV = 'prod'
    delete process.env.VCP_PLANNER_LAZY_MATERIALIZE
    expect(isVcpPlannerLazyMaterialize()).toBe(false)

    process.env.VCP_PLANNER_LAZY_MATERIALIZE = ''
    expect(isVcpPlannerLazyMaterialize()).toBe(false)

    process.env.VCP_PLANNER_LAZY_MATERIALIZE = '   '
    expect(isVcpPlannerLazyMaterialize()).toBe(false)

    for (const value of ['maybe', '1', 'yes', 'TRUEE']) {
      process.env.VCP_PLANNER_LAZY_MATERIALIZE = value
      expect(isVcpPlannerLazyMaterialize()).toBe(false)
    }

    process.env.VCP_PLANNER_LAZY_MATERIALIZE = 'true'
    expect(isVcpPlannerLazyMaterialize()).toBe(true)

    process.env.VCP_PLANNER_LAZY_MATERIALIZE = 'FALSE'
    expect(isVcpPlannerLazyMaterialize()).toBe(false)
  })

  it('stays on outside prod when the flag is missing', () => {
    process.env.QUIVER_ENV = 'dev'
    delete process.env.VCP_PLANNER_LAZY_MATERIALIZE
    expect(isVcpPlannerLazyMaterialize()).toBe(true)

    process.env.VCP_PLANNER_LAZY_MATERIALIZE = 'false'
    expect(isVcpPlannerLazyMaterialize()).toBe(false)
  })
})
