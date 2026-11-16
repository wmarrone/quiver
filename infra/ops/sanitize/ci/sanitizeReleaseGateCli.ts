/**
 * Binds one sha- tag to the sanitize-image run that pushed it. ECR, Actions,
 * and the parameter are read here. The decision stays in sanitizeReleaseGate.
 * The parameter value is not printed.
 */

import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { DescribeImagesCommand, ECRClient } from '@aws-sdk/client-ecr'
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm'
import { DEPLOYED_RELEASE_PARAMETER } from '../src/pin/targets.js'
import { parseDeployedRelease } from '../src/pin/deployedRelease.js'
import {
  annotatedTagMessage,
  bindListedImages,
  decideRelease,
  imageIdentity,
  markerPresent,
  releaseLookup,
  type ActionsAttempt,
  type ReleasedImage,
} from './sanitizeReleaseGate.js'

const RECOVERY = 'workflow_dispatch sanitize-image on master and tag that HEAD'

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`missing_${name}`)
  return value
}

function errorName(error: unknown): string {
  if (typeof error !== 'object' || error === null || !('name' in error)) return ''
  const name = (error as { name?: unknown }).name
  return typeof name === 'string' ? name : ''
}

function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function gh(path: string): unknown {
  const text = execFileSync('gh', ['api', '--paginate', '--slurp', path], { encoding: 'utf8' })
  return JSON.parse(text)
}

function repositoryUri(name: string): string {
  const text = execFileSync(
    'aws',
    [
      'ecr',
      'describe-repositories',
      '--repository-names',
      name,
      '--query',
      'repositories[0].repositoryUri',
      '--output',
      'text',
    ],
    { encoding: 'utf8' },
  )
  const uri = text.trim()
  if (!uri || uri === 'None') throw new Error('repository_missing')
  return uri
}

function inspect(ref: string): unknown | null {
  try {
    const text = execFileSync(
      'docker',
      ['buildx', 'imagetools', 'inspect', ref, '--format', '{{json .}}'],
      { encoding: 'utf8' },
    )
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

async function listImages(repositoryName: string): Promise<Map<string, string[]> | 'error'> {
  const client = new ECRClient({ region: required('AWS_REGION') })
  const images = new Map<string, string[]>()
  let token: string | undefined
  try {
    do {
      const page = await client.send(
        new DescribeImagesCommand({
          repositoryName,
          maxResults: 100,
          nextToken: token,
        }),
      )
      for (const detail of page.imageDetails ?? []) {
        if (!detail.imageDigest) continue
        const tags = images.get(detail.imageDigest) ?? []
        images.set(detail.imageDigest, [...tags, ...(detail.imageTags ?? [])])
      }
      token = page.nextToken
    } while (token)
    return images
  } catch {
    return 'error'
  }
}

function loadAttempt(repository: string, runId: number, attempt: number): ActionsAttempt | 'error' {
  try {
    const pages = gh(`/repos/${repository}/actions/runs/${runId}/attempts/${attempt}`)
    const first = Array.isArray(pages) ? pages[0] : pages
    const run = record(first) ?? {}
    const jobPages = gh(
      `/repos/${repository}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100`,
    )
    const jobs: { name: string; conclusion: string | null }[] = []
    for (const page of Array.isArray(jobPages) ? jobPages : [jobPages]) {
      const list = record(page)?.jobs
      if (!Array.isArray(list)) continue
      for (const item of list) {
        const job = record(item)
        if (!job) continue
        jobs.push({
          name: typeof job.name === 'string' ? job.name : '',
          conclusion: typeof job.conclusion === 'string' ? job.conclusion : null,
        })
      }
    }
    return {
      path: typeof run.path === 'string' ? run.path : '',
      headSha: typeof run.head_sha === 'string' ? run.head_sha : '',
      branch: typeof run.head_branch === 'string' ? run.head_branch : '',
      event: typeof run.event === 'string' ? run.event : '',
      jobs,
    }
  } catch {
    return 'error'
  }
}

async function deployedValue(): Promise<string | null | 'error'> {
  const client = new SSMClient({ region: required('AWS_REGION') })
  try {
    const out = await client.send(new GetParameterCommand({ Name: DEPLOYED_RELEASE_PARAMETER }))
    return out.Parameter?.Value ?? null
  } catch (error) {
    if (errorName(error) === 'ParameterNotFound') return null
    return 'error'
  }
}

function tagMessage(
  tag: string,
  commit: string,
): { ok: true; message: string } | { ok: false; reason: string } {
  try {
    const kind = execFileSync('git', ['cat-file', '-t', tag], { encoding: 'utf8' }).trim()
    const peeled = execFileSync('git', ['rev-parse', `${tag}^{commit}`], {
      encoding: 'utf8',
    }).trim()
    const objectText = execFileSync('git', ['cat-file', '-p', tag], { encoding: 'utf8' })
    return annotatedTagMessage(kind, peeled, commit, objectText)
  } catch {
    return { ok: false, reason: 'lightweight_tag' }
  }
}

function ancestry(release: string, deployed: string): number {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', release, deployed], { stdio: 'ignore' })
    return 0
  } catch (error) {
    const status = (error as { status?: number }).status
    return typeof status === 'number' ? status : 2
  }
}

function takeListed(
  repositoryName: string,
  repository: 'test' | 'prod',
  listed: Map<string, string[]>,
  commit: string,
): ReturnType<typeof bindListedImages> {
  const uri = repositoryUri(repositoryName)
  return bindListedImages({
    commit,
    repository,
    listed: [...listed].map(([digest, tags]) => ({ digest, tags })),
    inspect: (digest) => imageIdentity(inspect(`${uri}@${digest}`)),
  })
}

async function main(): Promise<void> {
  const commit = required('SANITIZE_COMMIT')
  const tag = required('SANITIZE_TAG')
  const repository = required('GITHUB_REPOSITORY')
  const tagged = tagMessage(tag, commit)
  if (!tagged.ok) {
    process.stderr.write(`${tagged.reason}\n`)
    process.exit(1)
  }
  const testListed = await listImages('quiver-sanitize-test')
  const prodListed = await listImages('quiver-sanitize')
  const images: ReleasedImage[] = []
  const attempts: Record<string, ActionsAttempt | 'error'> = {}
  if (testListed !== 'error') {
    const bound = takeListed('quiver-sanitize-test', 'test', testListed, commit)
    images.push(...bound.images)
    for (const run of bound.runs) {
      const key = `${run.runId}.${run.attempt}`
      attempts[key] ??= loadAttempt(repository, run.runId, run.attempt)
    }
  }
  if (prodListed !== 'error') {
    images.push(...takeListed('quiver-sanitize', 'prod', prodListed, commit).images)
  }
  const lookup = releaseLookup({
    test: testListed === 'error' ? 'error' : 'ok',
    prod: prodListed === 'error' ? 'error' : 'ok',
    images,
  })
  const deployed = await deployedValue()
  let ancestryExit: number | null = null
  if (markerPresent(tagged.message) && typeof deployed === 'string') {
    const parsed = parseDeployedRelease(deployed)
    if (parsed) ancestryExit = ancestry(commit, parsed.commit)
  }
  const result = decideRelease({
    commit,
    lookup,
    images,
    attempts,
    tagMessage: tagged.message,
    deployed,
    ancestryExit,
  })
  if (!result.ok) {
    process.stderr.write(`${result.reason}\n`)
    if (result.reason === 'no_image') process.stderr.write(`${RECOVERY}\n`)
    process.exit(1)
  }
  const output = process.env.GITHUB_OUTPUT
  const source = result.rollback ? '' : result.source
  const lines = `digest=${result.digest ?? ''}\nrollback=${result.rollback ? 'true' : 'false'}\nsource=${source}\n`
  if (output) appendFileSync(output, lines)
  else process.stdout.write(lines)
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'verify_failed'
  process.stderr.write(`${message}\n`)
  process.exit(1)
})
