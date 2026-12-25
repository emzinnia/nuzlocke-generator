import { ApiError } from "./api.ts";
import type { Role } from "./sync.ts";
import { authorization } from "./owner-key.ts";

export type Share = {
  id: string;
  run: string;
  role: Role;
  label: string;
  created: number;
  revoked: number | null;
  // Part of a Soul Link, not a plain view link.
  link?: true;
};
// The partner of a run, and the view secret that opens it.
export type SoulLink = { share: string; partner: string; secret: string; created: number };
export type Invite = { status: "accepted" | "duplicate"; share: Share; secret: string };

// The link a guest opens. Set VITE_SHARE_ORIGIN when guests reach this Mac by
// another address, such as its LAN name.
export function shareLink(secret: string) {
  const origin = import.meta.env.VITE_SHARE_ORIGIN || location.origin;
  return new URL("/#share=" + secret, origin).href;
}

// Read an invite secret from the page address. Anything else is not a guest link.
export function linkedSecret(hash = location.hash) {
  const secret = new URLSearchParams(hash.slice(1)).get("share");
  return secret && /^[\w-]{32}$/.test(secret) ? secret : null;
}

// A Soul Link opens the partner's own editor and asks which run to link.
export function linkUrl(secret: string) {
  return shareLink(secret).replace("#share=", "#link=");
}
export const soulSecret = (hash = location.hash) => linkedSecret(hash.replace(/^#link=/, "#share="));
export const isSoulLink = () => location.hash.startsWith("#link=");

export async function readAccess(runId: string): Promise<{ shares: Share[]; link?: SoulLink }> {
  return request(runId);
}
export async function inviteLink(
  runId: string,
  key: string = crypto.randomUUID(),
): Promise<Invite> {
  return request(runId, { action: "link" }, key);
}
export async function join(
  runId: string,
  secret: string,
): Promise<{ status: "accepted" | "duplicate"; link: SoulLink }> {
  return request(runId, { action: "join", secret }, crypto.randomUUID());
}
export async function listShares(runId: string): Promise<Share[]> {
  return (await request(runId)).shares;
}
export async function invite(
  runId: string,
  role: Role,
  label?: string,
  key: string = crypto.randomUUID(),
): Promise<Invite> {
  return request(runId, { action: "invite", role, label }, key);
}
export async function revoke(
  runId: string,
  share: string,
  key: string = crypto.randomUUID(),
): Promise<{ status: "revoked"; share: Share }> {
  return request(runId, { action: "revoke", share }, key);
}

async function request(runId: string, input?: object, key?: string) {
  const response = await fetch("/api/v1/runs/" + encodeURIComponent(runId) + "/access", {
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
    headers: authorization(),
    ...(input && key
      ? {
          method: "POST",
          headers: {
            ...authorization(),
            "Content-Type": "application/json",
            "Idempotency-Key": key,
          },
          body: JSON.stringify(input),
        }
      : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new ApiError(result.error, response.status);
  return result;
}
