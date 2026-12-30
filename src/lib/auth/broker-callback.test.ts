import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { genericOAuth } from "better-auth/plugins";
import { brokerAccountSubject, brokerCallbackPath } from "./broker-callback.server.ts";

const ORIGIN = "http://localhost:8080";
const BROKER = "https://broker.test";
const CALLBACK = `${ORIGIN}/api/auth/oauth2/callback/grok-google`;

function makeAuth(db: Record<string, Record<string, unknown>[]>) {
  return betterAuth({
    baseURL: ORIGIN,
    secret: "test-secret-that-is-long-enough-0123456789",
    database: memoryAdapter(db),
    logger: { disabled: true },
    telemetry: { enabled: false },
    plugins: [
      genericOAuth({
        config: [
          {
            providerId: "grok-google",
            clientId: "client",
            clientSecret: "secret",
            authorizationUrl: `${BROKER}/authorize`,
            tokenUrl: `${BROKER}/token`,
            userInfoUrl: `${BROKER}/userinfo`,
            accountSubject: brokerAccountSubject,
          },
        ],
      }),
      brokerCallbackPath(["grok-google"]),
    ],
  });
}

afterEach(() => mock.restoreAll());

describe("broker OAuth callback", () => {
  it("signs in through the callback path the broker has registered", async () => {
    const db = { user: [], session: [], account: [], verification: [] } as Record<
      string,
      Record<string, unknown>[]
    >;
    const auth = makeAuth(db);

    const start = await auth.api.signInSocial({
      body: { provider: "grok-google", callbackURL: "/done" },
      asResponse: true,
    });
    const authorize = new URL(((await start.json()) as { url: string }).url);
    assert.equal(authorize.searchParams.get("redirect_uri"), CALLBACK);
    const cookie = start.headers
      .getSetCookie()
      .map((c) => c.split(";", 1)[0])
      .join("; ");

    const state = authorize.searchParams.get("state")!;
    const forwarded = await auth.handler(
      new Request(`${CALLBACK}?code=a%2Bb&state=${state}`, { headers: { cookie } }),
    );
    assert.equal(forwarded.status, 302);
    const next = forwarded.headers.get("location")!;
    assert.equal(next, `${ORIGIN}/api/auth/callback/grok-google?code=a%2Bb&state=${state}`);

    let tokenRequest = new URLSearchParams();
    mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === `${BROKER}/token`) {
        tokenRequest = new URLSearchParams(String(init?.body));
        return Response.json({ access_token: "at", token_type: "Bearer" });
      }
      assert.equal(url, `${BROKER}/userinfo`);
      return Response.json({ sub: "broker-user", email: "a@example.com", name: "A" });
    });
    const done = await auth.handler(new Request(next, { headers: { cookie } }));

    assert.equal(done.headers.get("location"), "/done");
    assert.equal(tokenRequest.get("redirect_uri"), CALLBACK);
    assert.equal(tokenRequest.get("code"), "a+b");
    assert.ok(tokenRequest.get("code_verifier"));
    assert.equal(db.account[0]?.accountId, "broker-user");
    assert.equal(db.session.length, 1);
  });
});
