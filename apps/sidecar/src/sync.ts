import { mapIdentitySignals, mapSessionSignals } from './adapter.js'
import { classifyOrigin, classifyPage, classifySession, extractIdentity } from './classify.js'
import { mountSpikePanel } from './panel.js'
import { selectedClinicStorage } from './selectedClinic.js'
import type { IdentitySignals } from './types.js'

export function syncSidecar(
  doc: Document,
  href: string,
  staffFromMain: IdentitySignals = {},
): void {
  const origin = classifyOrigin(href)
  if (!origin.ok) return
  mountSpikePanel(doc, {
    kind: 'ready',
    originOk: true,
    session: classifySession(href, mapSessionSignals(doc)),
    page: classifyPage(href),
    identity: extractIdentity(mapIdentitySignals(doc, selectedClinicStorage(), staffFromMain)),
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
