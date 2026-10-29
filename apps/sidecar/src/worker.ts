import {
  ARROW_API_ORIGIN,
  ARROW_REFRESH_TYPE,
  parseArrowMatches,
  parseArrowViewer,
  type ArrowView,
} from './arrowConfig.js'

type RefreshMessage = { type: typeof ARROW_REFRESH_TYPE; clinicId?: unknown }

function isRefresh(message: unknown): message is RefreshMessage {
  return (
    message != null &&
    typeof message === 'object' &&
    (message as { type?: unknown }).type === ARROW_REFRESH_TYPE
  )
}

async function arrowViewFor(clinicId: string): Promise<ArrowView> {
  let sessionResponse: Response
  try {
    sessionResponse = await fetch(`${ARROW_API_ORIGIN}/auth/session`, { credentials: 'include' })
  } catch {
    return { kind: 'error' }
  }
  if (sessionResponse.status === 401) return { kind: 'signed_out' }
  if (!sessionResponse.ok) return { kind: 'error' }
  let viewerBody: unknown
  try {
    viewerBody = await sessionResponse.json()
  } catch {
    return { kind: 'error' }
  }
  const viewer = parseArrowViewer(viewerBody)
  if (viewer == null) return { kind: 'error' }
  if (clinicId.length === 0) return { kind: 'missing_clinic', viewer }

  let clinicResponse: Response
  try {
    const url = new URL('/api/suno/sidecar/clinic', ARROW_API_ORIGIN)
    url.searchParams.set('ehrClinicId', clinicId)
    clinicResponse = await fetch(url, { credentials: 'include' })
  } catch {
    return { kind: 'error' }
  }
  if (clinicResponse.status === 401) return { kind: 'signed_out' }
  if (clinicResponse.status === 403) return { kind: 'no_access', viewer }
  if (!clinicResponse.ok) return { kind: 'error' }
  let clinicBody: unknown
  try {
    clinicBody = await clinicResponse.json()
  } catch {
    return { kind: 'error' }
  }
  const matches = parseArrowMatches(clinicBody)
  if (matches == null) return { kind: 'error' }
  if (matches.length === 0) return { kind: 'not_linked', viewer }
  return { kind: 'linked', viewer, matches }
}

declare const chrome: {
  runtime: {
    onMessage: {
      addListener: (
        callback: (
          message: unknown,
          sender: unknown,
          sendResponse: (response: unknown) => void,
        ) => boolean | void,
      ) => void
    }
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isRefresh(message)) return
  const clinicId = typeof message.clinicId === 'string' ? message.clinicId : ''
  void arrowViewFor(clinicId).then(sendResponse)
  return true
})
