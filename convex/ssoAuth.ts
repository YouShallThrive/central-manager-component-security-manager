import { isAllowedEmail } from "./access";
/**
 * SSO Credentials provider for component apps.
 * Verifies HMAC-signed tokens from Central Manager and auto-creates/signs-in users.
 */
import { ConvexCredentials } from "@convex-dev/auth/providers/ConvexCredentials";
import { createAccount, retrieveAccount } from "@convex-dev/auth/server";
import type { DataModel } from "./_generated/dataModel";

declare const process: { env: Record<string, string | undefined> };

async function verifyHmac(
  message: string,
  signature: string,
  secret: string,
): Promise<boolean> {
  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const bytes = Uint8Array.from(base64UrlDecode(signature), char =>
      char.charCodeAt(0),
    );
    return await crypto.subtle.verify(
      "HMAC",
      key,
      bytes,
      encoder.encode(message),
    );
  } catch {
    return false;
  }
}

function base64UrlDecode(str: string): string {
  // Restore base64 from base64url
  let b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  return atob(b64);
}

export const SSOCredentials = ConvexCredentials<DataModel>({
  id: "sso",
  authorize: async (params, ctx) => {
    const token = params.token as string;
    if (typeof token !== "string" || !token || token.length > 8192)
      throw new Error("Invalid SSO token");

    const secret = process.env.SECURITY_MANAGER_SSO_SECRET;
    if (!secret) throw new Error("SSO not configured");

    // Parse token: base64url(payload).signature
    const dotIndex = token.indexOf(".");
    if (dotIndex === -1) throw new Error("Invalid SSO token format");

    const payloadB64 = token.substring(0, dotIndex);
    const sig = token.substring(dotIndex + 1);

    // Decode and parse payload
    const payloadStr = base64UrlDecode(payloadB64);
    const payload = JSON.parse(payloadStr);

    // Verify expiry
    if (
      payload.aud !== "security-manager" ||
      typeof payload.exp !== "number" ||
      !Number.isFinite(payload.exp) ||
      Date.now() >= payload.exp ||
      payload.exp > Date.now() + 5 * 60_000
    ) {
      throw new Error("SSO token expired");
    }

    // Verify HMAC signature
    if (!(await verifyHmac(payloadStr, sig, secret))) {
      throw new Error("Invalid SSO token signature");
    }

    const email =
      typeof payload.email === "string"
        ? payload.email.trim().toLowerCase()
        : "";
    const name = payload.name as string;

    if (!isAllowedEmail(email)) throw new Error("Access denied");

    // Try to retrieve existing account, or create new one
    try {
      const existing = await retrieveAccount(ctx, {
        provider: "sso",
        account: {
          id: email,
        },
      });
      return { userId: existing.user._id };
    } catch {
      // Account doesn't exist, create one
    }

    const { user } = await createAccount(ctx, {
      provider: "sso",
      account: {
        id: email,
      },
      profile: {
        email,
        name,
        emailVerificationTime: Date.now(),
      },
      shouldLinkViaEmail: true,
    });

    return { userId: user._id };
  },
});
