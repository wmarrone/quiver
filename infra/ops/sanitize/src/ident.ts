/** Schema table and column names. Same rule the baked image schema uses. */
export const SCHEMA_NAME = /^[a-z][a-z0-9_]*$/

export function assertIdent(name: string): string {
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error('unsafe identifier')
  return name
}

export function quoteIdent(name: string): string {
  return `\`${assertIdent(name)}\``
}
