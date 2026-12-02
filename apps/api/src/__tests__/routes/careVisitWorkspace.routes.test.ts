import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  CARE_VISIT_WORKSPACE_MAX_PAYLOAD_BYTES,
  patchCareVisitWorkspaceRequestSchema,
  type CareVisitWorkspaceSectionKey,
  type CareVisitWorkspaceSectionSchemaMap,
  type CareVisitWorkspaceStatusExtractorMap,
  type PriorReferralHoldCandidate,
  type QuiverAppointmentTypeKey,
} from '@quiver/types'
import {
  CARE_VISIT_WORKSPACE_AUDIT_ACTIONS,
  CARE_VISIT_WORKSPACE_AUDIT_RESOURCE,
} from '../../audit/careVisitWorkspaceAuditActions'
import { createCdrRouter } from '../../routes/cdr'
import { AuditUnavailableError } from '../../services/audit/requireAuditLog'
import { createCareVisitWorkspaceService } from '../../services/careVisitWorkspace/careVisitWorkspaceService'
import type {
  CareVisitWorkspaceRow,
  CareVisitWorkspaceStore,
  PriorEvaluationContextRow,
  WorkspaceLiveVisitRow,
} from '../../services/careVisitWorkspace/careVisitWorkspaceStore'
import { testPrincipal } from '../testPrincipal'

const mockResolve = vi.fn()

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

const ORG_ID = 101
const PATIENT_SLUG = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const VISIT_SLUG = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const WORKSPACE_SLUG = 'cccccccccccccccccccccccc'
const PRIOR_VISIT_SLUG = 'dddddddddddddddddddddddd'
const CORRUPT_PRIOR_SLUG = 'eeeeeeeeeeeeeeeeeeeeeeee'

const REPO_ROOT = join(__dirname, '..', '..', '..', '..', '..')

function grant(keys: string[]) {
  mockResolve.mockResolvedValue({
    features: keys,
    decisions: Object.fromEntries(keys.map((k) => [k, { granted: true, visible: true }])),
  })
}

function makePrincipal(overrides: Partial<ReturnType<typeof testPrincipal>> = {}) {
  return testPrincipal({
    userId: 42,
    homeUserId: 42,
    orgId: ORG_ID,
    effectiveOrgId: ORG_ID,
    canAccessPhi: true,
    ...overrides,
  })
}

const intakeTestSchema = z.object({
  done: z.boolean(),
  hold: z.boolean().optional(),
  cleared: z.boolean().optional(),
})

const testSectionSchemas: CareVisitWorkspaceSectionSchemaMap = {
  intakeReview: intakeTestSchema,
  earCheck: z.object({ done: z.boolean() }),
  resultsOutcome: z.object({ done: z.boolean(), hold: z.boolean().optional() }),
}

const testExtractors: CareVisitWorkspaceStatusExtractorMap = {
  intakeReview: (p) => {
    const v = p as z.infer<typeof intakeTestSchema>
    return {
      complete: v.done,
      referralHoldActive: v.hold === true,
      referralHoldCleared: v.cleared === true,
    }
  },
  earCheck: (p) => ({ complete: (p as { done: boolean }).done }),
  resultsOutcome: (p) => {
    const v = p as { done: boolean; hold?: boolean }
    return { complete: v.done, referralHoldActive: v.hold === true }
  },
}

function emptyRow(): CareVisitWorkspaceRow {
  return {
    id: 777,
    slug: WORKSPACE_SLUG,
    orgId: ORG_ID,
    cdrVisitId: '9001',
    sections: {
      intakeReview: { raw: null, version: 0 },
      earCheck: { raw: null, version: 0 },
      resultsOutcome: { raw: null, version: 0 },
      styleSelection: { raw: null, version: 0 },
      coveragePresentation: { raw: null, version: 0 },
      baselineGoals: { raw: null, version: 0 },
      fitVerification: { raw: null, version: 0 },
      firstListen: { raw: null, version: 0 },
    },
  }
}

interface HarnessOptions {
  enabled?: boolean
  principal?: ReturnType<typeof testPrincipal> | null
  appointmentTypeKey?: QuiverAppointmentTypeKey | null
  appointmentTypeName?: string | null
  row?: CareVisitWorkspaceRow | null
  priorEval?: PriorEvaluationContextRow | null
  priorHolds?: PriorReferralHoldCandidate[]
  priorHoldsTruncated?: boolean
  useTestSchemas?: boolean
  auditError?: Error | null
}

function buildHarness(opts: HarnessOptions = {}) {
  const warn = vi.fn()
  const auditLog = opts.auditError
    ? vi.fn().mockRejectedValue(opts.auditError)
    : vi.fn().mockResolvedValue(undefined)

  let storedRow: CareVisitWorkspaceRow | null = opts.row === undefined ? null : opts.row

  const liveVisit: WorkspaceLiveVisitRow = {
    patientId: 500,
    visitId: '9001',
    visitSlug: VISIT_SLUG,
    visitAnchorAt: new Date('2026-11-30T15:00:00.000Z'),
    visitDate: '2026-11-30',
    appointmentTypeKey: opts.appointmentTypeKey === undefined ? 'testing' : opts.appointmentTypeKey,
    appointmentTypeName:
      opts.appointmentTypeName === undefined ? 'Hearing Evaluation' : opts.appointmentTypeName,
  }

  const store: CareVisitWorkspaceStore = {
    resolveLiveVisit: vi.fn(async (orgId, pSlug, vSlug) => {
      if (orgId === ORG_ID && pSlug === PATIENT_SLUG && vSlug === VISIT_SLUG) return liveVisit
      return null
    }),
    findWorkspace: vi.fn(async () => storedRow),
    findPriorEvaluationContext: vi.fn(async () => opts.priorEval ?? null),
    listPriorReferralHoldCandidates: vi.fn(async () => ({
      candidates: opts.priorHolds ?? [],
      truncated: opts.priorHoldsTruncated ?? false,
    })),
    upsertSectionAtomic: vi.fn(async (params, beforeCommit) => {
      if (
        params.orgId !== ORG_ID ||
        params.patientSlug !== PATIENT_SLUG ||
        params.visitSlug !== VISIT_SLUG
      ) {
        return { kind: 'not_found' as const }
      }
      const key = params.sectionKey as CareVisitWorkspaceSectionKey
      const currentVer = storedRow?.sections[key].version ?? 0
      if (params.expectedVersion !== currentVer) {
        return { kind: 'version_conflict' as const, sectionKey: key, currentVersion: currentVer }
      }
      const nextVer = currentVer + 1
      await beforeCommit({ workspaceId: 777, workspaceSlug: WORKSPACE_SLUG, version: nextVer })
      if (storedRow == null) storedRow = emptyRow()
      storedRow.sections[key] = { raw: params.payload, version: nextVer }
      return {
        kind: 'ok' as const,
        workspaceId: 777,
        workspaceSlug: WORKSPACE_SLUG,
        version: nextVer,
      }
    }),
  }

  const service = createCareVisitWorkspaceService(store, {
    ...(opts.useTestSchemas
      ? { sectionSchemas: testSectionSchemas, statusExtractors: testExtractors }
      : {}),
    warn,
  })

  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    if (opts.principal !== null) {
      req.principal = opts.principal ?? makePrincipal()
    }
    req.audit = { log: auditLog } as never
    next()
  })
  app.use(
    '/api/cdr',
    createCdrRouter({
      dataSource: { getRepository: () => ({}) } as unknown as DataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
      careVisitWorkspaceService: service,
      isCareVisitWorkspaceEnabled: async () => opts.enabled ?? true,
    }),
  )

  return { app, store, auditLog, warn }
}

function listFilesRecursive(dir: string, exts = ['.ts', '.tsx']): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist') continue
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      results.push(...listFilesRecursive(full, exts))
    } else if (exts.some((ext) => entry.endsWith(ext))) {
      results.push(full)
    }
  }
  return results
}

describe('care visit workspace routes (QVR-268)', () => {
  beforeEach(() => {
    grant(['cdr.clinical-review.read'])
  })

  describe('authorization and rollout gate (AC1c, AC6a)', () => {
    it('returns 404 without reading PHI or auditing when rollout gate is off', async () => {
      const h = buildHarness({ enabled: false })
      const getRes = await request(h.app).get(
        `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`,
      )
      const patchRes = await request(h.app)
        .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
        .send({ sectionKey: 'intakeReview', expectedVersion: 0, payload: null })

      expect(getRes.status).toBe(404)
      expect(patchRes.status).toBe(404)
      expect(h.store.resolveLiveVisit).not.toHaveBeenCalled()
      expect(h.auditLog).not.toHaveBeenCalled()
    })

    it('returns 401 unauthenticated, 403 for bullseye.viewer-only, 403 without feature, and 403 when canAccessPhi is false', async () => {
      const unauth = buildHarness({ principal: null })
      expect(
        (
          await request(unauth.app).get(
            `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`,
          )
        ).status,
      ).toBe(401)

      grant(['bullseye.viewer'])
      const bullseyeOnly = buildHarness()
      expect(
        (
          await request(bullseyeOnly.app).get(
            `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`,
          )
        ).status,
      ).toBe(403)
      expect(
        (
          await request(bullseyeOnly.app)
            .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
            .send({ sectionKey: 'intakeReview', expectedVersion: 0, payload: null })
        ).status,
      ).toBe(403)

      grant([])
      const noFeature = buildHarness()
      expect(
        (
          await request(noFeature.app).get(
            `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`,
          )
        ).status,
      ).toBe(403)

      grant(['cdr.clinical-review.read'])
      const noPhi = buildHarness({ principal: makePrincipal({ canAccessPhi: false }) })
      expect(
        (
          await request(noPhi.app).get(
            `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`,
          )
        ).status,
      ).toBe(403)
      expect(noPhi.store.resolveLiveVisit).not.toHaveBeenCalled()
    })
  })

  describe('GET hydration, corrupt-row handling, and BH268P-5 warning/flag (AC2c-e, AC3a, AC3f)', () => {
    it('returns empty default sections, zero prior-eval query for other, and audits non-PHI details', async () => {
      const h = buildHarness({ appointmentTypeKey: 'other', appointmentTypeName: 'Admin' })
      const res = await request(h.app).get(
        `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`,
      )
      expect(res.status).toBe(200)
      expect(res.body.workspaceSlug).toBeNull()
      expect(res.body.railMode).toBe('unsupported')
      expect(res.body.priorEvaluationContext).toBeNull()
      expect(res.body.priorReferralHoldUnknown).toBe(false)
      expect(res.body.sections.intakeReview).toEqual({ data: null, version: 0 })
      expect(h.store.findPriorEvaluationContext).not.toHaveBeenCalled()

      expect(h.auditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          action: CARE_VISIT_WORKSPACE_AUDIT_ACTIONS.read,
          resourceType: CARE_VISIT_WORKSPACE_AUDIT_RESOURCE,
          details: { patientSlug: PATIENT_SLUG, visitSlug: VISIT_SLUG },
        }),
        expect.anything(),
      )
    })

    it('returns unreadable: true for corrupt stored section while keeping valid sibling sections readable (AC3f)', async () => {
      const row = emptyRow()
      row.sections.intakeReview = { raw: { bad: 'corrupt-phi-free-shape' }, version: 3 }
      row.sections.earCheck = { raw: { done: true }, version: 1 }

      const h = buildHarness({ row, useTestSchemas: true })
      const res = await request(h.app).get(
        `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`,
      )
      expect(res.status).toBe(200)
      expect(res.body.sections.intakeReview).toEqual({
        data: null,
        version: 3,
        unreadable: true,
      })
      expect(res.body.sections.earCheck).toEqual({ data: { done: true }, version: 1 })
      expect(h.warn).toHaveBeenCalledWith(
        expect.stringContaining('failed schema parse'),
        expect.objectContaining({
          workspaceSlug: WORKSPACE_SLUG,
          sectionKey: 'intakeReview',
          version: 3,
        }),
      )
      expect(JSON.stringify(h.warn.mock.calls)).not.toContain('corrupt-phi-free-shape')
    })

    it('logs { visitSlug, sectionKey, skippedCount } and sets priorReferralHoldUnknown when prior-hold walk skips corrupt JSON (BH268P-5)', async () => {
      const h = buildHarness({
        useTestSchemas: true,
        priorHolds: [
          {
            visitSlug: CORRUPT_PRIOR_SLUG,
            visitDate: '2026-11-20',
            intakeReview: { corruptSecret: 'patient-note-never-logged' },
            resultsOutcome: null,
          },
          {
            visitSlug: PRIOR_VISIT_SLUG,
            visitDate: '2026-11-10',
            intakeReview: { done: true, hold: true },
            resultsOutcome: null,
          },
        ],
      })
      const res = await request(h.app).get(
        `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`,
      )
      expect(res.status).toBe(200)
      expect(res.body.activePriorReferralHold).toEqual({
        visitSlug: PRIOR_VISIT_SLUG,
        visitDate: '2026-11-10',
        source: 'intake_hold',
      })
      expect(res.body.priorReferralHoldUnknown).toBe(true)
      expect(h.warn).toHaveBeenCalledWith(
        expect.stringContaining('Skipped unparseable prior-visit section'),
        {
          visitSlug: CORRUPT_PRIOR_SLUG,
          sectionKey: 'intakeReview',
          skippedCount: 1,
        },
      )
      expect(JSON.stringify(h.warn.mock.calls)).not.toContain('patient-note-never-logged')
    })

    it('sets priorReferralHoldUnknown=true and warns when the 25-visit prior-hold walk hits its limit unresolved (FLO268C-2)', async () => {
      const h = buildHarness({
        useTestSchemas: true,
        priorHolds: [
          {
            visitSlug: PRIOR_VISIT_SLUG,
            visitDate: '2026-11-10',
            intakeReview: { done: true },
            resultsOutcome: null,
          },
        ],
        priorHoldsTruncated: true,
      })
      const res = await request(h.app).get(
        `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`,
      )
      expect(res.status).toBe(200)
      expect(res.body.activePriorReferralHold).toBeNull()
      expect(res.body.priorReferralHoldUnknown).toBe(true)
      expect(h.warn).toHaveBeenCalledWith(
        expect.stringContaining('reached candidate limit without resolution'),
        {
          visitSlug: VISIT_SLUG,
          limit: 25,
        },
      )
    })

    it('fails closed with 500 when GET audit fails (AC6d)', async () => {
      const h = buildHarness({ auditError: new AuditUnavailableError() })
      const res = await request(h.app).get(
        `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`,
      )
      expect(res.status).toBe(500)
    })
  })

  describe('PATCH validation, payload caps, concurrency, and audit (AC3b-e, AC6d)', () => {
    it('returns 400 SECTION_NOT_SHIPPED for unshipped sections in QVR-268 (AC3e)', async () => {
      const h = buildHarness({ useTestSchemas: false })
      const res = await request(h.app)
        .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
        .send({ sectionKey: 'intakeReview', expectedVersion: 0, payload: null })
      expect(res.status).toBe(400)
      expect(res.body.code).toBe('SECTION_NOT_SHIPPED')
      expect(h.store.upsertSectionAtomic).not.toHaveBeenCalled()
    })

    it('rejects >64 KiB payload with 400 PAYLOAD_TOO_LARGE before Zod parses and >100 KiB with 413 (AC3e)', async () => {
      const h = buildHarness({ useTestSchemas: true })
      const parseSpy = vi.spyOn(patchCareVisitWorkspaceRequestSchema, 'safeParse')
      try {
        const over64k = 'x'.repeat(CARE_VISIT_WORKSPACE_MAX_PAYLOAD_BYTES + 2048)
        const res400 = await request(h.app)
          .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
          .send({ sectionKey: 'intakeReview', expectedVersion: 0, payload: { pad: over64k } })
        expect(res400.status).toBe(400)
        expect(res400.body.code).toBe('PAYLOAD_TOO_LARGE')
        expect(parseSpy).not.toHaveBeenCalled()

        const over100k = 'y'.repeat(110_000)
        const res413 = await request(h.app)
          .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
          .send({ sectionKey: 'intakeReview', expectedVersion: 0, payload: { pad: over100k } })
        expect(res413.status).toBe(413)
      } finally {
        parseSpy.mockRestore()
      }
    })

    it('writes section, returns minimal PATCH response, detects 409 conflict, and audits non-PHI details', async () => {
      const h = buildHarness({ useTestSchemas: true })
      const first = await request(h.app)
        .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
        .send({ sectionKey: 'intakeReview', expectedVersion: 0, payload: { done: true } })
      expect(first.status).toBe(200)
      expect(first.body).toEqual({
        workspaceSlug: WORKSPACE_SLUG,
        sectionKey: 'intakeReview',
        data: { done: true },
        version: 1,
      })
      expect(h.auditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          action: CARE_VISIT_WORKSPACE_AUDIT_ACTIONS.sectionUpdated,
          resourceType: CARE_VISIT_WORKSPACE_AUDIT_RESOURCE,
          resourceId: 777,
          details: {
            patientSlug: PATIENT_SLUG,
            visitSlug: VISIT_SLUG,
            sectionKey: 'intakeReview',
            version: 1,
          },
        }),
        expect.anything(),
      )

      const stale = await request(h.app)
        .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
        .send({ sectionKey: 'intakeReview', expectedVersion: 0, payload: { done: false } })
      expect(stale.status).toBe(409)
      expect(stale.body).toMatchObject({
        code: 'VERSION_CONFLICT',
        sectionKey: 'intakeReview',
        currentVersion: 1,
      })
    })

    it('fails closed with 500 when PATCH audit fails inside beforeCommit (AC6d)', async () => {
      const h = buildHarness({
        useTestSchemas: true,
        auditError: new AuditUnavailableError(),
      })
      const res = await request(h.app)
        .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
        .send({ sectionKey: 'intakeReview', expectedVersion: 0, payload: { done: true } })
      expect(res.status).toBe(500)
    })
  })

  describe('static architectural boundaries (AC5b, AC6g, AC6h)', () => {
    it('AC5b: packages/care-presenter and apps/care PresenterWall have zero @quiver/api-client imports, and PresenterProvider names no Care screens', () => {
      const files = [
        ...listFilesRecursive(join(REPO_ROOT, 'packages/care-presenter/src')),
        join(REPO_ROOT, 'apps/care/src/PresenterWall.tsx'),
      ]
      for (const f of files) {
        const content = readFileSync(f, 'utf8')
        expect(
          content,
          `${relative(REPO_ROOT, f)} must not import @quiver/api-client`,
        ).not.toContain('@quiver/api-client')
      }
      const providerSrc = readFileSync(
        join(REPO_ROOT, 'apps/web/src/features/presenter/PresenterProvider.tsx'),
        'utf8',
      )
      expect(providerSrc).not.toMatch(/['"]care-(?!presenter\b)[a-z-]+['"]/)
    })

    const FORBIDDEN_OUTBOUND_TARGET_RE = /(?:suno|noah|workQueue|scheduledWork|mcp)/i
    const MODULE_SPECIFIER_RE =
      /(?:\b(?:from|import)\s*['"]([^'"]+)['"]|\b(?:import|require)\s*\(\s*['"`]([^'"`]+)['"`]\s*\))/gs

    function findForbiddenOutboundSpecifiers(source: string): string[] {
      const matches: string[] = []
      for (const match of source.matchAll(MODULE_SPECIFIER_RE)) {
        const specifier = match[1] ?? match[2] ?? ''
        if (FORBIDDEN_OUTBOUND_TARGET_RE.test(specifier)) {
          matches.push(specifier)
        }
      }
      return matches
    }

    it('AC6g: careVisitWorkspace service/store/controller/audit have zero Suno, NOAH, workQueue, or MCP imports', () => {
      const paths = [
        join(REPO_ROOT, 'apps/api/src/services/careVisitWorkspace'),
        join(REPO_ROOT, 'apps/api/src/controllers/careVisitWorkspaceController.ts'),
        join(REPO_ROOT, 'apps/api/src/audit/careVisitWorkspaceAuditActions.ts'),
      ]
      const files = paths.flatMap((p) => (statSync(p).isDirectory() ? listFilesRecursive(p) : [p]))
      for (const f of files) {
        const content = readFileSync(f, 'utf8')
        expect(
          findForbiddenOutboundSpecifiers(content),
          `${relative(REPO_ROOT, f)} must stay zero-outbound`,
        ).toEqual([])
      }
    })

    it('AC6g negative: module specifier scan catches multi-line static, re-export, side-effect, dynamic, and require imports (Bob 2)', () => {
      const multiLineSource = `
        import {
          CdrVisit,
        } from '../../entities/CdrVisit'
        import {
          harvestPatient,
          type HarvestResult,
        } from '../cdr/sunoClient'
        export {
          enqueueJob,
        } from '../services/workQueue/client'
        import '../mcp/tools'
        const drain = await import(
          '../services/noahEs/eventDrain'
        )
        const runner = require('../services/scheduledWork/runner')
      `
      expect(findForbiddenOutboundSpecifiers(multiLineSource)).toEqual([
        '../cdr/sunoClient',
        '../services/workQueue/client',
        '../mcp/tools',
        '../services/noahEs/eventDrain',
        '../services/scheduledWork/runner',
      ])
    })

    it('AC6h: single-writer invariant — no file outside careVisitWorkspace/migration/entity/wiring/tests accesses CareVisitWorkspace or care_visit_workspace table', () => {
      const allowedPrefixes = [
        'apps/api/src/services/careVisitWorkspace/',
        'apps/api/src/controllers/careVisitWorkspaceController.ts',
        'apps/api/src/entities/CareVisitWorkspace.ts',
        'apps/api/src/entities/index.ts',
        'apps/api/src/db/data-source.ts',
        'apps/api/src/migrations/1745645100145-CareVisitWorkspace.ts',
        'apps/api/src/audit/careVisitWorkspaceAuditActions.ts',
        'apps/api/src/routes/cdr.ts',
      ]
      const apiFiles = listFilesRecursive(join(REPO_ROOT, 'apps/api/src'))
      for (const f of apiFiles) {
        const rel = relative(REPO_ROOT, f)
        if (rel.includes('__tests__') || rel.endsWith('.test.ts')) continue
        if (allowedPrefixes.some((p) => rel === p || rel.startsWith(p))) continue
        const withoutSettingKey = readFileSync(f, 'utf8').replaceAll(
          'platform.care_visit_workspace',
          '',
        )
        expect(withoutSettingKey, `${rel} must not access CareVisitWorkspace directly`).not.toMatch(
          /\bCareVisitWorkspace\b|\bcare_visit_workspace\b/,
        )
      }
    })
  })
})
