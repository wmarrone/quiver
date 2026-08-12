import type { ApiRequester } from './client.js'
import { fetchBinaryDownload, type BinaryDownload } from './binaryDownload.js'

export type ImportTemplateEntity = 'locations' | 'equipment'

export type { BinaryDownload }

export type OperationalImportApi = {
  downloadTemplate(entity: ImportTemplateEntity, xOrgContext?: string): Promise<BinaryDownload>
  downloadCoworkSkill(xOrgContext?: string): Promise<BinaryDownload>
}

export function createOperationalImportApi(client: ApiRequester): OperationalImportApi {
  return {
    downloadTemplate(entity, xOrgContext) {
      return fetchBinaryDownload(
        client,
        `/api/operational/import/template/${encodeURIComponent(entity)}`,
        `${entity}.template.tsv`,
        xOrgContext,
      )
    },
    downloadCoworkSkill(xOrgContext) {
      return fetchBinaryDownload(
        client,
        '/api/operational/import/cowork-skill',
        'quiver-import-prep.skill',
        xOrgContext,
      )
    },
  }
}
