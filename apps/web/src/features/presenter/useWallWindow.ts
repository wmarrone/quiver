import { useCallback, useRef } from 'react'
import type { ProviderToWallMessage } from '@quiver/types'
import { openNamedWall, postToWall, type OpenWall } from './presenterWindow'

/**
 * The wall window link: opening it from a click, and posting to its exact origin.
 * Trust checks on inbound messages live in `useWallInbox`.
 */
export function useWallWindow(careOrigin: string, openWindow: OpenWall | undefined) {
  const wallRef = useRef<Window | null>(null)
  const wallClosedSentRef = useRef(false)
  const originRef = useRef(careOrigin)
  originRef.current = careOrigin
  const openWindowRef = useRef(openWindow)
  openWindowRef.current = openWindow

  const post = useCallback((msg: ProviderToWallMessage) => {
    postToWall(wallRef.current, msg, originRef.current)
  }, [])

  const openWall = useCallback((): Window | null => openNamedWall(openWindowRef.current), [])

  return { wallRef, wallClosedSentRef, post, openWall, careOriginRef: originRef }
}
