import test from "node:test";
import assert from "node:assert/strict";
import {
  handleGoogleHomeAuthorize,
  handleGoogleHomeCallback,
  handleGoogleHomeToken,
} from "../src/lib/googleHomeOAuthBridge.mjs";

const clientId = "94cee91f-0823-47fb-acd4-f416f56b41c2";
const clientSecret = "test-client-secret-not-a-real-credential";
const callbackUrl = "https://home-automation-mauve-one.vercel.app/api/google-home/oauth/callback";
const googleRedirect = "https://oauth-redirect-sandbox.googleusercontent.com/r/vikatech-lighting";
const bridgeSecret = Buffer.alloc(32, 7).toString("base64");

function setTestEnvironment() {
  Object.assign(process.env, {
    GOOGLE_HOME_OAUTH_CLIENT_ID: clientId,
    GOOGLE_HOME_OAUTH_CLIENT_SECRET: clientSecret,
    GOOGLE_HOME_OAUTH_BRIDGE_SECRET: bridgeSecret,
    GOOGLE_HOME_OAUTH_CALLBACK_URL: callbackUrl,
    GOOGLE_HOME_OAUTH_REDIRECT_URIS: googleRedirect,
    SUPABASE_URL: "https://example-project.supabase.co",
    SUPABASE_ANON_KEY: "test-public-anon-key",
  });
}

function makeAuthorizeUrl(overrides = {}) {
  const url = new URL("https://home-automation-mauve-one.vercel.app/api/google-home/oauth/authorize");
  const values = {
    client_id: clientId,
    redirect_uri: googleRedirect,
    response_type: "code",
    state: "google-state-value-123",
    scope: "openid email",
    ...overrides,
  };
  for (const [key, value] of Object.entries(values)) url.searchParams.set(key, value);
  return new Request(url);
}

function makeFormRequest(fields) {
  return new Request("https://home-automation-mauve-one.vercel.app/api/google-home/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
}

test("Google authorization is bridged through Supabase PKCE, callback and token exchange", async () => {
  setTestEnvironment();
  const originalFetch = globalThis.fetch;
  let firstTokenExchangeBody;
  let redeemed = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    assert.equal(url.href, "https://example-project.supabase.co/auth/v1/oauth/token");
    assert.equal(new Headers(init.headers).get("apikey"), "test-public-anon-key");
    const body = new URLSearchParams(init.body);
    assert.equal(body.get("client_id"), clientId);
    assert.equal(body.get("client_secret"), clientSecret);

    if (body.get("grant_type") === "authorization_code") {
      firstTokenExchangeBody = body;
      if (redeemed) return Response.json({ error: "invalid_grant" }, { status: 400 });
      redeemed = true;
      return Response.json({
        access_token: "supabase-user-access-token",
        refresh_token: "supabase-user-refresh-token",
        token_type: "bearer",
        expires_in: 3600,
        scope: "openid email",
        user: { id: "should-not-be-returned-to-google" },
      });
    }
    if (body.get("grant_type") === "refresh_token") {
      assert.equal(body.get("refresh_token"), "supabase-user-refresh-token");
      return Response.json({
        access_token: "rotated-user-access-token",
        refresh_token: "rotated-user-refresh-token",
        token_type: "bearer",
        expires_in: 3600,
      });
    }
    throw new Error("Unexpected Supabase token grant");
  };

  try {
    const googleAuthorization = await handleGoogleHomeAuthorize(makeAuthorizeUrl());
    assert.equal(googleAuthorization.status, 302);
    const supabaseAuthorizationUrl = new URL(googleAuthorization.headers.get("location"));
    assert.equal(supabaseAuthorizationUrl.origin, "https://example-project.supabase.co");
    assert.equal(supabaseAuthorizationUrl.pathname, "/auth/v1/oauth/authorize");
    assert.equal(supabaseAuthorizationUrl.searchParams.get("redirect_uri"), callbackUrl);
    assert.equal(supabaseAuthorizationUrl.searchParams.get("code_challenge_method"), "S256");
    assert.match(supabaseAuthorizationUrl.searchParams.get("code_challenge"), /^[A-Za-z0-9_-]{43}$/);
    assert.equal(supabaseAuthorizationUrl.searchParams.get("scope"), "openid email");

    const supabaseState = supabaseAuthorizationUrl.searchParams.get("state");
    const callbackRequest = new Request(
      `${callbackUrl}?code=supabase-one-time-authorization-code&state=${encodeURIComponent(supabaseState)}`,
    );
    const callbackResponse = await handleGoogleHomeCallback(callbackRequest);
    assert.equal(callbackResponse.status, 302);
    const googleCallbackUrl = new URL(callbackResponse.headers.get("location"));
    assert.equal(googleCallbackUrl.origin + googleCallbackUrl.pathname, googleRedirect);
    assert.equal(googleCallbackUrl.searchParams.get("state"), "google-state-value-123");
    const wrappedCode = googleCallbackUrl.searchParams.get("code");
    assert.ok(wrappedCode);
    assert.notEqual(wrappedCode, "supabase-one-time-authorization-code");

    const tokenRequest = makeFormRequest({
      grant_type: "authorization_code",
      code: wrappedCode,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: googleRedirect,
    });
    const tokenResponse = await handleGoogleHomeToken(tokenRequest);
    assert.equal(tokenResponse.status, 200);
    assert.match(tokenResponse.headers.get("cache-control"), /no-store/);
    const tokens = await tokenResponse.json();
    assert.deepEqual(tokens, {
      access_token: "supabase-user-access-token",
      token_type: "bearer",
      expires_in: 3600,
      refresh_token: "supabase-user-refresh-token",
      scope: "openid email",
    });
    assert.equal(firstTokenExchangeBody.get("code"), "supabase-one-time-authorization-code");
    assert.equal(firstTokenExchangeBody.get("redirect_uri"), callbackUrl);
    assert.match(firstTokenExchangeBody.get("code_verifier"), /^[A-Za-z0-9_-]{43}$/);

    const replay = await handleGoogleHomeToken(makeFormRequest({
      grant_type: "authorization_code",
      code: wrappedCode,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: googleRedirect,
    }));
    assert.equal(replay.status, 400);
    assert.equal((await replay.json()).error, "invalid_grant");

    const refresh = await handleGoogleHomeToken(makeFormRequest({
      grant_type: "refresh_token",
      refresh_token: "supabase-user-refresh-token",
      client_id: clientId,
      client_secret: clientSecret,
    }));
    assert.equal(refresh.status, 200);
    assert.equal((await refresh.json()).refresh_token, "rotated-user-refresh-token");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("authorization rejects redirect URIs outside the exact Google allowlist", async () => {
  setTestEnvironment();
  const response = await handleGoogleHomeAuthorize(makeAuthorizeUrl({
    redirect_uri: "https://attacker.example/callback",
  }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "invalid_request");
});

test("token endpoint rejects incorrect OAuth client credentials before contacting Supabase", async () => {
  setTestEnvironment();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("Supabase must not be called for invalid client credentials");
  };
  try {
    const response = await handleGoogleHomeToken(makeFormRequest({
      grant_type: "refresh_token",
      refresh_token: "some-token",
      client_id: clientId,
      client_secret: "wrong-secret",
    }));
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error, "invalid_client");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
