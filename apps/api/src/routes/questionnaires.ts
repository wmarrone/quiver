import { Router } from 'express'
import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import {
  WORKFLOW_AUDIT_ACTIONS,
  QUESTIONNAIRE_AUDIT_RESOURCE_TYPES,
} from '../audit/workflowAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { requirePrincipal } from '../util/principal'
import { requireOperator } from '../services/authz/operatorAccess'
import { canPrincipalAccessPhi } from '../services/authz/withinOrg'
import {
  createQuestionnaireDraft,
  createTestAssignmentWithGrant,
  deleteTestResponse,
  deprecateQuestionnaire,
  getQuestionnaireBySlugVersion,
  getLatestQuestionnaireBySlug,
  getQuestionnaireResponseById,
  listAllQuestionnaires,
  listQuestionnaireResponses,
  publishQuestionnaire,
  submitTestResponse,
  toCatalogEntry,
  ValidationFailedError,
} from '../services/questionnaires'
import { IsNull } from 'typeorm'
import { questionnaireSchema } from '@quiver/types'
import { buildGuestMagicLinkUrl } from '../config/env'
import { Org } from '../entities/Org'
import { consentDecisionStates, presentConsent } from '../services/consent/consentResponseService'
import { consentQuestions } from '../services/consent/consentDocumentService'
import { ConsentRuleError } from '../services/consent/consentText'
import { resolveOwnerOrgId } from '../services/workflows/workflowAssignmentService'
import { parseConsentSeen } from '../services/consent/consentResponseService.js'
import {
  isGrantedInAccess,
  resolveEffectiveFeatures,
} from '../services/featureAccess/resolveEffectiveFeatures'
import {
  presentSignatures,
  signatureQuestions,
  staffSignatureView,
} from '../services/signature/attestationService'

export function createQuestionnairesController(dataSource: DataSource) {
  async function list(_req: Request, res: Response): Promise<void> {
    const defs = await listAllQuestionnaires(dataSource)
    res.json({ items: defs.map(toCatalogEntry) })
  }

  async function get(req: Request, res: Response): Promise<void> {
    const slug = String(req.params.slug)
    const version = parseInt(String(req.params.version), 10)
    if (Number.isNaN(version)) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid version')
      return
    }
    const def = await getQuestionnaireBySlugVersion(dataSource, slug, version)
    if (def == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Questionnaire not found')
      return
    }
    const orgId = resolveOwnerOrgId(requirePrincipal(req))
    let consent: Awaited<ReturnType<typeof presentConsent>> | undefined
    if (consentQuestions(def.schema).length > 0) {
      try {
        consent = await presentConsent(dataSource, {
          orgId,
          schema: def.schema,
          response: null,
          recordServed: false,
        })
      } catch {
        consent = undefined
      }
    }
    let signature: Awaited<ReturnType<typeof presentSignatures>> | undefined
    if (signatureQuestions(def.schema).length > 0) {
      try {
        signature = await presentSignatures(dataSource, {
          orgId,
          schema: def.schema,
          response: null,
          recordServed: false,
        })
      } catch {
        signature = undefined
      }
    }
    res.json({
      ...toCatalogEntry(def),
      schema: def.schema,
      ...(consent != null && Object.keys(consent).length > 0 ? { consent } : {}),
      ...(signature != null && Object.keys(signature).length > 0 ? { signature } : {}),
    })
  }

  async function createDraft(req: Request, res: Response): Promise<void> {
    requirePrincipal(req)
    const body = req.body as { slug?: unknown; title?: unknown; schema?: unknown; isPhi?: unknown }
    if (typeof body.slug !== 'string' || body.slug.trim().length === 0) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'slug is required')
      return
    }
    if (typeof body.title !== 'string' || body.title.trim().length === 0) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'title is required')
      return
    }
    const parsed = questionnaireSchema.safeParse(body.schema)
    if (!parsed.success) {
      sendProblem(res, 400, PROBLEM_TYPES.validationFailed, 'Invalid schema', undefined, {
        errors: parsed.error.issues,
      })
      return
    }
    try {
      const def = await createQuestionnaireDraft(dataSource, {
        slug: body.slug.trim(),
        title: body.title.trim(),
        schema: parsed.data,
        isPhi: typeof body.isPhi === 'boolean' ? body.isPhi : false,
      })
      await req.audit!.log({
        action: WORKFLOW_AUDIT_ACTIONS.DEFINITION_DRAFT_CREATED,
        resourceType: QUESTIONNAIRE_AUDIT_RESOURCE_TYPES.definition,
        resourceId: def.id,
        details: { slug: def.slug, version: def.version },
      })
      res.status(201).json(toCatalogEntry(def))
    } catch (e) {
      sendProblem(
        res,
        409,
        PROBLEM_TYPES.conflict,
        e instanceof Error ? e.message : 'Unable to create draft',
      )
    }
  }

  async function publish(req: Request, res: Response): Promise<void> {
    const slug = String(req.params.slug)
    const body = req.body as { version?: unknown }
    const version = typeof body.version === 'number' ? body.version : undefined
    try {
      const def = await publishQuestionnaire(dataSource, slug, version)
      await req.audit!.log({
        action: WORKFLOW_AUDIT_ACTIONS.DEFINITION_PUBLISHED,
        resourceType: QUESTIONNAIRE_AUDIT_RESOURCE_TYPES.definition,
        resourceId: def.id,
        details: { slug: def.slug, version: def.version },
      })
      res.json(toCatalogEntry(def))
    } catch (e) {
      sendProblem(
        res,
        409,
        PROBLEM_TYPES.conflict,
        e instanceof Error ? e.message : 'Unable to publish',
      )
    }
  }

  async function deprecate(req: Request, res: Response): Promise<void> {
    const slug = String(req.params.slug)
    const version = parseInt(String(req.params.version), 10)
    if (Number.isNaN(version)) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid version')
      return
    }
    try {
      const def = await deprecateQuestionnaire(dataSource, slug, version)
      await req.audit!.log({
        action: WORKFLOW_AUDIT_ACTIONS.DEFINITION_DEPRECATED,
        resourceType: QUESTIONNAIRE_AUDIT_RESOURCE_TYPES.definition,
        resourceId: def.id,
        details: { slug: def.slug, version: def.version },
      })
      res.json(toCatalogEntry(def))
    } catch (e) {
      sendProblem(
        res,
        409,
        PROBLEM_TYPES.conflict,
        e instanceof Error ? e.message : 'Unable to deprecate',
      )
    }
  }

  async function listResponses(req: Request, res: Response): Promise<void> {
    const slug = String(req.params.slug)
    // Slug-scoped: responses are listed across every version of the slug.
    const def = await getLatestQuestionnaireBySlug(dataSource, slug)
    if (def == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Questionnaire not found')
      return
    }
    const orgSlug = typeof req.query.orgSlug === 'string' ? req.query.orgSlug.trim() : ''
    if (orgSlug.length === 0) {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'orgSlug is required',
        'Pass ?orgSlug=<organization-slug> to scope questionnaire responses to one tenant.',
      )
      return
    }
    const org = await dataSource.getRepository(Org).findOne({
      where: { slug: orgSlug, deactivatedAt: IsNull() },
    })
    if (org == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
      return
    }
    const includeTest = req.query.includeTest === 'true'
    const rows = await listQuestionnaireResponses(dataSource, {
      slug,
      excludeTest: !includeTest,
      ownerOrgId: org.id,
    })
    await req.audit!.log({
      action: WORKFLOW_AUDIT_ACTIONS.RESPONSES_LISTED,
      resourceType: QUESTIONNAIRE_AUDIT_RESOURCE_TYPES.response,
      resourceId: def.id,
      details: {
        count: rows.length,
        includeTest,
        slug,
        allVersions: true,
        ownerOrgId: org.id,
        orgSlug: org.slug,
      },
    })
    res.json({
      items: rows.map(({ response, definition }) => ({
        id: response.id,
        definitionSlug: definition.slug,
        definitionVersion: definition.version,
        definitionTitle: definition.title,
        status: response.status,
        isTest: response.isTest,
        submittedAt: response.submittedAt?.toISOString() ?? null,
        createdAt: response.createdAt.toISOString(),
        updatedAt: response.updatedAt.toISOString(),
      })),
    })
  }

  async function getResponse(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const id = parseInt(String(req.params.id), 10)
    if (Number.isNaN(id)) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid id')
      return
    }
    const orgSlug = typeof req.query.orgSlug === 'string' ? req.query.orgSlug.trim() : ''
    if (orgSlug.length === 0) {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'orgSlug is required',
        'Pass ?orgSlug=<organization-slug> to scope the response to one tenant.',
      )
      return
    }
    const org = await dataSource.getRepository(Org).findOne({
      where: { slug: orgSlug, deactivatedAt: IsNull() },
    })
    if (org == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
      return
    }
    const row = await getQuestionnaireResponseById(dataSource, id, { ownerOrgId: org.id })
    if (row == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Response not found')
      return
    }
    const responseRow = row
    const def = row.workflowAssignmentItem.workflowDefinition
    if (def.isPhi && !canPrincipalAccessPhi(p)) {
      sendProblem(res, 403, PROBLEM_TYPES.phiRestrictedContext, 'PHI access denied')
      return
    }
    await req.audit!.log({
      action: WORKFLOW_AUDIT_ACTIONS.RESPONSE_READ,
      resourceType: QUESTIONNAIRE_AUDIT_RESOURCE_TYPES.response,
      resourceId: row.id,
      details: {
        definitionSlug: def.slug,
        definitionVersion: def.version,
        isPhi: def.isPhi,
        isTest: row.isTest,
        ownerOrgId: org.id,
        orgSlug: org.slug,
      },
    })
    res.json({
      id: row.id,
      definitionSlug: def.slug,
      definitionVersion: def.version,
      definitionTitle: def.title,
      status: row.status,
      isTest: row.isTest,
      answers: row.answers,
      scores: row.scores,
      scoringProvenance: row.scoringProvenance,
      submittedAt: row.submittedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      assignmentSlug: row.workflowAssignmentItem.workflowAssignment?.slug ?? null,
      itemId: row.workflowAssignmentItem.id,
      consentDecisions: await consentDecisionStates(dataSource, row.id),
      ...(await signatureSection()),
    })

    async function signatureSection(): Promise<{
      signature?: Awaited<ReturnType<typeof staffSignatureView>>
    }> {
      if (!p.canAccessPhi) return {}
      const access = await resolveEffectiveFeatures(dataSource, p)
      if (!isGrantedInAccess(access, 'intake.signature')) return {}
      return {
        signature: await staffSignatureView(
          dataSource,
          responseRow.id,
          (responseRow.answers ?? {}) as Record<string, unknown>,
        ),
      }
    }
  }

  async function postTestResponse(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const slug = String(req.params.slug)
    const version = parseInt(String(req.params.version), 10)
    if (Number.isNaN(version)) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid version')
      return
    }
    const body = req.body as { answers?: unknown; consentSeen?: unknown }
    const answers =
      body.answers != null && typeof body.answers === 'object' && !Array.isArray(body.answers)
        ? (body.answers as Record<string, unknown>)
        : null
    if (answers == null) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'answers object is required')
      return
    }
    try {
      const result = await submitTestResponse(
        dataSource,
        p,
        slug,
        version,
        answers,
        parseConsentSeen(body.consentSeen),
      )
      await req.audit!.log({
        action: WORKFLOW_AUDIT_ACTIONS.TEST_RESPONSE_SAVED,
        resourceType: QUESTIONNAIRE_AUDIT_RESOURCE_TYPES.response,
        resourceId: result.responseId,
        details: { slug, version, isTest: true },
      })
      await req.audit!.log({
        action: WORKFLOW_AUDIT_ACTIONS.RESPONSE_SCORED,
        resourceType: QUESTIONNAIRE_AUDIT_RESOURCE_TYPES.response,
        resourceId: result.responseId,
        details: { scoreNames: result.scores.map((s) => s.name) },
      })
      res.status(201).json({
        responseId: result.responseId,
        status: 'submitted',
        scores: result.scores,
        scoringProvenance: result.scoringProvenance,
      })
    } catch (e) {
      if (e instanceof ConsentRuleError && e.problem === 'consent-version-changed') {
        sendProblem(res, 409, PROBLEM_TYPES.consentVersionChanged, e.message)
        return
      }
      if (e instanceof ValidationFailedError) {
        sendProblem(res, 422, PROBLEM_TYPES.validationFailed, 'Validation failed', undefined, {
          errors: e.errors,
        })
        return
      }
      sendProblem(
        res,
        409,
        PROBLEM_TYPES.conflict,
        e instanceof Error ? e.message : 'Unable to save test response',
      )
    }
  }

  async function removeTestResponse(req: Request, res: Response): Promise<void> {
    const id = parseInt(String(req.params.id), 10)
    if (Number.isNaN(id)) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid id')
      return
    }
    const orgSlug = typeof req.query.orgSlug === 'string' ? req.query.orgSlug.trim() : ''
    if (orgSlug.length === 0) {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'orgSlug is required',
        'Pass ?orgSlug=<organization-slug> to scope the test response to one tenant.',
      )
      return
    }
    const org = await dataSource.getRepository(Org).findOne({
      where: { slug: orgSlug, deactivatedAt: IsNull() },
    })
    if (org == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
      return
    }
    const deleted = await deleteTestResponse(dataSource, id, { ownerOrgId: org.id })
    if (deleted === 'missing') {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Test response not found')
      return
    }
    if (deleted === 'kept') {
      sendProblem(
        res,
        409,
        PROBLEM_TYPES.conflict,
        'Test response is kept because it holds consent evidence',
      )
      return
    }
    await req.audit!.log({
      action: WORKFLOW_AUDIT_ACTIONS.TEST_RESPONSE_DELETED,
      resourceType: QUESTIONNAIRE_AUDIT_RESOURCE_TYPES.response,
      resourceId: id,
      details: { ownerOrgId: org.id, orgSlug: org.slug },
    })
    res.status(204).end()
  }

  async function createTestAssignment(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const body = req.body as {
      definitionSlug?: unknown
      definitionVersion?: unknown
      surface?: unknown
    }
    if (typeof body.definitionSlug !== 'string') {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'definitionSlug is required')
      return
    }
    try {
      const { assignment, rawToken } = await createTestAssignmentWithGrant(dataSource, p, {
        definitionSlug: body.definitionSlug,
        definitionVersion:
          typeof body.definitionVersion === 'number' ? body.definitionVersion : undefined,
        surface:
          body.surface === 'care' || body.surface === 'apex' || body.surface === 'web'
            ? body.surface
            : undefined,
      })
      const devLinkUrl =
        process.env.QUIVER_ENV === 'dev' || process.env.QUIVER_ENV === 'test'
          ? buildGuestMagicLinkUrl(assignment, rawToken)
          : undefined
      const grantToken =
        process.env.QUIVER_ENV === 'dev' || process.env.QUIVER_ENV === 'test' ? rawToken : undefined
      res.status(201).json({
        assignmentSlug: assignment.slug,
        ...(grantToken != null ? { grantToken } : {}),
        ...(devLinkUrl != null ? { devLinkUrl } : {}),
      })
    } catch (e) {
      sendProblem(
        res,
        409,
        PROBLEM_TYPES.conflict,
        e instanceof Error ? e.message : 'Unable to create test assignment',
      )
    }
  }

  return {
    list,
    get,
    createDraft,
    publish,
    deprecate,
    listResponses,
    getResponse,
    postTestResponse,
    removeTestResponse,
    createTestAssignment,
  }
}

export function createQuestionnairesRouter(dataSource: DataSource) {
  const r = Router()
  const c = createQuestionnairesController(dataSource)
  r.use(requireOperator())
  r.get('/', c.list)
  r.get('/responses/:id', c.getResponse)
  r.delete('/responses/:id', c.removeTestResponse)
  r.get('/:slug/responses', c.listResponses)
  r.get('/:slug/:version', c.get)
  r.post('/', c.createDraft)
  r.post('/:slug/publish', c.publish)
  r.post('/:slug/:version/deprecate', c.deprecate)
  r.post('/:slug/:version/test-response', c.postTestResponse)
  r.post('/test-assignment', c.createTestAssignment)
  return r
}
