import type { Auth, UserIdentity } from "convex/server";

/**
 * Require a signed-in user. Mirrors the check that removeSite, dismissVuln,
 * reopenVuln and phpVersions.syncAll already use: any authenticated identity
 * is allowed (sign-ups are disabled; accounts come from Central Manager SSO or
 * the password provider). Throws for anonymous callers.
 */
export async function requireUser(ctx: { auth: Auth }): Promise<UserIdentity> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not authenticated");
  return identity;
}
