import { mapIdentitySignals, mapSessionSignals } from './adapter.js'
import { classifyOrigin, classifyRoute, classifySession, extractIdentity } from './classify.js'
import { collectExtras } from './extras.js'
import { mountSpikePanel } from './panel.js'
import { selectedClinicStorage } from './selectedClinic.js'
import type { IdentitySignals } from './types.js'

export function syncSidecar(
  doc: Document,
  href: string,
  staffFromMain: IdentitySignals = {},
): void {
  const origin = classifyOrigin(href)
  const classified = classifyRoute(href)
  if (!origin.ok || !classified) return
  mountSpikePanel(doc, {
    kind: 'ready',
    originOk: true,
    session: classifySession(href, mapSessionSignals(doc)),
    route: classified.route,
    params: classified.params,
    extras: collectExtras(doc, classified.route),
    identity: extractIdentity(mapIdentitySignals(doc, selectedClinicStorage(), staffFromMain)),
  })
}

/** Re-read the page when nodes are added or removed, including when the URL is unchanged. */
export function watchDocumentMarkup(doc: Document, onMarkup: () => void): () => void {
  const observer = new MutationObserver(() => {
    onMarkup()
  })
  observer.observe(doc.documentElement, { subtree: true, childList: true })
  return () => {
    observer.disconnect()
  }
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
