import { Faker, en } from '@faker-js/faker'
import type { Range } from './config'

/** Mulberry32 — small deterministic PRNG. */
export function createMulberry32(seed: number): () => number {
  let t = seed >>> 0
  return () => {
    t = (t + 0x6d2b79f5) >>> 0
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

export type SeededRng = {
  next: () => number
  int: (min: number, max: number) => number
  float: (min: number, max: number) => number
  sample: (range: Range) => number
  sampleInt: (range: Range) => number
  chance: (p: number) => boolean
  pick: <T>(items: readonly T[]) => T
  faker: Faker
}

export function createSeededRng(seed: number): SeededRng {
  const next = createMulberry32(seed)
  const faker = new Faker({ locale: [en] })
  faker.seed(seed)

  const int = (min: number, max: number): number => {
    const lo = Math.ceil(min)
    const hi = Math.floor(max)
    return lo + Math.floor(next() * (hi - lo + 1))
  }

  const float = (min: number, max: number): number => min + next() * (max - min)

  return {
    next,
    int,
    float,
    sample: (range) => float(range.min, range.max),
    sampleInt: (range) => int(range.min, range.max),
    chance: (p) => next() < p,
    pick: <T>(items: readonly T[]): T => {
      if (items.length === 0) {
        throw new Error('pick() on empty array')
      }
      return items[int(0, items.length - 1)]!
    },
    faker,
  }
}

/** Stable short slug from seeded PRNG (explicit — do not rely on generateSlug CSPRNG). */
export function nextSampleSlug(rng: SeededRng, prefix: string, seq: number): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  let body = ''
  for (let i = 0; i < 10; i++) {
    body += alphabet[rng.int(0, alphabet.length - 1)]!
  }
  // Keep under 24 chars: prefix (~4) + seq digits + body
  const seqPart = seq.toString(36)
  return `${prefix}${seqPart}${body}`.slice(0, 24)
}

export function dollarsToCents(dollars: number): string {
  return String(Math.round(dollars * 100))
}

export function isoDateUtc(d: Date): string {
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function addUtcMonths(d: Date, months: number): Date {
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate(), 12, 0, 0, 0),
  )
}

export function addUtcDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86400000)
}
