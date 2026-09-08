import { createHash } from 'node:crypto'

/** Unique stand-in for (bucket, key, version). InnoDB cannot unique-index a 1024-char S3 key. */
export function inboundDropFingerprint(
  bucket: string,
  key: string,
  versionId: string,
): string {
  return createHash('sha256').update(`${bucket}\n${key}\n${versionId}`, 'utf8').digest('hex')
}
