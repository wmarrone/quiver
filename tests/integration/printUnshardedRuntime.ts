import { integrationTestRuntime } from './integrationShardRuntime'

const runtime = integrationTestRuntime()
console.log(`fileParallelism=${String(runtime.fileParallelism)}`)
console.log(`shard=${String(runtime.shard)}`)
console.log(`enforceCoverageThresholds=${String(runtime.enforceCoverageThresholds)}`)
