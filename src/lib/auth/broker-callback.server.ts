import type { BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";

/**
 * Keep the OAuth callback on `/api/auth/oauth2/callback/<providerId>`.
 *
 * Better Auth 1.7 moved generic OAuth callbacks to `/api/auth/callback/<id>`,
 * but the broker only accepts the old path as `redirect_uri` (see `./preview`).
 * This pins the old path on each broker provider, for both the authorize and
 * the token request, and forwards the callback to the core handler.
 *
 * MUST come after `genericOAuth` in `plugins`, which registers the providers.
 */
export function brokerCallbackPath(providerIds: readonly string[]) {
  return {
    id: "grok-broker-callback",
    init(ctx) {
      for (const provider of ctx.socialProviders) {
        if (providerIds.includes(provider.id)) {
          provider.callbackPath = `/oauth2/callback/${provider.id}`;
        }
      }
    },
    endpoints: {
      brokerOAuthCallback: createAuthEndpoint(
        "/oauth2/callback/:id",
        { method: "GET", metadata: { scope: "http" } },
        async (ctx) => {
          const query = new URL(ctx.request?.url ?? ctx.context.baseURL).search;
          const id = encodeURIComponent(ctx.params.id);
          throw ctx.redirect(`${ctx.context.baseURL}/callback/${id}${query}`);
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}

/**
 * The broker account id: `id`, else the OIDC `sub`. Better Auth 1.7 reads only
 * `id` for providers without a `discoveryUrl`, and a userinfo response has none.
 */
export function brokerAccountSubject({
  profile,
}: {
  profile: { id?: string | number | null; sub?: string | number | null };
}): string | number {
  return profile.id || profile.sub || "";
}
