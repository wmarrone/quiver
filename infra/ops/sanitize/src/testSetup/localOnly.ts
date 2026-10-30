import { assertIntegrationEnv } from '../integrationGuard.js'

// Registered in vitest.integration.config.ts so every integration file runs behind it.
assertIntegrationEnv(process.env)
