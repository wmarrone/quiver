import fs from 'node:fs/promises'
import type { RequestHandler } from 'express'
import {
  operatorDocsSearchQuerySchema,
  type OperatorDocDetailResponse,
  type OperatorDocListResponse,
  type OperatorDocSearchHit,
  type OperatorDocsSearchResponse,
} from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseQuery } from '../util/zodBody'
import { operatorDocFilePath } from '../operatorDocs/contentPath'
import {
  getOperatorDocBySlug,
  OPERATOR_DOC_GROUPS,
  OPERATOR_DOCS_MANIFEST,
} from '../operatorDocs/manifest'

const MAX_SNIPPET_LEN = 220

function buildSnippet(markdown: string, queryLower: string): string {
  const collapsed = markdown.replace(/\s+/g, ' ').trim()
  const idx = collapsed.toLowerCase().indexOf(queryLower)
  if (idx < 0) {
    return collapsed.slice(0, MAX_SNIPPET_LEN)
  }
  const start = Math.max(0, idx - 60)
  const end = Math.min(collapsed.length, start + MAX_SNIPPET_LEN)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < collapsed.length ? '…' : ''
  return `${prefix}${collapsed.slice(start, end).trim()}${suffix}`
}

export function createOperatorDocsController() {
  const list: RequestHandler = (_req, res) => {
    const body: OperatorDocListResponse = {
      items: OPERATOR_DOCS_MANIFEST.map((e) => ({
        slug: e.slug,
        title: e.title,
        group: e.group,
      })),
      groups: OPERATOR_DOC_GROUPS.map((g) => ({ key: g.key, label: g.label })),
    }
    res.status(200).json(body)
  }

  const search: RequestHandler = async (req, res) => {
    const parsed = parseQuery(req.query, operatorDocsSearchQuerySchema)
    if (!parsed.ok) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsed.message)
      return
    }
    const q = parsed.value.q
    const qLower = q.toLowerCase()
    const hits: Array<{ score: number; hit: OperatorDocSearchHit }> = []

    for (const entry of OPERATOR_DOCS_MANIFEST) {
      const titleMatch = entry.title.toLowerCase().includes(qLower)
      let markdown = ''
      try {
        markdown = await fs.readFile(operatorDocFilePath(entry.slug), 'utf8')
      } catch {
        // Missing synced file — still allow title matches if any.
      }
      const contentMatch = markdown.toLowerCase().includes(qLower)
      if (!titleMatch && !contentMatch) continue
      const score = (titleMatch ? 2 : 0) + (contentMatch ? 1 : 0)
      hits.push({
        score,
        hit: {
          slug: entry.slug,
          title: entry.title,
          group: entry.group,
          snippet: buildSnippet(markdown || entry.title, qLower),
        },
      })
    }

    hits.sort((a, b) => b.score - a.score || a.hit.title.localeCompare(b.hit.title))
    const body: OperatorDocsSearchResponse = {
      query: q,
      items: hits.slice(0, parsed.value.limit).map((x) => x.hit),
    }
    res.status(200).json(body)
  }

  const getBySlug: RequestHandler = async (req, res) => {
    const slug = typeof req.params.slug === 'string' ? req.params.slug : ''
    const entry = getOperatorDocBySlug(slug)
    if (entry == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Documentation not found')
      return
    }
    let markdown: string
    try {
      markdown = await fs.readFile(operatorDocFilePath(entry.slug), 'utf8')
    } catch {
      sendProblem(
        res,
        500,
        PROBLEM_TYPES.internalError,
        'Documentation content unavailable',
        'Synced content is missing. Run pnpm docs:sync in apps/api.',
      )
      return
    }
    const body: OperatorDocDetailResponse = {
      slug: entry.slug,
      title: entry.title,
      group: entry.group,
      markdown,
    }
    res.status(200).json(body)
  }

  return { list, search, getBySlug }
}
