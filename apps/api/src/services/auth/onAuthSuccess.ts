import type { DataSource } from "typeorm";
import type { VerifiedCognitoIdToken } from "../cognito/types";
import { User } from "../../entities/User";
import { getAuthSystemAuditOrgId } from "../../config/env";
import { writeAuthAudit } from "../audit/writeAuthAudit";

function pickCognitoUsername(claims: Readonly<Record<string, unknown>>): string {
  const u =
    (typeof claims["cognito:username"] === "string" ? claims["cognito:username"] : null) ||
    (typeof claims["username"] === "string" ? claims["username"] : null);
  if (u == null || u.length === 0) {
    throw new Error("ID token is missing a Cognito username claim");
  }
  return u;
}

export type OnAuthSuccessContext = {
  dataSource: DataSource;
  ipAddress: string;
};

export type OnAuthSuccessResult = {
  user: User;
  /** For `REFRESH_TOKEN_AUTH` + `SECRET_HASH` when the app client has a secret. */
  cognitoUsername: string;
  linkedSub: boolean;
};

class CognitoSubConflictError extends Error {
  override readonly name = "CognitoSubConflictError";
  constructor() {
    super("cognito_sub is already bound to a different user");
  }
}

class UserNotProvisionedError extends Error {
  override readonly name = "UserNotProvisionedError";
  constructor() {
    super("User is not provisioned in Quiver (no local row for email)");
  }
}

class UserDeactivatedError extends Error {
  override readonly name = "UserDeactivatedError";
  constructor() {
    super("User is deactivated");
  }
}

/**
 * After ID token verification: resolve local `user`, link `cognito_sub`, and emit audit.
 */
export async function onAuthSuccess(
  token: VerifiedCognitoIdToken,
  ctx: OnAuthSuccessContext,
): Promise<OnAuthSuccessResult> {
  const email =
    token.email == null || token.email.length === 0
      ? null
      : token.email.trim().toLowerCase();
  if (email == null) {
    await writeAuthAudit(ctx.dataSource, {
      action: "LOGIN_FAILURE",
      actorUserId: null,
      actorOrgId: getAuthSystemAuditOrgId(),
      resourceType: "user",
      resourceId: 0,
      details: { reason: "id_token_missing_email" },
      ipAddress: ctx.ipAddress,
    });
    throw new Error("id token missing email claim (required for user lookup)");
  }

  const repo = ctx.dataSource.getRepository(User);
  const user = await repo.findOne({ where: { email } });
  if (user == null) {
    await writeAuthAudit(ctx.dataSource, {
      action: "LOGIN_FAILURE",
      actorUserId: null,
      actorOrgId: getAuthSystemAuditOrgId(),
      resourceType: "user",
      resourceId: 0,
      details: { reason: "user_not_provisioned", email },
      ipAddress: ctx.ipAddress,
    });
    throw new UserNotProvisionedError();
  }

  if (user.deactivatedAt != null) {
    await writeAuthAudit(ctx.dataSource, {
      action: "LOGIN_REJECTED_DEACTIVATED",
      actorUserId: user.id,
      actorOrgId: user.orgId,
      resourceType: "user",
      resourceId: user.id,
      details: {},
      ipAddress: ctx.ipAddress,
    });
    throw new UserDeactivatedError();
  }

  if (user.cognitoSub != null && user.cognitoSub !== token.cognitoSub) {
    await writeAuthAudit(ctx.dataSource, {
      action: "LOGIN_FAILURE",
      actorUserId: user.id,
      actorOrgId: user.orgId,
      resourceType: "user",
      resourceId: user.id,
      details: { reason: "cognito_sub_conflict" },
      ipAddress: ctx.ipAddress,
    });
    throw new CognitoSubConflictError();
  }

  const cognitoUsername = pickCognitoUsername(token.claims as Readonly<Record<string, unknown>>);
  let linkedSub = false;
  if (user.cognitoSub == null) {
    user.cognitoSub = token.cognitoSub;
    await writeAuthAudit(ctx.dataSource, {
      action: "COGNITO_SUB_LINKED",
      actorUserId: user.id,
      actorOrgId: user.orgId,
      resourceType: "user",
      resourceId: user.id,
      details: { cognitoSub: token.cognitoSub },
      ipAddress: ctx.ipAddress,
    });
    linkedSub = true;
  }

  user.lastLoginAt = new Date();
  await repo.save(user);

  await writeAuthAudit(ctx.dataSource, {
    action: "LOGIN_SUCCESS",
    actorUserId: user.id,
    actorOrgId: user.orgId,
    resourceType: "user",
    resourceId: user.id,
    details: { linkedSub },
    ipAddress: ctx.ipAddress,
  });

  return { user, cognitoUsername, linkedSub };
}

export {
  UserDeactivatedError,
  UserNotProvisionedError,
  CognitoSubConflictError,
};
