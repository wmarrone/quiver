import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { IsNull } from 'typeorm'
import { WORKFLOW_AUDIT_ACTIONS } from '../audit/workflowAuditActions'
import { WORKFLOW_AUDIT_RESOURCE_TYPES } from '../services/audit/guestAudit'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { canPrincipalAccessPhi } from '../services/authz/withinOrg'
import { requirePrincipal } from '../util/principal'
import {
  assertAssignmentDefinitionsAssignable,
  NonAssignableDefinitionError,
} from '../services/workflows/assignableDefinitionGuard'
import {
  addAssignmentItem,
  buildStaffAssignmentDetail,
  completeAssignmentManually,
  createAssignment,
  getAssignmentBySlug,
  listAssignments,
  listPublishedDefinitions,
  patchAssignment,
  removeAssignmentItem,
  resolveOwnerOrgId,
} from '../services/workflows/workflowAssignmentService'
import {
  createKioskGrant,
  createMagicLinkGrant,
  expireGrant,
  expireLapsedGrantsForAssignment,
  revokeActiveGrantsForAssignment,
  verificationRequiredForPolicy,
} from '../services/guest/workflowGrantService'
import { workflowEmailService } from '../services/email/WorkflowEmailService'
import { WorkflowAccessGrant } from '../entities/WorkflowAccessGrant'
import { WorkflowAssignment } from '../entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../entities/WorkflowAssignmentItem'
import { WorkflowResponse } from '../entities/WorkflowResponse'
import { Org } from '../entities/Org'
import { buildGuestMagicLinkUrl, getGuestDeliveryOriginForAssignment } from '../config/env'

export function createWorkflowsController(dataSource: DataSource) {
  async function auditExpiredGrants(
    req: Request,
    assignmentId: number,
    grantIds: number[],
  ): Promise<void> {
    for (const grantId of grantIds) {
      await req.audit!.log({
        action: WORKFLOW_AUDIT_ACTIONS.GRANT_EXPIRED,
        resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.grant,
        resourceId: grantId,
        details: { assignmentId },
      })
    }
  }

  function sendIfNonAssignable(res: Response, error: unknown): boolean {
    if (error instanceof NonAssignableDefinitionError) {
      sendProblem(res, 409, PROBLEM_TYPES.conflict, error.message)
      return true
    }
    return false
  }

  async function listDefinitions(_req: Request, res: Response): Promise<void> {
    const defs = await listPublishedDefinitions(dataSource)
    res.json({
      definitions: defs.map((d) => ({
        slug: d.slug,
        version: d.version,
        title: d.title,
        isPhi: d.isPhi,
        isAssignable: d.isAssignable,
      })),
    })
  }

  async function list(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const ownerOrgId = resolveOwnerOrgId(p)
    const rows = await listAssignments(dataSource, ownerOrgId)
    for (const a of rows) {
      const expired = await expireLapsedGrantsForAssignment(dataSource, a.id)
      await auditExpiredGrants(req, a.id, expired)
    }
    res.json({
      assignments: rows.map((a) => ({
        slug: a.slug,
        recipientName: a.recipientName,
        status: a.status,
        expiresAt: a.expiresAt.toISOString(),
        completedAt: a.completedAt?.toISOString() ?? null,
      })),
    })
  }

  async function create(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const body = req.body as {
      recipientName?: unknown
      recipientEmail?: unknown
      recipientPhone?: unknown
      subjectPatientId?: unknown
      subjectPatientSlug?: unknown
      deliveryApp?: unknown
      deliveryMethod?: unknown
      verificationPolicy?: unknown
      expiresAt?: unknown
      items?: unknown
    }
    if (typeof body.recipientName !== 'string' || body.recipientName.trim().length === 0) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'recipientName is required')
      return
    }
    if (!Array.isArray(body.items) || body.items.length === 0) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'At least one item is required')
      return
    }
    const items = body.items.map((row) => {
      const r = row as Record<string, unknown>
      if (typeof r.definitionSlug !== 'string') {
        throw new Error('definitionSlug required')
      }
      return {
        definitionSlug: r.definitionSlug,
        definitionVersion:
          typeof r.definitionVersion === 'number' ? r.definitionVersion : undefined,
        sequence: typeof r.sequence === 'number' ? r.sequence : undefined,
        isRequired: typeof r.isRequired === 'boolean' ? r.isRequired : undefined,
      }
    })

    let assignment: WorkflowAssignment
    try {
      assignment = await createAssignment(dataSource, p, {
        recipientName: body.recipientName.trim(),
        recipientEmail: typeof body.recipientEmail === 'string' ? body.recipientEmail : null,
        recipientPhone: typeof body.recipientPhone === 'string' ? body.recipientPhone : null,
        subjectPatientId: typeof body.subjectPatientId === 'number' ? body.subjectPatientId : null,
        subjectPatientSlug:
          typeof body.subjectPatientSlug === 'string' ? body.subjectPatientSlug : null,
        deliveryApp:
          body.deliveryApp === 'care' || body.deliveryApp === 'apex' ? body.deliveryApp : undefined,
        deliveryMethod:
          typeof body.deliveryMethod === 'string'
            ? (body.deliveryMethod as WorkflowAssignment['deliveryMethod'])
            : undefined,
        verificationPolicy:
          typeof body.verificationPolicy === 'string'
            ? (body.verificationPolicy as WorkflowAssignment['verificationPolicy'])
            : undefined,
        expiresAt: typeof body.expiresAt === 'string' ? new Date(body.expiresAt) : undefined,
        items,
      })
    } catch (e) {
      if (sendIfNonAssignable(res, e)) return
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid assignment',
        e instanceof Error ? e.message : undefined,
      )
      return
    }

    await req.audit!.log({
      action: WORKFLOW_AUDIT_ACTIONS.ASSIGNED,
      resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.assignment,
      resourceId: assignment.id,
      details: { slug: assignment.slug },
    })

    const detail = await buildStaffAssignmentDetail(dataSource, assignment)
    res.status(201).json(detail)
  }

  async function get(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const assignment = await getAssignmentBySlug(
      dataSource,
      String(req.params.slug),
      resolveOwnerOrgId(p),
    )
    if (assignment == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const expired = await expireLapsedGrantsForAssignment(dataSource, assignment.id)
    await auditExpiredGrants(req, assignment.id, expired)
    res.json(await buildStaffAssignmentDetail(dataSource, assignment))
  }

  async function patch(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const assignment = await getAssignmentBySlug(
      dataSource,
      String(req.params.slug),
      resolveOwnerOrgId(p),
    )
    if (assignment == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const body = req.body as Record<string, unknown>
    const prevExpires = assignment.expiresAt.getTime()
    let updated: WorkflowAssignment
    try {
      updated = await patchAssignment(dataSource, assignment, {
        recipientName: typeof body.recipientName === 'string' ? body.recipientName : undefined,
        recipientEmail:
          body.recipientEmail === null || typeof body.recipientEmail === 'string'
            ? (body.recipientEmail as string | null)
            : undefined,
        recipientPhone:
          body.recipientPhone === null || typeof body.recipientPhone === 'string'
            ? (body.recipientPhone as string | null)
            : undefined,
        expiresAt: typeof body.expiresAt === 'string' ? new Date(body.expiresAt) : undefined,
        subjectPatientId:
          typeof body.subjectPatientId === 'number' ? body.subjectPatientId : undefined,
        subjectPatientSlug:
          typeof body.subjectPatientSlug === 'string' || body.subjectPatientSlug === null
            ? (body.subjectPatientSlug as string | null)
            : undefined,
      })
    } catch (e) {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid assignment',
        e instanceof Error ? e.message : undefined,
      )
      return
    }
    if (typeof body.expiresAt === 'string' && updated.expiresAt.getTime() !== prevExpires) {
      await req.audit!.log({
        action: WORKFLOW_AUDIT_ACTIONS.DEADLINE_EXTENDED,
        resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.assignment,
        resourceId: updated.id,
        details: { expiresAt: updated.expiresAt.toISOString() },
      })
    }
    res.json(await buildStaffAssignmentDetail(dataSource, updated))
  }

  async function issueGrant(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const assignment = await getAssignmentBySlug(
      dataSource,
      String(req.params.slug),
      resolveOwnerOrgId(p),
    )
    if (assignment == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    try {
      await assertAssignmentDefinitionsAssignable(dataSource, assignment.id)
    } catch (e) {
      if (sendIfNonAssignable(res, e)) return
      throw e
    }
    const body = req.body as { reissue?: unknown; sendEmail?: unknown }
    const reissue = body.reissue === true
    const sendEmail = body.sendEmail !== false

    if (reissue) {
      await revokeActiveGrantsForAssignment(dataSource, assignment.id)
    }

    const { grant, rawToken } = await createMagicLinkGrant(dataSource, {
      assignmentId: assignment.id,
      issuedByUserId: p.userId,
      expiresAt: assignment.expiresAt,
      verificationRequired: verificationRequiredForPolicy(assignment.verificationPolicy),
    })

    if (assignment.status === 'draft') {
      assignment.status = 'issued'
      await dataSource.getRepository(WorkflowAssignment).save(assignment)
    }

    const linkUrl = buildGuestMagicLinkUrl(assignment, rawToken)
    const org = await dataSource
      .getRepository(Org)
      .findOne({ where: { id: assignment.ownerOrgId } })
    const orgName = org?.name ?? 'Your organization'

    if (sendEmail && assignment.deliveryMethod === 'email') {
      if (assignment.recipientEmail == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'recipientEmail required for email delivery',
        )
        return
      }
      try {
        await workflowEmailService.sendMagicLink({
          to: assignment.recipientEmail,
          recipientName: assignment.recipientName,
          orgDisplayName: orgName,
          linkUrl,
          isReissue: reissue,
        })
      } catch {
        if (process.env.QUIVER_ENV !== 'dev' && process.env.QUIVER_ENV !== 'test') {
          sendProblem(res, 503, PROBLEM_TYPES.upstreamError, 'Unable to send email')
          return
        }
      }
    }

    await req.audit!.log({
      action: reissue ? WORKFLOW_AUDIT_ACTIONS.LINK_REISSUED : WORKFLOW_AUDIT_ACTIONS.LINK_ISSUED,
      resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.grant,
      resourceId: grant.id,
      details: {
        assignmentSlug: assignment.slug,
        deliveryOrigin: getGuestDeliveryOriginForAssignment(assignment),
      },
    })

    res.status(201).json({
      grantId: grant.id,
      expiresAt: grant.expiresAt.toISOString(),
      ...(process.env.QUIVER_ENV === 'dev' || process.env.QUIVER_ENV === 'test'
        ? { devLinkUrl: linkUrl }
        : {}),
    })
  }

  async function remind(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const assignment = await getAssignmentBySlug(
      dataSource,
      String(req.params.slug),
      resolveOwnerOrgId(p),
    )
    if (assignment == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const grant = await dataSource.getRepository(WorkflowAccessGrant).findOne({
      where: { workflowAssignmentId: assignment.id, revokedAt: IsNull() },
      order: { createdAt: 'DESC' },
    })
    if (grant == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'No active grant')
      return
    }
    if (assignment.recipientEmail == null) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'recipientEmail required')
      return
    }
    const org = await dataSource
      .getRepository(Org)
      .findOne({ where: { id: assignment.ownerOrgId } })
    const orgName = org?.name ?? 'Your organization'
    try {
      await workflowEmailService.sendReminder({
        to: assignment.recipientEmail,
        recipientName: assignment.recipientName,
        orgDisplayName: orgName,
      })
    } catch {
      if (process.env.QUIVER_ENV !== 'dev' && process.env.QUIVER_ENV !== 'test') {
        sendProblem(res, 503, PROBLEM_TYPES.upstreamError, 'Unable to send reminder email')
        return
      }
    }
    await req.audit!.log({
      action: WORKFLOW_AUDIT_ACTIONS.REMINDER_SENT,
      resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.grant,
      resourceId: grant.id,
      details: { assignmentSlug: assignment.slug },
    })
    res.status(200).json({ sent: true })
  }

  async function kiosk(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const assignment = await getAssignmentBySlug(
      dataSource,
      String(req.params.slug),
      resolveOwnerOrgId(p),
    )
    if (assignment == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    try {
      await assertAssignmentDefinitionsAssignable(dataSource, assignment.id)
    } catch (e) {
      if (sendIfNonAssignable(res, e)) return
      throw e
    }
    await revokeActiveGrantsForAssignment(dataSource, assignment.id)
    const { grant, rawToken } = await createKioskGrant(dataSource, {
      assignmentId: assignment.id,
      issuedByUserId: p.userId,
      verificationRequired: false,
    })
    const linkUrl = buildGuestMagicLinkUrl(assignment, rawToken)
    await req.audit!.log({
      action: WORKFLOW_AUDIT_ACTIONS.KIOSK_SESSION_STARTED,
      resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.grant,
      resourceId: grant.id,
      details: { assignmentSlug: assignment.slug },
    })
    res.status(201).json({
      grantId: grant.id,
      expiresAt: grant.expiresAt.toISOString(),
      handoffUrl: linkUrl,
    })
  }

  async function revokeGrant(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const assignment = await getAssignmentBySlug(
      dataSource,
      String(req.params.slug),
      resolveOwnerOrgId(p),
    )
    if (assignment == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const grantId = parseInt(String(req.params.grantId), 10)
    const grant = await dataSource.getRepository(WorkflowAccessGrant).findOne({
      where: { id: grantId, workflowAssignmentId: assignment.id },
    })
    if (grant == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    grant.revokedAt = new Date()
    await dataSource.getRepository(WorkflowAccessGrant).save(grant)
    await req.audit!.log({
      action: WORKFLOW_AUDIT_ACTIONS.GRANT_REVOKED,
      resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.grant,
      resourceId: grant.id,
    })
    res.status(204).end()
  }

  async function addItem(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const assignment = await getAssignmentBySlug(
      dataSource,
      String(req.params.slug),
      resolveOwnerOrgId(p),
    )
    if (assignment == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const body = req.body as Record<string, unknown>
    try {
      await addAssignmentItem(dataSource, assignment, {
        definitionSlug: String(body.definitionSlug),
        definitionVersion:
          typeof body.definitionVersion === 'number' ? body.definitionVersion : undefined,
        sequence: typeof body.sequence === 'number' ? body.sequence : undefined,
        isRequired: typeof body.isRequired === 'boolean' ? body.isRequired : undefined,
        prerequisiteItemId:
          body.prerequisiteItemId === null
            ? null
            : typeof body.prerequisiteItemId === 'number'
              ? body.prerequisiteItemId
              : undefined,
      })
    } catch (e) {
      if (sendIfNonAssignable(res, e)) return
      const msg = e instanceof Error ? e.message : 'Invalid item'
      if (msg.includes('draft')) {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, msg)
        return
      }
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid item', msg)
      return
    }
    res.status(201).json(await buildStaffAssignmentDetail(dataSource, assignment))
  }

  async function removeItem(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const assignment = await getAssignmentBySlug(
      dataSource,
      String(req.params.slug),
      resolveOwnerOrgId(p),
    )
    if (assignment == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const itemId = parseInt(String(req.params.itemId), 10)
    if (Number.isNaN(itemId)) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    try {
      await removeAssignmentItem(dataSource, assignment, itemId)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Cannot remove item'
      if (msg.includes('draft')) {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, msg)
        return
      }
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Cannot remove item', msg)
      return
    }
    res.json(await buildStaffAssignmentDetail(dataSource, assignment))
  }

  async function complete(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const assignment = await getAssignmentBySlug(
      dataSource,
      String(req.params.slug),
      resolveOwnerOrgId(p),
    )
    if (assignment == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    if (assignment.status === 'completed') {
      sendProblem(res, 409, PROBLEM_TYPES.conflict, 'Assignment already completed')
      return
    }
    let updated: WorkflowAssignment
    try {
      updated = await completeAssignmentManually(dataSource, assignment)
    } catch (e) {
      sendProblem(
        res,
        409,
        PROBLEM_TYPES.conflict,
        e instanceof Error ? e.message : 'Cannot complete assignment',
      )
      return
    }
    const activeGrants = await dataSource.getRepository(WorkflowAccessGrant).find({
      where: { workflowAssignmentId: assignment.id, revokedAt: IsNull() },
    })
    for (const g of activeGrants) {
      await expireGrant(dataSource, g.id)
      await req.audit!.log({
        action: WORKFLOW_AUDIT_ACTIONS.GRANT_EXPIRED,
        resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.grant,
        resourceId: g.id,
        details: { assignmentSlug: assignment.slug, reason: 'manual_complete' },
      })
    }
    await req.audit!.log({
      action: WORKFLOW_AUDIT_ACTIONS.PACKET_COMPLETED,
      resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.assignment,
      resourceId: updated.id,
      details: { slug: updated.slug, manual: true },
    })
    res.status(200).json({
      slug: updated.slug,
      status: updated.status,
      completedAt: updated.completedAt!.toISOString(),
    })
  }

  async function getItemResponse(req: Request, res: Response): Promise<void> {
    const p = requirePrincipal(req)
    const assignment = await getAssignmentBySlug(
      dataSource,
      String(req.params.slug),
      resolveOwnerOrgId(p),
    )
    if (assignment == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const itemId = parseInt(String(req.params.itemId), 10)
    const item = await dataSource.getRepository(WorkflowAssignmentItem).findOne({
      where: { id: itemId, workflowAssignmentId: assignment.id },
      relations: { workflowDefinition: true },
    })
    if (item == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    if (item.workflowDefinition.isPhi && !canPrincipalAccessPhi(p)) {
      sendProblem(
        res,
        403,
        PROBLEM_TYPES.phiRestrictedContext,
        'PHI access denied',
        'You do not have permission to view PHI in this organization context.',
      )
      return
    }
    const response = await dataSource.getRepository(WorkflowResponse).findOne({
      where: { workflowAssignmentItemId: item.id },
    })
    if (response != null) {
      await req.audit!.log({
        action: WORKFLOW_AUDIT_ACTIONS.RESPONSE_READ,
        resourceType: WORKFLOW_AUDIT_RESOURCE_TYPES.response,
        resourceId: response.id,
        details: {
          assignmentSlug: assignment.slug,
          itemId: item.id,
          isPhi: item.workflowDefinition.isPhi,
          definitionSlug: item.workflowDefinition.slug,
        },
      })
    }
    res.json({
      itemId: item.id,
      status: item.status,
      isPhi: item.workflowDefinition.isPhi,
      answers: response?.answers ?? {},
      submittedAt: response?.submittedAt?.toISOString() ?? null,
    })
  }

  return {
    listDefinitions,
    list,
    create,
    get,
    patch,
    addItem,
    removeItem,
    complete,
    issueGrant,
    remind,
    kiosk,
    revokeGrant,
    getItemResponse,
  }
}
