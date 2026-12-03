import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { DOCUMENT_MAX_BYTES, documentMaxSizeLabel } from '@quiver/types'
import { CREATE_DATA_FIELDS } from '../../mcp/iwmsWriteCopy'

const repoRoot = path.resolve(process.cwd(), '../..')

async function readRepo(relative: string): Promise<string> {
  return readFile(path.join(repoRoot, relative), 'utf8')
}

describe('QVR-180 copy and neighboring limits', () => {
  it('QVR-180-WEB-01 and QVR-180-DOC-01 derive the visible cap from the constant', async () => {
    expect(DOCUMENT_MAX_BYTES).toBe(100 * 1024 * 1024)
    expect(documentMaxSizeLabel()).toBe('100 MB')
    const web = await readTree(path.join(repoRoot, 'apps/web/src'))
    const mcp = await readRepo('apps/api/src/mcp/iwmsWriteCopy.ts')
    const assistant = await readRepo('docs/assistant-mcp-operations.md')
    const storage = await readRepo('docs/operational-documents-storage.md')
    const combined = [web, mcp, assistant, storage].join('\n')
    expect(combined).not.toMatch(/25 MB/)
    expect(combined).not.toMatch(/25 MiB/)
    expect(CREATE_DATA_FIELDS).toContain(documentMaxSizeLabel())
    expect(assistant).toContain(documentMaxSizeLabel())
    expect(assistant).toContain('1,048,576')
    expect(storage).toContain(documentMaxSizeLabel())
    expect(storage).toContain('1,048,576')
    expect(storage).toContain('2 GiB')
    expect(storage).toContain('20 GiB')
    expect(storage).toContain('The documents router has no PHI access guard.')
  })

  it('QVR-180-API-07 leaves the NOAH and billing body limits alone', async () => {
    const src = await readFile(path.join(process.cwd(), 'src/routes/orgs.ts'), 'utf8')
    expect(src.match(/limit: '10mb'/g)).toHaveLength(2)
    expect(src.match(/limit: '50mb'/g)).toHaveLength(1)
    expect(src).not.toContain('DOCUMENT_MAX_BYTES')
  })

  it('openObjectRead does not buffer the object', async () => {
    const src = await readFile(
      path.join(process.cwd(), 'src/services/documents/DocumentStorageService.ts'),
      'utf8',
    )
    const start = src.indexOf('async openObjectRead')
    const end = src.indexOf('export function createDocumentStorageService')
    expect(start).toBeGreaterThan(0)
    expect(src.slice(start, end)).not.toContain('transformToByteArray')
    expect(src).not.toContain('getObjectBytes')
  })
})

async function readTree(dir: string): Promise<string> {
  const { readdir } = await import('node:fs/promises')
  const entries = await readdir(dir, { withFileTypes: true })
  const parts: string[] = []
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      parts.push(await readTree(full))
    } else if (/\.(ts|tsx|md)$/.test(entry.name)) {
      parts.push(await readFile(full, 'utf8'))
    }
  }
  return parts.join('\n')
}
