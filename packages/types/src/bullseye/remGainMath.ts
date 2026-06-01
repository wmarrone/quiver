/** Real-ear gain: output minus input at a frequency (dB). */
export function gainDb(outputDb: number, inputDb: number): number {
  return outputDb - inputDb
}

/** Real-ear insertion gain: REAG minus REUG (dB). */
export function reigDb(reagGainDb: number, reugGainDb: number): number {
  return reagGainDb - reugGainDb
}

/**
 * Compute REIG from per-frequency SPL components.
 * Returns null when any component is missing or non-finite.
 */
export function reigFromSplComponents(
  unaidedInput: number | null | undefined,
  unaidedOutput: number | null | undefined,
  aidedInput: number | null | undefined,
  aidedOutput: number | null | undefined,
): number | null {
  if (
    unaidedInput == null ||
    unaidedOutput == null ||
    aidedInput == null ||
    aidedOutput == null ||
    !Number.isFinite(unaidedInput) ||
    !Number.isFinite(unaidedOutput) ||
    !Number.isFinite(aidedInput) ||
    !Number.isFinite(aidedOutput)
  ) {
    return null
  }
  const reug = gainDb(unaidedOutput, unaidedInput)
  const reag = gainDb(aidedOutput, aidedInput)
  return reigDb(reag, reug)
}
