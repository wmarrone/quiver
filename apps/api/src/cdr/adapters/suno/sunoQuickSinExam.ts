import { isNoahParseRejection } from '@quiver/types'
import { decodeBase64Utf8, isParsedNoahXml, parseNoahXmlToJson } from './sunoNoahXmlDecode'
import type { LoggedNoahParseRejection } from '../noahEs/noahParseRejection'
import { isRecord } from './guards'

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value == null) return []
  return Array.isArray(value) ? value : [value]
}

function parseNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim().length > 0) {
    const n = parseFloat(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/** NOAH QuickSIN XML often stores SNR loss in tenths of a dB (e.g. 145 → 14.5 dB). */
export function quickSinSnrLossToDb(raw: number): number {
  if (raw > 24) return raw / 10
  return raw
}

function listNumberFromLabel(label: unknown, fallback: number): number {
  if (typeof label !== 'string') return fallback
  const match = label.match(/(\d+)/)
  if (match == null) return fallback
  const n = parseInt(match[1]!, 10)
  return Number.isFinite(n) ? n : fallback
}

export type QuickSinListEntry = {
  listNumber: number
  snrLossDb?: number
}

export type QuickSinExamExtract = {
  lists: QuickSinListEntry[]
  material?: string
}

function snrLossFromTrace(trace: Record<string, unknown>): number | undefined {
  const points = trace.Points ?? trace.points
  if (!isRecord(points)) return undefined
  const pointNodes = asArray(points.QuickSIN_Point ?? points.QuickSINPoint ?? points.Point)
  for (const pt of pointNodes) {
    if (!isRecord(pt)) continue
    const raw = parseNum(pt.SNRloss ?? pt.SNRLoss ?? pt.SnrLoss ?? pt.snrLoss)
    if (raw != null) return quickSinSnrLossToDb(raw)
  }
  return undefined
}

export function extractQuickSinFromParsedXml(
  parsed: Record<string, unknown>,
): QuickSinExamExtract | null {
  const quickSinRoot = isRecord(parsed.QuickSIN) ? parsed.QuickSIN : parsed
  const tracesNode = quickSinRoot.Traces ?? quickSinRoot.traces
  if (!isRecord(tracesNode)) return null

  const traces = asArray(tracesNode.QuickSIN_Trace ?? tracesNode.QuickSINTrace)
  if (traces.length === 0) return null

  const lists: QuickSinListEntry[] = []
  let material: string | undefined

  traces.forEach((trace, idx) => {
    if (!isRecord(trace)) return
    const params = trace.Parameters ?? trace.parameters
    const listLabel = isRecord(params) ? (params.List ?? params.list) : null
    const listNumber = listNumberFromLabel(listLabel, idx + 1)
    const snrLossDb = snrLossFromTrace(trace)
    lists.push({ listNumber, ...(snrLossDb != null ? { snrLossDb } : {}) })
    if (material == null && isRecord(params) && typeof params.Material === 'string') {
      material = params.Material
    }
  })

  if (lists.length === 0) return null
  return { lists, material }
}

/** Decode `OtherMeasurementData.Exam` (base64 QuickSIN XML) into list SNR values. */
export function parseQuickSinExamField(examField: string): QuickSinExamExtract | null {
  return parseQuickSinExam(examField).exam
}

export function parseQuickSinExam(examField: string): {
  exam: QuickSinExamExtract | null
  rejection: LoggedNoahParseRejection | null
} {
  const trimmed = examField.trim()
  if (trimmed.length === 0) return { exam: null, rejection: null }
  const decoded = decodeBase64Utf8(trimmed)
  if (isNoahParseRejection(decoded)) return { exam: null, rejection: decoded }
  const parsed = parseNoahXmlToJson(decoded.xml)
  if (!isParsedNoahXml(parsed)) return { exam: null, rejection: parsed }
  return { exam: extractQuickSinFromParsedXml(parsed.document), rejection: null }
}

export function extractQuickSinFromOtherMeasurementData(
  omd: Record<string, unknown>,
  rejections?: LoggedNoahParseRejection[],
): QuickSinExamExtract | null {
  if (typeof omd.Exam === 'string' && omd.Exam.length > 0) {
    const fromExam = parseQuickSinExam(omd.Exam)
    if (fromExam.rejection != null) rejections?.push(fromExam.rejection)
    if (fromExam.exam != null) return fromExam.exam
  }

  const trace = omd.QuickSIN_Trace ?? omd.QuickSINTrace
  if (!isRecord(trace)) return null

  const listsRaw = asArray(trace.List ?? trace.lists)
  if (listsRaw.length === 0) return null

  const lists: QuickSinListEntry[] = listsRaw
    .map((l, idx) => {
      if (!isRecord(l)) return { listNumber: idx + 1 }
      return {
        listNumber: parseNum(l.ListNumber ?? l.listNumber) ?? idx + 1,
        snrLossDb:
          parseNum(l.SNRLoss ?? l.snrLossDb ?? l.SnrLoss) != null
            ? quickSinSnrLossToDb(parseNum(l.SNRLoss ?? l.snrLossDb ?? l.SnrLoss)!)
            : undefined,
      }
    })
    .filter((l) => l != null)

  const material =
    typeof trace.Material === 'string'
      ? trace.Material
      : typeof trace.material === 'string'
        ? trace.material
        : undefined

  return lists.length > 0 ? { lists, material } : null
}
