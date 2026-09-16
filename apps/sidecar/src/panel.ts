import type { PanelState } from './types.js'

export const SPIKE_PANEL_HOST_ID = 'quiver-feat54-spike-host'

export const SPIKE_BANNER_TEXT =
  'SPIKE · FEAT-54 Increment-001 · not-for-PHI-sharing · not for sharing PHI · not a production overlay · does not call Quiver'

const PANEL_CSS = `
  :host {
    all: initial;
    position: fixed;
    top: 16px;
    right: 16px;
    width: 280px;
    max-height: calc(100vh - 32px);
    z-index: 1000;
    pointer-events: auto;
    font-family: ui-sans-serif, system-ui, sans-serif;
    font-size: 13px;
    line-height: 1.4;
    color: #111;
  }
  .rail {
    background: #fff8e1;
    border: 2px solid #b45309;
    border-radius: 8px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);
    overflow: auto;
  }
  .banner {
    background: #b45309;
    color: #fff;
    font-weight: 700;
    padding: 8px 10px;
    letter-spacing: 0.01em;
  }
  .body {
    padding: 10px;
  }
  .row {
    margin: 0 0 6px;
  }
  .label {
    font-weight: 600;
  }
`

function row(doc: Document, label: string, value: string): HTMLElement {
  const p = doc.createElement('p')
  p.className = 'row'
  const strong = doc.createElement('span')
  strong.className = 'label'
  strong.textContent = `${label}: `
  const rest = doc.createElement('span')
  rest.textContent = value
  p.append(strong, rest)
  return p
}

function identityRows(doc: Document, state: Extract<PanelState, { kind: 'ready' }>): HTMLElement[] {
  const identity = state.identity
  if (identity.kind === 'not_observed') return [row(doc, 'identity', 'not_observed')]
  const rows = [row(doc, 'identity', identity.kind)]
  const practiceBits = [identity.practiceId, identity.practice].filter(Boolean)
  if (practiceBits.length) rows.push(row(doc, 'practice', practiceBits.join(' ')))
  if (identity.clinicId) rows.push(row(doc, 'clinic', identity.clinicId))
  if (identity.kind === 'observed') {
    const staffBits = [identity.staffId, identity.staffEmail, identity.staff].filter(Boolean)
    rows.push(row(doc, 'staff', staffBits.join(' ')))
  } else {
    rows.push(row(doc, 'staff', 'not_observed'))
  }
  return rows
}

function renderBody(doc: Document, state: PanelState): HTMLElement {
  const body = doc.createElement('div')
  body.className = 'body'
  if (state.kind === 'loading') {
    const p = doc.createElement('p')
    p.className = 'row'
    p.textContent = 'classifying…'
    body.append(p)
    return body
  }
  if (state.kind === 'error') {
    const p = doc.createElement('p')
    p.className = 'row'
    p.textContent = 'classification failed'
    body.append(p)
    return body
  }
  body.append(
    row(doc, 'origin', state.originOk ? 'app.suno.tech' : 'inactive'),
    row(doc, 'session', state.session),
    row(doc, 'page', state.page),
    ...identityRows(doc, state),
  )
  return body
}

export function mountSpikePanel(doc: Document, state: PanelState): HTMLElement {
  let host = doc.getElementById(SPIKE_PANEL_HOST_ID)
  if (!host) {
    host = doc.createElement('div')
    host.id = SPIKE_PANEL_HOST_ID
    doc.documentElement.append(host)
  }
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  shadow.replaceChildren()
  const style = doc.createElement('style')
  style.textContent = PANEL_CSS
  const rail = doc.createElement('div')
  rail.className = 'rail'
  const banner = doc.createElement('div')
  banner.className = 'banner'
  banner.textContent = SPIKE_BANNER_TEXT
  rail.append(banner, renderBody(doc, state))
  shadow.append(style, rail)
  return host
}
