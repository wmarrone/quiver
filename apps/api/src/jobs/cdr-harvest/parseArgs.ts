function readFlagValue(argv: readonly string[], name: string): string | undefined {
  const eqPrefix = `${name}=`
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === name) {
      return argv[i + 1]
    }
    if (arg.startsWith(eqPrefix)) {
      return arg.slice(eqPrefix.length)
    }
  }
  return undefined
}

export type CdrHarvestCliArgs = {
  dryRun: boolean
  orgRaw: string | undefined
  /** Strictly CLI `--visit-window` only; zero env var alias (BH247P-5). */
  visitWindow: boolean
}

export function parseCdrHarvestArgs(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): CdrHarvestCliArgs {
  const envOrg = env.CDR_HARVEST_ORG
  const envDry =
    env.CDR_HARVEST_DRY_RUN != null &&
    env.CDR_HARVEST_DRY_RUN.length > 0 &&
    env.CDR_HARVEST_DRY_RUN.toLowerCase() !== 'false' &&
    env.CDR_HARVEST_DRY_RUN !== '0'
  return {
    dryRun: argv.includes('--dry-run') || envDry,
    orgRaw:
      readFlagValue(argv, '--org') ?? (envOrg != null && envOrg.length > 0 ? envOrg : undefined),
    visitWindow: argv.includes('--visit-window'),
  }
}
