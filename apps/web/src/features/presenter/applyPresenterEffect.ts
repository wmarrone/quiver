import { ApiError, type CarePresenterApi } from '@quiver/api-client'
import {
  findPresentable,
  type PresentableScreen,
  type ProviderEffect,
  type ProviderState,
} from '@quiver/care-presenter'
import {
  CARE_PRESENTER_SCREEN_GATE_DISABLED,
  type CarePresenterEndReason,
  type ProviderToWallMessage,
} from '@quiver/types'
import type { ActivePresenterSession } from './PresenterProvider'
import { END_TIMEOUT_MS, isClientReason, withTimeout } from './presenterWindow'
import { screenInputFor } from './presenterSettings'

/** What the effect runner needs from the provider. The machine decides; this only performs I/O. */
export interface PresenterEffectHost {
  session: ActivePresenterSession | null
  screens: readonly PresentableScreen[]
  screenData: Record<string, unknown>
  post: (msg: ProviderToWallMessage) => void
  client: CarePresenterApi
  buildRender: (screenKey: string, seq: number) => ProviderToWallMessage | null
  recordChain: { current: Promise<void> }
  pendingEnd: { current: Promise<void> }
  teardownLocal: () => void
  /** A 404 means the server already ended the session (for example an act-as mismatch). */
  onSessionLost: () => void
  setLastEnded: (
    ended: { patientSlug: string; visitSlug: string; reason: CarePresenterEndReason } | null,
  ) => void
}

/** Performs one instruction from the provider machine. */
export function applyPresenterEffect(
  effect: ProviderEffect,
  after: ProviderState,
  host: PresenterEffectHost,
): void {
  const s = host.session
  if (s == null) return
  switch (effect.type) {
    case 'sendPair':
      host.post({ v: 1, type: 'pair', nonce: s.nonce, marker: s.marker })
      return
    case 'sendRender': {
      // A hold keeps the welcome screen. A render instruction that arrives anyway must not leave
      // the patient on the display, and it must not be dropped in silence.
      if (after.held) {
        host.post({ v: 1, type: 'neutral', nonce: s.nonce })
        return
      }
      const key = after.liveScreenKey
      const msg = key == null ? null : host.buildRender(key, after.renderSeq)
      host.post(msg ?? { v: 1, type: 'neutral', nonce: s.nonce })
      return
    }
    case 'sendNeutral':
      host.post({ v: 1, type: 'neutral', nonce: s.nonce })
      return
    case 'sendAck':
      host.post({ v: 1, type: 'ack', nonce: s.nonce })
      return
    case 'recordScreen': {
      const screen = host.screens.find((x) => x.key === effect.screenKey)
      if (screen == null) return
      const readiness = screen.readiness(screenInputFor(host.screenData[screen.key], s.marker))
      const call = () =>
        host.client.recordScreen(
          s.slug,
          { kind: 'shown', screenKey: screen.key, readiness, isTestScreen: screen.isTestScreen },
          s.xOrgContext,
        )
      host.recordChain.current = host.recordChain.current.then(call).then(
        () => undefined,
        (err: unknown) => {
          // A Care screen refused by the server rollout gate leaves the session open (Bob R2 #1).
          if (err instanceof ApiError && err.code === CARE_PRESENTER_SCREEN_GATE_DISABLED) return
          if (err instanceof ApiError && err.status === 404) host.onSessionLost()
        },
      )
      return
    }
    case 'recordHidden': {
      const call = () => host.client.recordHidden(s.slug, s.xOrgContext)
      host.recordChain.current = host.recordChain.current.then(call).then(
        () => undefined,
        (err: unknown) => {
          if (err instanceof ApiError && err.status === 404) host.onSessionLost()
        },
      )
      return
    }
    case 'endSession': {
      host.post(
        effect.closeWall
          ? { v: 1, type: 'close', nonce: s.nonce }
          : { v: 1, type: 'end', nonce: s.nonce },
      )
      const ended = {
        patientSlug: s.patientSlug,
        visitSlug: s.visitSlug,
        reason: effect.reason,
      }
      host.teardownLocal()
      host.setLastEnded(ended)
      const clientReason = isClientReason(effect.reason) ? effect.reason : null
      if (clientReason != null) {
        host.pendingEnd.current = (async () => {
          try {
            await withTimeout(host.client.end(s.slug, clientReason, s.xOrgContext), END_TIMEOUT_MS)
          } catch {
            // The server closes an abandoned session itself (unknown, after five minutes).
          }
        })()
      }
      return
    }
    default: {
      const exhaustive: never = effect
      return exhaustive
    }
  }
}

/** Builds the render pushed to the wall for the screen the provider has made live. */
export function buildWallRender(args: {
  session: ActivePresenterSession | null
  screens: readonly PresentableScreen[]
  screenData: Record<string, unknown>
  seq: number
  screenKey: string
}): ProviderToWallMessage | null {
  const screen = findPresentable(args.screens, args.screenKey, { includeTestScreens: true })
  if (args.session == null || screen == null) return null
  const input = screenInputFor(args.screenData[args.screenKey], args.session.marker)
  return {
    v: 1,
    type: 'render',
    nonce: args.session.nonce,
    seq: args.seq,
    screenKey: args.screenKey,
    viewModel: screen.buildViewModel(input),
    label: args.session.label,
  }
}
