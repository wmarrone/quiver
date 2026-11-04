const SEGMENT = /^[a-z][a-z0-9_]{0,63}$/

const RESERVED_SEGMENTS = new Set(['constructor', 'prototype', '__proto__'])

declare const answerPathBrand: unique symbol

/** Canonical answer key: `qid`, `qid.sub`, or `qid.row.col`. */
export type AnswerPath = string & { readonly [answerPathBrand]: true }

export function isReservedPathSegment(segment: string): boolean {
  return RESERVED_SEGMENTS.has(segment)
}

/** The only constructor for an `AnswerPath`. */
export function parseAnswerPath(raw: string): AnswerPath {
  const segments = raw.split('.')
  if (segments.length < 1 || segments.length > 3) {
    throw new Error('invalid answer path')
  }
  for (const segment of segments) {
    if (!SEGMENT.test(segment) || isReservedPathSegment(segment)) {
      throw new Error('invalid answer path')
    }
  }
  return raw as AnswerPath
}

export function pathForQuestionId(id: string): readonly AnswerPath[] {
  const path = tryParseAnswerPath(id)
  return path == null ? [] : [path]
}

export function tryParseAnswerPath(raw: string): AnswerPath | null {
  try {
    return parseAnswerPath(raw)
  } catch {
    return null
  }
}

/**
 * A referenced path is prior when its owner question has a lower order, or when
 * it is an earlier path on the same question.
 */
export function isPriorAddressablePath(input: {
  sameQuestion: boolean
  referencedOwnerOrder: number
  ruleOwnerOrder: number
  ownerPaths: readonly AnswerPath[]
  referencedPath: AnswerPath
  attachedPath: AnswerPath
}): boolean {
  if (!input.sameQuestion) {
    return input.referencedOwnerOrder < input.ruleOwnerOrder
  }
  const referencedIndex = input.ownerPaths.indexOf(input.referencedPath)
  const attachedIndex = input.ownerPaths.indexOf(input.attachedPath)
  if (referencedIndex < 0 || attachedIndex < 0) return false
  return referencedIndex < attachedIndex
}
