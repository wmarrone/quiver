import { isArrowRefreshResponse } from './arrowContract.js'
import { staffFromBridgeEvent } from './bridge.js'
import { LookupCoordinator } from './lookupCoordinator.js'
import { applyArrowView, clearSidecarPanel, setRefreshListener } from './panel.js'
import { createSpaHrefWatcher, syncSidecar, watchDocumentMarkup } from './sync.js'
import type { IdentitySignals } from './types.js'

// Classify the tab the clinician already opened. Do not click, fill, or write to Suno.
// Arrow calls go through the extension service worker.

let staffFromMain: IdentitySignals = {}

type ChromeRuntimeLike = {
  sendMessage: (message: unknown, callback?: (response: unknown) => void) => void
  lastError?: { message?: string }
}

type NavigationEventTarget = {
  addEventListener?: (type: string, listener: () => void) => void
  removeEventListener?: (type: string, listener: () => void) => void
}

function currentHref(): string {
  return window.location.href
}

function chromeRuntime(): ChromeRuntimeLike | null {
  const runtime = (
    globalThis as {
      chrome?: { runtime?: { sendMessage?: unknown; lastError?: { message?: string } } }
    }
  ).chrome?.runtime
  if (runtime == null || typeof runtime.sendMessage !== 'function') return null
  return runtime as ChromeRuntimeLike
}

const coordinator = new LookupCoordinator({
  onViewChange: (view) => {
    applyArrowView(document, view)
  },
})

function run(force: boolean): void {
  const ctx = syncSidecar(document, currentHref(), staffFromMain)
  if (!ctx.mounted) return
  const action = coordinator.beginLookup(
    {
      sunoSession: ctx.session,
      clinicId: ctx.clinicId,
      patientId: ctx.patientId,
      appointmentId: ctx.appointmentId,
      sunoStaffEmail: ctx.sunoStaffEmail,
    },
    force,
  )
  if (action.action !== 'fetch') return
  const runtime = chromeRuntime()
  if (runtime === null) {
    coordinator.handleRuntimeUnavailable()
    return
  }
  const issuedId = action.request.requestId
  runtime.sendMessage(action.request, (response: unknown) => {
    if (isArrowRefreshResponse(response)) {
      coordinator.acceptResponse(response)
      return
    }
    void runtime.lastError
    coordinator.handleTransportFailure(issuedId)
  })
}

window.addEventListener('message', (event) => {
  const next = staffFromBridgeEvent(event)
  if (next === null) return
  staffFromMain = next
  run(false)
})

setRefreshListener(() => {
  run(true)
})

run(true)

const watcher = createSpaHrefWatcher(currentHref, () => {
  run(false)
})
const onUrlChange = () => {
  watcher.notify()
}
window.addEventListener('popstate', onUrlChange)
window.addEventListener('hashchange', onUrlChange)

const nav = (window as unknown as { navigation?: NavigationEventTarget }).navigation
if (nav && typeof nav.addEventListener === 'function') {
  nav.addEventListener('navigatesuccess', onUrlChange)
}

window.addEventListener('focus', () => {
  run(true)
})

const stopMarkupWatch = watchDocumentMarkup(document, () => {
  run(false)
})

window.addEventListener('pagehide', () => {
  stopMarkupWatch()
  if (nav && typeof nav.removeEventListener === 'function') {
    nav.removeEventListener('navigatesuccess', onUrlChange)
  }
  staffFromMain = {}
  coordinator.clearAll()
  clearSidecarPanel(document)
})
