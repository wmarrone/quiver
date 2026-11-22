/** The column a map path starts at: `data.ears[].x` and `data[]` both name `data`. */
export function parentColumn(path: string): string {
  const cut = path.search(/[.[]/)
  return cut === -1 ? path : path.slice(0, cut)
}
