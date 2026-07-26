/**
 * Vitest setup file (unit config). Loads env the same way the runtime does,
 * then fails fast if integration tests are enabled against a non-test database.
 * Inert for plain unit runs (QUIVER_INTEGRATION_DB unset).
 */
import 'dotenv/config'
import { assertIntegrationDbSafe } from './integrationDbGuard'

assertIntegrationDbSafe()
