/**
 * The API job writes the deployed-release parameter. The pin job only reads
 * it, then creates missing tags. A refusal makes zero imagetools creates.
 * The parameter value is not printed.
 */

import { execFileSync } from 'node:child_process'
import { DescribeImagesCommand, ECRClient } from '@aws-sdk/client-ecr'
import {
  DescribeServicesCommand,
  DescribeTaskDefinitionCommand,
  ECSClient,
} from '@aws-sdk/client-ecs'
import { GetParameterCommand, PutParameterCommand, SSMClient } from '@aws-sdk/client-ssm'
import { DEPLOYED_RELEASE_PARAMETER } from '../src/pin/targets.js'
import type { SteadyDeployment } from '../src/pin/steadyWrite.js'
import {
  pinRelease,
  steadyReleaseDecision,
  writeDeploying,
  writeSteady,
} from './sanitizeDeployedRelease.js'
import {
  assertDigest,
  imageIdentity,
  sourceRepository,
  type ExistingTag,
} from './sanitizeReleaseGate.js'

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

function region(): string {
  return required('AWS_REGION')
}

function ssm(): SSMClient {
  return new SSMClient({ region: region() })
}

async function readParameter(): Promise<string | null> {
  const out = await ssm().send(new GetParameterCommand({ Name: DEPLOYED_RELEASE_PARAMETER }))
  return out.Parameter?.Value ?? null
}

async function readParameterOrError(): Promise<string | null | 'error'> {
  try {
    return await readParameter()
  } catch (error) {
    if (errorName(error) === 'ParameterNotFound') return null
    return 'error'
  }
}

async function putParameter(value: string): Promise<void> {
  await ssm().send(
    new PutParameterCommand({
      Name: DEPLOYED_RELEASE_PARAMETER,
      Value: value,
      Type: 'String',
      Overwrite: true,
    }),
  )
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

function inspectedDigest(raw: unknown): string | null {
  const identity = imageIdentity(raw)
  if (identity.digest) return identity.digest
  const root = record(raw)
  if (typeof root?.name === 'string' && root.name.includes('@sha256:')) {
    return root.name.slice(root.name.lastIndexOf('@') + 1)
  }
  return null
}

async function existingTag(tag: string): Promise<ExistingTag> {
  const client = new ECRClient({ region: region() })
  try {
    const out = await client.send(
      new DescribeImagesCommand({
        repositoryName: 'quiver-sanitize',
        imageIds: [{ imageTag: tag }],
      }),
    )
    return { tag, digest: out.imageDetails?.[0]?.imageDigest ?? null }
  } catch (error) {
    if (errorName(error) === 'ImageNotFoundException') return { tag, digest: null }
    throw error
  }
}

function createTag(digest: string, tag: string): Promise<void> {
  const name = sourceRepository(required('SANITIZE_IMAGE_SOURCE'))
  if (!name) throw new Error('image_source')
  const source = `${repositoryUri(name)}@${digest}`
  const destination = `${repositoryUri('quiver-sanitize')}:${tag}`
  execFileSync('docker', ['buildx', 'imagetools', 'create', '-t', destination, source], {
    stdio: 'inherit',
  })
  const text = execFileSync(
    'docker',
    ['buildx', 'imagetools', 'inspect', destination, '--format', '{{json .}}'],
    { encoding: 'utf8' },
  )
  const seen = inspectedDigest(JSON.parse(text) as unknown)
  if (seen !== digest) throw new Error('digest_mismatch')
  return Promise.resolve()
}

async function steadyDeployment(): Promise<SteadyDeployment | null> {
  const cluster = required('SANITIZE_ECS_CLUSTER')
  const service = required('SANITIZE_ECS_SERVICE')
  const client = new ECSClient({ region: region() })
  const described = await client.send(new DescribeServicesCommand({ cluster, services: [service] }))
  const deployments = described.services?.[0]?.deployments ?? []
  if (deployments.length !== 1) return null
  const deployment = deployments[0]
  const taskDefinition = deployment?.taskDefinition ?? ''
  if (!taskDefinition) return null
  const task = await client.send(new DescribeTaskDefinitionCommand({ taskDefinition }))
  const containers = task.taskDefinition?.containerDefinitions ?? []
  const env = containers.flatMap((container) => container.environment ?? [])
  const commit = env.find((item) => item.name === 'QUIVER_COMMIT_SHA')?.value ?? ''
  return {
    status: deployment?.status ?? '',
    rollout: deployment?.rolloutState ?? '',
    taskDefinition,
    quiverCommitSha: commit,
  }
}

async function main(): Promise<void> {
  const action = required('SANITIZE_RELEASE_ACTION')
  const commit = required('SANITIZE_COMMIT')
  const tag = required('SANITIZE_TAG')
  if (action === 'deploying') {
    const result = await writeDeploying(
      {
        get: async () => {
          try {
            return await readParameter()
          } catch (error) {
            if (errorName(error) === 'ParameterNotFound') return null
            throw error
          }
        },
        put: putParameter,
      },
      commit,
      tag,
    )
    if (!result.ok) throw new Error(result.reason)
    process.stdout.write(result.wrote ? 'wrote\n' : 'unchanged\n')
    return
  }
  if (action === 'steady') {
    const appliedRevision = required('SANITIZE_APPLIED_REVISION')
    const live = await steadyDeployment()
    const result = await writeSteady(
      {
        get: async () => readParameter(),
        put: putParameter,
      },
      commit,
      tag,
      appliedRevision,
      live,
    )
    if (!result.ok) throw new Error(result.reason)
    process.stdout.write(result.wrote ? 'wrote\n' : 'unchanged\n')
    return
  }
  if (action === 'check') {
    const decision = steadyReleaseDecision(await readParameterOrError(), commit, tag)
    if (!decision.ok) throw new Error(decision.reason)
    process.stdout.write('steady\n')
    return
  }
  if (action === 'promote') {
    const digest = assertDigest(required('SANITIZE_DIGEST'))
    const result = await pinRelease(
      {
        get: readParameterOrError,
        existingTags: async () => [await existingTag(tag), await existingTag(`pinned-${commit}`)],
        createTag: (item) => createTag(digest, item),
        put: async () => {
          throw new Error('put_forbidden')
        },
      },
      { commit, tag, verifiedDigest: digest },
    )
    if (!result.ok) throw new Error(result.reason)
    process.stdout.write(
      result.created.length === 0 ? 'skip\n' : `created ${result.created.join(' ')}\n`,
    )
    return
  }
  throw new Error('release_action')
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'release_failed'
  process.stderr.write(`${message}\n`)
  process.exit(1)
})
