import { describe, expect, it } from 'vitest'
import { parseCdrHarvestArgs } from '../parseArgs'

describe('jobs/cdr-harvest/parseArgs (QVR-247-AC27, BH247P-5)', () => {
  it('enables visitWindow strictly when --visit-window CLI flag is passed', () => {
    expect(parseCdrHarvestArgs(['--visit-window'], {})).toEqual({
      dryRun: false,
      orgRaw: undefined,
      visitWindow: true,
    })
    expect(parseCdrHarvestArgs(['--visit-window', '--org=acme'], {})).toEqual({
      dryRun: false,
      orgRaw: 'acme',
      visitWindow: true,
    })
  })

  it('defaults visitWindow to false and ignores any CDR_HARVEST_VISIT_WINDOW env var', () => {
    expect(
      parseCdrHarvestArgs([], {
        CDR_HARVEST_VISIT_WINDOW: 'true',
      }),
    ).toEqual({
      dryRun: false,
      orgRaw: undefined,
      visitWindow: false,
    })
    expect(
      parseCdrHarvestArgs(['--dry-run', '--org', 'demo'], {
        CDR_HARVEST_VISIT_WINDOW: '1',
      }),
    ).toEqual({
      dryRun: true,
      orgRaw: 'demo',
      visitWindow: false,
    })
  })

  it('honors CDR_HARVEST_DRY_RUN and CDR_HARVEST_ORG env vars while rejecting false/0 dry-run strings', () => {
    expect(
      parseCdrHarvestArgs([], {
        CDR_HARVEST_DRY_RUN: 'true',
        CDR_HARVEST_ORG: 'env-org',
      }),
    ).toEqual({
      dryRun: true,
      orgRaw: 'env-org',
      visitWindow: false,
    })
    expect(
      parseCdrHarvestArgs([], {
        CDR_HARVEST_DRY_RUN: 'false',
        CDR_HARVEST_ORG: '',
      }),
    ).toEqual({
      dryRun: false,
      orgRaw: undefined,
      visitWindow: false,
    })
    expect(
      parseCdrHarvestArgs([], {
        CDR_HARVEST_DRY_RUN: '0',
      }),
    ).toEqual({
      dryRun: false,
      orgRaw: undefined,
      visitWindow: false,
    })
  })
})
