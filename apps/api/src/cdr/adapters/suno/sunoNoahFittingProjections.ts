import { z } from 'zod'
import { isRecord } from './guards'
import type { EarSideKey } from './sunoEarSide'
import { earFromHimsaSide } from './sunoNoahHimsaProjections'
import { earSideKeyFromDataType, earSideKeyFromDescription } from './sunoEarSide'

export const fitgDataV1Schema = z.object({
  noahStandardVersion: z.string(),
  dataType: z.number(),
  description: z.string().optional(),
  earSide: z.enum(['left', 'right', 'unknown']),
  rootKey: z.string(),
  payload: z.record(z.string(), z.unknown()),
})

export type FitgDataV1 = z.infer<typeof fitgDataV1Schema>

const FITG_ROOT_KEYS = [
  'HearingInstrumentFitting',
  'HearingInstrumentSelection',
  'PrivateFittingData',
] as const

function fittingVersion(payload: Record<string, unknown>): string {
  const v = payload['@Version']
  return typeof v === 'string' ? v : '500'
}

export function projectFitgFromNormalized(
  normalized: Record<string, unknown> | null,
  dataType: number,
  actionDescription: string | null,
): FitgDataV1 | null {
  if (normalized == null) return null

  let rootKey: (typeof FITG_ROOT_KEYS)[number] | null = null
  let payload: Record<string, unknown> | null = null

  for (const key of FITG_ROOT_KEYS) {
    const candidate = normalized[key]
    if (isRecord(candidate)) {
      rootKey = key
      payload = candidate
      break
    }
  }

  if (rootKey == null || payload == null) return null

  let earKey: EarSideKey = earSideKeyFromDataType(dataType)
  if (earKey === 'unknown') {
    earKey = earSideKeyFromDescription(actionDescription)
  }
  if (typeof payload.Side === 'string') {
    earKey = earFromHimsaSide(payload.Side, earKey)
  }

  return {
    noahStandardVersion: fittingVersion(payload),
    dataType,
    description: actionDescription ?? undefined,
    earSide: earKey,
    rootKey,
    payload,
  }
}

export function fitgMeasureEhrId(actionEhrId: string): string {
  return `${actionEhrId}:fitg`
}
