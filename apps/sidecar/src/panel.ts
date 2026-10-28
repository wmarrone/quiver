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
    width: 360px;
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
  pre {
    margin: 0;
    padding: 10px;
    white-space: pre-wrap;
    word-break: break-word;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    line-height: 1.45;
  }
`

function panelJson(state: PanelState): string {
  if (state.kind !== 'ready') return JSON.stringify({ kind: state.kind }, null, 2)
  return JSON.stringify(
    {
      originOk: state.originOk,
      session: state.session,
      route: state.route,
      params: state.params,
      extras: state.extras,
      identity: state.identity,
    },
    null,
    2,
  )
}

function renderBody(doc: Document, state: PanelState): HTMLElement {
  const pre = doc.createElement('pre')
  pre.textContent = panelJson(state)
  return pre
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
