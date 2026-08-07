import { z } from 'zod'
import { ORG_TYPE_BY_CODE } from '../orgTypes.js'
import { RELATIONSHIP_CONTEXT_BY_CODE } from '../relationshipContexts.js'
import {
  normalizeEin,
  normalizeText,
  normalizeTrimmed,
  normalizeUrl,
  normalizeUsFax,
  normalizeUsPhone,
  normalizeUsPostalCode,
  normalizeUsState,
} from '../normalize/index.js'
import { MONEY_CENTS_MAX } from '../normalize/money.js'

export { MONEY_CENTS_MAX }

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

/** Trimmed non-empty string with max length; collapses internal whitespace. */
export function nameField(max: number, emptyMessage: string = 'name must be a non-empty string') {
  return z.string().transform((raw, ctx) => {
    const r = normalizeText(raw)
    if (!r.ok || r.value == null) {
      ctx.addIssue({ code: 'custom', message: emptyMessage })
      return z.NEVER
    }
    if (r.value.length > max) {
      ctx.addIssue({ code: 'custom', message: 'name is too long' })
      return z.NEVER
    }
    return r.value
  })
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

/** Optional/nullable email: empty/whitespace string → null; omitted → undefined. */
export const optionalNullableEmail = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z.union([emailField, z.null()]).optional(),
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
 * Signed integer USD cents. Accepts a JS number or a digit string (optional leading
 * `-`); output is always a decimal string suitable for TypeORM `bigint` columns
 * (same shape as CDR `*Cents` fields). Absolute ceiling matches the former
 * `decimal(12,2)` dollar max (999,999,999.99 → 99,999,999,999 cents).
 *
 * Convention: all Quiver money is USD. Negatives are allowed (credits, refunds,
 * write-downs). CDR invoices carry an explicit `currency` code only because the
 * source EHR supplies it; operational tables do not.
 */
const MONEY_CENTS_MAX_BI = BigInt(MONEY_CENTS_MAX)

export const moneyCentsField = z
  .union([
    z
      .number({ error: 'must be an integer (cents)' })
      .int('must be an integer (cents)')
      .min(-MONEY_CENTS_MAX, `must be >= ${-MONEY_CENTS_MAX}`)
      .max(MONEY_CENTS_MAX, `must be <= ${MONEY_CENTS_MAX}`),
    z
      .string()
      .regex(/^-?\d+$/, 'must be an integer cents string')
      .refine((s) => {
        try {
          const n = BigInt(s)
          return n >= -MONEY_CENTS_MAX_BI && n <= MONEY_CENTS_MAX_BI
        } catch {
          return false
        }
      }, { message: `absolute value must be <= ${MONEY_CENTS_MAX}` }),
  ])
  .transform((v) => (typeof v === 'number' ? String(v) : String(BigInt(v))))

export const optionalNullableMoneyCents = z.union([moneyCentsField, z.null()]).optional()

/** Signed dollar string for UI forms: optional/empty, or ≤2 decimal places within ceiling. */
const DOLLAR_FORM_RE = /^-?(?:\d+)(?:\.\d{1,2})?$/

function dollarFormWithinCeiling(trimmed: string): boolean {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed)
  if (m == null) return false
  const whole = m[2]!
  const frac = (m[3] ?? '').padEnd(2, '0')
  try {
    const absCents = BigInt(whole) * 100n + BigInt(frac)
    return absCents <= MONEY_CENTS_MAX_BI
  } catch {
    return false
  }
}

export const optionalDollarFormField = z
  .string()
  .optional()
  .refine(
    (s) => {
      if (s == null) return true
      const t = s.trim()
      if (t.length === 0) return true
      return DOLLAR_FORM_RE.test(t) && dollarFormWithinCeiling(t)
    },
    {
      message:
        'must be a dollar amount with at most 2 decimal places (optional leading minus)',
    },
  )

/**
 * Optional nullable address/phone part: key omitted in JSON => undefined in output; include `null` to clear.
 * Raw strings are kept (no trim) to match previous hand-rolled parsers.
 *
 * @deprecated Prefer trimmedTextField / phoneField helpers. Kept for any remaining non-normalized fields.
 */
export const addressPartField = z.union([z.string(), z.null()]).optional()

/** @deprecated Prefer trimmedTextField helpers. */
export const addressPartFieldWithDefaultNull = z
  .union([z.string(), z.null()])
  .optional()
  .default(null)

/** ISO calendar date `YYYY-MM-DD`. Shared by location, equipment, contracts, licenses, questionnaires, VCP. */
export const isoDateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD')

/**
 * Required phone → E.164. Inline extensions (`x203`, `ext 203`, …) are stripped here;
 * pair with {@link withPhoneExtPromotion} so a missing `phoneExt` is filled from the
 * raw phone string before this transform runs.
 */
export const phoneField = z.string().transform((raw, ctx) => {
  const r = normalizeUsPhone(raw)
  if (!r.ok) {
    ctx.addIssue({ code: 'custom', message: r.message ?? 'phone is not a valid US number' })
    return z.NEVER
  }
  if (r.value == null) {
    ctx.addIssue({ code: 'custom', message: 'phone is required' })
    return z.NEVER
  }
  return r.value.e164
})

const phoneStringToE164OrNull = z.string().transform((raw, ctx) => {
  const r = normalizeUsPhone(raw)
  if (!r.ok) {
    ctx.addIssue({ code: 'custom', message: r.message ?? 'phone is not a valid US number' })
    return z.NEVER
  }
  return r.value?.e164 ?? null
})

export const phoneFieldNullable = z.union([phoneStringToE164OrNull, z.null()]).optional()

export const phoneFieldWithDefaultNull = phoneFieldNullable.default(null)

const faxStringToE164OrNull = z.string().transform((raw, ctx) => {
  const r = normalizeUsFax(raw)
  if (!r.ok) {
    ctx.addIssue({ code: 'custom', message: r.message ?? 'fax is not a valid US number' })
    return z.NEVER
  }
  return r.value
})

export const faxFieldNullable = z.union([faxStringToE164OrNull, z.null()]).optional()
export const faxFieldWithDefaultNull = faxFieldNullable.default(null)

/** Extension digits only, max 10. Empty → null. */
export const phoneExtField = z.string().transform((raw, ctx) => {
  const t = raw.trim()
  if (t.length === 0) return null
  if (!/^\d{1,10}$/.test(t)) {
    ctx.addIssue({ code: 'custom', message: 'phone extension must be 1–10 digits' })
    return z.NEVER
  }
  return t
})

export const phoneExtFieldNullable = z.union([phoneExtField, z.null()]).optional()
export const phoneExtFieldWithDefaultNull = phoneExtFieldNullable.default(null)

/** US state → 2-letter code (accepts full names). */
export const usStateField = z.string().transform((raw, ctx) => {
  const r = normalizeUsState(raw)
  if (!r.ok) {
    ctx.addIssue({ code: 'custom', message: r.message ?? 'state is not a valid US state or territory' })
    return z.NEVER
  }
  return r.value
})

export const usStateFieldNullable = z.union([usStateField, z.null()]).optional()
export const usStateFieldWithDefaultNull = usStateFieldNullable.default(null)

export const postalCodeField = z.string().transform((raw, ctx) => {
  const r = normalizeUsPostalCode(raw)
  if (!r.ok) {
    ctx.addIssue({ code: 'custom', message: r.message ?? 'postal code must be a 5-digit ZIP or ZIP+4' })
    return z.NEVER
  }
  return r.value
})

export const postalCodeFieldNullable = z.union([postalCodeField, z.null()]).optional()
export const postalCodeFieldWithDefaultNull = postalCodeFieldNullable.default(null)

/** URL with scheme default / host lowercasing; enforces max length after normalize. */
export function urlField(max: number) {
  return z.string().transform((raw, ctx) => {
    const r = normalizeUrl(raw)
    if (!r.ok) {
      ctx.addIssue({ code: 'custom', message: r.message ?? 'must be a valid URL' })
      return z.NEVER
    }
    if (r.value != null && r.value.length > max) {
      ctx.addIssue({ code: 'custom', message: `must be at most ${max} characters` })
      return z.NEVER
    }
    return r.value
  })
}

export function urlFieldNullable(max: number) {
  return z.union([urlField(max), z.null()]).optional()
}

export function urlFieldWithDefaultNull(max: number) {
  return urlFieldNullable(max).default(null)
}

export const taxIdField = z.string().transform((raw, ctx) => {
  const r = normalizeEin(raw)
  if (!r.ok) {
    ctx.addIssue({ code: 'custom', message: r.message ?? 'tax ID must be a 9-digit EIN' })
    return z.NEVER
  }
  return r.value
})

export const taxIdFieldNullable = z.union([taxIdField, z.null()]).optional()
export const taxIdFieldWithDefaultNull = taxIdFieldNullable.default(null)

/**
 * Trim + collapse internal whitespace; empty → null.
 * Use for name-like and address fields.
 */
export function trimmedTextField(max: number) {
  return z.string().transform((raw, ctx) => {
    const r = normalizeText(raw)
    if (!r.ok) {
      ctx.addIssue({ code: 'custom', message: r.message ?? 'invalid text' })
      return z.NEVER
    }
    if (r.value != null && r.value.length > max) {
      ctx.addIssue({ code: 'custom', message: `must be at most ${max} characters` })
      return z.NEVER
    }
    return r.value
  })
}

export function trimmedTextFieldNullable(max: number) {
  return z.union([trimmedTextField(max), z.null()]).optional()
}

export function trimmedTextFieldWithDefaultNull(max: number) {
  return trimmedTextFieldNullable(max).default(null)
}

/**
 * Trim only (no whitespace collapse). Use for serial numbers, internal codes, account numbers.
 */
export function trimmedIdentifierField(max: number) {
  return z.string().transform((raw, ctx) => {
    const r = normalizeTrimmed(raw)
    if (!r.ok) {
      ctx.addIssue({ code: 'custom', message: r.message ?? 'invalid value' })
      return z.NEVER
    }
    if (r.value != null && r.value.length > max) {
      ctx.addIssue({ code: 'custom', message: `must be at most ${max} characters` })
      return z.NEVER
    }
    return r.value
  })
}

export function trimmedIdentifierFieldNullable(max: number) {
  return z.union([trimmedIdentifierField(max), z.null()]).optional()
}

export function trimmedIdentifierFieldWithDefaultNull(max: number) {
  return trimmedIdentifierFieldNullable(max).default(null)
}

type UsAddressKeys = {
  countryKey?: string
  stateKey: string
  postalKey: string
}

type PhoneExtKeys = {
  phoneKey?: string
  phoneExtKey?: string
}

function shouldPromotePhoneExt(record: Record<string, unknown>, phoneExtKey: string): boolean {
  if (!(phoneExtKey in record) || record[phoneExtKey] === undefined) return true
  const v = record[phoneExtKey]
  // Empty string (typical form submit) → promote. Explicit null means "clear" — do not.
  return typeof v === 'string' && v.trim() === ''
}

/**
 * When `phone` carries an inline extension and `phoneExt` is omitted/empty, copy the
 * extension into `phoneExt` before field transforms run. Explicit `phoneExt` (including
 * `null` clear) always wins over an inline extension in `phone`.
 *
 * Implemented with `z.preprocess`, which Zod types as `unknown` input. We cast back to
 * `T` so `z.input` / react-hook-form keep the inner schema's field map (preprocess does
 * not change the shape consumers type against).
 */
export function withPhoneExtPromotion<T extends z.ZodTypeAny>(schema: T, keys: PhoneExtKeys = {}): T {
  const phoneKey = keys.phoneKey ?? 'phone'
  const phoneExtKey = keys.phoneExtKey ?? 'phoneExt'
  return z.preprocess((data) => {
    if (data == null || typeof data !== 'object') return data
    const record = { ...(data as Record<string, unknown>) }
    const phoneRaw = record[phoneKey]
    if (typeof phoneRaw !== 'string' || !shouldPromotePhoneExt(record, phoneExtKey)) {
      return record
    }
    const r = normalizeUsPhone(phoneRaw)
    if (r.ok && r.value?.ext != null) {
      record[phoneExtKey] = r.value.ext
    }
    return record
  }, schema) as unknown as T
}

/**
 * Object-level US address enforcement: when country is US (or omitted/defaulted),
 * normalize state → 2-letter code and postal → ZIP5/ZIP+4. When country is not US,
 * leave state/postal as already-trimmed free text.
 */
export function withUsAddressNormalization<T extends z.ZodTypeAny>(schema: T, keys: UsAddressKeys) {
  const countryKey = keys.countryKey ?? 'country'
  return schema.transform((data, ctx) => {
    if (data == null || typeof data !== 'object') return data
    const record = data as Record<string, unknown>
    const countryRaw = record[countryKey]
    const country =
      countryRaw == null || countryRaw === ''
        ? 'US'
        : String(countryRaw).toUpperCase()

    const out: Record<string, unknown> = { ...record }
    const stateVal = out[keys.stateKey]
    const postalVal = out[keys.postalKey]

    if (country === 'US') {
      if (typeof stateVal === 'string' && stateVal.trim().length > 0) {
        const r = normalizeUsState(stateVal)
        if (!r.ok) {
          ctx.addIssue({
            code: 'custom',
            message: r.message ?? 'state is not a valid US state or territory',
            path: [keys.stateKey],
          })
          return z.NEVER
        }
        out[keys.stateKey] = r.value
      } else if (stateVal === '') {
        out[keys.stateKey] = null
      }

      if (typeof postalVal === 'string' && postalVal.trim().length > 0) {
        const r = normalizeUsPostalCode(postalVal)
        if (!r.ok) {
          ctx.addIssue({
            code: 'custom',
            message: r.message ?? 'postal code must be a 5-digit ZIP or ZIP+4',
            path: [keys.postalKey],
          })
          return z.NEVER
        }
        out[keys.postalKey] = r.value
      } else if (postalVal === '') {
        out[keys.postalKey] = null
      }
    } else {
      // Non-US: keep trimmed free text (field helpers already trimmed).
      if (typeof stateVal === 'string') {
        const t = stateVal.trim()
        out[keys.stateKey] = t.length === 0 ? null : t
      }
      if (typeof postalVal === 'string') {
        const t = postalVal.trim()
        out[keys.postalKey] = t.length === 0 ? null : t
      }
    }

    return out as z.infer<T>
  })
}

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
