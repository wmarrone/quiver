import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { isOperator } from '../services/authz/operatorAccess'
import {
  approveConsentDraft,
  createConsentDocument,
  getConsentDocument,
  listConsentDocuments,
  publishConsentDraft,
  updateConsentDraft,
} from '../services/consent/consentDocumentService'
import { ConsentRuleError } from '../services/consent/consentText'
import { staffConsentCopy, withdrawConsent } from '../services/consent/consentResponseService'
import { resolveOwnerOrgId } from '../services/workflows/workflowAssignmentService'
import { requirePrincipal } from '../util/principal'

function fail(res: Response, error: unknown): void {
  if (error instanceof ConsentRuleError) {
    const type =
      error.problem === 'consent-version-changed'
        ? '/problems/consent-version-changed'
        : error.status === 404
          ? PROBLEM_TYPES.notFound
          : error.status === 403
            ? PROBLEM_TYPES.forbidden
            : error.status === 409
              ? PROBLEM_TYPES.conflict
              : PROBLEM_TYPES.badRequest
    sendProblem(res, error.status, type, error.message)
    return
  }
  sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Consent request failed')
}

function draftBody(req: Request): { title: string; summary: string; body: string } | null {
  const body = req.body as { title?: unknown; summary?: unknown; body?: unknown }
  if (
    typeof body.title !== 'string' ||
    typeof body.summary !== 'string' ||
    typeof body.body !== 'string'
  ) {
    return null
  }
  return { title: body.title, summary: body.summary, body: body.body }
}

export function createConsentController(dataSource: DataSource) {
  async function list(req: Request, res: Response): Promise<void> {
    const principal = requirePrincipal(req)
    try {
      const rows = await listConsentDocuments(
        dataSource,
        resolveOwnerOrgId(principal),
        isOperator(principal),
      )
      res.json({
        items: rows.map((row) => ({
          slug: row.slug,
          documentKey: row.documentKey,
          consentType: row.consentType,
          platform: row.orgId == null,
          title: row.draftTitle,
          summary: row.draftSummary,
        })),
      })
    } catch (error) {
      fail(res, error)
    }
  }

  async function create(req: Request, res: Response): Promise<void> {
    const principal = requirePrincipal(req)
    const body = req.body as {
      documentKey?: unknown
      consentType?: unknown
      title?: unknown
      summary?: unknown
      body?: unknown
      scope?: unknown
    }
    const draft = draftBody(req)
    if (
      draft == null ||
      typeof body.documentKey !== 'string' ||
      typeof body.consentType !== 'string'
    ) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid consent document')
      return
    }
    const platform = body.scope === 'platform'
    if (platform && !isOperator(principal)) {
      sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Operator access required')
      return
    }
    try {
      const row = await createConsentDocument(dataSource, {
        ...draft,
        documentKey: body.documentKey,
        consentType: body.consentType,
        orgId: platform ? null : resolveOwnerOrgId(principal),
        userId: principal.userId,
      })
      await req.audit!.log({
        action: 'CONSENT_DOCUMENT_DRAFT_SAVED',
        resourceType: 'consent_document',
        resourceId: row.id,
        details: { slug: row.slug },
      })
      res.status(201).json({ slug: row.slug, documentKey: row.documentKey })
    } catch (error) {
      fail(res, error)
    }
  }

  async function get(req: Request, res: Response): Promise<void> {
    const principal = requirePrincipal(req)
    try {
      const row = await getConsentDocument(
        dataSource,
        String(req.params.slug),
        resolveOwnerOrgId(principal),
        isOperator(principal),
      )
      res.json({
        slug: row.slug,
        documentKey: row.documentKey,
        consentType: row.consentType,
        platform: row.orgId == null,
        title: row.draftTitle,
        summary: row.draftSummary,
        body: row.draftBody,
      })
    } catch (error) {
      fail(res, error)
    }
  }

  async function update(req: Request, res: Response): Promise<void> {
    const principal = requirePrincipal(req)
    const draft = draftBody(req)
    if (draft == null) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid consent document')
      return
    }
    const platform = isOperator(principal) && req.body?.scope === 'platform'
    try {
      const row = await updateConsentDraft(
        dataSource,
        String(req.params.slug),
        platform ? null : resolveOwnerOrgId(principal),
        principal.userId,
        draft,
      )
      await req.audit!.log({
        action: 'CONSENT_DOCUMENT_DRAFT_SAVED',
        resourceType: 'consent_document',
        resourceId: row.id,
        details: { slug: row.slug },
      })
      res.json({ slug: row.slug })
    } catch (error) {
      fail(res, error)
    }
  }

  async function approve(req: Request, res: Response): Promise<void> {
    const principal = requirePrincipal(req)
    const platform = isOperator(principal) && req.body?.scope === 'platform'
    try {
      const approval = await approveConsentDraft(
        dataSource,
        String(req.params.slug),
        platform ? null : resolveOwnerOrgId(principal),
        principal.userId,
      )
      await req.audit!.log({
        action: 'CONSENT_APPROVAL_RECORDED',
        resourceType: 'consent_document',
        resourceId: approval.consentDocumentId,
        details: { slug: String(req.params.slug), approverUserId: principal.userId },
      })
      res.status(201).json({ recorded: true })
    } catch (error) {
      fail(res, error)
    }
  }

  async function publish(req: Request, res: Response): Promise<void> {
    const principal = requirePrincipal(req)
    const platform = isOperator(principal) && req.body?.scope === 'platform'
    try {
      const version = await publishConsentDraft(
        dataSource,
        String(req.params.slug),
        platform ? null : resolveOwnerOrgId(principal),
      )
      await req.audit!.log({
        action: 'CONSENT_VERSION_PUBLISHED',
        resourceType: 'consent_document_version',
        resourceId: version.id,
        details: { slug: String(req.params.slug), versionNumber: version.versionNumber },
      })
      res.status(201).json({ versionNumber: version.versionNumber })
    } catch (error) {
      fail(res, error)
    }
  }

  async function copy(req: Request, res: Response): Promise<void> {
    const principal = requirePrincipal(req)
    const itemId = parseInt(String(req.params.itemId), 10)
    if (Number.isNaN(itemId)) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    try {
      const copy = await staffConsentCopy(dataSource, {
        ownerOrgId: resolveOwnerOrgId(principal),
        assignmentSlug: String(req.params.assignmentSlug),
        itemId,
      })
      await req.audit!.log({
        action: 'CONSENT_COPY_READ',
        resourceType: 'workflow_response',
        resourceId: copy.responseId,
        details: { versionIds: copy.versionIds },
      })
      res.type('text/plain').set('Content-Disposition', 'attachment').send(copy.text)
    } catch (error) {
      fail(res, error)
    }
  }

  async function withdraw(req: Request, res: Response): Promise<void> {
    const principal = requirePrincipal(req)
    const itemId = parseInt(String(req.params.itemId), 10)
    const questionId = (req.body as { questionId?: unknown }).questionId
    if (Number.isNaN(itemId) || typeof questionId !== 'string') {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid withdrawal')
      return
    }
    try {
      const row = await withdrawConsent(dataSource, {
        ownerOrgId: resolveOwnerOrgId(principal),
        assignmentSlug: String(req.params.assignmentSlug),
        itemId,
        questionId,
        actorUserId: principal.userId,
      })
      await req.audit!.log({
        action: 'CONSENT_WITHDRAWN',
        resourceType: 'consent_decision',
        resourceId: row.consentDecisionId,
        details: { decisionId: row.consentDecisionId },
      })
      res.status(201).json({ recorded: true })
    } catch (error) {
      fail(res, error)
    }
  }

  return { list, create, get, update, approve, publish, copy, withdraw }
}
