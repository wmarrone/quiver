import {
  ARROW_REFRESH_TYPE,
  formatLinkedClinicLabel,
  type ArrowRefreshRequest,
  type ArrowRefreshResponse,
  type ArrowView,
  type ArrowViewer,
} from './arrowContract.js'
import type { SessionClass } from './types.js'

export const LOOKUP_TIMEOUT_MS = 15_000

export type LookupContextKey = {
  sunoSession: SessionClass
  clinicId: string
  patientId: string
  appointmentId: string | null
  sunoStaffEmail: string | null
}

export type CoordinatorAction =
  | { action: 'noop' }
  | { action: 'clear_signed_out' }
  | { action: 'fetch'; request: ArrowRefreshRequest }

export type LookupCoordinatorOptions = {
  timeoutMs?: number
  onViewChange: (view: ArrowView) => void
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void
}

function sameContext(a: LookupContextKey | null, b: LookupContextKey): boolean {
  if (a === null) return false
  return (
    a.sunoSession === b.sunoSession &&
    a.clinicId === b.clinicId &&
    a.patientId === b.patientId &&
    a.appointmentId === b.appointmentId &&
    a.sunoStaffEmail === b.sunoStaffEmail
  )
}

function retainedMetaFromView(
  view: ArrowView,
): { viewer: ArrowViewer; clinicLabel?: string } | null {
  switch (view.kind) {
    case 'missing_clinic':
      return { viewer: view.viewer, clinicLabel: 'No clinic selected' }
    case 'not_linked':
      return { viewer: view.viewer, clinicLabel: 'Clinic not connected' }
    case 'no_access':
      return { viewer: view.viewer, clinicLabel: 'No access' }
    case 'linked':
      return { viewer: view.viewer, clinicLabel: formatLinkedClinicLabel(view.matches) }
    default:
      return null
  }
}

export class LookupCoordinator {
  private requestId = 0
  private activeKey: LookupContextKey | null = null
  private lastViewerSlug: string | null = null
  private retainedMeta: { viewer: ArrowViewer; clinicLabel?: string } | null = null
  private timeoutHandle: ReturnType<typeof setTimeout> | null = null
  private readonly timeoutMs: number
  private readonly onViewChange: (view: ArrowView) => void
  private readonly setTimer: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  private readonly clearTimer: (handle: ReturnType<typeof setTimeout>) => void

  constructor(options: LookupCoordinatorOptions) {
    this.timeoutMs = options.timeoutMs ?? LOOKUP_TIMEOUT_MS
    this.onViewChange = options.onViewChange
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle))
  }

  private cancelTimer(): void {
    if (this.timeoutHandle !== null) {
      this.clearTimer(this.timeoutHandle)
      this.timeoutHandle = null
    }
  }

  private clearRetained(): void {
    this.lastViewerSlug = null
    this.retainedMeta = null
  }

  beginLookup(nextKey: LookupContextKey, force: boolean): CoordinatorAction {
    if (nextKey.sunoSession === 'signed_out') {
      this.cancelTimer()
      this.requestId += 1
      this.activeKey = nextKey
      this.clearRetained()
      this.onViewChange({ kind: 'loading' })
      return { action: 'clear_signed_out' }
    }

    const unchanged = sameContext(this.activeKey, nextKey)
    if (!force && unchanged) return { action: 'noop' }

    const canRetainHeader =
      this.activeKey !== null &&
      this.activeKey.sunoSession === nextKey.sunoSession &&
      this.activeKey.clinicId === nextKey.clinicId &&
      this.activeKey.sunoStaffEmail === nextKey.sunoStaffEmail &&
      this.retainedMeta !== null

    if (!canRetainHeader) {
      this.clearRetained()
    }

    this.cancelTimer()
    this.requestId += 1
    const issuedRequestId = this.requestId
    this.activeKey = nextKey

    const loadingView: ArrowView = canRetainHeader
      ? {
          kind: 'loading',
          retainedViewer: this.retainedMeta?.viewer,
          retainedClinicLabel: this.retainedMeta?.clinicLabel,
        }
      : { kind: 'loading' }
    this.onViewChange(loadingView)

    this.timeoutHandle = this.setTimer(() => {
      if (this.requestId !== issuedRequestId) return
      this.timeoutHandle = null
      this.requestId += 1
      this.clearRetained()
      this.onViewChange({ kind: 'error' })
    }, this.timeoutMs)

    return {
      action: 'fetch',
      request: {
        type: ARROW_REFRESH_TYPE,
        requestId: issuedRequestId,
        clinicId: nextKey.clinicId,
        patientId: nextKey.patientId,
        appointmentId: nextKey.appointmentId,
        sunoStaffEmail: nextKey.sunoStaffEmail,
      },
    }
  }

  acceptResponse(response: ArrowRefreshResponse): boolean {
    if (this.activeKey?.sunoSession === 'signed_out') return false
    if (response.requestId !== this.requestId) return false
    this.cancelTimer()

    const nextMeta = retainedMetaFromView(response.view)
    if (nextMeta === null) {
      this.clearRetained()
    } else {
      if (this.lastViewerSlug !== null && this.lastViewerSlug !== nextMeta.viewer.slug) {
        this.clearRetained()
      }
      this.lastViewerSlug = nextMeta.viewer.slug
      this.retainedMeta = nextMeta
    }

    this.onViewChange(response.view)
    return true
  }

  handleTransportFailure(failedRequestId: number): boolean {
    if (failedRequestId !== this.requestId) return false
    this.cancelTimer()
    this.clearRetained()
    this.onViewChange({ kind: 'error' })
    return true
  }

  handleRuntimeUnavailable(): void {
    this.cancelTimer()
    this.requestId += 1
    this.clearRetained()
    this.onViewChange({ kind: 'unavailable' })
  }

  clearAll(): void {
    this.cancelTimer()
    this.requestId += 1
    this.activeKey = null
    this.clearRetained()
    this.onViewChange({ kind: 'loading' })
  }
}
