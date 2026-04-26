import { createHmac } from "node:crypto";

/**
 * `SECRET_HASH` for Cognito app clients that have a client secret.
 * @see Amazon Cognito — Using the SECRET_HASH in the Amazon Cognito user pools API
 */
export function cognitoSecretHash(username: string, clientId: string, clientSecret: string): string {
  return createHmac("sha256", clientSecret)
    .update(`${username}${clientId}`)
    .digest("base64");
}
