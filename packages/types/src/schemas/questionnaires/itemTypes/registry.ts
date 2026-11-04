import type { ZodTypeAny } from 'zod'
import type { AnswerPath } from '../answerPath.js'
import * as booleanType from './boolean.js'
import * as dateType from './date.js'
import * as freeTextType from './freeText.js'
import * as multiSelectType from './multiSelect.js'
import * as numericType from './numeric.js'
import * as scaleType from './scale.js'
import * as singleSelectType from './singleSelect.js'

export const singleSelectQuestionSchema = singleSelectType.definitionSchema
export const multiSelectQuestionSchema = multiSelectType.definitionSchema
export const freeTextQuestionSchema = freeTextType.definitionSchema
export const numericQuestionSchema = numericType.definitionSchema
export const scaleQuestionSchema = scaleType.definitionSchema
export const dateQuestionSchema = dateType.definitionSchema
export const booleanQuestionSchema = booleanType.definitionSchema

type ItemModule = {
  definitionSchema: ZodTypeAny
  answerSchema: (def: { type: string }) => ZodTypeAny
  isEmpty: (def: { type: string }, answer: unknown) => boolean
  prune: (def: { type: string }, answer: unknown) => unknown
  formatAnswer: (def: { type: string }, answer: unknown) => string
  addressablePaths: (def: { type: string }) => readonly AnswerPath[]
  optionCodes?: (def: { type: string }) => ReadonlySet<string>
}

type RawModule = {
  definitionSchema: ZodTypeAny
  answerSchema: (def: never) => ZodTypeAny
  isEmpty: (def: never, answer: unknown) => boolean
  prune: (def: never, answer: unknown) => unknown
  formatAnswer: (def: never, answer: unknown) => string
  addressablePaths: (def: never) => readonly AnswerPath[]
  optionCodes?: (def: never) => ReadonlySet<string>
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
