import { join, resolve } from 'node:path'

export const MAP_FILE_NAME = 'classification-map.yaml'
export const DETERMINATION_FILE_NAME = 'expert-determination.yaml'

/** The only map and determination the cloud run may read: the two packaged files. */
export function fixedGatePaths(root: string): { mapPath: string; determinationPath: string } {
  return {
    mapPath: join(root, MAP_FILE_NAME),
    determinationPath: join(root, DETERMINATION_FILE_NAME),
  }
}

/**
 * Cloud run only. An environment variable may restate a packaged path, but may not
 * point the gate at another file. A set value that is not the packaged path is refused.
 */
export function resolveFixedGatePaths(
  root: string,
  overrides: { mapPath?: string; determinationPath?: string },
): { mapPath: string; determinationPath: string } {
  const fixed = fixedGatePaths(root)
  if (overrides.mapPath && resolve(overrides.mapPath) !== resolve(fixed.mapPath)) {
    throw new Error('SANITIZE_MAP_PATH must be the packaged map for a cloud run')
  }
  if (
    overrides.determinationPath &&
    resolve(overrides.determinationPath) !== resolve(fixed.determinationPath)
  ) {
    throw new Error(
      'SANITIZE_DETERMINATION_PATH must be the packaged determination for a cloud run',
    )
  }
  return fixed
}
