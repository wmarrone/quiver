import { IsNull, type DataSource } from 'typeorm'
import {
  ACQUISITION_DEAL_STAGE_LABELS,
  ACQUISITION_DEAL_STAGES,
  ROFR_EXERCISED_REASON,
  SEEDED_ACQUISITION_DD_STEPS,
  canBeActiveInStage,
  canHostAcquisitionCrmBook,
  canInviteApex,
  canProgressDdStep,
  canSetRofrDispositionNone,
  hasExercisedRofr,
  isRofrChildBlocking,
  nextLegalStage,
  previousLegalStage,
  sellerSurfaceForDeal,
  type AcquisitionDealBoardResponse,
  type AcquisitionDealDetail,
  type AcquisitionDdStepResponse,
  type AcquisitionInviteResponse,
  type AcquisitionRofrResponse,
  type CreateAcquisitionDealRequest,
  type CreateAcquisitionRofrRequest,
  type PatchAcquisitionDealRequest,
  type PatchAcquisitionDdStepRequest,
  type PatchAcquisitionRofrRequest,
  type SellerAcquisitionDealResponse,
  type SellerPatchAcquisitionDealRequest,
  type SetAcquisitionDealStatusRequest,
} from '@quiver/types'
import { AcquisitionDeal } from '../../entities/AcquisitionDeal'
import { AcquisitionDealDdStep } from '../../entities/AcquisitionDealDdStep'
import { AcquisitionDealInvite } from '../../entities/AcquisitionDealInvite'
import { AcquisitionDealRofr } from '../../entities/AcquisitionDealRofr'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { generateAccessToken, hashAccessToken } from '../guest/tokenUtils'
import {
  AcquisitionDealNotFoundError,
  AcquisitionDealRuleError,
  AcquisitionInviteInvalidError,
} from './acquisitionDealErrors'

function fail(code: string, message: string): never {
  throw new AcquisitionDealRuleError(code, message)
}

function requireRule<T>(
  result: { ok: true; value: T } | { ok: false; code: string; message: string },
): T {
  if (!result.ok) fail(result.code, result.message)
  return result.value
}

function asDateOnly(v: string | null | undefined): string | null {
  return v == null || v.length === 0 ? null : v
}

/** MySQL tinyint(1) comes back as 0/1, not boolean. */
function asTinyintBool(v: unknown): boolean {
  return v === true || v === 1
}

function asStates(v: readonly (string | null | undefined)[] | undefined): string[] {
  return (v ?? []).filter((s): s is string => typeof s === 'string' && s.length > 0)
}

function displayName(user: User | null | undefined): string | null {
  if (user == null) return null
  const name = `${user.firstName} ${user.lastName}`.trim()
  return name.length > 0 ? name : (user.email ?? user.slug)
}

export function createAcquisitionDealService(dataSource: DataSource) {
  const deals = dataSource.getRepository(AcquisitionDeal)
  const rofrs = dataSource.getRepository(AcquisitionDealRofr)
  const steps = dataSource.getRepository(AcquisitionDealDdStep)
  const invites = dataSource.getRepository(AcquisitionDealInvite)
  const users = dataSource.getRepository(User)
  const orgs = dataSource.getRepository(Org)

  async function requireBookOrg(orgId: number): Promise<Org> {
    const org = await orgs.findOne({ where: { id: orgId, deactivatedAt: IsNull() } })
    if (
      org == null ||
      !canHostAcquisitionCrmBook({ orgType: org.type, isPracticeGroup: org.isPracticeGroup })
    ) {
      throw new AcquisitionDealNotFoundError()
    }
    return org
  }

  async function loadDealOrThrow(slug: string, bookOrgId: number): Promise<AcquisitionDeal> {
    await requireBookOrg(bookOrgId)
    const deal = await deals.findOne({ where: { slug, orgId: bookOrgId } })
    if (deal == null) throw new AcquisitionDealNotFoundError()
    return deal
  }

  async function loadChildren(dealId: number): Promise<{
    rofrRows: AcquisitionDealRofr[]
    ddRows: AcquisitionDealDdStep[]
    invite: AcquisitionDealInvite | null
  }> {
    const [rofrRows, ddRows, invite] = await Promise.all([
      rofrs.find({ where: { dealId }, order: { id: 'ASC' } }),
      steps.find({ where: { dealId }, order: { sortOrder: 'ASC', id: 'ASC' } }),
      invites.findOne({ where: { dealId, revokedAt: IsNull() } }),
    ])
    return { rofrRows, ddRows, invite }
  }

  function mapRofr(row: AcquisitionDealRofr): AcquisitionRofrResponse {
    return {
      slug: row.slug,
      holder: row.holder,
      trigger: row.trigger,
      status: row.status,
      noticeOn: row.noticeOn,
      exerciseWindowEndOn: row.exerciseWindowEndOn,
      closeByOn: row.closeByOn,
      blocking: isRofrChildBlocking(row.status),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }
  }

  function mapDd(row: AcquisitionDealDdStep): AcquisitionDdStepResponse {
    return {
      slug: row.slug,
      title: row.title,
      posture: row.posture,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }
  }

  function buildInviteUrl(inviteSlug: string, rawToken: string, apexBaseUrl: string): string {
    return `${apexBaseUrl.replace(/\/$/, '')}/s/${inviteSlug}?t=${encodeURIComponent(rawToken)}`
  }

  async function toDetail(deal: AcquisitionDeal): Promise<AcquisitionDealDetail> {
    const { rofrRows, ddRows, invite } = await loadChildren(deal.id)
    let stageChangedByUserSlug: string | null = null
    let stageChangedByName: string | null = null
    if (deal.stageChangedByUserId != null) {
      const actor = await users.findOne({ where: { id: deal.stageChangedByUserId } })
      stageChangedByUserSlug = actor?.slug ?? null
      stageChangedByName = displayName(actor)
    }
    return {
      slug: deal.slug,
      codename: deal.codename,
      legalName: deal.legalName,
      dba: deal.dba,
      sourceChannel: deal.sourceChannel,
      brokerName: deal.brokerName,
      brokerCompany: deal.brokerCompany,
      brokerEmail: deal.brokerEmail,
      brokerUmbrellaNda: deal.brokerUmbrellaNda,
      sourcedBy: deal.sourcedBy,
      sourcedOn: deal.sourcedOn,
      ownerName: deal.ownerName,
      locationCount: deal.locationCount,
      states: deal.states ?? [],
      ownershipType: deal.ownershipType,
      initiationTag: deal.initiationTag,
      primarySellerContactName: deal.primarySellerContactName,
      primarySellerContactRole: deal.primarySellerContactRole,
      primarySellerContactEmail: deal.primarySellerContactEmail,
      notes: deal.notes,
      ndaCoverage: deal.ndaCoverage,
      ndaSigned: deal.ndaSigned,
      ndaSignedOn: deal.ndaSignedOn,
      ndaRequesting: asTinyintBool(deal.ndaRequesting),
      loiSigned: deal.loiSigned,
      loiSignedOn: deal.loiSignedOn,
      rofrDisposition: deal.rofrDisposition,
      stage: deal.stage,
      status: deal.status,
      passedDeadReason: deal.passedDeadReason,
      revisit: asTinyintBool(deal.revisit),
      apexInvited: invite != null,
      apexInviteUrl: null,
      stageChangedAt: deal.stageChangedAt?.toISOString() ?? null,
      stageChangedByUserSlug,
      stageChangedByName,
      rofrs: rofrRows.map(mapRofr),
      ddSteps: ddRows.map(mapDd),
      createdAt: deal.createdAt.toISOString(),
      updatedAt: deal.updatedAt.toISOString(),
    }
  }

  async function applyExercisedConsequence(deal: AcquisitionDeal): Promise<void> {
    deal.status = 'passed_dead'
    deal.passedDeadReason = ROFR_EXERCISED_REASON
    deal.revisit = false
    await deals.save(deal)
  }

  return {
    async listBoard(bookOrgId: number): Promise<AcquisitionDealBoardResponse> {
      await requireBookOrg(bookOrgId)
      const rows = await deals.find({ where: { orgId: bookOrgId }, order: { updatedAt: 'DESC' } })
      const cards = await Promise.all(
        rows.map(async (deal) => {
          const { rofrRows, invite } = await loadChildren(deal.id)
          return {
            slug: deal.slug,
            codename: deal.codename,
            legalName: deal.legalName,
            dba: deal.dba,
            ownerName: deal.ownerName,
            locationCount: deal.locationCount,
            states: deal.states ?? [],
            status: deal.status,
            stage: deal.stage,
            initiationTag: deal.initiationTag,
            blockingRofrCount: rofrRows.filter((r) => isRofrChildBlocking(r.status)).length,
            apexInvited: invite != null,
          }
        }),
      )
      return {
        columns: ACQUISITION_DEAL_STAGES.map((stage) => ({
          stage,
          label: ACQUISITION_DEAL_STAGE_LABELS[stage],
          cards: cards.filter((c) => c.stage === stage),
        })),
      }
    },

    async getDeal(slug: string, bookOrgId: number): Promise<AcquisitionDealDetail> {
      const deal = await loadDealOrThrow(slug, bookOrgId)
      return toDetail(deal)
    },

    async createDeal(
      input: CreateAcquisitionDealRequest,
      actorUserId: number,
      bookOrgId: number,
    ): Promise<AcquisitionDealDetail> {
      await requireBookOrg(bookOrgId)
      const deal = deals.create({
        orgId: bookOrgId,
        codename: input.codename,
        legalName: input.legalName,
        dba: input.dba ?? null,
        sourceChannel: input.sourceChannel ?? null,
        brokerName: input.brokerName ?? null,
        brokerCompany: input.brokerCompany ?? null,
        brokerEmail: input.brokerEmail ?? null,
        brokerUmbrellaNda: input.brokerUmbrellaNda ?? 'unknown',
        sourcedBy: input.sourcedBy ?? null,
        sourcedOn: asDateOnly(input.sourcedOn),
        ownerName: input.ownerName ?? null,
        locationCount: input.locationCount ?? 0,
        states: asStates(input.states),
        ownershipType: input.ownershipType ?? null,
        initiationTag: input.initiationTag,
        primarySellerContactName: input.primarySellerContactName ?? null,
        primarySellerContactRole: input.primarySellerContactRole ?? null,
        primarySellerContactEmail: input.primarySellerContactEmail ?? null,
        notes: input.notes ?? null,
        ndaCoverage: input.ndaCoverage ?? 'none',
        ndaSigned: input.ndaSigned ?? 'no',
        ndaSignedOn: asDateOnly(input.ndaSignedOn),
        ndaRequesting: input.ndaRequesting === true,
        loiSigned: input.loiSigned ?? 'no',
        loiSignedOn: asDateOnly(input.loiSignedOn),
        rofrDisposition: 'unknown',
        stage: 'market_participant',
        status: 'active',
        passedDeadReason: null,
        revisit: false,
        createdByUserId: actorUserId,
      })
      const saved = await deals.save(deal)
      await steps.save(
        SEEDED_ACQUISITION_DD_STEPS.map((seed, i) =>
          steps.create({
            dealId: saved.id,
            title: seed.title,
            posture: seed.posture,
            status: seed.status,
            sortOrder: i,
          }),
        ),
      )
      return toDetail(saved)
    },

    async patchDeal(
      slug: string,
      input: PatchAcquisitionDealRequest,
      bookOrgId: number,
    ): Promise<AcquisitionDealDetail> {
      const deal = await loadDealOrThrow(slug, bookOrgId)
      if (input.rofrDisposition != null) {
        const childCount = await rofrs.count({ where: { dealId: deal.id } })
        if (input.rofrDisposition === 'none' && !canSetRofrDispositionNone(childCount)) {
          fail('rofr_none_with_children', 'Cannot set None while ROFR rows exist.')
        }
        deal.rofrDisposition = input.rofrDisposition
      }
      if (input.codename != null) deal.codename = input.codename
      if (input.legalName != null) deal.legalName = input.legalName
      if (input.dba !== undefined) deal.dba = input.dba ?? null
      if (input.sourceChannel !== undefined) deal.sourceChannel = input.sourceChannel ?? null
      if (input.brokerName !== undefined) deal.brokerName = input.brokerName ?? null
      if (input.brokerCompany !== undefined) deal.brokerCompany = input.brokerCompany ?? null
      if (input.brokerEmail !== undefined) deal.brokerEmail = input.brokerEmail ?? null
      if (input.brokerUmbrellaNda != null) deal.brokerUmbrellaNda = input.brokerUmbrellaNda
      if (input.sourcedBy !== undefined) deal.sourcedBy = input.sourcedBy ?? null
      if (input.sourcedOn !== undefined) deal.sourcedOn = asDateOnly(input.sourcedOn)
      if (input.ownerName !== undefined) deal.ownerName = input.ownerName ?? null
      if (input.locationCount != null) deal.locationCount = input.locationCount
      if (input.states != null) deal.states = asStates(input.states)
      if (input.ownershipType !== undefined) deal.ownershipType = input.ownershipType ?? null
      if (input.initiationTag != null) deal.initiationTag = input.initiationTag
      if (input.primarySellerContactName !== undefined) {
        deal.primarySellerContactName = input.primarySellerContactName ?? null
      }
      if (input.primarySellerContactRole !== undefined) {
        deal.primarySellerContactRole = input.primarySellerContactRole ?? null
      }
      if (input.primarySellerContactEmail !== undefined) {
        deal.primarySellerContactEmail = input.primarySellerContactEmail ?? null
      }
      if (input.notes !== undefined) deal.notes = input.notes ?? null
      if (input.ndaCoverage != null) deal.ndaCoverage = input.ndaCoverage
      if (input.ndaSigned != null) deal.ndaSigned = input.ndaSigned
      if (input.ndaSignedOn !== undefined) deal.ndaSignedOn = asDateOnly(input.ndaSignedOn)
      if (input.ndaRequesting != null) deal.ndaRequesting = input.ndaRequesting
      if (input.loiSigned != null) deal.loiSigned = input.loiSigned
      if (input.loiSignedOn !== undefined) deal.loiSignedOn = asDateOnly(input.loiSignedOn)
      await deals.save(deal)
      return toDetail(deal)
    },

    async advance(
      slug: string,
      actorUserId: number,
      bookOrgId: number,
    ): Promise<AcquisitionDealDetail> {
      const deal = await loadDealOrThrow(slug, bookOrgId)
      const { rofrRows } = await loadChildren(deal.id)
      const next = requireRule(
        nextLegalStage({
          currentStage: deal.stage,
          loiSigned: deal.loiSigned,
          rofrDisposition: deal.rofrDisposition,
          children: rofrRows,
        }),
      )
      deal.stage = next
      deal.stageChangedAt = new Date()
      deal.stageChangedByUserId = actorUserId
      requireRule(
        canBeActiveInStage({
          status: deal.status,
          stage: deal.stage,
          children: rofrRows,
        }),
      )
      await deals.save(deal)
      return toDetail(deal)
    },

    async moveBack(
      slug: string,
      actorUserId: number,
      bookOrgId: number,
    ): Promise<AcquisitionDealDetail> {
      const deal = await loadDealOrThrow(slug, bookOrgId)
      const { rofrRows } = await loadChildren(deal.id)
      const prev = requireRule(
        previousLegalStage({
          currentStage: deal.stage,
          rofrDisposition: deal.rofrDisposition,
        }),
      )
      deal.stage = prev
      deal.stageChangedAt = new Date()
      deal.stageChangedByUserId = actorUserId
      requireRule(
        canBeActiveInStage({
          status: deal.status,
          stage: deal.stage,
          children: rofrRows,
        }),
      )
      await deals.save(deal)
      return toDetail(deal)
    },

    async setStatus(
      slug: string,
      input: SetAcquisitionDealStatusRequest,
      bookOrgId: number,
    ): Promise<AcquisitionDealDetail> {
      const deal = await loadDealOrThrow(slug, bookOrgId)
      const { rofrRows } = await loadChildren(deal.id)
      if (input.status === 'passed_dead') {
        const reason = input.reason?.trim() ?? ''
        if (reason.length === 0) {
          fail('passed_dead_reason_required', 'Passed-Dead requires a reason.')
        }
        deal.status = 'passed_dead'
        deal.passedDeadReason = reason
        deal.revisit = input.revisit === true
      } else if (input.status === 'active') {
        deal.status = 'active'
        deal.revisit = false
        if (!hasExercisedRofr(rofrRows)) {
          deal.passedDeadReason = null
        }
        requireRule(
          canBeActiveInStage({
            status: 'active',
            stage: deal.stage,
            children: rofrRows,
          }),
        )
      } else if (input.status === 'on_hold') {
        deal.status = 'on_hold'
        deal.revisit = false
      } else {
        deal.status = 'closed'
        deal.revisit = false
      }
      await deals.save(deal)
      return toDetail(deal)
    },

    async addRofr(
      slug: string,
      input: CreateAcquisitionRofrRequest,
      bookOrgId: number,
    ): Promise<AcquisitionDealDetail> {
      const deal = await loadDealOrThrow(slug, bookOrgId)
      const row = rofrs.create({
        dealId: deal.id,
        holder: input.holder,
        trigger: input.trigger,
        status: input.status ?? 'unknown',
        noticeOn: asDateOnly(input.noticeOn),
        exerciseWindowEndOn: asDateOnly(input.exerciseWindowEndOn),
        closeByOn: asDateOnly(input.closeByOn),
      })
      await rofrs.save(row)
      if (deal.rofrDisposition !== 'present') {
        deal.rofrDisposition = 'present'
        await deals.save(deal)
      }
      if (row.status === 'exercised') {
        await applyExercisedConsequence(deal)
      }
      return toDetail(deal)
    },

    async patchRofr(
      dealSlug: string,
      rofrSlug: string,
      input: PatchAcquisitionRofrRequest,
      bookOrgId: number,
    ): Promise<AcquisitionDealDetail> {
      const deal = await loadDealOrThrow(dealSlug, bookOrgId)
      const row = await rofrs.findOne({ where: { slug: rofrSlug, dealId: deal.id } })
      if (row == null) throw new AcquisitionDealNotFoundError('ROFR row not found')
      if (input.holder != null) row.holder = input.holder
      if (input.trigger != null) row.trigger = input.trigger
      if (input.status != null) {
        if (
          row.status === 'relapsed' &&
          input.status !== 'relapsed' &&
          input.status !== 'notice_due'
        ) {
          fail(
            'relapsed_requires_notice_due',
            'A Relapsed ROFR stays blocking until staff sets it back to Notice due.',
          )
        }
        if (input.status === 'notice_due' && (input.noticeOn ?? row.noticeOn) == null) {
          fail('notice_date_required', 'Notice due requires a notice date.')
        }
        row.status = input.status
      }
      if (input.noticeOn !== undefined) row.noticeOn = asDateOnly(input.noticeOn)
      if (input.exerciseWindowEndOn !== undefined) {
        row.exerciseWindowEndOn = asDateOnly(input.exerciseWindowEndOn)
      }
      if (input.closeByOn !== undefined) row.closeByOn = asDateOnly(input.closeByOn)
      await rofrs.save(row)
      if (row.status === 'exercised') {
        await applyExercisedConsequence(deal)
      }
      return toDetail(deal)
    },

    async patchDdStep(
      dealSlug: string,
      stepSlug: string,
      input: PatchAcquisitionDdStepRequest,
      bookOrgId: number,
    ): Promise<AcquisitionDealDetail> {
      const deal = await loadDealOrThrow(dealSlug, bookOrgId)
      const row = await steps.findOne({ where: { slug: stepSlug, dealId: deal.id } })
      if (row == null) throw new AcquisitionDealNotFoundError('DD step not found')
      if (input.title != null) row.title = input.title
      if (input.posture != null) row.posture = input.posture
      if (input.status != null) {
        requireRule(
          canProgressDdStep({
            dealStage: deal.stage,
            posture: input.posture ?? row.posture,
            toStatus: input.status,
          }),
        )
        row.status = input.status
      }
      await steps.save(row)
      return toDetail(deal)
    },

    async inviteApex(
      slug: string,
      actorUserId: number,
      apexBaseUrl: string,
      bookOrgId: number,
    ): Promise<AcquisitionInviteResponse & { deal: AcquisitionDealDetail }> {
      const deal = await loadDealOrThrow(slug, bookOrgId)
      requireRule(canInviteApex(deal.stage))
      const existing = await invites.find({ where: { dealId: deal.id, revokedAt: IsNull() } })
      for (const row of existing) {
        row.revokedAt = new Date()
        row.revokedByUserId = actorUserId
        await invites.save(row)
      }
      const rawToken = generateAccessToken()
      const invite = invites.create({
        dealId: deal.id,
        tokenHash: hashAccessToken(rawToken),
        createdByUserId: actorUserId,
      })
      await invites.save(invite)
      return {
        invited: true,
        inviteUrl: buildInviteUrl(invite.slug, rawToken, apexBaseUrl),
        deal: await toDetail(deal),
      }
    },

    async revokeApex(
      slug: string,
      actorUserId: number,
      bookOrgId: number,
    ): Promise<AcquisitionDealDetail> {
      const deal = await loadDealOrThrow(slug, bookOrgId)
      const active = await invites.find({ where: { dealId: deal.id, revokedAt: IsNull() } })
      for (const row of active) {
        row.revokedAt = new Date()
        row.revokedByUserId = actorUserId
        await invites.save(row)
      }
      return toDetail(deal)
    },

    async claimInvite(
      rawToken: string,
    ): Promise<{ inviteId: number; dealId: number; inviteSlug: string }> {
      const tokenHash = hashAccessToken(rawToken)
      const invite = await invites.findOne({ where: { tokenHash } })
      if (invite == null || invite.revokedAt != null) {
        throw new AcquisitionInviteInvalidError()
      }
      if (invite.claimedAt == null) {
        invite.claimedAt = new Date()
        await invites.save(invite)
      }
      return { inviteId: invite.id, dealId: invite.dealId, inviteSlug: invite.slug }
    },

    async getSellerDeal(inviteId: number): Promise<SellerAcquisitionDealResponse> {
      const invite = await invites.findOne({ where: { id: inviteId } })
      if (invite == null || invite.revokedAt != null) {
        throw new AcquisitionInviteInvalidError()
      }
      const deal = await deals.findOne({ where: { id: invite.dealId } })
      if (deal == null) throw new AcquisitionInviteInvalidError()
      const chrome = sellerSurfaceForDeal({
        stage: deal.stage,
        ndaCoverage: deal.ndaCoverage,
        ndaSigned: deal.ndaSigned,
        ndaRequesting: asTinyintBool(deal.ndaRequesting),
      })
      const submitted = deal.nameContactSubmittedAt != null
      return {
        inviteSlug: invite.slug,
        chrome,
        legalName: deal.legalName,
        dba: deal.dba,
        primarySellerContactName: deal.primarySellerContactName,
        primarySellerContactRole: deal.primarySellerContactRole,
        primarySellerContactEmail: deal.primarySellerContactEmail,
        nameContactSubmitted: submitted,
        nextSentence: submitted
          ? 'Arrow will review what you sent and reach out if anything else is needed.'
          : null,
      }
    },

    async patchSellerDeal(
      inviteId: number,
      input: SellerPatchAcquisitionDealRequest,
    ): Promise<SellerAcquisitionDealResponse> {
      const invite = await invites.findOne({ where: { id: inviteId } })
      if (invite == null || invite.revokedAt != null) {
        throw new AcquisitionInviteInvalidError()
      }
      const deal = await deals.findOne({ where: { id: invite.dealId } })
      if (deal == null) throw new AcquisitionInviteInvalidError()
      if (input.legalName != null) deal.legalName = input.legalName
      if (input.dba !== undefined) deal.dba = input.dba ?? null
      if (input.primarySellerContactName !== undefined) {
        deal.primarySellerContactName = input.primarySellerContactName ?? null
      }
      if (input.primarySellerContactRole !== undefined) {
        deal.primarySellerContactRole = input.primarySellerContactRole ?? null
      }
      if (input.primarySellerContactEmail !== undefined) {
        deal.primarySellerContactEmail = input.primarySellerContactEmail ?? null
      }
      deal.nameContactSubmittedAt = new Date()
      await deals.save(deal)
      return this.getSellerDeal(inviteId)
    },

    async requireLiveInvite(inviteId: number): Promise<AcquisitionDealInvite> {
      const invite = await invites.findOne({ where: { id: inviteId } })
      if (invite == null || invite.revokedAt != null) {
        throw new AcquisitionInviteInvalidError()
      }
      return invite
    },
  }
}

export type AcquisitionDealService = ReturnType<typeof createAcquisitionDealService>
