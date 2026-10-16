import { z } from 'zod'

/** Closed stimulus class stored on an audiogram ear. */
export const audgStimulusOutputSchema = z.enum(['AC', 'BC', 'OTHER'])

export const audgTonePointV1Schema = z.object({
  frequencyHz: z.number(),
  levelDb: z.number(),
  status: z.string(),
  masked: z.boolean(),
  maskingLevelDb: z.number().optional(),
})

export const audgEarV1Schema = z.object({
  earSide: z.enum(['left', 'right', 'unknown']),
  stimulusOutput: audgStimulusOutputSchema.optional(),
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
  earSide: z.enum(['left', 'right', 'unknown']),
  stimulusOutput: audgStimulusOutputSchema.optional(),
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
