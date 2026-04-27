import { resolveTxt } from 'node:dns/promises'

const DNS_TIMEOUT_MS = 5_000
const DEFAULT_RETRIES = 3

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('DNS resolution timed out')), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      },
    )
  })
}

/**
 * Resolves TXT at `host` and checks whether the expected verification string is present
 * in any record (joined TXT chunks, case-sensitive).
 * 5s timeout, 3 retries (see docs/identity-and-auth-architecture.md §7.2).
 */
export async function verifyAuthDomainTxtRecord(
  host: string,
  expectedValue: string,
  options?: { timeoutMs?: number; retries?: number },
): Promise<{ verified: boolean; observedRecords: string[] }> {
  const timeoutMs = options?.timeoutMs ?? DNS_TIMEOUT_MS
  const retries = options?.retries ?? DEFAULT_RETRIES
  const observed: string[] = []
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      const raw = (await withTimeout(resolveTxt(host), timeoutMs)) as string[][]
      for (const record of raw) {
        const joined = record.join('')
        observed.push(joined)
        if (joined === expectedValue) {
          return { verified: true, observedRecords: observed }
        }
      }
    } catch {
      // retry
    }
  }
  return { verified: false, observedRecords: observed }
}
