const RELEASE = /^(deploying|steady) ([0-9a-f]{40}) (v[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[0-9]+)$/

export interface ParsedRelease {
  state: 'deploying' | 'steady'
  commit: string
  tag: string
}

/** The parameter text, or null when it is missing or not the closed shape. */
export function parseDeployedRelease(text: string | null | undefined): ParsedRelease | null {
  if (text === null || text === undefined) return null
  const match = RELEASE.exec(text)
  if (!match) return null
  return {
    state: match[1] as 'deploying' | 'steady',
    commit: match[2] as string,
    tag: match[3] as string,
  }
}

export function deployedReleaseText(
  state: 'deploying' | 'steady',
  commit: string,
  tag: string,
): string {
  return `${state} ${commit} ${tag}`
}
