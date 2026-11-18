import type { Request, Response } from 'express'
import {
  PROBLEM_TYPES,
  problemResult,
  sendProblemResult,
  type ProblemResult,
} from '../middleware/problemJson'

/** Matches org/user/location/relationship slug format (see docs/identity-and-auth-architecture.md §2). */
const SLUG_MAX = 24
const SLUG_RE = /^[a-z0-9]+$/i

export function isValidResourceSlug(s: string): boolean {
  return s.length > 0 && s.length <= SLUG_MAX && SLUG_RE.test(s)
}

/**
 * @returns `undefined` = missing; `null` = empty; `'invalid'` = bad format; `string` = ok
 */
export function parseResourceSlugParam(
  raw: string | string[] | undefined,
): string | null | 'invalid' {
  if (Array.isArray(raw)) {
    return parseResourceSlugParam(raw[0])
  }
  if (raw == null) {
    return null
  }
  const s = raw.trim()
  if (s.length === 0) {
    return null
  }
  if (!isValidResourceSlug(s)) {
    return 'invalid'
  }
  return s
}

export type SlugParamMessageMode = 'format-only' | 'format-or-missing'

/**
 * Parses `:slug` from `req.params`, sends 400 on invalid or missing, or returns the slug.
 * @param resourceNoun e.g. `"User"`, `"Location"`, `"Relationship"`.
 * @param messageMode `format-or-missing` (GET-style: empty → “slug is required”); `format-only` (PATCH-style: treat empty + bad format alike).
 */
export function requireSlugParam(
  req: Request,
  res: Response,
  resourceNoun: string,
  messageMode: SlugParamMessageMode = 'format-only',
): string | null {
  const parsed = slugParamResult(req.params['slug'], resourceNoun, messageMode)
  if (parsed.kind === 'problem') {
    sendProblemResult(res, parsed)
    return null
  }
  return parsed.slug
}

/** Pure twin of `requireSlugParam` for services. Same messages and modes. */
export function slugParamResult(
  raw: string | string[] | undefined,
  resourceNoun: string,
  messageMode: SlugParamMessageMode = 'format-only',
): { kind: 'slug'; slug: string } | ProblemResult {
  const slugParsed = parseResourceSlugParam(raw)
  const badFormat = problemResult(
    400,
    PROBLEM_TYPES.badRequest,
    'Invalid slug',
    `${resourceNoun} slug must be 1–24 alphanumeric characters`,
  )
  if (slugParsed === 'invalid') return badFormat
  if (slugParsed == null) {
    return messageMode === 'format-or-missing'
      ? problemResult(
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          `${resourceNoun} slug is required`,
        )
      : badFormat
  }
  return { kind: 'slug', slug: slugParsed }
}
