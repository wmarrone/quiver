import { randomBytes } from 'node:crypto'
import {
  DescribeDBClustersCommand,
  ModifyDBClusterCommand,
  type DBCluster,
  type RDSClient,
} from '@aws-sdk/client-rds'
import { GetSecretValueCommand, type SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { logInfo } from '../log.js'

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

export function generateMasterPassword(bytes: Buffer = randomBytes(24)): string {
  return bytes.toString('base64url')
}

export function passwordIsLive(cluster: DBCluster | undefined): boolean {
  const pending = cluster?.PendingModifiedValues?.MasterUserPassword
  const clear = pending === undefined || pending === null
  return cluster?.Status === 'available' && clear
}

export async function waitUntilPasswordApplied(
  rds: RDSClient,
  clusterId: string,
  sleep: (ms: number) => Promise<void>,
  polls = 60,
): Promise<void> {
  for (let attempt = 0; attempt < polls; attempt += 1) {
    const described = await rds.send(
      new DescribeDBClustersCommand({ DBClusterIdentifier: clusterId }),
    )
    if (passwordIsLive(described.DBClusters?.[0])) return
    if (attempt < polls - 1) await sleep(10_000)
  }
  throw new Error(`password change was not applied after ${polls} polls`)
}

/**
 * IAM: rds:ModifyDBCluster on cluster:quiver-sanitize-* with
 * aws:ResourceTag/quiver:sanitize-clone = true (RdsCloneModifyDelete).
 * The password stays in memory and is never logged.
 */
export async function rotateMasterPassword(
  rds: RDSClient,
  clusterId: string,
  sleep: (ms: number) => Promise<void> = delay,
): Promise<string> {
  const password = generateMasterPassword()
  await rds.send(
    new ModifyDBClusterCommand({
      DBClusterIdentifier: clusterId,
      MasterUserPassword: password,
      ApplyImmediately: true,
    }),
  )
  logInfo('clone password change requested', { clusterId })
  await waitUntilPasswordApplied(rds, clusterId, sleep)
  return password
}

export function isAccessDenied(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'errno' in err &&
    (err as { errno: unknown }).errno === 1045
  )
}

async function attemptConnect<T>(
  connect: () => Promise<T>,
  sleep: (ms: number) => Promise<void>,
  attempt: number,
): Promise<T> {
  try {
    return await connect()
  } catch (err) {
    if (!isAccessDenied(err) || attempt === 7) throw err
    await sleep(10_000)
    return attemptConnect(connect, sleep, attempt + 1)
  }
}

/** Six retries, 10s apart. The 7th errno 1045 throws. Any other error throws immediately. */
export async function connectWithRetry<T>(
  connect: () => Promise<T>,
  sleep: (ms: number) => Promise<void> = delay,
): Promise<T> {
  return attemptConnect(connect, sleep, 1)
}

export async function connectToDescribedEndpoint<T extends { host: string }>(opts: {
  connect: (target: { host: string; password: string }) => Promise<T>
  endpoint: string
  password: string
  sleep?: (ms: number) => Promise<void>
}): Promise<T> {
  const conn = await connectWithRetry(
    () => opts.connect({ host: opts.endpoint, password: opts.password }),
    opts.sleep ?? delay,
  )
  if (conn.host !== opts.endpoint)
    throw new Error('socket host does not equal the described endpoint')
  return conn
}

/** Job role may read only the pepper secret. Prod and test secret names are refused. */
export function assertSecretAllowed(secretId: string): void {
  if (secretId.includes('quiver-prod') || secretId.includes('quiver-test')) {
    throw new Error('refusing GetSecretValue for a prod or test secret')
  }
}

export async function fetchPepper(client: SecretsManagerClient, secretId: string): Promise<string> {
  assertSecretAllowed(secretId)
  const out = await client.send(new GetSecretValueCommand({ SecretId: secretId }))
  if (!out.SecretString) throw new Error('pepper secret is empty')
  return out.SecretString
}
