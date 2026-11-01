import { StringDecoder } from 'node:string_decoder'
import { Transform, type TransformCallback } from 'node:stream'

const DEFINER_RE = /^DEFINER\s*=\s*(?:`[^`]*`@`[^`]*`|"[^"]*"@"[^"]*"|'[^']*'@'[^']*'|\S+)/i

type Quote = "'" | '"' | '`' | null
type Mode = 'start' | 'insert' | 'strip' | 'plain'

export interface DefinerState {
  mode: Mode
  quote: Quote
  hold: string
}

export function createDefinerState(): DefinerState {
  return { mode: 'start', quote: null, hold: '' }
}

function modeFor(head: string): Mode {
  const trimmed = head.trimStart().toUpperCase()
  if (trimmed.startsWith('INSERT') || trimmed.startsWith('REPLACE')) return 'insert'
  return 'strip'
}

function decide(hold: string): { mode: Mode; ready: boolean } {
  const trimmed = hold.trimStart()
  if (trimmed.length < 12 && !trimmed.includes('\n') && hold.length < 64)
    return { mode: 'start', ready: false }
  return { mode: modeFor(hold), ready: true }
}

function takeQuoted(
  text: string,
  i: number,
  quote: Exclude<Quote, null>,
): { i: number; out: string; quote: Quote } {
  let out = ''
  let cursor = i
  while (cursor < text.length) {
    const ch = text[cursor] ?? ''
    out += ch
    if (ch === '\\' && quote !== '`') {
      const next = text[cursor + 1]
      if (next !== undefined) out += next
      cursor += 2
      continue
    }
    cursor += 1
    if (ch === quote) return { i: cursor, out, quote: null }
  }
  return { i: cursor, out, quote }
}

function takePlain(
  text: string,
  i: number,
  quote: Quote,
): { i: number; out: string; quote: Quote; ended: boolean } {
  let out = ''
  let q = quote
  let cursor = i
  while (cursor < text.length) {
    const ch = text[cursor] ?? ''
    if (q) {
      const quoted = takeQuoted(text, cursor, q)
      out += quoted.out
      cursor = quoted.i
      q = quoted.quote
      if (q) break
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      q = ch
      out += ch
      cursor += 1
      continue
    }
    out += ch
    cursor += 1
    if (ch === ';') return { i: cursor, out, quote: null, ended: true }
  }
  return { i: cursor, out, quote: q, ended: false }
}

function takeStrip(
  text: string,
  i: number,
  quote: Quote,
): { i: number; out: string; quote: Quote; ended: boolean } {
  let out = ''
  let q = quote
  let cursor = i
  while (cursor < text.length) {
    const ch = text[cursor] ?? ''
    if (q) {
      const quoted = takeQuoted(text, cursor, q)
      out += quoted.out
      cursor = quoted.i
      q = quoted.quote
      if (q) break
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      q = ch
      out += ch
      cursor += 1
      continue
    }
    const match = DEFINER_RE.exec(text.slice(cursor))
    if (match && (ch === 'D' || ch === 'd')) {
      cursor += match[0].length
      continue
    }
    out += ch
    cursor += 1
    if (ch === ';') return { i: cursor, out, quote: null, ended: true }
  }
  return { i: cursor, out, quote: q, ended: false }
}

function unfinishedDefiner(text: string): string {
  const upper = text.toUpperCase()
  const idx = upper.lastIndexOf('D')
  if (idx < 0) return ''
  const tail = text.slice(idx)
  if (tail.length > 80) return ''
  if ('DEFINER'.startsWith(tail.toUpperCase()) || /^DEFINER\s*=?\s*$/i.test(tail)) return tail
  return ''
}

function pushText(state: DefinerState, text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    if (state.mode === 'start') {
      const decision = decide(text.slice(i))
      if (!decision.ready) {
        state.hold = text.slice(i)
        return out
      }
      state.mode = decision.mode
    }
    const step =
      state.mode === 'strip' ? takeStrip(text, i, state.quote) : takePlain(text, i, state.quote)
    out += step.out
    state.quote = step.quote
    i = step.i
    if (step.ended) state.mode = 'start'
    if (!step.ended) break
  }
  return out
}

/** DDL and /*!50013 / /*!50017 comments lose DEFINER=. INSERT literals are copied through. */
export function pushDefiner(state: DefinerState, chunk: string): string {
  const text = state.hold + chunk
  state.hold = ''
  const out = pushText(state, text)
  if (state.mode !== 'strip' || state.quote) return out
  const tail = unfinishedDefiner(out)
  if (!tail) return out
  state.hold = tail
  return out.slice(0, out.length - tail.length)
}

export function finishDefiner(state: DefinerState): string {
  const tail = state.hold
  state.hold = ''
  if (!tail) return ''
  if (state.mode === 'start') state.mode = modeFor(tail)
  return state.mode === 'strip' ? takeStrip(tail, 0, state.quote).out : tail
}

export function scrubSql(sql: string): string {
  const state = createDefinerState()
  return pushDefiner(state, sql) + finishDefiner(state)
}

export function definerStrip(): Transform {
  const state = createDefinerState()
  const decoder = new StringDecoder('utf8')
  return new Transform({
    transform(chunk: Buffer, _encoding, cb: TransformCallback) {
      cb(
        null,
        pushDefiner(state, decoder.write(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))),
      )
    },
    flush(cb) {
      const tail = pushDefiner(state, decoder.end())
      cb(null, tail + finishDefiner(state))
    },
  })
}
