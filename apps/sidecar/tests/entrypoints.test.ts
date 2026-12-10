import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ARROW_REFRESH_TYPE } from '../src/arrowContract.js'
import { USERS_ME_MESSAGE_TYPE } from '../src/messageType.js'
import { clearSidecarPanel, resetSidecarDock, SIDECAR_HOST_ID } from '../src/panel.js'
import { SUNO_APP_ORIGIN } from '../src/runtimeConfig.js'

describe('extension entrypoints (main.ts, worker.ts, content.ts)', () => {
  const originalChrome = (globalThis as { chrome?: unknown }).chrome
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    vi.resetModules()
    resetSidecarDock()
    clearSidecarPanel(document)
    document.documentElement.innerHTML =
      '<head></head><body><nav><a href="/scheduling">S</a></nav></body>'
  })

  afterEach(() => {
    window.dispatchEvent(new Event('pagehide'))
    ;(globalThis as { chrome?: unknown }).chrome = originalChrome
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  it('main.ts posts an empty allowlisted USERS_ME_MESSAGE_TYPE envelope to SUNO_APP_ORIGIN', async () => {
    const postMessageSpy = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    await import('../src/main.js')
    expect(postMessageSpy).toHaveBeenCalledWith(
      { type: USERS_ME_MESSAGE_TYPE, payload: null },
      SUNO_APP_ORIGIN,
    )
  })

  it('worker.ts registers chrome.runtime.onMessage, ignores untrusted senders, and answers trusted refreshes', async () => {
    let listener:
      | ((
          message: unknown,
          sender: unknown,
          sendResponse: (response: unknown) => void,
        ) => boolean | void)
      | undefined
    ;(globalThis as { chrome?: unknown }).chrome = {
      runtime: {
        id: 'abcdefghijklmnopabcdefghijklmnop',
        onMessage: {
          addListener: (cb: typeof listener) => {
            listener = cb
          },
        },
      },
    }
    globalThis.fetch = vi.fn(async () => ({
      status: 401,
      ok: false,
      json: async () => ({}),
    })) as unknown as typeof fetch

    await import('../src/worker.js')
    expect(listener).toBeTypeOf('function')

    const sendResponse = vi.fn()
    // Untrusted sender -> ignored
    expect(
      listener?.(
        {
          type: ARROW_REFRESH_TYPE,
          requestId: 1,
          clinicId: '',
          patientId: '',
          appointmentId: null,
          sunoStaffEmail: null,
        },
        { id: 'other-ext', frameId: 0, url: `${SUNO_APP_ORIGIN}/scheduling`, tab: { id: 1 } },
        sendResponse,
      ),
    ).toBeUndefined()
    // Invalid message -> ignored
    expect(
      listener?.(
        { type: 'not-refresh' },
        {
          id: 'abcdefghijklmnopabcdefghijklmnop',
          frameId: 0,
          url: `${SUNO_APP_ORIGIN}/scheduling`,
          tab: { id: 1 },
        },
        sendResponse,
      ),
    ).toBeUndefined()

    // Trusted sender + valid request -> returns true and calls sendResponse
    const asyncFlag = listener?.(
      {
        type: ARROW_REFRESH_TYPE,
        requestId: 1,
        clinicId: '',
        patientId: '',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      {
        id: 'abcdefghijklmnopabcdefghijklmnop',
        frameId: 0,
        url: `${SUNO_APP_ORIGIN}/scheduling`,
        tab: { id: 1 },
      },
      sendResponse,
    )
    expect(asyncFlag).toBe(true)
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({
        requestId: 1,
        view: { kind: 'signed_out' },
      })
    })
  })

  it('content.ts mounts, wires runtime sendMessage, handles focus/refresh/bridge/pagehide cleanly', async () => {
    const sent: Array<{ msg: unknown; cb?: (res: unknown) => void }> = []
    ;(globalThis as { chrome?: unknown }).chrome = {
      runtime: {
        sendMessage: (msg: unknown, cb?: (res: unknown) => void) => {
          sent.push({ msg, cb })
          cb?.({
            requestId: (msg as { requestId: number }).requestId,
            view: { kind: 'signed_out' },
          })
        },
      },
    }
    // Navigate jsdom location to SUNO_APP_ORIGIN
    const prevHref = window.location.href
    const url = new URL(`${SUNO_APP_ORIGIN}/scheduling`)
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { href: url.href, origin: url.origin, pathname: url.pathname },
    })

    await import('../src/content.js')
    const host = document.getElementById(SIDECAR_HOST_ID)
    expect(host).not.toBeNull()
    expect(sent.length).toBeGreaterThanOrEqual(1)

    // Refresh button triggers a forced refresh
    host?.shadowRoot
      ?.querySelector('[data-quiver-refresh]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(sent.length).toBeGreaterThanOrEqual(2)

    // Focus triggers a refresh
    window.dispatchEvent(new Event('focus'))
    expect(sent.length).toBeGreaterThanOrEqual(3)

    // Bridge message from trusted origin updates staffFromMain
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: SUNO_APP_ORIGIN,
        source: window,
        data: {
          type: USERS_ME_MESSAGE_TYPE,
          payload: { email: 'staff@clinic.test' },
        },
      }),
    )

    // Transport failure callback (malformed response) -> error view
    ;(globalThis as { chrome?: unknown }).chrome = {
      runtime: {
        sendMessage: (_msg: unknown, cb?: (res: unknown) => void) => {
          cb?.(undefined)
        },
        lastError: { message: 'disconnected' },
      },
    }
    window.dispatchEvent(new Event('focus'))
    expect(host?.shadowRoot?.querySelector('[data-quiver-message]')?.textContent).toBe(
      "Can't reach Quiver right now. Try Refresh.",
    )

    // Missing chrome.runtime -> unavailable view (refresh button hidden)
    ;(globalThis as { chrome?: unknown }).chrome = undefined
    window.dispatchEvent(new Event('focus'))
    expect(host?.shadowRoot?.querySelector('[data-quiver-message]')?.textContent).toBe(
      "Can't reach Quiver right now. Try Refresh.",
    )
    expect(host?.shadowRoot?.querySelector('[data-quiver-refresh]')).toBeNull()

    // pagehide clears panel DOM
    window.dispatchEvent(new Event('pagehide'))
    expect(host?.shadowRoot?.querySelector('[data-quiver-viewer-name]')).toBeNull()

    Object.defineProperty(window, 'location', {
      configurable: true,
      value: new URL(prevHref),
    })
  })
})
