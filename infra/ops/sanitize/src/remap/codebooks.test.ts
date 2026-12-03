import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  AUDIT_RESOURCE_DOMAINS,
  DOCUMENT_HOST_CODEBOOK,
  EXTERNAL_CREDENTIAL_HOST_CODEBOOK,
} from './codebooks.js'

function source(relative: string): string {
  return readFileSync(join(import.meta.dirname, relative), 'utf8')
}

function hostPairs(text: string): Array<{ code: number; key: string }> {
  const pairs: Array<{ code: number; key: string }> = []
  const pattern = /code:\s*(\d+),[\s\S]*?key:\s*'([^']+)'/g
  for (const match of text.matchAll(pattern)) {
    const code = match[1]
    const key = match[2]
    if (code !== undefined && key !== undefined) pairs.push({ code: Number(code), key })
  }
  return pairs
}

function sourceConstants(root: string, pattern: RegExp): string[] {
  const found = new Set<string>()
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) {
        walk(path)
        continue
      }
      if (!name.endsWith('.ts')) continue
      const text = readFileSync(path, 'utf8')
      for (const match of text.matchAll(pattern)) {
        const literal = match[2]
        if (literal !== undefined) found.add(literal)
      }
    }
  }
  walk(root)
  return [...found]
}

function resourceLiterals(root: string): string[] {
  return sourceConstants(root, /resourceType:\s*(['"])([^'"]+)\1/g)
}

function auditResourceConstants(root: string): string[] {
  return sourceConstants(root, /_AUDIT_RESOURCE\s*=\s*(['"])([^'"]+)\1/g)
}

describe('codebooks stay aligned with source', () => {
  it('includes every document and external-credential host array entry', () => {
    const documents = hostPairs(source('../../../../../packages/types/src/documentHostTypes.ts'))
    const credentials = hostPairs(
      source('../../../../../packages/types/src/externalCredentialHostTypes.ts'),
    )
    expect(documents).toHaveLength(6)
    expect(credentials).toHaveLength(6)
    for (const pair of documents) {
      const expectedDomain = pair.key === 'staff' ? 'user' : pair.key
      expect(DOCUMENT_HOST_CODEBOOK[pair.code]).toBe(expectedDomain)
    }
    for (const pair of credentials)
      expect(EXTERNAL_CREDENTIAL_HOST_CODEBOOK[pair.code]).toBe(pair.key)
    expect(Object.keys(DOCUMENT_HOST_CODEBOOK)).toHaveLength(documents.length)
    expect(Object.keys(EXTERNAL_CREDENTIAL_HOST_CODEBOOK)).toHaveLength(credentials.length)
  })

  it('includes every resourceType literal under apps/api/src', () => {
    const literals = resourceLiterals(join(import.meta.dirname, '../../../../../apps/api/src'))
    expect(literals.length).toBeGreaterThan(0)
    const missing = literals.filter((literal) => AUDIT_RESOURCE_DOMAINS[literal] === undefined)
    expect(missing).toEqual([])
    expect(AUDIT_RESOURCE_DOMAINS.organization).toBe('org')
  })

  it('includes every *_AUDIT_RESOURCE constant under apps/api/src', () => {
    const apiSrc = join(import.meta.dirname, '../../../../../apps/api/src')
    const constants = auditResourceConstants(apiSrc)
    expect(constants).toContain('care_presenter_session')
    const missing = constants.filter((literal) => AUDIT_RESOURCE_DOMAINS[literal] === undefined)
    expect(missing).toEqual([])
  })
})
