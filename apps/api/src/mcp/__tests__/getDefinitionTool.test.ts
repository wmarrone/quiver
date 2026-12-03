import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  DEFINITIONS,
  DEFINITION_VERSION,
  REMOVED_DEFINITION_IDS,
  definitionSurfaces,
} from '@quiver/definitions'
import { describe, expect, it } from 'vitest'
import type { Principal } from '../../types/principal'
import { DEFINITIONS_CATALOG_UNREADABLE } from '../definitionsCatalog'
import { executeGetDefinition, GET_DEFINITION_UNREADABLE } from '../getDefinitionTool'

function stamp(req: IncomingMessage, slug = 'home'): void {
  ;(req as IncomingMessage & { principal?: Principal }).principal = {
    effectiveOrgId: 4,
    effectiveOrgSlug: slug,
  } as Principal
}

function respond(body: unknown, status = 200) {
  return (req: IncomingMessage, res: ServerResponse) => {
    res.statusCode = status
    res.end(JSON.stringify(body))
    return req.url
  }
}

const closeRate = {
  id: 'vcp.close-rate',
  kind: 'kpi',
  version: 1,
  label: 'Close rate',
  unit: 'percent',
  axis: 'none',
  plainLanguage: 'Share of new opportunities that close to a sale.',
  inputs: ['datapoint.new-patient'],
  fields: ['VcpPlannerActualsResponse.closeRateActual'],
  bucketDate: 'visit',
  completionClock: 'civil',
  grain: 'patient',
  effectiveDate: '2026-10-21',
  reviewStatus: 'as-built',
  surfaces: ['vcp'],
}

const newPatient = {
  ...closeRate,
  id: 'datapoint.new-patient',
  kind: 'datapoint',
  label: 'New patient',
  inputs: [],
  fields: [],
}

const catalog = { definitionVersion: 1, items: [closeRate, newPatient] }

describe('executeGetDefinition', () => {
  const base = {
    authorization: 'Bearer tok',
    remoteAddress: '203.0.113.8',
  }

  it('rejects a bad id before any composed call', async () => {
    let calls = 0
    const outcome = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'Close Rate' },
      handle: () => {
        calls += 1
      },
    })
    expect(outcome).toEqual({
      kind: 'invalid',
      detail: 'get_definition accepts only id, in prefix.name form, and orgSlug',
    })
    expect(calls).toBe(0)
  })

  it('rejects extra keys before any composed call', async () => {
    let calls = 0
    const outcome = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.close-rate', practiceSlug: 'home' },
      handle: () => {
        calls += 1
      },
    })
    expect(outcome).toEqual({
      kind: 'invalid',
      detail: 'get_definition accepts only id, in prefix.name form, and orgSlug',
    })
    expect(calls).toBe(0)
    const omitted = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: undefined,
      handle: () => {
        calls += 1
      },
    })
    expect(omitted).toEqual({
      kind: 'invalid',
      detail: 'get_definition accepts only id, in prefix.name form, and orgSlug',
    })
    expect(calls).toBe(0)
  })

  it('returns the entry and its resolved inputs without X-Org-Context', async () => {
    let header: unknown
    const outcome = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.close-rate' },
      handle: (req, res) => {
        stamp(req)
        header = req.headers['x-org-context']
        expect(req.url).toBe('/api/definitions')
        respond(catalog)(req, res)
      },
    })
    expect(header).toBeUndefined()
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.body).toEqual({
      ...closeRate,
      sources: [],
      resolvedInputs: [{ id: 'datapoint.new-patient', kind: 'datapoint', label: 'New patient' }],
      upstreamSources: [],
    })
  })

  it('includes traceable upstreamSources on a KPI when upstream definitions declare Suno bindings', async () => {
    const sunoCatalog = {
      definitionVersion: 4,
      items: [
        {
          id: 'rule.testing-appointment',
          kind: 'rule' as const,
          version: 1,
          label: 'Testing appointment',
          unit: 'none' as const,
          axis: 'none' as const,
          plainLanguage: 'Testing appointment.',
          inputs: [],
          fields: [],
          bucketDate: 'visit',
          completionClock: 'central',
          grain: 'appointment',
          effectiveDate: '2026-10-21',
          reviewStatus: 'as-built' as const,
          surfaces: ['vcp' as const],
          sources: [
            {
              origin: 'suno' as const,
              channel: 'dual' as const,
              area: 'Schedule → Appointment',
              label: 'Appointment Type',
              uiContext: 'The Appointment Type dropdown on the Appointment form.',
              feedKind: 'appointment' as const,
              csvColumns: ['appointment_type'],
            },
          ],
        },
        {
          id: 'vcp.test-kpi',
          kind: 'kpi' as const,
          version: 1,
          label: 'Test KPI',
          unit: 'count' as const,
          axis: 'none' as const,
          plainLanguage: 'Count of testing appointments.',
          inputs: ['rule.testing-appointment'],
          fields: [],
          bucketDate: 'visit',
          completionClock: 'central',
          grain: 'appointment',
          effectiveDate: '2026-10-21',
          reviewStatus: 'as-built' as const,
          surfaces: ['vcp' as const],
          sources: [],
        },
      ],
    }

    const outcome = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.test-kpi' },
      handle: (req, res) => {
        stamp(req)
        respond(sunoCatalog)(req, res)
      },
    })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.body).toMatchObject({
      id: 'vcp.test-kpi',
      resolvedInputs: [
        { id: 'rule.testing-appointment', kind: 'rule', label: 'Testing appointment' },
      ],
      upstreamSources: [
        {
          viaIds: ['rule.testing-appointment'],
          source: {
            origin: 'suno',
            area: 'Schedule → Appointment',
            csvColumns: ['appointment_type'],
          },
        },
      ],
    })
  })

  it('fails closed for every removed definition id', async () => {
    for (const removed of REMOVED_DEFINITION_IDS) {
      const outcome = await executeGetDefinition({
        actingOrgId: null,
        effectiveActingOrgId: 1,
        ...base,
        input: { id: removed.id },
        handle: (req, res) => {
          stamp(req)
          respond({
            definitionVersion: DEFINITION_VERSION,
            items: DEFINITIONS.map((entry) => ({
              id: entry.id,
              kind: entry.kind,
              version: entry.version,
              label: entry.label,
              unit: entry.unit,
              axis: entry.axis,
              plainLanguage: entry.plainLanguage,
              inputs: [...entry.inputs],
              fields: [...entry.fields],
              bucketDate: entry.bucketDate,
              completionClock: entry.completionClock,
              grain: entry.grain,
              effectiveDate: entry.effectiveDate,
              reviewStatus: entry.reviewStatus,
              surfaces: definitionSurfaces(entry.id),
            })),
          })(req, res)
        },
      })
      expect(outcome).toEqual({ kind: 'invalid', detail: 'No definition has that id.' })
    }
  })

  it('rejects an unknown id', async () => {
    const outcome = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.missing' },
      handle: (req, res) => {
        stamp(req)
        respond(catalog)(req, res)
      },
    })
    expect(outcome).toEqual({ kind: 'invalid', detail: 'No definition has that id.' })
  })

  it('returns unauthorized, denial, failure, and an unreadable catalog', async () => {
    const unauthorized = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.close-rate' },
      handle: (_req, res) => {
        res.statusCode = 401
        res.end('{}')
      },
    })
    expect(unauthorized).toEqual({ kind: 'unauthorized' })
    const denied = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.close-rate' },
      handle: respond({ type: '/problems/cross-org-denied' }, 403),
    })
    expect(denied).toEqual({ kind: 'denied', principal: null })
    const forbidden = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.close-rate' },
      handle: (req, res) => {
        stamp(req)
        respond({ type: '/problems/forbidden' }, 403)(req, res)
      },
    })
    expect(forbidden.kind).toBe('failed')
    const bad = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.close-rate' },
      handle: (req, res) => {
        stamp(req)
        respond({ items: [{ id: 'vcp.close-rate' }] })(req, res)
      },
    })
    expect(bad).toEqual({ kind: 'invalid', detail: DEFINITIONS_CATALOG_UNREADABLE })
    const missingInput = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.close-rate' },
      handle: (req, res) => {
        stamp(req)
        respond({
          definitionVersion: 1,
          items: [{ ...closeRate, inputs: ['datapoint.missing'] }],
        })(req, res)
      },
    })
    expect(missingInput).toEqual({ kind: 'invalid', detail: GET_DEFINITION_UNREADABLE })
    const badInputs = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.close-rate' },
      handle: (req, res) => {
        stamp(req)
        respond({ items: [{ ...closeRate, inputs: [1] }] })(req, res)
      },
    })
    expect(badInputs).toEqual({ kind: 'invalid', detail: DEFINITIONS_CATALOG_UNREADABLE })
    const notRecord = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.close-rate' },
      handle: (req, res) => {
        stamp(req)
        respond(null)(req, res)
      },
    })
    expect(notRecord).toEqual({ kind: 'invalid', detail: DEFINITIONS_CATALOG_UNREADABLE })
    const badRow = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.close-rate' },
      handle: (req, res) => {
        stamp(req)
        respond({ items: [null] })(req, res)
      },
    })
    expect(badRow).toEqual({ kind: 'invalid', detail: DEFINITIONS_CATALOG_UNREADABLE })
    const missingItems = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.close-rate' },
      handle: (req, res) => {
        stamp(req)
        respond({})(req, res)
      },
    })
    expect(missingItems).toEqual({ kind: 'invalid', detail: DEFINITIONS_CATALOG_UNREADABLE })
    for (const key of [
      'id',
      'kind',
      'version',
      'label',
      'unit',
      'axis',
      'plainLanguage',
      'bucketDate',
      'completionClock',
      'grain',
      'effectiveDate',
      'reviewStatus',
      'fields',
      'surfaces',
    ]) {
      const broken = await executeGetDefinition({
        actingOrgId: null,
        effectiveActingOrgId: 1,
        ...base,
        input: { id: 'vcp.close-rate' },
        handle: (req, res) => {
          stamp(req)
          respond({
            items: [
              {
                ...closeRate,
                [key]: key === 'fields' || key === 'surfaces' ? [1] : key === 'version' ? 'bad' : 1,
              },
            ],
          })(req, res)
        },
      })
      expect(broken).toEqual({ kind: 'invalid', detail: DEFINITIONS_CATALOG_UNREADABLE })
    }
  })

  it('rejects a missing principal and a blank slug', async () => {
    const noPrincipal = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.close-rate' },
      handle: respond(catalog),
    })
    expect(noPrincipal).toEqual({ kind: 'internal' })
    const blankSlug = await executeGetDefinition({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { id: 'vcp.close-rate' },
      handle: (req, res) => {
        stamp(req, '')
        respond(catalog)(req, res)
      },
    })
    expect(blankSlug).toEqual({ kind: 'internal' })
  })
})
