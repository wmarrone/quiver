import { EAR_SIDE_BY_KEY } from '@quiver/types'
import { isRecord } from './guards'

export type EarSideKey = 'left' | 'right' | 'unknown'

export function sunoEarLetterToCode(letter: unknown): number | null {
  if (typeof letter !== 'string') return null
  const trimmed = letter.trim().toUpperCase()
  if (trimmed === 'L') return EAR_SIDE_BY_KEY.get('left')!.code
  if (trimmed === 'R') return EAR_SIDE_BY_KEY.get('right')!.code
  if (trimmed === 'B' || trimmed === 'BL') return EAR_SIDE_BY_KEY.get('bilateral')!.code
  return null
}

export function earSideKeyFromDataType(dataType: number): EarSideKey {
  if (dataType === 3 || dataType === 130 || dataType === 131) return 'left'
  if (dataType === 4 || dataType === 129 || dataType === 132) return 'right'
  return 'unknown'
}

export function earSideKeyFromDisplay(display: unknown): EarSideKey {
  if (typeof display !== 'string') return 'unknown'
  const lower = display.toLowerCase()
  if (/\bleft\b|\(\s*l\s*\)|\bl ear\b/.test(lower)) return 'left'
  if (/\bright\b|\(\s*r\s*\)|\br ear\b/.test(lower)) return 'right'
  if (/\bbilateral\b|\bb\/l\b|\b\(b\/l\)/.test(lower)) return 'unknown'
  return 'unknown'
}

export function earSideKeyFromDescription(description: unknown): EarSideKey {
  return earSideKeyFromDisplay(description)
}

export function earSideKeyToCode(key: EarSideKey): number | null {
  if (key === 'unknown') return null
  return EAR_SIDE_BY_KEY.get(key)?.code ?? null
}

export function extractEarSideFromNormalized(
  normalized: Record<string, unknown> | null,
  dataType: number,
  actionDescription?: string | null,
): EarSideKey {
  if (normalized != null) {
    const fromRem = normalized.HIMSARemStandard
    if (isRecord(fromRem)) {
      const red = fromRem.RealEarData
      if (isRecord(red) && typeof red.EarSide === 'string') {
        const side = red.EarSide.toLowerCase()
        if (side.includes('left')) return 'left'
        if (side.includes('right')) return 'right'
      }
    }
    const fromAdm =
      normalized.AcousticImpedanceCompleteMeasurement ?? normalized.HIMSAAdmittanceStandard
    if (isRecord(fromAdm)) {
      const test = fromAdm.TympanogramTest ?? fromAdm.AdmittanceTest
      if (isRecord(test) && typeof test.EarSide === 'string') {
        const side = test.EarSide.toLowerCase()
        if (side.includes('left')) return 'left'
        if (side.includes('right')) return 'right'
      }
    }
    const fromSpch = normalized.OtherMeasurementData ?? normalized.QuickSIN_Trace
    if (isRecord(fromSpch)) {
      const ear = fromSpch.EarSide ?? fromSpch.earSide
      if (typeof ear === 'string') {
        if (ear.toLowerCase().includes('left')) return 'left'
        if (ear.toLowerCase().includes('right')) return 'right'
      }
    }
  }
  const fromType = earSideKeyFromDataType(dataType)
  if (fromType !== 'unknown') return fromType
  return earSideKeyFromDescription(actionDescription)
}
