import {
  SII_DEFAULT_NOISE_DB_SPL,
  SII_OCTAVE_BAND_IMPORTANCE,
  SII_OCTAVE_FREQUENCIES,
  SII_OCTAVE_INTERNAL_NOISE,
  SII_OCTAVE_SPEECH_NORMAL,
  enforceRangeZeroOne,
  hlToEquivalentThresholdSpl,
  type SiiOctaveFrequency,
} from './asiConfig'

export type SiiBandInput = {
  frequencyHz: SiiOctaveFrequency
  /** Equivalent hearing threshold T'i in dB SPL. */
  thresholdSplDb: number
  /** Speech spectrum level E'i in dB SPL; defaults to normal vocal effort. */
  speechSplDb?: number
  /** Noise spectrum level N'i in dB SPL; defaults to -50 dB. */
  noiseSplDb?: number
  /** Conductive hearing loss factor J_i in dB; defaults to 0. */
  conductiveLossDb?: number
}

export type SiiBandResult = {
  frequencyHz: SiiOctaveFrequency
  speechSplDb: number
  noiseSplDb: number
  thresholdSplDb: number
  equivalentDisturbanceDb: number
  levelDistortion: number
  audibilityFactor: number
  audibility: number
  importance: number
  weightedAudibility: number
}

export type SiiMonauralResult = {
  sii: number
  siiPercent: number
  bands: SiiBandResult[]
}

function computeOctaveBand(input: SiiBandInput, referenceSpeechUi: number): SiiBandResult {
  const freq = input.frequencyHz
  const speechSplDb = input.speechSplDb ?? SII_OCTAVE_SPEECH_NORMAL[freq]
  const noiseSplDb = input.noiseSplDb ?? SII_DEFAULT_NOISE_DB_SPL
  const thresholdSplDb = input.thresholdSplDb
  const conductiveLossDb = input.conductiveLossDb ?? 0

  // Octave-band procedure: Z_i = N'_i (ANSI S3.5 §4.3.1)
  const maskingLevelDb = noiseSplDb

  // X'_i = X_i + T'_i
  const internalNoiseEquivalentDb = SII_OCTAVE_INTERNAL_NOISE[freq] + thresholdSplDb

  // D_i = max(Z_i, X'_i)
  const equivalentDisturbanceDb = Math.max(maskingLevelDb, internalNoiseEquivalentDb)

  // L_i = 1 - (E'_i - U_i - 10 - J_i) / 160, clamped [0, 1]
  const levelDistortion = enforceRangeZeroOne(
    1 - (speechSplDb - referenceSpeechUi - 10 - conductiveLossDb) / 160,
  )

  // K_i = (E'_i - D_i + 15) / 30, clamped [0, 1]
  const audibilityFactor = enforceRangeZeroOne((speechSplDb - equivalentDisturbanceDb + 15) / 30)

  const audibility = levelDistortion * audibilityFactor
  const importance = SII_OCTAVE_BAND_IMPORTANCE[freq]
  const weightedAudibility = importance * audibility

  return {
    frequencyHz: freq,
    speechSplDb,
    noiseSplDb,
    thresholdSplDb,
    equivalentDisturbanceDb,
    levelDistortion,
    audibilityFactor,
    audibility,
    importance,
    weightedAudibility,
  }
}

/**
 * Compute monaural ANSI S3.5-2007 SII using the octave-band procedure.
 */
export function computeMonauralSii(bandInputs: SiiBandInput[]): SiiMonauralResult {
  const bands = bandInputs.map((input) => {
    const referenceSpeechUi = SII_OCTAVE_SPEECH_NORMAL[input.frequencyHz]
    return computeOctaveBand(input, referenceSpeechUi)
  })

  const sii = bands.reduce((sum, band) => sum + band.weightedAudibility, 0)

  return {
    sii,
    siiPercent: Math.round(sii * 1000) / 10,
    bands,
  }
}

/** Build band inputs from per-frequency threshold HL and optional insertion gain (dB). */
export function buildBandInputsFromThresholdHl(
  thresholdHlByFreq: Partial<Record<SiiOctaveFrequency, number>>,
  insertionGainByFreq?: Partial<Record<SiiOctaveFrequency, number>>,
): SiiBandInput[] {
  const inputs: SiiBandInput[] = []
  for (const freq of SII_OCTAVE_FREQUENCIES) {
    const thresholdHl = thresholdHlByFreq[freq]
    if (thresholdHl == null || !Number.isFinite(thresholdHl)) continue

    const gain = insertionGainByFreq?.[freq] ?? 0
    const equivalentSpl = hlToEquivalentThresholdSpl(thresholdHl, freq) - gain

    inputs.push({
      frequencyHz: freq,
      thresholdSplDb: equivalentSpl,
    })
  }
  return inputs
}

/** Compute SII from explicit speech, noise, and threshold arrays (for validation). */
export function computeMonauralSiiFromSpectra(params: {
  speechSplDb: number[]
  noiseSplDb: number[]
  thresholdSplDb: number[]
}): SiiMonauralResult {
  const bandInputs: SiiBandInput[] = SII_OCTAVE_FREQUENCIES.map((freq, index) => ({
    frequencyHz: freq,
    speechSplDb: params.speechSplDb[index]!,
    noiseSplDb: params.noiseSplDb[index]!,
    thresholdSplDb: params.thresholdSplDb[index]!,
  }))
  return computeMonauralSii(bandInputs)
}

/** Binaural SII via frequency-by-frequency better-ear glimpsing. */
export function computeBinauralSiiGlimpsing(
  leftBands: SiiBandResult[],
  rightBands: SiiBandResult[],
): number {
  let sii = 0
  for (const freq of SII_OCTAVE_FREQUENCIES) {
    const left = leftBands.find((b) => b.frequencyHz === freq)
    const right = rightBands.find((b) => b.frequencyHz === freq)
    const leftAud = left?.audibility ?? 0
    const rightAud = right?.audibility ?? 0
    const maxAud = Math.max(leftAud, rightAud)
    sii += SII_OCTAVE_BAND_IMPORTANCE[freq] * maxAud
  }
  return sii
}

export function siiToPercent(sii: number): number {
  return Math.round(sii * 1000) / 10
}
