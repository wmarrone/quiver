import { z } from 'zod'
import { ORG_TYPE_BY_CODE } from '../orgTypes.js'
import { RELATIONSHIP_CONTEXT_BY_CODE } from '../relationshipContexts.js'

/** 1–24 alphanumeric (case-insensitive). */
export const SLUG_MAX = 24
const SLUG_RE = /^[a-z0-9]+$/i

export const slugField = z
  .string()
  .min(1, 'slug must be 1–24 alphanumeric characters')
  .max(SLUG_MAX, 'slug must be 1–24 alphanumeric characters')
  .regex(SLUG_RE, 'slug must be 1–24 alphanumeric characters')

function validOrgTypeCode(n: number): boolean {
  return ORG_TYPE_BY_CODE.has(n)
}

export const orgTypeField = z
  .number({ error: 'type must be an integer' })
  .int('type must be an integer')
  .refine((n) => validOrgTypeCode(n), { message: 'type is not a valid organization type' })

/** Trimmed non-empty string with max length (for names, titles, etc.). */
export function nameField(max: number, emptyMessage: string = 'name must be a non-empty string') {
  return z.string().trim().min(1, emptyMessage).max(max, 'name is too long')
}

/**
 * RFC-5322-practical email: trim + lowercase, then validate.
 * `z.input` is raw string; `z.output` is normalized email.
 */
const EMAIL_MAX = 255
export const EMAIL_RE =
  /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i

export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(
    z
      .string()
      .min(1, 'email is required')
      .max(EMAIL_MAX, 'email is not a valid address')
      .regex(EMAIL_RE, 'email is not a valid address'),
  )

export const locationIdsField = z.array(z.number().int().positive())

export const relationshipContextField = z
  .number()
  .int('context must be an integer')
  .refine((n) => RELATIONSHIP_CONTEXT_BY_CODE.has(n), {
    message: 'context is not a valid relationship context',
  })

/** Plain object record (e.g. `providerConfig`); rejects arrays. */
export const recordUnknown = z.custom<Record<string, unknown>>(
  (val) => val !== null && typeof val === 'object' && !Array.isArray(val),
  { message: 'providerConfig must be an object' },
)

const domainStringSchema = z
  .string()
  .min(3, 'domain must be a valid email domain')
  .max(255, 'domain is too long')
  .refine((s) => !s.includes('@'), {
    message: 'domain must not include @ — enter only the part after @ (e.g. acme.example.com)',
  })
  .refine((s) => s.includes('.') && !s.startsWith('.') && !s.includes(' '), {
    message: 'domain must be a valid email domain',
  })

/** API: normalize domain to trimmed lowercase. */
export const emailDomainField = z.string().trim().toLowerCase().pipe(domainStringSchema)

export const countryField = z
  .string()
  .length(2, 'country must be a two-letter ISO code')
  .transform((s) => s.toUpperCase())

/**
 * Optional nullable address/phone part: key omitted in JSON => undefined in output; include `null` to clear.
 * Raw strings are kept (no trim) to match previous hand-rolled parsers.
 */
export const addressPartField = z.union([z.string(), z.null()]).optional()

export const addressPartFieldWithDefaultNull = z
  .union([z.string(), z.null()])
  .optional()
  .default(null)

/** Coerce Express query: empty / undefined => undefined, else positive int. */
export function queryPositiveIntFor(param: 'source' | 'target') {
  const msg = `${param} must be a positive integer`
  return z.preprocess(
    (v) => (v === '' || v == null ? undefined : v),
    z.coerce.number().int(msg).positive(msg),
  )
}

export const queryRelationshipContext = z.preprocess(
  (v) => (v === '' || v == null ? undefined : v),
  z.coerce
    .number()
    .int('context must be an integer')
    .refine((n) => RELATIONSHIP_CONTEXT_BY_CODE.has(n), {
      message: 'context is not a valid relationship context',
    }),
)
