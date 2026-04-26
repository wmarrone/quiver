import "express-session";

declare module "express-session" {
  interface SessionData {
    /** Cognito-issued refresh token (Plan 04 logout + refresh). */
    cognitoRefreshToken?: string;
    /** `cognito:username` for `REFRESH_TOKEN_AUTH` with confidential clients. */
    cognitoUsername?: string;
  }
}
