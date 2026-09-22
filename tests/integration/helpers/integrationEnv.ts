/**
 * Required env for integration tests that exercise `/auth/*` and Cognito-shaped JWTs.
 */
export function applyIntegrationAuthEnv(): void {
  process.env.NODE_ENV = 'test'
  process.env.AWS_REGION = 'us-east-2'
  process.env.COGNITO_OAUTH_BASE_URL = 'https://pool.auth.us-east-2.amazoncognito.com'
  process.env.COGNITO_USER_POOL_ID = 'us-east-2_xxxx'
  process.env.COGNITO_APP_CLIENT_ID = 'testclientid'
  process.env.API_PUBLIC_BASE_URL = 'http://127.0.0.1:37541'
  // Supertest speaks plain HTTP. The default Secure cookie is not stored, so the next request is 401.
  // apps/api/.env sets this for local dev and is gitignored, so CI never sees it.
  process.env.SESSION_COOKIE_SECURE = 'false'
  process.env.SPA_BASE_URL = 'https://app.example.com'
  process.env.AUTH_REDIRECT_HOST_ALLOWLIST =
    'app.example.com,localhost,localhost:3000,localhost:3001,127.0.0.1'
  process.env.SESSION_SECRET = '0'.repeat(32)
  process.env.QUIVER_ENV = 'dev'
  process.env.APP_FIELDS_KMS_KEY_ARN =
    'arn:aws:kms:us-east-2:828078129782:key/d20e5a13-c2c2-4bb1-a1f0-a1c492fec381'
  // createApp constructs document storage at boot. The name is only checked for presence;
  // these tests never call S3. CI has no apps/api/.env, which is the only other place it is set.
  process.env.DOCUMENTS_BUCKET_NAME = 'quiver-integration-documents'
}
