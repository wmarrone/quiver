import { vi } from 'vitest'

/**
 * Required env for integration tests that exercise `/auth/*` and Cognito-shaped JWTs.
 * Each assignment is a Vitest env stub. `tests/integration/setup.ts` calls
 * `vi.unstubAllEnvs()` after every file so the values do not leak into the next
 * file on the same worker. A file that calls this from `beforeEach` also unstubs
 * in `afterEach`.
 */
const INTEGRATION_AUTH_ENV = {
  NODE_ENV: 'test',
  AWS_REGION: 'us-east-2',
  COGNITO_OAUTH_BASE_URL: 'https://pool.auth.us-east-2.amazoncognito.com',
  COGNITO_USER_POOL_ID: 'us-east-2_xxxx',
  COGNITO_APP_CLIENT_ID: 'testclientid',
  API_PUBLIC_BASE_URL: 'http://127.0.0.1:37541',
  // Supertest speaks plain HTTP. The default Secure cookie is not stored, so the next request is 401.
  // apps/api/.env sets this for local dev and is gitignored, so CI never sees it.
  SESSION_COOKIE_SECURE: 'false',
  SPA_BASE_URL: 'https://app.example.com',
  AUTH_REDIRECT_HOST_ALLOWLIST: 'app.example.com,localhost,localhost:3000,localhost:3001,127.0.0.1',
  SESSION_SECRET: '0'.repeat(32),
  QUIVER_ENV: 'dev',
  APP_FIELDS_KMS_KEY_ARN:
    'arn:aws:kms:us-east-2:828078129782:key/d20e5a13-c2c2-4bb1-a1f0-a1c492fec381',
  // createApp constructs document storage at boot. The name is only checked for presence;
  // these tests never call S3. CI has no apps/api/.env, which is the only other place it is set.
  DOCUMENTS_BUCKET_NAME: 'quiver-integration-documents',
} as const

export function applyIntegrationAuthEnv(): void {
  for (const [key, value] of Object.entries(INTEGRATION_AUTH_ENV)) {
    vi.stubEnv(key, value)
  }
}
