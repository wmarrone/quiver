import type { ZodTypeAny } from 'zod'
import type { AnswerPath } from '../answerPath.js'
import * as booleanType from './boolean.js'
import * as consentType from './consent.js'
import * as compositeType from './composite.js'
import * as dateType from './date.js'
import * as freeTextType from './freeText.js'
import * as multiSelectType from './multiSelect.js'
import * as numericType from './numeric.js'
import * as rowGridType from './rowGrid.js'
import * as scaleType from './scale.js'
import * as scaleGridType from './scaleGrid.js'
import * as signatureType from './signature.js'
import * as singleSelectType from './singleSelect.js'
import type { ShowIfRule } from './shared.js'

export const singleSelectQuestionSchema = singleSelectType.definitionSchema
export const multiSelectQuestionSchema = multiSelectType.definitionSchema
export const freeTextQuestionSchema = freeTextType.definitionSchema
export const numericQuestionSchema = numericType.definitionSchema
export const scaleQuestionSchema = scaleType.definitionSchema
export const dateQuestionSchema = dateType.definitionSchema
export const booleanQuestionSchema = booleanType.definitionSchema
export const compositeQuestionSchema = compositeType.definitionSchema
export const scaleGridQuestionSchema = scaleGridType.definitionSchema
export const rowGridQuestionSchema = rowGridType.definitionSchema
export const consentQuestionSchema = consentType.definitionSchema
export const signatureQuestionSchema = signatureType.definitionSchema

export type ShowIfAttachment = { rule: ShowIfRule; attachedPath: AnswerPath }

type ItemModule = {
  definitionSchema: ZodTypeAny
  answerSchema: (def: { type: string }) => ZodTypeAny
  isEmpty: (def: { type: string }, answer: unknown) => boolean
  prune: (def: { type: string }, answer: unknown) => unknown
  formatAnswer: (def: { type: string }, answer: unknown) => string
  addressablePaths: (def: { type: string }) => readonly AnswerPath[]
  optionCodes?: (def: { type: string }) => ReadonlySet<string>
  definitionIssues?: (def: { type: string }) => string[]
  scoringIssue?: (def: { type: string }) => string | undefined
  priorPaths?: (def: { type: string }) => readonly AnswerPath[]
  optionCodesAt?: (def: { type: string }, path: string) => ReadonlySet<string> | undefined
  subFieldShowIf?: (def: { type: string }) => ShowIfAttachment[]
}

type RawModule = {
  definitionSchema: ZodTypeAny
  answerSchema: (def: never) => ZodTypeAny
  isEmpty: (def: never, answer: unknown) => boolean
  prune: (def: never, answer: unknown) => unknown
  formatAnswer: (def: never, answer: unknown) => string
  addressablePaths: (def: never) => readonly AnswerPath[]
  optionCodes?: (def: never) => ReadonlySet<string>
  definitionIssues?: (def: never) => string[]
  scoringIssue?: (def: never) => string | undefined
  priorPaths?: (def: never) => readonly AnswerPath[]
  optionCodesAt?: (def: never, path: string) => ReadonlySet<string> | undefined
  subFieldShowIf?: (def: never) => ShowIfAttachment[]
}

function bind(mod: RawModule): ItemModule {
  const optionCodes = mod.optionCodes
  return {
    definitionSchema: mod.definitionSchema,
    answerSchema: (def) => mod.answerSchema(def as never),
    isEmpty: (def, answer) => mod.isEmpty(def as never, answer),
    prune: (def, answer) => mod.prune(def as never, answer),
    formatAnswer: (def, answer) => mod.formatAnswer(def as never, answer),
    addressablePaths: (def) => mod.addressablePaths(def as never),
    optionCodes: optionCodes == null ? undefined : (def) => optionCodes(def as never),
    definitionIssues:
      mod.definitionIssues == null ? undefined : (def) => mod.definitionIssues!(def as never),
    scoringIssue: mod.scoringIssue == null ? undefined : (def) => mod.scoringIssue!(def as never),
    priorPaths: mod.priorPaths == null ? undefined : (def) => mod.priorPaths!(def as never),
    optionCodesAt:
      mod.optionCodesAt == null ? undefined : (def, path) => mod.optionCodesAt!(def as never, path),
    subFieldShowIf:
      mod.subFieldShowIf == null ? undefined : (def) => mod.subFieldShowIf!(def as never),
  }
}

export const itemTypeRegistry = {
  single_select: bind(singleSelectType),
  multi_select: bind(multiSelectType),
  free_text: bind(freeTextType),
  numeric: bind(numericType),
  scale: bind(scaleType),
  date: bind(dateType),
  boolean: bind(booleanType),
  composite: bind(compositeType),
  scale_grid: bind(scaleGridType),
  row_grid: bind(rowGridType),
  consent: bind(consentType),
  signature: bind(signatureType),
} as const

type RegisteredQuestion = { type: keyof typeof itemTypeRegistry }

export function answerSchemaFor(def: RegisteredQuestion): ZodTypeAny {
  return itemTypeRegistry[def.type].answerSchema(def)
}

export function isEmptyAnswer(def: RegisteredQuestion, answer: unknown): boolean {
  return itemTypeRegistry[def.type].isEmpty(def, answer)
}

export function optionCodesFor(def: RegisteredQuestion): ReadonlySet<string> | undefined {
  return itemTypeRegistry[def.type].optionCodes?.(def)
}

export function addressablePathsFor(def: RegisteredQuestion): readonly AnswerPath[] {
  return itemTypeRegistry[def.type].addressablePaths(def)
}

export function pruneRegisteredAnswer(def: RegisteredQuestion, answer: unknown): unknown {
  return itemTypeRegistry[def.type].prune(def, answer)
}

export function formatRegisteredAnswer(def: RegisteredQuestion, answer: unknown): string {
  return itemTypeRegistry[def.type].formatAnswer(def, answer)
}

type PathedQuestion = RegisteredQuestion & { id: string; showIf?: ShowIfRule }

export function priorPathsFor(def: PathedQuestion): readonly AnswerPath[] {
  const mod = itemTypeRegistry[def.type]
  if (mod.priorPaths != null) return mod.priorPaths(def)
  return mod.addressablePaths(def)
}

export function showIfAttachments(def: PathedQuestion): ShowIfAttachment[] {
  const priors = priorPathsFor(def)
  const attachments: ShowIfAttachment[] = []
  const first = priors[0]
  if (def.showIf != null && first != null) {
    attachments.push({ rule: def.showIf, attachedPath: first })
  }
  return attachments.concat(itemTypeRegistry[def.type].subFieldShowIf?.(def) ?? [])
}

export function optionCodesAtPath(
  def: PathedQuestion,
  path: string,
): ReadonlySet<string> | undefined {
  const mod = itemTypeRegistry[def.type]
  if (mod.optionCodesAt != null) return mod.optionCodesAt(def, path)
  if (def.id === path) return mod.optionCodes?.(def)
  return undefined
}

export function definitionIssuesFor(def: PathedQuestion): string[] {
  return itemTypeRegistry[def.type].definitionIssues?.(def) ?? []
}

export function scoringIssueFor(def: RegisteredQuestion): string | undefined {
  return itemTypeRegistry[def.type].scoringIssue?.(def)
}

export function storedAnswer(def: PathedQuestion, path: string, value: unknown): unknown {
  if (path === def.id) return pruneRegisteredAnswer(def, value)
  return value
}
