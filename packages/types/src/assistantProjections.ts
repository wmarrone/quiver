import type {
  MappingImpactResponse,
  MyAccountResponse,
  OperatorOrgStatusResponse,
  OperatorOrgSummary,
  OperatorOrgsListResponse,
  OperatorUserSummary,
  OperatorUsersSearchResponse,
  PlatformFinding,
  PlatformStatusResponse,
  SecurityEventListItem,
  SecurityEventsListResponse,
  SecurityEventsSummaryResponse,
} from './platformStatus.js'
import type {
  OperatorDocDetailResponse,
  OperatorDocListResponse,
  OperatorDocsSearchResponse,
} from './api/operatorDocs.js'
import type { OrgRelationshipResponse } from './api/orgRelationships.js'

/**
 * Strict allowlisted projection mappers for every MCP tool output (R3, R5–R8, R11).
 *
 * Every mapper explicitly picks safe fields from its input — never `...rest` — so
 * patient IDs, patient display names, raw upstream/driver errors, token previews,
 * secrets/ciphertexts, S3 keys, tenant/connection/portal IDs, arbitrary `metadata`,
 * and numeric internal IDs can never pass through to an assistant.
 */

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function nullableStr(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function bool(v: unknown): boolean {
  return v === true
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

function nullableNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function numericRecord(v: unknown): Record<string, number> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const out: Record<string, number> = {}
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      out[k] = val
    }
  }
  return out
}

function stringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.filter((x): x is string => typeof x === 'string')
}

export function projectPlatformFinding(raw: PlatformFinding): PlatformFinding {
  const out: PlatformFinding = {
    code: raw.code,
    severity: raw.severity,
    since: raw.since,
    count: raw.count,
    summary: raw.summary,
    adminPath: raw.adminPath,
  }
  if (raw.orgSlug !== undefined) out.orgSlug = raw.orgSlug
  if (raw.subjectSlug !== undefined) out.subjectSlug = raw.subjectSlug
  return out
}

export function projectPlatformStatus(raw: PlatformStatusResponse): PlatformStatusResponse {
  return {
    checkedAt: raw.checkedAt,
    release: {
      version: raw.release.version,
      env: raw.release.env,
      dbOk: raw.release.dbOk,
      latestMigration: raw.release.latestMigration,
    },
    assistant: {
      mcpEnabled: raw.assistant.mcpEnabled,
      mcpWriteEnabled: raw.assistant.mcpWriteEnabled,
      mcpOperatorEnabled: raw.assistant.mcpOperatorEnabled,
      activeGrantsByScope: {
        read: raw.assistant.activeGrantsByScope.read,
        read_write: raw.assistant.activeGrantsByScope.read_write,
      },
    },
    jobs: raw.jobs.map((j) => ({
      key: j.key,
      label: j.label,
      expectedIntervalMinutes: j.expectedIntervalMinutes,
      lastRunSlug: j.lastRunSlug,
      lastStartedAt: j.lastStartedAt,
      lastFinishedAt: j.lastFinishedAt,
      lastOutcome: j.lastOutcome,
      lastCounts: j.lastCounts ? numericRecord(j.lastCounts) : null,
      lastErrorCode: j.lastErrorCode,
      overdue: j.overdue,
    })),
    backgroundWork: {
      pendingCount: raw.backgroundWork.pendingCount,
      runningCount: raw.backgroundWork.runningCount,
      failedLast24hCount: raw.backgroundWork.failedLast24hCount,
      oldestPendingAt: raw.backgroundWork.oldestPendingAt,
    },
    sunoInbound: {
      dropsLast7d: raw.sunoInbound.dropsLast7d,
      failedDropsLast7d: raw.sunoInbound.failedDropsLast7d,
      mismatchDropsLast7d: raw.sunoInbound.mismatchDropsLast7d,
      missingTypeWarningsCount: raw.sunoInbound.missingTypeWarningsCount,
      inboxObjectCount: raw.sunoInbound.inboxObjectCount,
      inboxOldestObjectAt: raw.sunoInbound.inboxOldestObjectAt,
      latestSagePublishStatus: raw.sunoInbound.latestSagePublishStatus,
      latestSagePublishDate: raw.sunoInbound.latestSagePublishDate,
    },
    findings: raw.findings.map(projectPlatformFinding),
  }
}

export function projectOperatorOrgStatus(
  raw: OperatorOrgStatusResponse,
): OperatorOrgStatusResponse {
  return {
    checkedAt: raw.checkedAt,
    org: {
      slug: raw.org.slug,
      name: raw.org.name,
      type: raw.org.type,
      isPracticeGroup: raw.org.isPracticeGroup,
      isHipaaCe: raw.org.isHipaaCe,
      active: raw.org.active,
      deactivatedAt: raw.org.deactivatedAt,
    },
    ehr: {
      configured: raw.ehr.configured,
      ehrSystem: raw.ehr.ehrSystem,
      tokenConfigured: raw.ehr.tokenConfigured,
      tokenRotatedAt: raw.ehr.tokenRotatedAt,
      autoSyncEnabled: raw.ehr.autoSyncEnabled,
      pendingFileImportEnabled: raw.ehr.pendingFileImportEnabled,
      pendingFullResync: raw.ehr.pendingFullResync,
      lastTestStatus: raw.ehr.lastTestStatus,
      lastTestAt: raw.ehr.lastTestAt,
      hasTestError: raw.ehr.hasTestError,
      lastSyncStatus: raw.ehr.lastSyncStatus,
      lastSyncAt: raw.ehr.lastSyncAt,
      hasSyncError: raw.ehr.hasSyncError,
      cursors: {
        patientsUpdatedAt: raw.ehr.cursors.patientsUpdatedAt,
        visitsUpdatedAt: raw.ehr.cursors.visitsUpdatedAt,
        invoicesUpdatedAt: raw.ehr.cursors.invoicesUpdatedAt,
        paymentsUpdatedAt: raw.ehr.cursors.paymentsUpdatedAt,
        appointmentsUpdatedAt: raw.ehr.cursors.appointmentsUpdatedAt,
      },
      recentRuns: raw.ehr.recentRuns.map((r) => ({
        slug: r.slug,
        mode: r.mode,
        status: r.status,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        counts: numericRecord(r.counts),
        failedPatientCount: r.failedPatientCount,
        errorCountsByKind: numericRecord(r.errorCountsByKind),
        fatal: r.fatal,
      })),
    },
    inboundFilesLast7d: raw.inboundFilesLast7d.map((f) => ({
      slug: f.slug,
      fileType: f.fileType,
      status: f.status,
      rowCount: f.rowCount,
      importedAt: f.importedAt,
      createdAt: f.createdAt,
    })),
    noahEs: {
      configured: raw.noahEs.configured,
      status: raw.noahEs.status,
      eventSubscriptionState: raw.noahEs.eventSubscriptionState,
      lastFailureCode: raw.noahEs.lastFailureCode,
      pendingEventCount: raw.noahEs.pendingEventCount,
      oldestPendingEventAt: raw.noahEs.oldestPendingEventAt,
      lastSyncAt: raw.noahEs.lastSyncAt,
    },
    authDomains: raw.authDomains.map((d) => ({
      slug: d.slug,
      domain: d.domain,
      providerType: d.providerType,
      syncStatus: d.syncStatus,
      allowJitProvisioning: d.allowJitProvisioning,
      emailOtpLoginEnabled: d.emailOtpLoginEnabled,
      verifiedAt: d.verifiedAt,
    })),
    backgroundWork: {
      pendingCount: raw.backgroundWork.pendingCount,
      runningCount: raw.backgroundWork.runningCount,
      failedLast24hCount: raw.backgroundWork.failedLast24hCount,
      oldestPendingAt: raw.backgroundWork.oldestPendingAt,
    },
    financialFreshness: {
      latestSyncAt: raw.financialFreshness.latestSyncAt,
      stale: raw.financialFreshness.stale,
    },
    users: {
      activeCount: raw.users.activeCount,
      invitedCount: raw.users.invitedCount,
      deactivatedCount: raw.users.deactivatedCount,
      activeAdminCount: raw.users.activeAdminCount,
    },
    featureGrantsByRole: numericRecord(raw.featureGrantsByRole),
    findings: raw.findings.map(projectPlatformFinding),
  }
}

export function projectSecurityEventsSummary(
  raw: SecurityEventsSummaryResponse,
): SecurityEventsSummaryResponse {
  const mapBucket = (b: SecurityEventsSummaryResponse['loginFailures'][number]) => ({
    hourStart: b.hourStart,
    action: b.action,
    reasonCode: b.reasonCode,
    orgSlug: b.orgSlug,
    gate: b.gate,
    count: b.count,
  })
  return {
    window: raw.window,
    since: raw.since,
    until: raw.until,
    loginFailures: raw.loginFailures.map(mapBucket),
    accessDenied: raw.accessDenied.map(mapBucket),
    assistantDenials: raw.assistantDenials.map(mapBucket),
    impersonationStarted: raw.impersonationStarted.map(mapBucket),
    assistantWrites: raw.assistantWrites.map(mapBucket),
    phiAccessByOrgAndDay: raw.phiAccessByOrgAndDay.map((p) => ({
      day: p.day,
      orgSlug: p.orgSlug,
      count: p.count,
    })),
  }
}

export function projectSecurityEventRow(raw: SecurityEventListItem): SecurityEventListItem {
  return {
    cursor: raw.cursor,
    action: raw.action,
    reasonCode: raw.reasonCode,
    actorUserSlug: raw.actorUserSlug,
    actorOrgSlug: raw.actorOrgSlug,
    effectiveOrgSlug: raw.effectiveOrgSlug,
    via: raw.via,
    assistantGrantSlug: raw.assistantGrantSlug,
    createdAt: raw.createdAt,
  }
}

export function projectSecurityEventsList(
  raw: SecurityEventsListResponse,
): SecurityEventsListResponse {
  return {
    items: raw.items.map(projectSecurityEventRow),
    nextCursor: raw.nextCursor,
  }
}

export function projectMyAccount(raw: MyAccountResponse): MyAccountResponse {
  const features: MyAccountResponse['features'] = {}
  for (const [k, v] of Object.entries(raw.features)) {
    features[k] =
      v.reason !== undefined
        ? { granted: bool(v.granted), visible: bool(v.visible), reason: v.reason }
        : { granted: bool(v.granted), visible: bool(v.visible) }
  }
  return {
    email: raw.email,
    displayName: raw.displayName,
    userSlug: raw.userSlug,
    connectorKind: raw.connectorKind,
    scopeLevel: raw.scopeLevel,
    grantedAt: raw.grantedAt,
    isOperator: raw.isOperator,
    assistantWritesEnabled: raw.assistantWritesEnabled,
    operatorAgentEnabled: raw.operatorAgentEnabled,
    actingOrgSlug: raw.actingOrgSlug,
    actingOrgSource: raw.actingOrgSource,
    features,
  }
}

export function projectOperatorOrgSummary(raw: Record<string, unknown>): OperatorOrgSummary {
  const deactivatedAt = nullableStr(raw.deactivatedAt)
  return {
    slug: str(raw.slug),
    name: str(raw.name),
    type: num(raw.type),
    isPracticeGroup: bool(raw.isPracticeGroup),
    isHipaaCe: bool(raw.isHipaaCe),
    active: typeof raw.active === 'boolean' ? raw.active : deactivatedAt === null,
    deactivatedAt,
    ehrSystem: nullableStr(raw.ehrSystem),
    ehrPracticeId: nullableStr(raw.ehrPracticeId),
    createdAt: str(raw.createdAt),
  }
}

export function projectOperatorOrgsList(raw: {
  items: ReadonlyArray<Record<string, unknown>>
  nextCursor: string | null
}): OperatorOrgsListResponse {
  return {
    items: raw.items.map(projectOperatorOrgSummary),
    nextCursor: raw.nextCursor,
  }
}

export type ProjectedOrgDetail = {
  slug: string
  name: string
  type: number
  isPracticeGroup: boolean
  isHipaaCe: boolean
  active: boolean
  deactivatedAt: string | null
  ehrSystem: string | null
  ehrPracticeId: string | null
  createdAt: string
  updatedAt: string
}

export function projectOrgDetail(raw: Record<string, unknown>): ProjectedOrgDetail {
  const deactivatedAt = nullableStr(raw.deactivatedAt)
  return {
    slug: str(raw.slug),
    name: str(raw.name),
    type: num(raw.type),
    isPracticeGroup: bool(raw.isPracticeGroup),
    isHipaaCe: bool(raw.isHipaaCe),
    active: deactivatedAt === null,
    deactivatedAt,
    ehrSystem: nullableStr(raw.ehrSystem),
    ehrPracticeId: nullableStr(raw.ehrPracticeId),
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
  }
}

export type ProjectedOrgNetwork = {
  org: ProjectedOrgDetail
  outgoing: ProjectedOrgRelationship[]
  incoming: ProjectedOrgRelationship[]
}

export function projectOrgNetwork(raw: Record<string, unknown>): ProjectedOrgNetwork {
  const org =
    raw.org && typeof raw.org === 'object'
      ? projectOrgDetail(raw.org as Record<string, unknown>)
      : projectOrgDetail(raw)
  const outgoing = Array.isArray(raw.outgoing)
    ? raw.outgoing.map((r) => projectOrgRelationship(r as Record<string, unknown>))
    : []
  const incoming = Array.isArray(raw.incoming)
    ? raw.incoming.map((r) => projectOrgRelationship(r as Record<string, unknown>))
    : []
  return { org, outgoing, incoming }
}

export type ProjectedOrgRelationship = {
  slug: string
  sourceOrgSlug: string
  targetOrgSlug: string
  context: number
  isHipaaBa: boolean
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export function projectOrgRelationship(
  raw: Partial<OrgRelationshipResponse> & Record<string, unknown>,
): ProjectedOrgRelationship {
  return {
    slug: str(raw.slug),
    sourceOrgSlug: str(raw.sourceOrgSlug),
    targetOrgSlug: str(raw.targetOrgSlug),
    context: num(raw.context),
    isHipaaBa: bool(raw.isHipaaBa),
    deactivatedAt: nullableStr(raw.deactivatedAt),
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
  }
}

export function projectOrgRelationshipsList(
  rows: ReadonlyArray<Record<string, unknown>>,
): ProjectedOrgRelationship[] {
  return rows.map((r) => projectOrgRelationship(r))
}

export function projectOperatorUserSummary(raw: OperatorUserSummary): OperatorUserSummary {
  return {
    slug: raw.slug,
    firstName: raw.firstName,
    lastName: raw.lastName,
    email: raw.email,
    homeOrgSlug: raw.homeOrgSlug,
    homeOrgName: raw.homeOrgName,
    status: raw.status,
    memberships: raw.memberships.map((m) => ({
      orgSlug: m.orgSlug,
      orgName: m.orgName,
      orgType: m.orgType,
      isPracticeGroup: m.isPracticeGroup,
      isAdmin: m.isAdmin,
      isProvider: m.isProvider,
      roleLabel: m.roleLabel,
      nonclinicalScope: m.nonclinicalScope,
    })),
  }
}

export function projectOperatorUsersList(
  raw: OperatorUsersSearchResponse,
): OperatorUsersSearchResponse {
  return {
    items: raw.items.map(projectOperatorUserSummary),
    nextCursor: raw.nextCursor,
  }
}

export type ProjectedUserDetail = {
  slug: string
  firstName: string | null
  lastName: string | null
  email: string
  status: string
  isAdmin: boolean
  isProvider: boolean
  roleLabel: string | null
  nonclinicalScope: 'practice' | 'units'
  homeOrgSlug: string | null
  operatingUnitSlugs: string[]
  locationSlugs: string[]
  createdAt: string
  updatedAt: string
}

export function projectUserDetail(raw: Record<string, unknown>): ProjectedUserDetail {
  const units = Array.isArray(raw.operatingUnits)
    ? raw.operatingUnits
        .map((u) => (u && typeof u === 'object' ? str((u as Record<string, unknown>).slug) : ''))
        .filter(Boolean)
    : stringArray(raw.operatingUnitSlugs)
  const locs = Array.isArray(raw.locations)
    ? raw.locations
        .map((l) => (l && typeof l === 'object' ? str((l as Record<string, unknown>).slug) : ''))
        .filter(Boolean)
    : stringArray(raw.locationSlugs)
  const scope = raw.nonclinicalScope === 'units' ? 'units' : 'practice'
  return {
    slug: str(raw.slug),
    firstName: nullableStr(raw.firstName),
    lastName: nullableStr(raw.lastName),
    email: str(raw.email),
    status: str(raw.status),
    isAdmin: bool(raw.isAdmin),
    isProvider: bool(raw.isProvider),
    roleLabel: nullableStr(raw.roleLabel),
    nonclinicalScope: scope,
    homeOrgSlug: nullableStr(raw.homeOrgSlug),
    operatingUnitSlugs: units,
    locationSlugs: locs,
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
  }
}

export function projectUsersList(
  rows: ReadonlyArray<Record<string, unknown>>,
): ProjectedUserDetail[] {
  return rows.map(projectUserDetail)
}

export type ProjectedUserMembership = {
  slug: string
  orgSlug: string
  orgName: string
  orgType: number
  isPracticeGroup: boolean
  isAdmin: boolean
  isProvider: boolean
  roleLabel: string | null
  nonclinicalScope: 'practice' | 'units'
  operatingUnitSlugs: string[]
  deactivatedAt: string | null
}

export function projectUserMemberships(
  rows: ReadonlyArray<Record<string, unknown>>,
): ProjectedUserMembership[] {
  return rows.map((r) => {
    const units = Array.isArray(r.operatingUnits)
      ? r.operatingUnits
          .map((u) => (u && typeof u === 'object' ? str((u as Record<string, unknown>).slug) : ''))
          .filter(Boolean)
      : stringArray(r.operatingUnitSlugs)
    return {
      slug: str(r.slug),
      orgSlug: str(r.orgSlug),
      orgName: str(r.orgName),
      orgType: num(r.orgType),
      isPracticeGroup: bool(r.isPracticeGroup),
      isAdmin: bool(r.isAdmin),
      isProvider: bool(r.isProvider),
      roleLabel: nullableStr(r.roleLabel),
      nonclinicalScope: r.nonclinicalScope === 'units' ? 'units' : 'practice',
      operatingUnitSlugs: units,
      deactivatedAt: nullableStr(r.deactivatedAt),
    }
  })
}

export type ProjectedUserLocationOption = {
  slug: string
  name: string
  deactivatedAt: string | null
}

/** Projects `GET /api/users/location-options` (plan ruling 7): drops numeric `id`. */
export function projectUserLocationOptions(
  rows: ReadonlyArray<Record<string, unknown>>,
): ProjectedUserLocationOption[] {
  return rows.map((r) => ({
    slug: str(r.slug),
    name: str(r.name),
    deactivatedAt: nullableStr(r.deactivatedAt),
  }))
}

export type ProjectedInviteEligibleOrg = {
  slug: string
  name: string
  type: number
  isPracticeGroup: boolean
}

export function projectInviteEligibleOrgs(
  rows: ReadonlyArray<Record<string, unknown>>,
): ProjectedInviteEligibleOrg[] {
  return rows.map((r) => ({
    slug: str(r.slug),
    name: str(r.name),
    type: num(r.type),
    isPracticeGroup: bool(r.isPracticeGroup),
  }))
}

export type ProjectedInviteDomain = {
  slug: string
  domain: string
  providerType: string
  syncStatus: string
  allowJitProvisioning: boolean
}

export function projectInviteDomains(
  rows: ReadonlyArray<Record<string, unknown>>,
): ProjectedInviteDomain[] {
  return rows.map((r) => ({
    slug: str(r.slug),
    domain: str(r.domain),
    providerType: str(r.providerType),
    syncStatus: str(r.syncStatus),
    allowJitProvisioning: bool(r.allowJitProvisioning),
  }))
}

export type ProjectedEhrStaff = {
  slug: string
  firstName: string | null
  lastName: string | null
  displayName: string
  email: string | null
  isProvider: boolean
  active: boolean
  linkedUserSlug: string | null
}

export function projectEhrStaffRow(raw: Record<string, unknown>): ProjectedEhrStaff {
  return {
    slug: str(raw.slug),
    firstName: nullableStr(raw.firstName),
    lastName: nullableStr(raw.lastName),
    displayName: str(raw.displayName || raw.name),
    email: nullableStr(raw.email),
    isProvider: bool(raw.isProvider),
    active: raw.active !== false && raw.isActive !== false,
    linkedUserSlug: nullableStr(raw.linkedUserSlug ?? raw.userSlug),
  }
}

export function projectEhrStaffList(
  rows: ReadonlyArray<Record<string, unknown>>,
): ProjectedEhrStaff[] {
  return rows.map(projectEhrStaffRow)
}

export type ProjectedAuthDomain = {
  slug: string
  domain: string
  providerType: string
  syncStatus: string
  allowJitProvisioning: boolean
  emailOtpLoginEnabled: boolean
  verifiedAt: string | null
  owningOrgSlug: string | null
  dnsVerificationRecord?: {
    type: string
    name: string
    value: string
  } | null
}

/**
 * Projects an auth domain to safe fields (R6/R8).
 * Never exposes `providerConfig`, OIDC secrets, or Cognito provider names.
 * Includes DNS verification TXT record ONLY while `syncStatus` is `unverified` or `verifying`.
 */
export function projectAuthDomain(raw: Record<string, unknown>): ProjectedAuthDomain {
  const syncStatus = str(raw.syncStatus)
  const out: ProjectedAuthDomain = {
    slug: str(raw.slug),
    domain: str(raw.domain),
    providerType: str(raw.providerType),
    syncStatus,
    allowJitProvisioning: bool(raw.allowJitProvisioning),
    emailOtpLoginEnabled: bool(raw.emailOtpLoginEnabled),
    verifiedAt: nullableStr(raw.verifiedAt),
    owningOrgSlug: nullableStr(raw.owningOrgSlug ?? raw.orgSlug),
  }
  if (syncStatus === 'unverified' || syncStatus === 'verifying') {
    const dns = raw.dnsVerificationRecord as Record<string, unknown> | null | undefined
    if (dns && typeof dns === 'object') {
      out.dnsVerificationRecord = {
        type: str(dns.type || 'TXT'),
        name: str(dns.name),
        value: str(dns.value),
      }
    } else if (typeof raw.verificationToken === 'string' && raw.verificationToken.length > 0) {
      out.dnsVerificationRecord = {
        type: 'TXT',
        name: `_quiver-verify.${str(raw.domain)}`,
        value: raw.verificationToken,
      }
    } else {
      out.dnsVerificationRecord = null
    }
  }
  return out
}

export function projectAuthDomainsList(
  rows: ReadonlyArray<Record<string, unknown>>,
): ProjectedAuthDomain[] {
  return rows.map(projectAuthDomain)
}

export type ProjectedAuthDomainMembership = {
  slug: string
  authDomainSlug: string
  orgSlug: string
  orgName: string | null
  jitEnabled: boolean
  isPrimaryForJit: boolean
}

export function projectAuthDomainMembership(
  raw: Record<string, unknown>,
): ProjectedAuthDomainMembership {
  return {
    slug: str(raw.slug),
    authDomainSlug: str(raw.authDomainSlug),
    orgSlug: str(raw.orgSlug),
    orgName: nullableStr(raw.orgName),
    jitEnabled: bool(raw.jitEnabled),
    isPrimaryForJit: bool(raw.isPrimaryForJit),
  }
}

export function projectAuthDomainMembershipsList(
  rows: ReadonlyArray<Record<string, unknown>>,
): ProjectedAuthDomainMembership[] {
  return rows.map(projectAuthDomainMembership)
}

export type ProjectedFeatureOverrideRow = {
  roleKey: string
  featureKey: string
  enabled: boolean
}

export type ProjectedFeatureOverrides = {
  orgSlug: string
  overrides: ProjectedFeatureOverrideRow[]
}

export function projectFeatureOverrides(raw: Record<string, unknown>): ProjectedFeatureOverrides {
  const rows = Array.isArray(raw.featureOverrides)
    ? raw.featureOverrides
    : Array.isArray(raw.overrides)
      ? raw.overrides
      : []
  return {
    orgSlug: str(raw.orgSlug),
    overrides: rows.map((r) => {
      const rec = r as Record<string, unknown>
      return {
        roleKey: str(rec.roleKey),
        featureKey: str(rec.featureKey),
        enabled: bool(rec.enabled),
      }
    }),
  }
}

export type ProjectedFeatureDefaultRow = {
  orgType: number
  roleKey: string
  featureKey: string
  enabled: boolean
}

export type ProjectedFeatureDefaults = {
  featureDefaults: ProjectedFeatureDefaultRow[]
}

export function projectFeatureDefaults(raw: Record<string, unknown>): ProjectedFeatureDefaults {
  const rows = Array.isArray(raw.featureDefaults) ? raw.featureDefaults : []
  return {
    featureDefaults: rows.map((r) => {
      const rec = r as Record<string, unknown>
      return {
        orgType: num(rec.orgType),
        roleKey: str(rec.roleKey),
        featureKey: str(rec.featureKey),
        enabled: bool(rec.enabled),
      }
    }),
  }
}

export type ProjectedApplyTemplatePreview = {
  orgType: number
  affectedOrgCount: number
  orgs: Array<{
    orgSlug: string
    orgName: string
    changes: Array<{
      roleKey: string
      featureKey: string
      before: boolean | null
      after: boolean | null
    }>
  }>
}

export function projectApplyTemplatePreview(
  raw: Record<string, unknown>,
): ProjectedApplyTemplatePreview {
  const orgsRaw = Array.isArray(raw.orgs) ? raw.orgs : Array.isArray(raw.diffs) ? raw.diffs : []
  const orgs = orgsRaw.map((o) => {
    const rec = o as Record<string, unknown>
    const changesRaw = Array.isArray(rec.changes)
      ? rec.changes
      : Array.isArray(rec.rows)
        ? rec.rows
        : []
    return {
      orgSlug: str(rec.orgSlug),
      orgName: str(rec.orgName),
      changes: changesRaw.map((c) => {
        const cr = c as Record<string, unknown>
        return {
          roleKey: str(cr.roleKey),
          featureKey: str(cr.featureKey),
          before: typeof cr.before === 'boolean' ? cr.before : null,
          after: typeof cr.after === 'boolean' ? cr.after : null,
        }
      }),
    }
  })
  return {
    orgType: num(raw.orgType),
    affectedOrgCount: typeof raw.affectedOrgCount === 'number' ? raw.affectedOrgCount : orgs.length,
    orgs,
  }
}

export type ProjectedFeatureAssignment = {
  slug: string
  featureKey: string
  orgSlug: string
  userSlug: string
  allPractices: boolean
  practiceSlugs: string[]
  reasonCode: string
  note: string | null
  expiresAt: string | null
  revokedAt: string | null
  createdAt: string
}

export function projectFeatureAssignment(raw: Record<string, unknown>): ProjectedFeatureAssignment {
  const practices = Array.isArray(raw.practices)
    ? raw.practices
        .map((p) =>
          p && typeof p === 'object' ? str((p as Record<string, unknown>).slug) : str(p),
        )
        .filter(Boolean)
    : stringArray(raw.practiceSlugs)
  return {
    slug: str(raw.slug),
    featureKey: str(raw.featureKey),
    orgSlug: str(raw.orgSlug),
    userSlug: str(raw.userSlug),
    allPractices: bool(raw.allPractices),
    practiceSlugs: practices,
    reasonCode: str(raw.reasonCode),
    note: nullableStr(raw.note),
    expiresAt: nullableStr(raw.expiresAt),
    revokedAt: nullableStr(raw.revokedAt),
    createdAt: str(raw.createdAt),
  }
}

export function projectMembershipFeatureAssignments(
  rows: ReadonlyArray<Record<string, unknown>>,
): ProjectedFeatureAssignment[] {
  return rows.map(projectFeatureAssignment)
}

export type ProjectedUserAccess = {
  userSlug: string
  email: string
  displayName: string
  homeOrgSlug: string
  orgs: Array<{
    orgSlug: string
    orgName: string
    orgType: number
    isPracticeGroup: boolean
    roleLabel: string
    features: Array<{
      featureKey: string
      granted: boolean
      status: string
      reason: string
      plainReason?: string
      allPractices?: boolean
      practiceSlugs?: string[]
      assignmentSlug?: string | null
    }>
  }>
}

function extractPracticeSlugs(raw: unknown, fallback?: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((p) => (p && typeof p === 'object' ? str((p as Record<string, unknown>).slug) : str(p)))
      .filter(Boolean)
  }
  return stringArray(fallback)
}

export function projectUserAccess(raw: Record<string, unknown>): ProjectedUserAccess {
  const orgsRaw = Array.isArray(raw.hats)
    ? raw.hats
    : Array.isArray(raw.orgs)
      ? raw.orgs
      : Array.isArray(raw.memberships)
        ? raw.memberships
        : []
  let derivedHomeOrgSlug = str(raw.homeOrgSlug)
  const orgs = orgsRaw.map((o) => {
    const rec = o as Record<string, unknown>
    const orgObj =
      rec.org && typeof rec.org === 'object' ? (rec.org as Record<string, unknown>) : null
    const orgSlug = str(orgObj?.slug ?? rec.orgSlug)
    if (derivedHomeOrgSlug === '' && rec.isHomeOrg === true) {
      derivedHomeOrgSlug = orgSlug
    }
    const feats = Array.isArray(rec.features) ? rec.features : []
    return {
      orgSlug,
      orgName: str(orgObj?.name ?? rec.orgName),
      orgType: num(orgObj?.type ?? rec.orgType),
      isPracticeGroup: bool(orgObj?.isPracticeGroup ?? rec.isPracticeGroup),
      roleLabel: str(rec.roleLabel),
      features: feats.map((f) => {
        const fr = f as Record<string, unknown>
        const granted = typeof fr.granted === 'boolean' ? fr.granted : fr.status === 'granted'
        const status =
          typeof fr.status === 'string' && fr.status.length > 0
            ? fr.status
            : granted
              ? 'granted'
              : 'denied'
        const assignmentObj =
          fr.assignment && typeof fr.assignment === 'object'
            ? (fr.assignment as Record<string, unknown>)
            : null
        const item: ProjectedUserAccess['orgs'][number]['features'][number] = {
          featureKey: str(fr.featureKey ?? fr.key),
          granted,
          status,
          reason: str(fr.reason),
        }
        if (typeof fr.plainReason === 'string' && fr.plainReason.length > 0) {
          item.plainReason = fr.plainReason
        }
        if (assignmentObj != null) {
          item.allPractices = bool(assignmentObj.allPractices)
          item.practiceSlugs = extractPracticeSlugs(assignmentObj.practices)
          item.assignmentSlug = nullableStr(assignmentObj.slug)
        } else {
          if (typeof fr.allPractices === 'boolean') {
            item.allPractices = fr.allPractices
          }
          if (Array.isArray(fr.practiceSlugs)) {
            item.practiceSlugs = stringArray(fr.practiceSlugs)
          }
          if (fr.assignmentSlug !== undefined) {
            item.assignmentSlug = nullableStr(fr.assignmentSlug)
          }
        }
        return item
      }),
    }
  })
  return {
    userSlug: str(raw.userSlug ?? raw.slug),
    email: str(raw.email),
    displayName: str(raw.displayName ?? raw.name),
    homeOrgSlug: derivedHomeOrgSlug,
    orgs,
  }
}

export type ProjectedFeatureHolders = {
  orgSlug: string
  featureKey: string
  holders: Array<{
    userSlug: string
    email: string
    displayName: string
    roleLabel: string
    source: string
    allPractices: boolean
    practiceSlugs: string[]
    assignmentSlug: string | null
    expiresAt: string | null
  }>
}

export function projectFeatureHolders(raw: Record<string, unknown>): ProjectedFeatureHolders {
  const holdersRaw = Array.isArray(raw.holders)
    ? raw.holders
    : Array.isArray(raw.items)
      ? raw.items
      : []
  return {
    orgSlug: str(raw.orgSlug),
    featureKey: str(raw.featureKey),
    holders: holdersRaw.map((h) => {
      const hr = h as Record<string, unknown>
      return {
        userSlug: str(hr.userSlug ?? hr.slug),
        email: str(hr.email),
        displayName: str(hr.displayName ?? hr.name),
        roleLabel: str(hr.roleLabel),
        source: str(hr.source ?? hr.status),
        allPractices: bool(hr.allPractices),
        practiceSlugs: extractPracticeSlugs(hr.practices, hr.practiceSlugs),
        assignmentSlug: nullableStr(hr.assignmentSlug),
        expiresAt: nullableStr(hr.expiresAt),
      }
    }),
  }
}

export type ProjectedAccessHistoryEntry = {
  action: string
  orgSlug: string | null
  actorUserSlug: string | null
  createdAt: string
  summary: Record<string, unknown> | null
}

export type ProjectedAccessHistory = {
  items: ProjectedAccessHistoryEntry[]
  nextCursor: string | null
}

function pickSafeAccessHistorySummary(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const out: Record<string, unknown> = {}
  const safeKeys = [
    'orgSlug',
    'featureKey',
    'reasonCode',
    'changed',
    'before',
    'after',
    'beforePractices',
    'afterPractices',
    'practiceSlugs',
    'featureChanges',
    'confirmed',
  ]
  for (const key of safeKeys) {
    if (r[key] !== undefined) {
      out[key] = r[key]
    }
  }
  return Object.keys(out).length > 0 ? out : null
}

export function projectAccessHistory(raw: Record<string, unknown>): ProjectedAccessHistory {
  const itemsRaw = Array.isArray(raw.items) ? raw.items : []
  return {
    items: itemsRaw.map((i) => {
      const ir = i as Record<string, unknown>
      return {
        action: str(ir.action),
        orgSlug: nullableStr(ir.orgSlug),
        actorUserSlug: nullableStr(ir.actorUserSlug),
        createdAt: str(ir.createdAt),
        summary: pickSafeAccessHistorySummary(ir.details ?? ir.summary),
      }
    }),
    nextCursor: nullableStr(raw.nextCursor),
  }
}

export function projectOperatorDocsList(raw: OperatorDocListResponse): OperatorDocListResponse {
  return {
    items: raw.items.map((d) => ({
      slug: d.slug,
      title: d.title,
      group: d.group,
    })),
    groups: raw.groups.map((g) => ({
      key: g.key,
      label: g.label,
    })),
  }
}

export function projectOperatorDocDetail(
  raw: OperatorDocDetailResponse,
): OperatorDocDetailResponse {
  return {
    slug: raw.slug,
    title: raw.title,
    group: raw.group,
    markdown: raw.markdown,
  }
}

export function projectOperatorDocsSearch(
  raw: OperatorDocsSearchResponse,
): OperatorDocsSearchResponse {
  return {
    query: raw.query,
    items: raw.items.map((h) => ({
      slug: h.slug,
      title: h.title,
      group: h.group,
      snippet: h.snippet,
    })),
  }
}

export type ProjectedProviderAssignment = {
  slug: string
  locationSlug: string
  ehrUserSlug: string
  providerName: string | null
  effectiveFrom: string
  effectiveTo: string | null
  defaultWeeklyHours: number | null
}

export function projectProviderAssignment(
  raw: Record<string, unknown>,
): ProjectedProviderAssignment {
  return {
    slug: str(raw.slug),
    locationSlug: str(raw.locationSlug),
    ehrUserSlug: str(raw.ehrUserSlug ?? raw.providerSlug),
    providerName: nullableStr(raw.providerName ?? raw.ehrUserName),
    effectiveFrom: str(raw.effectiveFrom),
    effectiveTo: nullableStr(raw.effectiveTo),
    defaultWeeklyHours: nullableNum(raw.defaultWeeklyHours),
  }
}

export function projectProviderAssignmentsList(
  rows: ReadonlyArray<Record<string, unknown>>,
): ProjectedProviderAssignment[] {
  return rows.map(projectProviderAssignment)
}

export type ProjectedMonthlyHoursCell = {
  locationSlug: string
  year: number
  month: number
  hoursAvailable: number | null
  isManualOverride: boolean
}

export function projectMonthlyHoursCell(raw: Record<string, unknown>): ProjectedMonthlyHoursCell {
  return {
    locationSlug: str(raw.locationSlug),
    year: num(raw.year),
    month: num(raw.month),
    hoursAvailable: nullableNum(raw.hoursAvailable ?? raw.hours),
    isManualOverride: bool(raw.isManualOverride),
  }
}

export type ProjectedLocationEhrLink = {
  slug: string
  locationSlug: string
  ehrOfficeName: string | null
  isPrimary: boolean
  active: boolean
}

export function projectLocationEhrLink(raw: Record<string, unknown>): ProjectedLocationEhrLink {
  return {
    slug: str(raw.slug),
    locationSlug: str(raw.locationSlug),
    ehrOfficeName: nullableStr(raw.ehrOfficeName ?? raw.officeName ?? raw.name),
    isPrimary: bool(raw.isPrimary),
    active: raw.active !== false && raw.deactivatedAt == null,
  }
}

export function projectLocationEhrLinksList(
  rows: ReadonlyArray<Record<string, unknown>>,
): ProjectedLocationEhrLink[] {
  return rows.map(projectLocationEhrLink)
}

export type ProjectedAdjustmentTypeMapping = {
  slug: string
  adjustmentType: string
  bucket: string
  updatedAt: string | null
}

export function projectAdjustmentTypeMapping(
  raw: Record<string, unknown>,
): ProjectedAdjustmentTypeMapping {
  return {
    slug: str(raw.slug),
    adjustmentType: str(raw.adjustmentType ?? raw.name ?? raw.code),
    bucket: str(raw.bucket ?? raw.role ?? raw.category),
    updatedAt: nullableStr(raw.updatedAt),
  }
}

export type ProjectedFeeMapping = {
  slug: string
  feeCode: string
  feeName: string | null
  tpaFeeRole: string | null
  updatedAt: string | null
}

export function projectFeeMapping(raw: Record<string, unknown>): ProjectedFeeMapping {
  return {
    slug: str(raw.slug),
    feeCode: str(raw.feeCode ?? raw.code ?? raw.itemCode),
    feeName: nullableStr(raw.feeName ?? raw.name ?? raw.description),
    tpaFeeRole: nullableStr(raw.tpaFeeRole ?? raw.role),
    updatedAt: nullableStr(raw.updatedAt),
  }
}

export type ProjectedAppointmentTypeMapping = {
  slug: string
  name: string
  isTesting: boolean
  bookedChannel: string | null
  updatedAt: string | null
}

export function projectAppointmentTypeMapping(
  raw: Record<string, unknown>,
): ProjectedAppointmentTypeMapping {
  return {
    slug: str(raw.slug),
    name: str(raw.name ?? raw.appointmentType),
    isTesting: bool(raw.isTesting),
    bookedChannel: nullableStr(raw.bookedChannel),
    updatedAt: nullableStr(raw.updatedAt),
  }
}

export function projectMappingImpact(raw: MappingImpactResponse): MappingImpactResponse {
  return {
    kind: raw.kind,
    ruleIds: [...raw.ruleIds],
    datapoints: raw.datapoints.map((d) => ({ id: d.id, label: d.label })),
    kpis: raw.kpis.map((k) => ({ id: k.id, label: k.label })),
  }
}

export type ProjectedAdminWriteResult = {
  ok: true
  resource: string
  action: string
  slug: string | null
  orgSlug: string | null
  actingOrgSource: 'default' | 'chosen' | 'operator'
  resultRoleLabel?: string | null
  affectedKpis?: MappingImpactResponse['kpis']
  summary: string
  data?: Record<string, unknown>
}

const STRIPPED_ASSISTANT_KEYS = new Set<string>([
  'id',
  'metadata',
  'rawError',
  'errorStack',
  'stack',
  'cognitoRefreshCiphertext',
  'clientSecret',
  'clientSecretCiphertext',
  'password',
  'tokenHash',
])

const ALLOWED_NON_DB_ID_KEYS = new Set<string>([
  'scenarioId',
  'kpiId',
  'ruleId',
  'ehrPracticeId',
  'ehrLocationId',
  'ehrUserId',
  'findingCode',
])

function isForbiddenNumericIdKey(key: string, value: unknown): boolean {
  if (STRIPPED_ASSISTANT_KEYS.has(key)) return true
  if (ALLOWED_NON_DB_ID_KEYS.has(key)) return false
  if ((key.endsWith('Id') || key.endsWith('_id')) && typeof value === 'number') {
    return true
  }
  return false
}

/**
 * Defense-in-depth recursive sanitizer for projected MCP payloads (ADR-0022 decision 2).
 * Strips numeric database IDs, `metadata`, raw errors, and secret/ciphertext keys.
 */
export function sanitizeAssistantData<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAssistantData(item)) as unknown as T
  }
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isForbiddenNumericIdKey(k, v)) continue
    out[k] = sanitizeAssistantData(v)
  }
  return out as T
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function projectOrgFromScenarioPreview(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const primaryRaw = isRecord(raw.primary) ? raw.primary : {}
  const nestedRaw = Array.isArray(raw.nestedOrgs) ? raw.nestedOrgs : []
  const edgesRaw = Array.isArray(raw.plannedEdges) ? raw.plannedEdges : []
  return {
    scenarioId: str(raw.scenarioId),
    primary: {
      name: str(primaryRaw.name),
      type: num(primaryRaw.type),
      isPracticeGroup: bool(primaryRaw.isPracticeGroup),
      isHipaaCe: bool(primaryRaw.isHipaaCe),
      ehrSystem: primaryRaw.ehrSystem == null ? null : num(primaryRaw.ehrSystem),
      ehrPracticeId: nullableStr(primaryRaw.ehrPracticeId),
    },
    nestedOrgs: nestedRaw
      .filter((item): item is Record<string, unknown> => isRecord(item))
      .map((item) => ({
        role: str(item.role),
        name: str(item.name),
        type: num(item.type),
        isPracticeGroup: bool(item.isPracticeGroup),
        isHipaaCe: bool(item.isHipaaCe),
      })),
    plannedEdges: edgesRaw
      .filter((item): item is Record<string, unknown> => isRecord(item))
      .map((item) => ({
        role: str(item.role),
        sourceLabel: str(item.sourceLabel),
        targetLabel: str(item.targetLabel),
        context: num(item.context),
        isHipaaBa: bool(item.isHipaaBa),
      })),
  }
}

export function projectVisitDateRecomputeResult(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (typeof raw.enqueued === 'boolean') out.enqueued = raw.enqueued
  if (typeof raw.queued === 'number') out.queued = raw.queued
  if (typeof raw.locationsQueued === 'number') out.locationsQueued = raw.locationsQueued
  if (typeof raw.orgCount === 'number') out.orgCount = raw.orgCount
  if (typeof raw.status === 'string') out.status = raw.status
  if (typeof raw.slug === 'string') out.slug = raw.slug
  return out
}

export function projectApplyAdminChangeData(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const allowStringKeys = [
    'slug',
    'orgSlug',
    'userSlug',
    'locationSlug',
    'linkSlug',
    'status',
    'name',
    'roleLabel',
  ] as const
  for (const key of allowStringKeys) {
    if (typeof raw[key] === 'string') out[key] = raw[key]
  }
  const allowNumberKeys = [
    'updatedCount',
    'appliedCount',
    'createdCount',
    'deletedCount',
    'prunedCount',
    'repairedCount',
    'queued',
    'recomputedCount',
  ] as const
  for (const key of allowNumberKeys) {
    if (typeof raw[key] === 'number' && Number.isFinite(raw[key])) out[key] = raw[key]
  }
  const allowBoolKeys = ['ok', 'enqueued', 'pendingFullResync', 'isPrimary', 'deactivated'] as const
  for (const key of allowBoolKeys) {
    if (typeof raw[key] === 'boolean') out[key] = raw[key]
  }
  return out
}

export function projectAdminWriteResult(raw: ProjectedAdminWriteResult): ProjectedAdminWriteResult {
  const out: ProjectedAdminWriteResult = {
    ok: true,
    resource: raw.resource,
    action: raw.action,
    slug: raw.slug,
    orgSlug: raw.orgSlug,
    actingOrgSource: raw.actingOrgSource,
    summary: raw.summary,
  }
  if (raw.resultRoleLabel !== undefined) out.resultRoleLabel = raw.resultRoleLabel
  if (raw.affectedKpis !== undefined) {
    out.affectedKpis = raw.affectedKpis.map((k) => ({ id: k.id, label: k.label }))
  }
  if (raw.data !== undefined) out.data = sanitizeAssistantData(raw.data)
  return out
}

export type ProjectedAdminPreviewResult = {
  kind: string
  targetSlug: string
  orgSlug: string | null
  confirmRequired: boolean
  confirmToken: string | null
  expiresAt: string | null
  summary: string
  warnings: string[]
  effects: Record<string, unknown>
}

export function projectAdminPreviewResult(
  raw: ProjectedAdminPreviewResult,
): ProjectedAdminPreviewResult {
  return {
    kind: raw.kind,
    targetSlug: raw.targetSlug,
    orgSlug: raw.orgSlug,
    confirmRequired: raw.confirmRequired,
    confirmToken: raw.confirmToken,
    expiresAt: raw.expiresAt,
    summary: raw.summary,
    warnings: [...raw.warnings],
    effects: sanitizeAssistantData(raw.effects),
  }
}

export type ProjectedBatchResult = {
  mode: 'preview' | 'applied'
  confirmToken: string | null
  expiresAt: string | null
  acceptedCount: number
  skippedCount: number
  accepted: Array<Record<string, unknown>>
  skipped: Array<{ label: string; reason: string }>
}

export function projectBatchResult(raw: ProjectedBatchResult): ProjectedBatchResult {
  return {
    mode: raw.mode,
    confirmToken: raw.confirmToken,
    expiresAt: raw.expiresAt,
    acceptedCount: raw.acceptedCount,
    skippedCount: raw.skippedCount,
    accepted: raw.accepted.map((item) => sanitizeAssistantData(item)),
    skipped: raw.skipped.map((s) => ({ label: s.label, reason: s.reason })),
  }
}

/**
 * Registry of all named projection mappers used by the MCP tool layer.
 * Tests assert every registered tool returns through a named mapper in this registry.
 */
export const ASSISTANT_PROJECTION_MAPPERS = {
  projectPlatformFinding,
  projectPlatformStatus,
  projectOperatorOrgStatus,
  projectSecurityEventsSummary,
  projectSecurityEventRow,
  projectSecurityEventsList,
  projectMyAccount,
  projectOperatorOrgSummary,
  projectOperatorOrgsList,
  projectOrgDetail,
  projectOrgNetwork,
  projectOrgRelationship,
  projectOrgRelationshipsList,
  projectOperatorUserSummary,
  projectOperatorUsersList,
  projectUserDetail,
  projectUsersList,
  projectUserMemberships,
  projectUserLocationOptions,
  projectInviteEligibleOrgs,
  projectInviteDomains,
  projectEhrStaffRow,
  projectEhrStaffList,
  projectAuthDomain,
  projectAuthDomainsList,
  projectAuthDomainMembership,
  projectAuthDomainMembershipsList,
  projectFeatureOverrides,
  projectFeatureDefaults,
  projectApplyTemplatePreview,
  projectFeatureAssignment,
  projectMembershipFeatureAssignments,
  projectUserAccess,
  projectFeatureHolders,
  projectAccessHistory,
  projectOperatorDocsList,
  projectOperatorDocDetail,
  projectOperatorDocsSearch,
  projectProviderAssignment,
  projectProviderAssignmentsList,
  projectMonthlyHoursCell,
  projectLocationEhrLink,
  projectLocationEhrLinksList,
  projectAdjustmentTypeMapping,
  projectFeeMapping,
  projectAppointmentTypeMapping,
  projectMappingImpact,
  projectOrgFromScenarioPreview,
  projectVisitDateRecomputeResult,
  projectApplyAdminChangeData,
  projectAdminWriteResult,
  projectAdminPreviewResult,
  projectBatchResult,
} as const

export type AssistantProjectionMapperName = keyof typeof ASSISTANT_PROJECTION_MAPPERS
