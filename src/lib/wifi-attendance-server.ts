import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function hashSyncToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generateSyncToken(): { token: string; hash: string; preview: string } {
  const token = `hpw_${randomBytes(24).toString("base64url")}`;
  return {
    token,
    hash: hashSyncToken(token),
    preview: `${token.slice(0, 10)}…${token.slice(-4)}`,
  };
}

export function verifySyncTokenHash(rawToken: string | null, expectedHash: string | null): boolean {
  if (!rawToken || !expectedHash) return false;
  const candidate = Buffer.from(hashSyncToken(rawToken), "utf8");
  const expected = Buffer.from(expectedHash, "utf8");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}
