import { In, IsNull, QueryFailedError, type DataSource, type EntityManager } from 'typeorm'
import {
  generateSlug,
  isConsentAcknowledgmentType,
  type ConsentType,
  type QuestionnaireSchema,
} from '@quiver/types'
import { ConsentApproval } from '../../entities/ConsentApproval'
import { ConsentDocument } from '../../entities/ConsentDocument'
import { ConsentDocumentVersion } from '../../entities/ConsentDocumentVersion'
import {
  ConsentRuleError,
  assertPlainConsentText,
  isConsentType,
  storedConsentText,
} from './consentText'

export type ConsentDraftInput = {
  documentKey: string
  consentType: string
  title: string
  summary: string
  body: string
}

function questionsOf(schema: unknown): QuestionnaireSchema['questions'] {
  if (schema == null || typeof schema !== 'object' || !('questions' in schema)) return []
  const questions = (schema as { questions?: unknown }).questions
  return Array.isArray(questions) ? (questions as QuestionnaireSchema['questions']) : []
}

export function consentQuestions(
  schema: unknown,
): Extract<QuestionnaireSchema['questions'][number], { type: 'consent' }>[] {
  return questionsOf(schema).filter(
    (
      question,
    ): question is Extract<QuestionnaireSchema['questions'][number], { type: 'consent' }> =>
      question != null &&
      typeof question === 'object' &&
      'type' in question &&
      question.type === 'consent',
  )
}

type RepoSource = DataSource | EntityManager

export async function latestPublishedVersion(
  dataSource: RepoSource,
  orgId: number | null,
  documentKey: string,
): Promise<ConsentDocumentVersion | null> {
  const document = await dataSource.getRepository(ConsentDocument).findOne({
    where: { orgId: orgId == null ? IsNull() : orgId, documentKey },
  })
  if (document == null) return null
  return dataSource.getRepository(ConsentDocumentVersion).findOne({
    where: { consentDocumentId: document.id },
    order: { versionNumber: 'DESC' },
  })
}

export async function resolveOpenVersion(
  dataSource: RepoSource,
  orgId: number,
  documentKey: string,
): Promise<ConsentDocumentVersion> {
  const platform = await latestPublishedVersion(dataSource, null, documentKey)
  if (platform == null) {
    throw new ConsentRuleError(409, 'conflict', 'Consent document is not published')
  }
  const org = await latestPublishedVersion(dataSource, orgId, documentKey)
  if (org == null) return platform
  if (org.consentType !== platform.consentType) {
    throw new ConsentRuleError(409, 'conflict', 'Org consent override type does not match')
  }
  return org
}

export async function assertCatalogConsentPublishable(
  dataSource: DataSource,
  schema: unknown,
): Promise<void> {
  for (const question of consentQuestions(schema)) {
    const version = await latestPublishedVersion(dataSource, null, question.documentKey)
    if (version == null || !isConsentAcknowledgmentType(version.consentType)) {
      throw new ConsentRuleError(
        409,
        'conflict',
        'Consent item must reference a published acknowledgment',
      )
    }
  }
}

async function documentForScope(
  dataSource: RepoSource,
  slug: string,
  orgId: number | null,
): Promise<ConsentDocument> {
  const row = await dataSource.getRepository(ConsentDocument).findOne({ where: { slug } })
  if (row == null) throw new ConsentRuleError(404, 'not-found', 'Consent document not found')
  if (row.orgId == null && orgId != null) {
    throw new ConsentRuleError(403, 'forbidden', 'Operator access required')
  }
  if (orgId == null) {
    if (row.orgId != null)
      throw new ConsentRuleError(404, 'not-found', 'Consent document not found')
    return row
  }
  if (row.orgId !== orgId)
    throw new ConsentRuleError(404, 'not-found', 'Consent document not found')
  return row
}

export async function listConsentDocuments(
  dataSource: DataSource,
  orgId: number,
  includePlatform: boolean,
): Promise<ConsentDocument[]> {
  const orgRows = await dataSource.getRepository(ConsentDocument).find({
    where: { orgId },
    order: { documentKey: 'ASC' },
  })
  if (!includePlatform) return orgRows
  const platform = await dataSource.getRepository(ConsentDocument).find({
    where: { orgId: IsNull() },
    order: { documentKey: 'ASC' },
  })
  return [...orgRows, ...platform]
}

export type ConsentDraftState = 'draft' | 'unpublished_changes' | 'ready_to_publish' | 'published'

export function consentDraftState(input: {
  draftHash: string
  latest: { versionNumber: number; contentHash: string } | null
  approvals: readonly { id: number; contentHash: string }[]
  usedApprovalIds: ReadonlySet<number>
}): ConsentDraftState {
  const ready = input.approvals.some(
    (approval) =>
      approval.contentHash === input.draftHash && !input.usedApprovalIds.has(approval.id),
  )
  if (input.latest == null) return ready ? 'ready_to_publish' : 'draft'
  if (input.latest.contentHash === input.draftHash) return 'published'
  return ready ? 'ready_to_publish' : 'unpublished_changes'
}

export async function consentDocumentSummaries(
  dataSource: DataSource,
  orgId: number,
  includePlatform: boolean,
): Promise<
  Array<{
    slug: string
    documentKey: string
    consentType: string
    platform: boolean
    title: string
    summary: string
    publishedVersion: number | null
    draftState: ConsentDraftState
  }>
> {
  const rows = await listConsentDocuments(dataSource, orgId, includePlatform)
  if (rows.length === 0) return []
  const ids = rows.map((row) => row.id)
  const versions = await dataSource.getRepository(ConsentDocumentVersion).find({
    where: { consentDocumentId: In(ids) },
  })
  const approvals = await dataSource.getRepository(ConsentApproval).find({
    where: { consentDocumentId: In(ids) },
  })
  return rows.map((row) => {
    const mine = versions.filter((version) => version.consentDocumentId === row.id)
    const latest = mine.reduce<(typeof mine)[number] | null>(
      (best, version) =>
        best == null || version.versionNumber > best.versionNumber ? version : best,
      null,
    )
    const stored = storedConsentText(row.draftTitle, row.draftSummary, row.draftBody)
    return {
      slug: row.slug,
      documentKey: row.documentKey,
      consentType: row.consentType,
      platform: row.orgId == null,
      title: row.draftTitle,
      summary: row.draftSummary,
      publishedVersion: latest?.versionNumber ?? null,
      draftState: consentDraftState({
        draftHash: stored.contentHash,
        latest:
          latest == null
            ? null
            : { versionNumber: latest.versionNumber, contentHash: latest.contentHash },
        approvals: approvals.filter((approval) => approval.consentDocumentId === row.id),
        usedApprovalIds: new Set(mine.map((version) => version.approvalId)),
      }),
    }
  })
}

export async function getConsentDocument(
  dataSource: DataSource,
  slug: string,
  orgId: number,
  allowPlatform: boolean,
): Promise<ConsentDocument> {
  const row = await dataSource.getRepository(ConsentDocument).findOne({ where: { slug } })
  if (row == null) throw new ConsentRuleError(404, 'not-found', 'Consent document not found')
  if (row.orgId == null) {
    if (!allowPlatform) throw new ConsentRuleError(403, 'forbidden', 'Operator access required')
    return row
  }
  if (row.orgId !== orgId)
    throw new ConsentRuleError(404, 'not-found', 'Consent document not found')
  return row
}

export async function createConsentDocument(
  dataSource: DataSource,
  input: ConsentDraftInput & { orgId: number | null; userId: number },
): Promise<ConsentDocument> {
  if (!/^[a-z][a-z0-9_]*$/.test(input.documentKey) || input.documentKey.length > 64) {
    throw new ConsentRuleError(400, 'bad-request', 'Document key must be a snake_case slug')
  }
  if (!isConsentType(input.consentType)) {
    throw new ConsentRuleError(400, 'bad-request', 'Unknown consent type')
  }
  assertPlainConsentText(input.title, input.summary, input.body)
  const stored = storedConsentText(input.title, input.summary, input.body)
  if (input.orgId != null) {
    const platform = await latestPublishedVersion(dataSource, null, input.documentKey)
    if (platform != null && platform.consentType !== input.consentType) {
      throw new ConsentRuleError(409, 'conflict', 'Org consent override type does not match')
    }
  }
  const row = dataSource.getRepository(ConsentDocument).create({
    slug: generateSlug(),
    orgId: input.orgId,
    documentKey: input.documentKey,
    consentType: input.consentType,
    draftTitle: stored.title,
    draftSummary: stored.summary,
    draftBody: stored.body,
    draftUpdatedByUserId: input.userId,
  })
  return dataSource.getRepository(ConsentDocument).save(row)
}

export async function updateConsentDraft(
  dataSource: DataSource,
  slug: string,
  orgId: number | null,
  userId: number,
  input: { title: string; summary: string; body: string },
): Promise<ConsentDocument> {
  const row = await documentForScope(dataSource, slug, orgId)
  assertPlainConsentText(input.title, input.summary, input.body)
  const stored = storedConsentText(input.title, input.summary, input.body)
  row.draftTitle = stored.title
  row.draftSummary = stored.summary
  row.draftBody = stored.body
  row.draftUpdatedByUserId = userId
  return dataSource.getRepository(ConsentDocument).save(row)
}

export async function approveConsentDraft(
  dataSource: DataSource,
  slug: string,
  orgId: number | null,
  approverUserId: number,
): Promise<ConsentApproval> {
  const row = await documentForScope(dataSource, slug, orgId)
  if (row.draftUpdatedByUserId === approverUserId) {
    throw new ConsentRuleError(409, 'conflict', 'The author cannot approve this draft')
  }
  const stored = storedConsentText(row.draftTitle, row.draftSummary, row.draftBody)
  const approval = dataSource.getRepository(ConsentApproval).create({
    consentDocumentId: row.id,
    contentHash: stored.contentHash,
    approverUserId,
  })
  return dataSource.getRepository(ConsentApproval).save(approval)
}

export async function publishConsentDraft(
  dataSource: DataSource,
  slug: string,
  orgId: number | null,
): Promise<ConsentDocumentVersion> {
  const located = await documentForScope(dataSource, slug, orgId)
  return dataSource.transaction(async (manager) => {
    await manager.query('SELECT id FROM consent_document WHERE id = ? FOR UPDATE', [located.id])
    return publishLockedDraft(manager, slug, orgId)
  })
}

async function publishLockedDraft(
  dataSource: EntityManager,
  slug: string,
  orgId: number | null,
): Promise<ConsentDocumentVersion> {
  const row = await documentForScope(dataSource, slug, orgId)
  try {
    return await dataSource.transaction(async (manager) => {
      // Hold the document until the version row exists, so a second publish
      // sees that version and does not reuse the same approval.
      await manager.query('SELECT `id` FROM `consent_document` WHERE `id` = ? FOR UPDATE', [row.id])
      const stored = storedConsentText(row.draftTitle, row.draftSummary, row.draftBody)
      const approvals = await manager.getRepository(ConsentApproval).find({
        where: { consentDocumentId: row.id, contentHash: stored.contentHash },
        order: { id: 'DESC' },
      })
      const published = (await manager.query(
        'SELECT `approval_id` AS approvalId, `version_number` AS versionNumber FROM `consent_document_version` WHERE `consent_document_id` = ? ORDER BY `version_number` DESC FOR UPDATE',
        [row.id],
      )) as { approvalId: number; versionNumber: number }[]
      const usedApprovalIds = new Set(published.map((version) => Number(version.approvalId)))
      const approval = approvals.find(
        (rowApproval) =>
          !usedApprovalIds.has(rowApproval.id) &&
          rowApproval.approverUserId !== row.draftUpdatedByUserId,
      )
      if (approval == null) {
        throw new ConsentRuleError(
          409,
          'conflict',
          'Compliance approval is required before publish',
        )
      }
      if (orgId != null) {
        const platform = await latestPublishedVersion(manager, null, row.documentKey)
        if (platform != null && platform.consentType !== row.consentType) {
          throw new ConsentRuleError(409, 'conflict', 'Org consent override type does not match')
        }
      }
      const version = manager.getRepository(ConsentDocumentVersion).create({
        consentDocumentId: row.id,
        versionNumber: Number(published[0]?.versionNumber ?? 0) + 1,
        documentKey: row.documentKey,
        consentType: row.consentType as ConsentType,
        title: stored.title,
        summary: stored.summary,
        body: stored.body,
        contentHash: stored.contentHash,
        approvalId: approval.id,
        authorUserId: row.draftUpdatedByUserId,
        publishedAt: new Date(),
      })
      return manager.getRepository(ConsentDocumentVersion).save(version)
    })
  } catch (error) {
    const code =
      error instanceof QueryFailedError ? (error.driverError as { code?: string }).code : ''
    if (code === 'ER_DUP_ENTRY') {
      throw new ConsentRuleError(409, 'conflict', 'A version was published at the same time')
    }
    throw error
  }
}
