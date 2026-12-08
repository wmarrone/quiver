import { ApiError, isProblemJsonContentType, parseProblemBody } from './errors.js'
import { createAuthApi, type AuthApi } from './auth.js'
import { createOrgsApi, type OrgsApi } from './orgs.js'
import { createOrgRelationshipsApi, type OrgRelationshipsApi } from './orgRelationships.js'
import { createAuthDomainsApi, type AuthDomainsApi } from './authDomains.js'
import {
  createInternalFeatureAccessApi,
  type InternalFeatureAccessApi,
} from './internalFeatureAccess.js'
import {
  createInternalPlatformSettingsApi,
  type InternalPlatformSettingsApi,
} from './internalPlatformSettings.js'
import { createMeApi, type MeApi } from './me.js'
import { createAssistantGrantApi, type AssistantGrantApi } from './assistantGrant.js'
import { createUsersApi, type UsersApi } from './users.js'
import { createFeatureAssignmentsApi, type FeatureAssignmentsApi } from './featureAssignments.js'
import { createLocationsApi, type LocationsApi } from './locations.js'
import { createOperatingUnitsApi, type OperatingUnitsApi } from './operatingUnits.js'
import { createLocationTagsApi, type LocationTagsApi } from './locationTags.js'
import { createOrgProfileApi, type OrgProfileApi } from './orgProfile.js'
import { createContactsApi, type ContactsApi } from './contacts.js'
import { createVendorsApi, type VendorsApi } from './vendors.js'
import { createEquipmentApi, type EquipmentApi } from './equipment.js'
import { createVendorContractsApi, type VendorContractsApi } from './vendorContracts.js'
import { createOpsLicensesApi, type OpsLicensesApi } from './opsLicenses.js'
import { createStaffApi, type StaffApi } from './staff.js'
import { createOpsScopeApi, type OpsScopeApi } from './opsScope.js'
import { createDocumentsApi, type DocumentsApi } from './documents.js'
import { createExternalCredentialsApi, type ExternalCredentialsApi } from './externalCredentials.js'
import { createOrgEhrConnectionsApi, type OrgEhrConnectionsApi } from './orgEhrConnections.js'
import { createIntakeAssignmentsApi, type IntakeAssignmentsApi } from './intakeAssignments.js'
import { createNoahEsApi, type NoahEsApi } from './noahEs.js'
import { createOrgLocationsApi, type OrgLocationsApi } from './orgLocations.js'
import { createCdrApi, type CdrApi } from './cdr.js'
import { createBullseyeApi, type BullseyeApi } from './bullseye.js'
import { createCarePresenterApi, type CarePresenterApi } from './carePresenter.js'
import { createCareVisitWorkspaceApi, type CareVisitWorkspaceApi } from './careVisitWorkspace.js'
import { createArrowSpeechIndexApi, type ArrowSpeechIndexApi } from './arrowSpeechIndex.js'
import { createRptApi, type RptApi } from './rpt.js'
import { createVcpApi, type VcpApi } from './vcp.js'
import { createFinancialDashboardApi, type FinancialDashboardApi } from './financialDashboard.js'
import { createArchimedesApi, type ArchimedesApi } from './archimedes.js'
import { createWorkflowsApi, type WorkflowsApi } from './workflows.js'
import { createQuestionnairesApi, type QuestionnairesApi } from './questionnaires.js'
import { createConsentDocumentsApi, type ConsentDocumentsApi } from './consentDocuments.js'
import { createDefinitionsApi, type DefinitionsApi } from './definitions.js'
import { createOperatorDocsApi, type OperatorDocsApi } from './operatorDocs.js'
import { createOperatorApi, type OperatorApi } from './operator.js'
import { createOperationalImportApi, type OperationalImportApi } from './operationalImport.js'
import {
  createOperatorBackgroundWorkApi,
  type OperatorBackgroundWorkApi,
} from './operatorBackgroundWork.js'
import {
  createMarketingSupportListsApi,
  type MarketingSupportListsApi,
} from './marketingSupportLists.js'

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export type ApiClientConfig = {
  baseUrl: string
  fetch?: typeof globalThis.fetch
  defaultHeaders?: Record<string, string>
  /**
   * Default request timeout in ms (AbortController). Default 30000.
   * Pass `0` to disable the default timeout (useful under Vitest/jsdom + MSW,
   * where cross-realm AbortSignals are rejected by the fetch interceptor).
   */
  defaultTimeoutMs?: number
}

export type RequestOptions = {
  body?: unknown
  query?: Record<string, string | number | boolean | undefined | null>
  headers?: Record<string, string | undefined>
  /** Sent as `X-Org-Context` (organization slug). */
  xOrgContext?: string
  signal?: AbortSignal
  /**
   * When false, the response body is not parsed as JSON (204 / opaque bodies).
   * Default true for 2xx except 204/205.
   */
  parseJson?: boolean
  /**
   * Lets the browser finish the request after the page is hidden or closed (`pagehide`). The body
   * must stay small (browsers cap keepalive bodies at 64 KB).
   */
  keepalive?: boolean
}

const DEFAULT_TIMEOUT_MS = 30_000

/**
 * Build a timeout AbortSignal with the ambient `AbortController` (same realm as
 * `fetch`). Avoid `AbortSignal.timeout()` — in jsdom/Vitest that returns a Node
 * signal which fails MSW's `instanceof AbortSignal` check.
 */
function createTimeoutSignal(timeoutMs: number): AbortSignal {
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort()
  }, timeoutMs)
  // Node timers expose unref(); browser ReturnType<typeof setTimeout> does not.
  const withUnref = timer as { unref?: () => void }
  withUnref.unref?.()
  return controller.signal
}

function composeAbortSignal(
  caller: AbortSignal | undefined,
  timeoutMs: number,
): AbortSignal | undefined {
  if (!(timeoutMs > 0)) return caller
  const timeoutSignal = createTimeoutSignal(timeoutMs)
  if (caller == null) return timeoutSignal

  const controller = new AbortController()
  const abort = () => {
    if (!controller.signal.aborted) controller.abort()
  }
  if (caller.aborted || timeoutSignal.aborted) {
    abort()
    return controller.signal
  }
  caller.addEventListener('abort', abort, { once: true })
  timeoutSignal.addEventListener('abort', abort, { once: true })
  return controller.signal
}

function trimBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '')
}

function appendQuery(path: string, query?: RequestOptions['query']): string {
  if (query == null) {
    return path
  }
  const u = new URL(path, 'http://placeholder.local')
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null) {
      continue
    }
    if (typeof v === 'boolean') {
      u.searchParams.set(k, v ? 'true' : 'false')
    } else {
      u.searchParams.set(k, String(v))
    }
  }
  const s = u.pathname + u.search
  return s.startsWith('/') ? s : `/${s}`
}

export type ApiClientHttpContext = {
  baseUrl: string
  fetchImpl: typeof fetch
  defaultHeaders: Record<string, string>
}

/** Narrow surface passed into resource modules (avoids circular runtime imports). */
export type ApiRequester = {
  request<T>(method: HttpMethod, path: string, options?: RequestOptions): Promise<T>
  request(
    method: HttpMethod,
    path: string,
    options: RequestOptions & { parseJson: false },
  ): Promise<{ status: number; headers: Headers; bodyText: string }>
  getHttpContext(): ApiClientHttpContext
}

export class ApiClient implements ApiRequester {
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly defaultHeaders: Record<string, string>
  private readonly defaultTimeoutMs: number

  readonly auth: AuthApi
  readonly me: MeApi
  readonly assistantGrant: AssistantGrantApi
  readonly internalFeatureAccess: InternalFeatureAccessApi
  readonly internalPlatformSettings: InternalPlatformSettingsApi
  readonly orgs: OrgsApi
  readonly orgRelationships: OrgRelationshipsApi
  readonly authDomains: AuthDomainsApi
  readonly users: UsersApi
  readonly featureAssignments: FeatureAssignmentsApi
  readonly locations: LocationsApi
  readonly operatingUnits: OperatingUnitsApi
  readonly locationTags: LocationTagsApi
  readonly orgProfile: OrgProfileApi
  readonly contacts: ContactsApi
  readonly vendors: VendorsApi
  readonly equipment: EquipmentApi
  readonly vendorContracts: VendorContractsApi
  readonly opsLicenses: OpsLicensesApi
  readonly staff: StaffApi
  readonly opsScope: OpsScopeApi
  readonly documents: DocumentsApi
  readonly externalCredentials: ExternalCredentialsApi
  readonly orgEhrConnections: OrgEhrConnectionsApi
  readonly intakeAssignments: IntakeAssignmentsApi
  readonly noahEs: NoahEsApi
  readonly orgLocations: OrgLocationsApi
  readonly cdr: CdrApi
  readonly bullseye: BullseyeApi
  readonly carePresenter: CarePresenterApi
  readonly careVisitWorkspace: CareVisitWorkspaceApi
  readonly arrowSpeechIndex: ArrowSpeechIndexApi
  readonly vcp: VcpApi
  readonly financialDashboard: FinancialDashboardApi
  readonly archimedes: ArchimedesApi
  readonly rpt: RptApi
  readonly workflows: WorkflowsApi
  readonly questionnaires: QuestionnairesApi
  readonly consentDocuments: ConsentDocumentsApi
  readonly definitions: DefinitionsApi
  readonly operator: OperatorApi
  readonly operatorDocs: OperatorDocsApi
  readonly operatorBackgroundWork: OperatorBackgroundWorkApi
  readonly operationalImport: OperationalImportApi
  readonly marketingSupportLists: MarketingSupportListsApi

  constructor(config: ApiClientConfig) {
    this.baseUrl = trimBaseUrl(config.baseUrl)
    this.fetchImpl = config.fetch ?? globalThis.fetch.bind(globalThis)
    this.defaultHeaders = { ...config.defaultHeaders }
    this.defaultTimeoutMs =
      typeof config.defaultTimeoutMs === 'number' ? config.defaultTimeoutMs : DEFAULT_TIMEOUT_MS
    this.auth = createAuthApi(this)
    this.me = createMeApi(this)
    this.assistantGrant = createAssistantGrantApi(this)
    this.internalFeatureAccess = createInternalFeatureAccessApi(this)
    this.internalPlatformSettings = createInternalPlatformSettingsApi(this)
    this.orgs = createOrgsApi(this)
    this.orgRelationships = createOrgRelationshipsApi(this)
    this.authDomains = createAuthDomainsApi(this)
    this.users = createUsersApi(this)
    this.featureAssignments = createFeatureAssignmentsApi(this)
    this.locations = createLocationsApi(this)
    this.operatingUnits = createOperatingUnitsApi(this)
    this.locationTags = createLocationTagsApi(this)
    this.orgProfile = createOrgProfileApi(this)
    this.contacts = createContactsApi(this)
    this.vendors = createVendorsApi(this)
    this.equipment = createEquipmentApi(this)
    this.vendorContracts = createVendorContractsApi(this)
    this.opsLicenses = createOpsLicensesApi(this)
    this.staff = createStaffApi(this)
    this.opsScope = createOpsScopeApi(this)
    this.documents = createDocumentsApi(this)
    this.externalCredentials = createExternalCredentialsApi(this)
    this.orgEhrConnections = createOrgEhrConnectionsApi(this)
    this.intakeAssignments = createIntakeAssignmentsApi(this)
    this.noahEs = createNoahEsApi(this)
    this.orgLocations = createOrgLocationsApi(this)
    this.cdr = createCdrApi(this)
    this.bullseye = createBullseyeApi(this)
    this.carePresenter = createCarePresenterApi(this)
    this.careVisitWorkspace = createCareVisitWorkspaceApi(this)
    this.arrowSpeechIndex = createArrowSpeechIndexApi(this)
    this.vcp = createVcpApi(this)
    this.financialDashboard = createFinancialDashboardApi(this)
    this.archimedes = createArchimedesApi(this)
    this.rpt = createRptApi(this)
    this.workflows = createWorkflowsApi(this)
    this.questionnaires = createQuestionnairesApi(this)
    this.consentDocuments = createConsentDocumentsApi(this)
    this.definitions = createDefinitionsApi(this)
    this.operator = createOperatorApi(this)
    this.operatorDocs = createOperatorDocsApi(this)
    this.operatorBackgroundWork = createOperatorBackgroundWorkApi(this)
    this.operationalImport = createOperationalImportApi(this)
    this.marketingSupportLists = createMarketingSupportListsApi(this)
  }

  /** @internal Used by auth callback (manual redirect). */
  getHttpContext(): ApiClientHttpContext {
    return {
      baseUrl: this.baseUrl,
      fetchImpl: this.fetchImpl,
      defaultHeaders: this.defaultHeaders,
    }
  }

  /**
   * Low-level request. Uses `credentials: 'include'`. Throws {@link ApiError} on non-2xx.
   */
  async request(
    method: HttpMethod,
    path: string,
    options: RequestOptions & { parseJson: false },
  ): Promise<{ status: number; headers: Headers; bodyText: string }>
  async request<T>(method: HttpMethod, path: string, options?: RequestOptions): Promise<T>
  async request<T>(
    method: HttpMethod,
    path: string,
    options?: RequestOptions,
  ): Promise<T | { status: number; headers: Headers; bodyText: string }> {
    const pathWithQuery = appendQuery(path.startsWith('/') ? path : `/${path}`, options?.query)
    const url = `${this.baseUrl}${pathWithQuery}`
    const headers = new Headers(this.defaultHeaders)
    if (options?.headers) {
      for (const [k, v] of Object.entries(options.headers)) {
        if (v !== undefined) {
          headers.set(k, v)
        }
      }
    }
    if (options?.xOrgContext != null && options.xOrgContext.length > 0) {
      headers.set('X-Org-Context', options.xOrgContext)
    }
    const hasBody = options?.body !== undefined && method !== 'GET' && method !== 'DELETE'
    if (hasBody && !headers.has('Content-Type')) {
      headers.set(
        'Content-Type',
        typeof options?.body === 'string' ? 'text/plain;charset=UTF-8' : 'application/json',
      )
    }
    const parseJsonOpt = options && 'parseJson' in options ? options.parseJson : undefined
    const signal = composeAbortSignal(options?.signal, this.defaultTimeoutMs)
    const res = await this.fetchImpl(url, {
      method,
      credentials: 'include',
      headers,
      body: hasBody
        ? typeof options?.body === 'string'
          ? options.body
          : JSON.stringify(options?.body)
        : undefined,
      signal,
      ...(options?.keepalive === true ? { keepalive: true } : {}),
    })
    const ct = res.headers.get('content-type')
    const bodyText = await res.text()
    if (res.ok) {
      if (res.status === 204 || res.status === 205) {
        return undefined as T
      }
      if (parseJsonOpt === false) {
        return { status: res.status, headers: res.headers, bodyText }
      }
      if (!bodyText.length) {
        return undefined as T
      }
      if (ct != null && ct.includes('text/plain')) {
        return bodyText as T
      }
      try {
        return JSON.parse(bodyText) as T
      } catch (e) {
        throw new ApiError({
          type: 'about:blank',
          title: 'Invalid JSON response',
          status: res.status,
          detail: 'Response body is not valid JSON',
          cause: e,
        })
      }
    }
    if (isProblemJsonContentType(ct)) {
      try {
        const json = JSON.parse(bodyText) as unknown
        const parsed = parseProblemBody(json)
        if (parsed != null) {
          throw new ApiError(parsed)
        }
      } catch (e) {
        if (e instanceof ApiError) {
          throw e
        }
        throw new ApiError({
          type: 'about:blank',
          title: res.statusText || 'Error',
          status: res.status,
          detail: bodyText.slice(0, 500),
          cause: e,
        })
      }
    }
    let detail = bodyText.slice(0, 500)
    try {
      const j = JSON.parse(bodyText) as Record<string, unknown>
      if (typeof j.error === 'string') {
        detail = j.error
      }
    } catch {
      // keep text slice
    }
    throw new ApiError({
      type: 'about:blank',
      title: res.statusText || 'Request failed',
      status: res.status,
      detail: detail.length > 0 ? detail : undefined,
    })
  }
}
