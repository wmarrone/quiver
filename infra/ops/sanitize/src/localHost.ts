const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1'])

/** True only for loopback names. A leading-slash socket path is not accepted. */
export function isLocalHost(host: string): boolean {
  return LOCAL_HOSTS.has(host)
}

/** One loopback rule for restore, the dev operator link and local transform mode. */
export function assertLocalHost(host: string): void {
  if (isLocalHost(host)) return
  throw new Error('sanitize refuses a non-local host')
}
