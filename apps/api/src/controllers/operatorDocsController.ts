import fs from 'node:fs/promises'
import type { RequestHandler } from 'express'
import type { OperatorDocDetailResponse, OperatorDocListResponse } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { operatorDocFilePath } from '../operatorDocs/contentPath'
import {
  getOperatorDocBySlug,
  OPERATOR_DOC_GROUPS,
  OPERATOR_DOCS_MANIFEST,
} from '../operatorDocs/manifest'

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

  return { list, getBySlug }
}
