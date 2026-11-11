import { describe, expect, it } from 'vitest'
import { DEFINITIONS } from '../catalog'
import { SHARED_SENTENCES } from '../sharedSentences'

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0)
}

describe('shared sentences', () => {
  it('keeps a repeated sentence on one exported constant', () => {
    const registered = new Set(SHARED_SENTENCES)
    const seen = new Map<string, string[]>()
    for (const item of DEFINITIONS) {
      for (const sentence of sentences(item.plainLanguage)) {
        const ids = seen.get(sentence) ?? []
        ids.push(item.id)
        seen.set(sentence, ids)
      }
    }
    const shared = [...seen.entries()].filter(([, ids]) => ids.length > 1)
    const unregistered = shared
      .filter(([sentence]) => !registered.has(sentence))
      .map(([sentence, ids]) => `${ids.join(', ')} :: ${sentence}`)
    expect(unregistered).toEqual([])
  })
})
