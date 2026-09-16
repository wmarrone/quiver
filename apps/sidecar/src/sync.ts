import { mapIdentitySignals, mapSessionSignals } from './adapter.js'
import { classifyOrigin, classifyPage, classifySession, extractIdentity } from './classify.js'
import { mountSpikePanel } from './panel.js'

export function syncSidecar(doc: Document, href: string): void {
  const origin = classifyOrigin(href)
  if (!origin.ok) return
  mountSpikePanel(doc, {
    kind: 'ready',
    originOk: true,
    session: classifySession(href, mapSessionSignals(doc)),
    page: classifyPage(href),
    identity: extractIdentity(mapIdentitySignals(doc)),
  })
}

export function createSpaHrefWatcher(
  getHref: () => string,
  onHref: (href: string) => void,
): { notify: () => void } {
  let last = getHref()
  return {
    notify() {
      const href = getHref()
      if (href === last) return
      last = href
      onHref(href)
    },
  }
}
