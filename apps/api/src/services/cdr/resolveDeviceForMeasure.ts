import type { CdrPatientDevice } from '../../entities/CdrPatientDevice'
import {
  extractSerialFromMeasureData,
  isAidedMeasure,
} from '../../cdr/adapters/suno/sunoNoahHimsaProjections'
import { earSideKeyToCode, type EarSideKey } from '../../cdr/adapters/suno/sunoEarSide'

export function resolveDeviceForMeasure(params: {
  patientId: number
  observedAt: Date
  typeCode: string
  data: Record<string, unknown>
  earSide: EarSideKey
  devices: readonly CdrPatientDevice[]
}): CdrPatientDevice | null {
  const { observedAt, typeCode, data, earSide, devices } = params
  const activeDevices = devices.filter((d) => d.deactivatedAt == null)

  const serial = extractSerialFromMeasureData(data)
  if (serial != null) {
    const bySerial = activeDevices.filter(
      (d) => d.serialNumber != null && d.serialNumber.trim() === serial.trim(),
    )
    if (bySerial.length === 1) return bySerial[0]!
    if (bySerial.length > 1) {
      bySerial.sort(
        (a, b) => timeDistance(a.observedAt, observedAt) - timeDistance(b.observedAt, observedAt),
      )
      return bySerial[0]!
    }
  }

  if (!isAidedMeasure(data, typeCode)) return null

  const earCode = earSideKeyToCode(earSide)
  if (earCode == null) return null

  const byEar = activeDevices.filter((d) => {
    if (d.ear !== earCode) return false
    if (d.observedAt == null) return true
    return d.observedAt.getTime() <= observedAt.getTime()
  })

  if (byEar.length === 0) return null
  byEar.sort((a, b) => {
    const aObs = a.observedAt?.getTime() ?? 0
    const bObs = b.observedAt?.getTime() ?? 0
    return bObs - aObs
  })
  return byEar[0]!
}

function timeDistance(observedAt: Date | null, target: Date): number {
  if (observedAt == null) return Number.MAX_SAFE_INTEGER
  return Math.abs(observedAt.getTime() - target.getTime())
}
