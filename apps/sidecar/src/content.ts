import { staffFromBridgeEvent } from './bridge.js'
import { ARROW_REFRESH_TYPE, type ArrowView } from './arrowConfig.js'
import { applyArrowView, setArrowTabListener } from './panel.js'
import { createSpaHrefWatcher, syncSidecar, watchDocumentMarkup } from './sync.js'
import type { IdentitySignals } from './types.js'

// Classify the tab the clinician already opened. Do not click, fill, or write to Suno.
// Arrow calls go through the extension service worker.

let staffFromMain: IdentitySignals = {}
let lastArrowKey = '\0'

function currentHref(): string {
  return window.location.href
}

function chromeRuntime(): {
  sendMessage: (message: unknown, callback?: (response: unknown) => void) => void
  lastError?: { message?: string }
} | null {
  const runtime = (
    globalThis as {
      chrome?: { runtime?: { sendMessage?: unknown; lastError?: { message?: string } } }
    }
  ).chrome?.runtime
  if (runtime == null || typeof runtime.sendMessage !== 'function') return null
  return runtime as {
    sendMessage: (message: unknown, callback?: (response: unknown) => void) => void
    lastError?: { message?: string }
  }
}

function isArrowView(value: unknown): value is ArrowView {
  if (value == null || typeof value !== 'object') return false
  const kind = (value as { kind?: unknown }).kind
  return (
    kind === 'loading' ||
    kind === 'unavailable' ||
    kind === 'signed_out' ||
    kind === 'error' ||
    kind === 'missing_clinic' ||
    kind === 'not_linked' ||
    kind === 'no_access' ||
    kind === 'linked'
  )
}

function requestArrow(clinicId: string, patientId: string): void {
  const runtime = chromeRuntime()
  if (runtime == null) {
    applyArrowView(document, { kind: 'unavailable' })
    return
  }
  runtime.sendMessage({ type: ARROW_REFRESH_TYPE, clinicId, patientId }, (response: unknown) => {
    if (isArrowView(response)) {
      applyArrowView(document, response)
      return
    }
    void runtime.lastError
    applyArrowView(document, { kind: 'error' })
  })
}

function publishArrow(ids: { clinicId: string; patientId: string }, force: boolean): void {
  const key = `${ids.clinicId}\n${ids.patientId}`
  if (!force && key === lastArrowKey) return
  lastArrowKey = key
  requestArrow(ids.clinicId, ids.patientId)
}

function run(forceArrow: boolean): void {
  publishArrow(syncSidecar(document, currentHref(), staffFromMain), forceArrow)
}

window.addEventListener('message', (event) => {
  const next = staffFromBridgeEvent(event)
  if (next === null) return
  staffFromMain = next
  run(false)
})

setArrowTabListener(() => {
  const [clinicId = '', patientId = ''] = lastArrowKey === '\0' ? [] : lastArrowKey.split('\n')
  requestArrow(clinicId, patientId)
})

run(true)

const watcher = createSpaHrefWatcher(currentHref, () => {
  run(false)
})
window.addEventListener('popstate', () => {
  watcher.notify()
})
window.addEventListener('hashchange', () => {
  watcher.notify()
})
window.addEventListener('focus', () => {
  run(true)
})

const stopMarkupWatch = watchDocumentMarkup(document, () => {
  run(false)
})
window.addEventListener('pagehide', () => {
  stopMarkupWatch()
})
