import { toast } from 'sonner'

export const VCP_PLANNER_LIVE_FALLBACK_TOAST_ID = 'vcp-planner-live-fallback'

const LIVE_FALLBACK_MESSAGE =
  'Planner is using a slower live calculation because precomputed data is missing or outdated.'

/** Notify once per org context when any horizon falls back to live CDR. */
export function toastLiveFallbackIfNeeded(source: 'snapshot' | 'live' | undefined): void {
  if (source !== 'live') return
  toast.warning(LIVE_FALLBACK_MESSAGE, { id: VCP_PLANNER_LIVE_FALLBACK_TOAST_ID })
}
