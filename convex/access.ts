import { getAuthSessionId, getAuthUserId } from "@convex-dev/auth/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  internalQuery,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";

declare const process: { env: Record<string, string | undefined> };

// Exact membership, never domain matching. Missing configuration fails closed.
export function isAllowedEmail(email: unknown): email is string {
  if (typeof email !== "string") return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized || normalized.endsWith("@test.local")) return false;
  const allowed = (process.env.SECURITY_MANAGER_ALLOWED_EMAILS ?? "")
    .split(",")
    .map(value => value.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(normalized);
}

export async function authorizeSession(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  const sessionId = await getAuthSessionId(ctx);
  if (!userId || !sessionId) throw new Error("Unauthorized");
  const cutoff = Number(process.env.SECURITY_MANAGER_SESSION_NOT_BEFORE);
  if (!Number.isFinite(cutoff) || cutoff <= 0) throw new Error("Unauthorized");
  const [user, session] = await Promise.all([
    ctx.db.get(userId),
    ctx.db.get(sessionId),
  ]);
  if (
    !user ||
    !isAllowedEmail(user.email) ||
    !user.emailVerificationTime ||
    !session ||
    session.userId !== userId ||
    session.expirationTime <= Date.now() ||
    session._creationTime < cutoff
  ) {
    throw new Error("Unauthorized");
  }
  return userId;
}

export const check = internalQuery({
  args: {},
  handler: async ctx => authorizeSession(ctx),
});

export async function requireAccess(
  ctx: QueryCtx | MutationCtx | ActionCtx,
): Promise<Id<"users">> {
  // Check before even calling an internal query, so anonymous actions have no side effects.
  if (!(await ctx.auth.getUserIdentity())) throw new Error("Unauthorized");
  if ("db" in ctx) return authorizeSession(ctx);
  return ctx.runQuery(internal.access.check, {});
}
