/**
 * Studio actor identity.
 *
 * Studio is a single-owner application. Cloudflare Access authenticates the
 * request at the edge and the Worker only accepts one hostname, so the API
 * does not verify identity again and records a fixed actor instead.
 */

export type AuthenticatedActor = {
  id: string;
  email: string | null;
};

export const STUDIO_ACTOR: AuthenticatedActor = {
  id: "owner",
  email: null,
};
