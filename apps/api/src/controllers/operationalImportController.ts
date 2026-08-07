import fs from 'node:fs'
import path from 'node:path'
import type { Request, RequestHandler, Response } from 'express'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import {
  assertIwmsImportContentPresent,
  iwmsImportSkillDir,
  iwmsImportTemplatePath,
} from '../services/operational/importAssetPaths'
import { buildZipBuffer, collectZipEntriesFromDir } from '../util/zipBuffer'

const TEMPLATE_ENTITIES = new Set(['locations', 'equipment'] as const)
type TemplateEntity = 'locations' | 'equipment'

function isTemplateEntity(v: string): v is TemplateEntity {
  return TEMPLATE_ENTITIES.has(v as TemplateEntity)
}

export function createOperationalImportController(): {
  downloadCoworkSkill: RequestHandler
  downloadTemplate: RequestHandler
} {
  return {
    downloadCoworkSkill: async (_req: Request, res: Response) => {
      try {
        assertIwmsImportContentPresent()
        const skillDir = iwmsImportSkillDir()
        const skillMd = path.join(skillDir, 'SKILL.md')
        const referenceDir = path.join(skillDir, 'reference')
        if (!fs.existsSync(skillMd) || !fs.existsSync(referenceDir)) {
          sendProblem(
            res,
            500,
            PROBLEM_TYPES.internalError,
            'Import skill assets not synced',
            'Run pnpm import-schemas:sync to populate content/iwms-import/skill.',
          )
          return
        }

        const entries = [
          { name: 'SKILL.md', data: fs.readFileSync(skillMd) },
          ...collectZipEntriesFromDir(referenceDir, 'reference'),
        ]
        const zip = buildZipBuffer(entries)
        res.status(200)
        res.setHeader('Content-Type', 'application/zip')
        res.setHeader('Content-Disposition', 'attachment; filename="quiver-import-prep.skill"')
        res.setHeader('Content-Length', String(zip.length))
        res.send(zip)
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Failed to build skill zip'
        sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Import skill download failed', message)
      }
    },

    downloadTemplate: async (req: Request, res: Response) => {
      const entity = typeof req.params.entity === 'string' ? req.params.entity : ''
      if (!isTemplateEntity(entity)) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Unknown import template',
          'entity must be locations or equipment',
        )
        return
      }

      try {
        assertIwmsImportContentPresent()
        const filePath = iwmsImportTemplatePath(entity)
        if (!fs.existsSync(filePath)) {
          sendProblem(
            res,
            404,
            PROBLEM_TYPES.notFound,
            'Template not found',
            `Missing ${entity}.template.tsv — run pnpm import-schemas:sync`,
          )
          return
        }
        const body = fs.readFileSync(filePath)
        res.status(200)
        res.setHeader('Content-Type', 'text/tab-separated-values; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${entity}.template.tsv"`)
        res.setHeader('Content-Length', String(body.length))
        res.send(body)
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Failed to read template'
        sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Template download failed', message)
      }
    },
  }
}
