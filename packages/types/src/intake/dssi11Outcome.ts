import { z } from 'zod'

/**
 * Staff-facing DSSI-11 outcome copy (FLO45P-4 — no internal "SME" terminology).
 *
 * The published DSSI-11 instrument text, option bands, scoring math, and
 * wording/band lock checker stay unbuilt under content gate FLO45P-6 until
 * Mark supplies Arrow's published DSSI-11 (MQ1).
 */
export const DSSI11_WITHHELD_STAFF_MESSAGE =
  "DSSI-11 score withheld: this form's wording or answer options differ from the published DSSI-11. Answers are shown below and flagged for clinical review."

export const DSSI11_UNAVAILABLE_STAFF_MESSAGE = 'DSSI-11 score not available.'

const dssi11ProvenanceSchema = z
  .object({
    kind: z.literal('module'),
    moduleName: z.string().min(1),
    moduleVersion: z.string().min(1),
  })
  .strict()

export const dssi11OutcomeSchema = z.discriminatedUnion('status', [
  z
    .object({
      status: z.literal('scored'),
      score: z.number(),
      band: z.string().nullable(),
      provenance: dssi11ProvenanceSchema,
    })
    .strict(),
  z
    .object({
      status: z.literal('withheld'),
      // FLO221P-5 / FLO221C-3: withheld is strictly for wording or option-band mismatch, never missing items.
      reason: z.enum(['wording_mismatch', 'option_band_mismatch']),
      mismatches: z.array(z.string()),
      flaggedForClinicalReview: z.literal(true),
      provenance: dssi11ProvenanceSchema,
    })
    .strict(),
  z
    .object({
      status: z.literal('unavailable'),
      // FLO221C-3: `missing_items` is provisional until MQ1 confirms partial-response handling.
      reason: z.enum(['unverified_mapping', 'not_present', 'missing_items']),
    })
    .strict(),
])

export type Dssi11Outcome = z.infer<typeof dssi11OutcomeSchema>
