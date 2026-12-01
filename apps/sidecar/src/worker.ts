import { handleArrowRefresh, isRefreshRequest, isTrustedRefreshSender } from './workerHandler.js'

declare const chrome: {
  runtime: {
    id?: string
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

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const ownExtensionId = chrome.runtime.id
  if (!isTrustedRefreshSender(sender, ownExtensionId)) return
  if (!isRefreshRequest(message)) return
  void handleArrowRefresh(message, sender, { ownExtensionId }).then((response) => {
    if (response !== null) sendResponse(response)
  })
  return true
})
