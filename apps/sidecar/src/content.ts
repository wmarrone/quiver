import { createSpaHrefWatcher, syncSidecar } from './sync.js'

function currentHref(): string {
  return window.location.href
}

function run(): void {
  syncSidecar(document, currentHref())
}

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
