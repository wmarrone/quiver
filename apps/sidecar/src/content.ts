import { staffFromBridgeEvent } from './bridge.js'
import { createSpaHrefWatcher, syncSidecar } from './sync.js'
import type { IdentitySignals } from './types.js'

// Observe-only (Mark): classify the tab the clinician already opened.
// Do not click, fill, submit, or write to Suno or Quiver.

let staffFromMain: IdentitySignals = {}

function currentHref(): string {
  return window.location.href
}

function run(): void {
  syncSidecar(document, currentHref(), staffFromMain)
}

window.addEventListener('message', (event) => {
  const next = staffFromBridgeEvent(event)
  if (next === null) return
  staffFromMain = next
  run()
})

run()

const watcher = createSpaHrefWatcher(currentHref, run)
window.addEventListener('popstate', () => {
  watcher.notify()
})
window.addEventListener('hashchange', () => {
  watcher.notify()
})

const root = document.documentElement
const mo = new MutationObserver(() => {
  watcher.notify()
})
mo.observe(root, { subtree: true, childList: true })
window.addEventListener('pagehide', () => {
  mo.disconnect()
})
