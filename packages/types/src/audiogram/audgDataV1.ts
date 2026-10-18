import { z } from 'zod'

/** Closed stimulus class stored on an audiogram ear. */
export const audgStimulusOutputSchema = z.enum(['AC', 'BC', 'SF', 'OTHER'])

/** Audiogram point ear. This is not the device or measure ear catalog. */
export const audgEarSideSchema = z.enum(['left', 'right', 'binaural', 'unknown'])

export const audgTransducerSchema = z.enum(['headphone', 'insert', 'bone', 'sound_field'])

export const audgTonePointV1Schema = z.object({
  frequencyHz: z.number(),
  levelDb: z.number(),
  status: z.string(),
  masked: z.boolean(),
  maskingLevelDb: z.number().optional(),
})

export const audgEarV1Schema = z.object({
  earSide: audgEarSideSchema,
  stimulusOutput: audgStimulusOutputSchema.optional(),
  transducer: audgTransducerSchema.optional(),
  hearingInstrumentCondition: z.string().optional(),
  conditions: z.record(z.string(), z.unknown()).optional(),
  tonePoints: z.array(audgTonePointV1Schema),
})

export const audgSpeechPointV1Schema = z.object({
  stimulusLevelDb: z.number().optional(),
  scorePercent: z.number().optional(),
  status: z.string().optional(),
})

export const audgSpeechSectionV1Schema = z.object({
  earSide: audgEarSideSchema,
  stimulusOutput: audgStimulusOutputSchema.optional(),
  transducer: audgTransducerSchema.optional(),
  hearingInstrumentCondition: z.string().optional(),
  conditions: z.record(z.string(), z.unknown()).optional(),
  points: z.array(audgSpeechPointV1Schema),
})

export const audgDataV1Schema = z.object({
  noahStandardVersion: z.string(),
  projectionSource: z.enum(['himsa', 'private_blob']).optional(),
  audiometer: z
    .object({
      makeModel: z.string().optional(),
      serialNumber: z.string().optional(),
      lastCalibration: z.string().optional(),
    })
    .optional(),
  ears: z.array(audgEarV1Schema),
  speechDiscrimination: z.array(audgSpeechSectionV1Schema).optional(),
  speechReception: z.array(audgSpeechSectionV1Schema).optional(),
  uncomfortableLevel: z.array(audgEarV1Schema).optional(),
  ptaAverages: z
    .object({
      left: z.array(z.number()).optional(),
      right: z.array(z.number()).optional(),
    })
    .optional(),
})

export type AudgDataV1 = z.infer<typeof audgDataV1Schema>
export type AudgEarV1 = z.infer<typeof audgEarV1Schema>
export type AudgStimulusOutput = z.infer<typeof audgStimulusOutputSchema>
export type AudgEarSide = z.infer<typeof audgEarSideSchema>
export type AudgTransducer = z.infer<typeof audgTransducerSchema>

/**
 * Bullseye and ASI air-conduction scoring. True only for literal AC on a
 * left or right ear. A missing stimulus is not air conduction.
 */
export function isAcScoringEar(ear: {
  stimulusOutput?: string | null
  earSide?: string | null
}): ear is { stimulusOutput: 'AC'; earSide: 'left' | 'right' } {
  return ear.stimulusOutput === 'AC' && (ear.earSide === 'left' || ear.earSide === 'right')
}
