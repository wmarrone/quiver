import { z } from 'zod'
import {
  CARE_PRESENTER_CLIENT_END_REASONS,
  CARE_PRESENTER_END_REASONS,
  CARE_PRESENTER_READINESS,
} from '../api/carePresenter.js'

const slugSchema = z.string().regex(/^[a-z0-9]{24}$/, 'Invalid slug')

/** Screen keys are short, stable ids like `test-a`. No PHI. */
export const carePresenterScreenKeySchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/)

export const startCarePresenterSessionRequestSchema = z
  .object({ patientSlug: slugSchema, visitSlug: slugSchema })
  .strict()

/** `shown` appends a row. `hidden` closes the open row so a gap is not counted as viewing time. */
export const recordCarePresenterScreenRequestSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('shown'),
      screenKey: carePresenterScreenKeySchema,
      readiness: z.enum(CARE_PRESENTER_READINESS),
      isTestScreen: z.boolean(),
    })
    .strict(),
  z.object({ kind: z.literal('hidden') }).strict(),
])

/** `visitSlug` is required, so an empty PATCH body is rejected (R4.7). */
export const changeCarePresenterVisitRequestSchema = z.object({ visitSlug: slugSchema }).strict()

export const endCarePresenterSessionRequestSchema = z
  .object({ reason: z.enum(CARE_PRESENTER_CLIENT_END_REASONS) })
  .strict()

const endReasonSchema = z.enum(CARE_PRESENTER_END_REASONS)

const visitRefSchema = z.object({
  slug: z.string(),
  scheduledAt: z.string().nullable(),
  calendarDate: z.string().nullable(),
  appointmentTypeKey: z.string().nullable(),
})

export const carePresenterSessionSchema = z.object({
  slug: z.string(),
  status: z.enum(['active', 'suspended', 'ended']),
  patientSlug: z.string(),
  visit: visitRefSchema,
  presenter: z.object({ slug: z.string(), displayName: z.string() }),
  actingAs: z.object({ slug: z.string(), displayName: z.string() }).nullable(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  endReason: endReasonSchema.nullable(),
  liveScreenKey: z.string().nullable(),
})

export const carePresenterPatientLabelSchema = z.object({
  givenName: z.string().max(200),
  familyName: z.string().max(200),
  dateOfBirth: z.string().max(10).nullable(),
})

export const carePresenterSessionWithLabelSchema = z.object({
  session: carePresenterSessionSchema,
  label: carePresenterPatientLabelSchema.nullable(),
})

export const carePresenterShownScreenSchema = z.object({
  seq: z.number().int(),
  screenKey: z.string(),
  isTestScreen: z.boolean(),
  readiness: z.enum(CARE_PRESENTER_READINESS),
  shownAt: z.string(),
  hiddenAt: z.string().nullable(),
  durationSeconds: z.number().nullable(),
})

export const carePresenterSessionRecordsResponseSchema = z.object({
  items: z.array(
    z.object({
      session: carePresenterSessionSchema,
      screens: z.array(carePresenterShownScreenSchema),
    }),
  ),
})

/* -------------------------------------------------------------------------------------------- */
/* Cross-window protocol (provider on the staff origin <-> wall on the Care origin).            */
/* Both sides validate every inbound message with these schemas, after the origin and source    */
/* checks. The wall holds no session, patient, or visit identifiers: only the pairing nonce.    */
/* -------------------------------------------------------------------------------------------- */

const nonceSchema = z.string().min(16).max(64)

export const presenterWallShowingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('neutral') }),
  z.object({
    kind: z.literal('live'),
    screenKey: carePresenterScreenKeySchema,
    seq: z.number().int().nonnegative(),
  }),
])

export const providerToWallMessageSchema = z.discriminatedUnion('type', [
  z.object({
    v: z.literal(1),
    type: z.literal('pair'),
    nonce: nonceSchema,
    /** Visual check only. Never a join secret. */
    marker: z.string().min(1).max(16),
  }),
  z.object({
    v: z.literal(1),
    type: z.literal('render'),
    nonce: nonceSchema,
    seq: z.number().int().nonnegative(),
    screenKey: carePresenterScreenKeySchema,
    /** Patient-safe view model for the screen (contract item C4). */
    viewModel: z.record(z.string(), z.unknown()),
    label: carePresenterPatientLabelSchema,
  }),
  z.object({ v: z.literal(1), type: z.literal('neutral'), nonce: nonceSchema }),
  z.object({ v: z.literal(1), type: z.literal('ack'), nonce: nonceSchema }),
  z.object({ v: z.literal(1), type: z.literal('end'), nonce: nonceSchema }),
  z.object({ v: z.literal(1), type: z.literal('close'), nonce: nonceSchema }),
])

export const wallToProviderMessageSchema = z.discriminatedUnion('type', [
  z.object({ v: z.literal(1), type: z.literal('hello'), nonce: nonceSchema.nullable() }),
  z.object({
    v: z.literal(1),
    type: z.literal('state'),
    nonce: nonceSchema.nullable(),
    showing: presenterWallShowingSchema,
  }),
  z.object({ v: z.literal(1), type: z.literal('bye') }),
])

export type StartCarePresenterSessionRequestInput = z.infer<
  typeof startCarePresenterSessionRequestSchema
>
export type RecordCarePresenterScreenRequestInput = z.infer<
  typeof recordCarePresenterScreenRequestSchema
>
export type ChangeCarePresenterVisitRequestInput = z.infer<
  typeof changeCarePresenterVisitRequestSchema
>
export type EndCarePresenterSessionRequestInput = z.infer<
  typeof endCarePresenterSessionRequestSchema
>
export type PresenterWallShowing = z.infer<typeof presenterWallShowingSchema>
export type ProviderToWallMessage = z.infer<typeof providerToWallMessageSchema>
export type WallToProviderMessage = z.infer<typeof wallToProviderMessageSchema>
