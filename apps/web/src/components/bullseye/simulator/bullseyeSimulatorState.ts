import type { BullseyeEarFreqMap, BullseyeMeasurementMaps } from '@quiver/types'
import { gainDb, reigFromSplComponents } from '@quiver/types'

import { defaultBullseyeMeasurements } from '@/components/bullseye/bullseyeDefaultMeasurements'

export type ActualReigEntryMode = 'direct' | 'components'

export type RemComponentMaps = {
  unaidedInput: BullseyeEarFreqMap
  unaidedOutput: BullseyeEarFreqMap
  aidedInput: BullseyeEarFreqMap
  aidedOutput: BullseyeEarFreqMap
}

export type BullseyeSimulatorState = {
  audiogram: BullseyeEarFreqMap
  targetReig: BullseyeEarFreqMap
  actualReigEntryMode: ActualReigEntryMode
  actualReig: BullseyeEarFreqMap
  remComponents: RemComponentMaps
}

function emptyEarFreqMap(): BullseyeEarFreqMap {
  const side: Record<string, number | null> = {}
  for (const freq of [250, 500, 1000, 1500, 2000, 3000, 4000, 6000, 8000]) {
    side[String(freq)] = null
  }
  return { left: { ...side }, right: { ...side } }
}

export function defaultBullseyeSimulatorState(): BullseyeSimulatorState {
  const base = defaultBullseyeMeasurements()
  return {
    audiogram: base.audiogram,
    targetReig: base.targetRem,
    actualReigEntryMode: 'direct',
    actualReig: base.actualRem,
    remComponents: {
      unaidedInput: emptyEarFreqMap(),
      unaidedOutput: emptyEarFreqMap(),
      aidedInput: emptyEarFreqMap(),
      aidedOutput: emptyEarFreqMap(),
    },
  }
}

export function computeReugForCell(
  components: RemComponentMaps,
  ear: 'left' | 'right',
  freqKey: string,
): number | null {
  const input = components.unaidedInput[ear][freqKey]
  const output = components.unaidedOutput[ear][freqKey]
  if (input == null || output == null) return null
  return gainDb(output, input)
}

export function computeReagForCell(
  components: RemComponentMaps,
  ear: 'left' | 'right',
  freqKey: string,
): number | null {
  const input = components.aidedInput[ear][freqKey]
  const output = components.aidedOutput[ear][freqKey]
  if (input == null || output == null) return null
  return gainDb(output, input)
}

export function computeActualReigForCell(
  state: BullseyeSimulatorState,
  ear: 'left' | 'right',
  freqKey: string,
): number | null {
  if (state.actualReigEntryMode === 'direct') {
    return state.actualReig[ear][freqKey]
  }
  return reigFromSplComponents(
    state.remComponents.unaidedInput[ear][freqKey],
    state.remComponents.unaidedOutput[ear][freqKey],
    state.remComponents.aidedInput[ear][freqKey],
    state.remComponents.aidedOutput[ear][freqKey],
  )
}

export function resolveSimulatorMeasurements(
  state: BullseyeSimulatorState,
): BullseyeMeasurementMaps {
  const actualRem = emptyEarFreqMap()
  for (const ear of ['left', 'right'] as const) {
    for (const freqKey of Object.keys(actualRem[ear])) {
      actualRem[ear][freqKey] = computeActualReigForCell(state, ear, freqKey)
    }
  }
  return {
    audiogram: state.audiogram,
    targetRem: state.targetReig,
    actualRem,
  }
}
