import { Buffer } from "node:buffer";
import { timingSafeEqual, webcrypto } from "node:crypto";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const DEFAULT_REDIRECT_URIS = [
  "https://oauth-redirect-sandbox.googleusercontent.com/r/vikatech-lighting",
  "https://oauth-redirect.googleusercontent.com/r/vikatech-lighting",
];
const STATE_TTL_MS = 15 * 60 * 1000;
const CODE_TTL_MS = 5 * 60 * 1000;
const MAX_FORM_BYTES = 32 * 1024;
const AAD_PREFIX = "vikatech-google-home-oauth-bridge:v1:";

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required server setting: ${name}`);
  return value;
}

function config() {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const callbackUrl = process.env.GOOGLE_HOME_OAUTH_CALLBACK_URL?.trim() ||
    (siteUrl ? new URL("/api/google-home/oauth/callback", siteUrl).toString() : "");
  if (!callbackUrl) throw new Error("Set GOOGLE_HOME_OAUTH_CALLBACK_URL or NEXT_PUBLIC_SITE_URL");

  const callback = new URL(callbackUrl);
  const localHttp = callback.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(callback.hostname);
  if ((!localHttp && callback.protocol !== "https:") ||
      callback.pathname !== "/api/google-home/oauth/callback" ||
      callback.search || callback.hash) {
    throw new Error("GOOGLE_HOME_OAUTH_CALLBACK_URL must be the HTTPS OAuth callback URL");
  }

  const supabaseUrl = process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const configuredRedirects = process.env.GOOGLE_HOME_OAUTH_REDIRECT_URIS
    ?.split(",").map((item) => item.trim()).filter(Boolean);

  return {
    clientId: requiredEnv("GOOGLE_HOME_OAUTH_CLIENT_ID"),
    clientSecret: process.env.GOOGLE_HOME_OAUTH_CLIENT_SECRET?.trim() || "",
    bridgeSecret: requiredEnv("GOOGLE_HOME_OAUTH_BRIDGE_SECRET"),
    callbackUrl: callback.toString(),
    supabaseUrl: supabaseUrl ? new URL(supabaseUrl).origin : "",
    supabaseAnonKey: supabaseAnonKey || "",
    redirectUris: new Set(configuredRedirects?.length ? configuredRedirects : DEFAULT_REDIRECT_URIS),
  };
}

function json(body, status = 400, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      Pragma: "no-cache",
      ...extraHeaders,
    },
  });
}

function oauthError(error, description, status = 400) {
  return json({ error, error_description: description }, status);
}

function redirect(url) {
  return new Response(null, {
    status: 302,
    headers: {
      Location: url.toString(),
      "Cache-Control": "no-store, max-age=0",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function b64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

function decodeSecret(value) {
  // The documented setup command produces a standard base64-encoded 32-byte key.
  const bytes = Buffer.from(value, "base64");
  if (bytes.length !== 32) {
    throw new Error("GOOGLE_HOME_OAUTH_BRIDGE_SECRET must be base64 for exactly 32 random bytes");
  }
  return bytes;
}

async function getAesKey(secret) {
  return webcrypto.subtle.importKey(
    "raw",
    decodeSecret(secret),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

async function seal(payload, purpose, secret) {
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await webcrypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(AAD_PREFIX + purpose) },
    await getAesKey(secret),
    encoder.encode(JSON.stringify(payload)),
  );
  return `v1.${b64url(iv)}.${b64url(new Uint8Array(ciphertext))}`;
}

async function unseal(token, purpose, secret) {
  if (typeof token !== "string" || token.length > 8192) throw new Error("Invalid OAuth envelope");
  const [version, ivPart, ciphertextPart, ...rest] = token.split(".");
  if (version !== "v1" || !ivPart || !ciphertextPart || rest.length) {
    throw new Error("Invalid OAuth envelope");
  }
  const plaintext = await webcrypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: Buffer.from(ivPart, "base64url"),
      additionalData: encoder.encode(AAD_PREFIX + purpose),
    },
    await getAesKey(secret),
    Buffer.from(ciphertextPart, "base64url"),
  );
  const value = JSON.parse(decoder.decode(plaintext));
  if (!value || typeof value !== "object" || !Number.isFinite(value.expiresAt) ||
      value.expiresAt < Date.now()) {
    throw new Error("OAuth envelope expired");
  }
  return value;
}

function singleParam(params, name) {
  const values = params.getAll(name);
  if (values.length > 1) throw new Error(`Duplicate ${name}`);
  return values[0] || "";
}

function oauthRedirect(redirectUri, values) {
  const target = new URL(redirectUri);
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && value !== "") target.searchParams.set(name, value);
  }
  return redirect(target);
}

function validateGoogleRedirect(redirectUri, settings) {
  return settings.redirectUris.has(redirectUri);
}

async function createPkcePair() {
  const verifier = b64url(webcrypto.getRandomValues(new Uint8Array(32)));
  const digest = await webcrypto.subtle.digest("SHA-256", encoder.encode(verifier));
  return { verifier, challenge: b64url(new Uint8Array(digest)) };
}

export async function handleGoogleHomeAuthorize(request) {
  let settings;
  try {
    settings = config();
  } catch (error) {
    console.error("Google Home OAuth authorization is not configured", error.message);
    return oauthError("server_error", "Account linking is temporarily unavailable.", 503);
  }

  const params = new URL(request.url).searchParams;
  let clientId;
  let redirectUri;
  let googleState;
  let responseType;
  let scope;
  let nonce;
  let externalChallenge;
  let externalChallengeMethod;
  try {
    clientId = singleParam(params, "client_id");
    redirectUri = singleParam(params, "redirect_uri");
    googleState = singleParam(params, "state");
    responseType = singleParam(params, "response_type");
    scope = singleParam(params, "scope");
    nonce = singleParam(params, "nonce");
    externalChallenge = singleParam(params, "code_challenge");
    externalChallengeMethod = singleParam(params, "code_challenge_method");
  } catch {
    return oauthError("invalid_request", "The authorization request contains duplicate parameters.");
  }

  // Never reflect an unvalidated redirect_uri. Only the two Google callbacks
  // registered for this integration are allowed to receive OAuth responses.
  if (!validateGoogleRedirect(redirectUri, settings)) {
    return oauthError("invalid_request", "The Google redirect URI is not registered.");
  }
  const failToGoogle = (error, description) => oauthRedirect(redirectUri, {
    error,
    error_description: description,
    state: googleState,
  });

  if (clientId !== settings.clientId) {
    return failToGoogle("unauthorized_client", "The OAuth client is not recognized.");
  }
  if (!googleState || googleState.length > 2048) {
    return failToGoogle("invalid_request", "The authorization state is missing or invalid.");
  }
  if (responseType !== "code") {
    return failToGoogle("unsupported_response_type", "Only the authorization code flow is supported.");
  }
  if (externalChallenge && (externalChallengeMethod !== "S256" ||
      !/^[A-Za-z0-9_-]{43}$/.test(externalChallenge))) {
    return failToGoogle("invalid_request", "The PKCE challenge is invalid.");
  }
  if (!externalChallenge && externalChallengeMethod) {
    return failToGoogle("invalid_request", "The PKCE challenge is incomplete.");
  }
  if (scope.length > 1024 || nonce.length > 512) {
    return failToGoogle("invalid_request", "The authorization request is too large.");
  }

  try {
    const { verifier, challenge } = await createPkcePair();
    const state = await seal({
      clientId,
      redirectUri,
      googleState,
      verifier,
      externalChallenge,
      expiresAt: Date.now() + STATE_TTL_MS,
    }, "state", settings.bridgeSecret);

    if (!settings.supabaseUrl) throw new Error("Supabase URL is not configured");
    const supabaseAuthorizeUrl = new URL("/auth/v1/oauth/authorize", settings.supabaseUrl);
    supabaseAuthorizeUrl.searchParams.set("client_id", settings.clientId);
    supabaseAuthorizeUrl.searchParams.set("redirect_uri", settings.callbackUrl);
    supabaseAuthorizeUrl.searchParams.set("response_type", "code");
    supabaseAuthorizeUrl.searchParams.set("code_challenge", challenge);
    supabaseAuthorizeUrl.searchParams.set("code_challenge_method", "S256");
    supabaseAuthorizeUrl.searchParams.set("state", state);
    if (scope) supabaseAuthorizeUrl.searchParams.set("scope", scope);
    if (nonce) supabaseAuthorizeUrl.searchParams.set("nonce", nonce);
    return redirect(supabaseAuthorizeUrl);
  } catch (error) {
    console.error("Could not start Google Home OAuth authorization", error.message);
    return failToGoogle("server_error", "Account linking could not be started.");
  }
}

const ALLOWED_OAUTH_ERRORS = new Set([
  "invalid_request", "unauthorized_client", "access_denied", "unsupported_response_type",
  "invalid_scope", "server_error", "temporarily_unavailable",
]);

export async function handleGoogleHomeCallback(request) {
  let settings;
  try {
    settings = config();
  } catch (error) {
    console.error("Google Home OAuth callback is not configured", error.message);
    return json({ error: "Account linking is temporarily unavailable." }, 503);
  }

  const params = new URL(request.url).searchParams;
  const stateToken = params.get("state") || "";
  if (!stateToken) return json({ error: "OAuth state is missing." }, 400);

  let state;
  try {
    state = await unseal(stateToken, "state", settings.bridgeSecret);
    if (state.clientId !== settings.clientId ||
        !validateGoogleRedirect(state.redirectUri, settings) ||
        typeof state.googleState !== "string" || typeof state.verifier !== "string") {
      throw new Error("OAuth state is invalid");
    }
  } catch {
    return json({ error: "OAuth state is invalid or expired." }, 400);
  }

  const supabaseError = params.get("error");
  if (supabaseError) {
    const errorCode = ALLOWED_OAUTH_ERRORS.has(supabaseError) ? supabaseError : "access_denied";
    return oauthRedirect(state.redirectUri, {
      error: errorCode,
      error_description: "VikaTech account authorization was not completed.",
      state: state.googleState,
    });
  }

  const upstreamCode = params.get("code") || "";
  if (!upstreamCode || upstreamCode.length > 2048) {
    return oauthRedirect(state.redirectUri, {
      error: "server_error",
      error_description: "The authorization server did not return a valid code.",
      state: state.googleState,
    });
  }

  try {
    const googleCode = await seal({
      clientId: state.clientId,
      googleRedirectUri: state.redirectUri,
      googleState: state.googleState,
      externalChallenge: state.externalChallenge || "",
      upstreamCode,
      verifier: state.verifier,
      callbackUrl: settings.callbackUrl,
      expiresAt: Date.now() + CODE_TTL_MS,
    }, "code", settings.bridgeSecret);
    return oauthRedirect(state.redirectUri, { code: googleCode, state: state.googleState });
  } catch (error) {
    console.error("Could not complete Google Home OAuth callback", error.message);
    return oauthRedirect(state.redirectUri, {
      error: "server_error",
      error_description: "Account linking could not be completed.",
      state: state.googleState,
    });
  }
}

function decodeBasicCredentials(header) {
  const match = /^Basic\s+([A-Za-z0-9+/=_-]+)$/i.exec(header || "");
  if (!match) return null;
  try {
    const value = Buffer.from(match[1], "base64").toString("utf8");
    const separator = value.indexOf(":");
    if (separator < 0) return null;
    const decodeFormComponent = (part) => {
      try {
        return decodeURIComponent(part.replace(/\+/g, "%20"));
      } catch {
        return part;
      }
    };
    return {
      clientId: decodeFormComponent(value.slice(0, separator)),
      clientSecret: decodeFormComponent(value.slice(separator + 1)),
    };
  } catch {
    return null;
  }
}

async function readTokenParameters(request) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_FORM_BYTES) throw new Error("Token request is too large");
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_FORM_BYTES) throw new Error("Token request is too large");
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType === "application/x-www-form-urlencoded") return new URLSearchParams(raw);
  if (contentType === "application/json") {
    const value = JSON.parse(raw);
    const params = new URLSearchParams();
    for (const [key, item] of Object.entries(value || {})) {
      if (typeof item === "string") params.set(key, item);
    }
    return params;
  }
  throw new Error("Unsupported token request content type");
}

function credentialsMatch(actual, expected) {
  const actualBytes = Buffer.from(actual || "", "utf8");
  const expectedBytes = Buffer.from(expected || "", "utf8");
  return actualBytes.length === expectedBytes.length &&
    actualBytes.length > 0 && timingSafeEqual(actualBytes, expectedBytes);
}

async function exchangeWithSupabase(settings, params) {
  if (!settings.supabaseUrl || !settings.supabaseAnonKey) {
    throw new Error("Supabase URL and public key are not configured");
  }
  const response = await fetch(new URL("/auth/v1/oauth/token", settings.supabaseUrl), {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      apikey: settings.supabaseAnonKey,
      Accept: "application/json",
    },
    body: params.toString(),
    cache: "no-store",
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  return { response, payload };
}

function tokenResponse(payload, priorRefreshToken = "") {
  if (!payload || typeof payload.access_token !== "string" || !payload.access_token ||
      typeof payload.token_type !== "string" || !Number.isFinite(Number(payload.expires_in))) {
    return null;
  }
  const result = {
    access_token: payload.access_token,
    token_type: payload.token_type,
    expires_in: Number(payload.expires_in),
  };
  const refreshToken = typeof payload.refresh_token === "string" && payload.refresh_token
    ? payload.refresh_token
    : priorRefreshToken;
  if (refreshToken) result.refresh_token = refreshToken;
  if (typeof payload.scope === "string") result.scope = payload.scope;
  if (typeof payload.id_token === "string") result.id_token = payload.id_token;
  return result;
}

export async function handleGoogleHomeToken(request) {
  if (request.method !== "POST") {
    return json({ error: "invalid_request", error_description: "Use POST for token requests." }, 405, {
      Allow: "POST",
    });
  }

  let settings;
  try {
    settings = config();
  } catch (error) {
    console.error("Google Home OAuth token endpoint is not configured", error.message);
    return oauthError("server_error", "Token service is temporarily unavailable.", 503);
  }
  if (!settings.clientSecret) {
    console.error("Google Home OAuth client secret is not configured");
    return oauthError("server_error", "Token service is temporarily unavailable.", 503);
  }

  let params;
  try {
    params = await readTokenParameters(request);
  } catch {
    return oauthError("invalid_request", "The token request is malformed.");
  }

  let fields;
  try {
    fields = Object.fromEntries([
      "client_id", "client_secret", "grant_type", "code", "redirect_uri",
      "code_verifier", "refresh_token",
    ].map((name) => [name, singleParam(params, name)]));
  } catch {
    return oauthError("invalid_request", "The token request contains duplicate parameters.");
  }

  const authorizationHeader = request.headers.get("authorization") || "";
  const basic = decodeBasicCredentials(authorizationHeader);
  if ((authorizationHeader && !basic) || (basic &&
      ((fields.client_id && fields.client_id !== basic.clientId) ||
      (fields.client_secret && !credentialsMatch(fields.client_secret, basic.clientSecret))))) {
    return oauthError("invalid_client", "Client authentication failed.", 401);
  }
  const clientId = basic?.clientId || fields.client_id;
  const clientSecret = basic?.clientSecret || fields.client_secret;
  if (clientId !== settings.clientId || !credentialsMatch(clientSecret, settings.clientSecret)) {
    return oauthError("invalid_client", "Client authentication failed.", 401);
  }

  const grantType = fields.grant_type || "";
  if (grantType === "refresh_token") {
    const refreshToken = fields.refresh_token;
    if (!refreshToken) return oauthError("invalid_request", "The refresh token is required.");
    const upstreamParams = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: settings.clientId,
      client_secret: settings.clientSecret,
    });
    try {
      const { response, payload } = await exchangeWithSupabase(settings, upstreamParams);
      if (!response.ok) {
        console.error("Supabase OAuth refresh failed", response.status);
        const status = response.status >= 500 ? 502 : 400;
        return oauthError(status === 502 ? "server_error" : "invalid_grant",
          status === 502 ? "The token service is temporarily unavailable." : "The refresh token is invalid or expired.", status);
      }
      const safePayload = tokenResponse(payload, refreshToken);
      if (!safePayload) return oauthError("server_error", "The token service returned an invalid response.", 502);
      return json(safePayload, 200);
    } catch (error) {
      console.error("Supabase OAuth refresh could not be reached", error.message);
      return oauthError("server_error", "The token service is temporarily unavailable.", 502);
    }
  }

  if (grantType !== "authorization_code") {
    return oauthError("unsupported_grant_type", "Only authorization_code and refresh_token are supported.");
  }

  const googleCode = fields.code;
  if (!googleCode) return oauthError("invalid_request", "The authorization code is required.");
  let code;
  try {
    code = await unseal(googleCode, "code", settings.bridgeSecret);
  } catch {
    return oauthError("invalid_grant", "The authorization code is invalid or expired.");
  }

  if (code.clientId !== settings.clientId || code.callbackUrl !== settings.callbackUrl ||
      !validateGoogleRedirect(code.googleRedirectUri, settings) ||
      (fields.redirect_uri && fields.redirect_uri !== code.googleRedirectUri)) {
    return oauthError("invalid_grant", "The authorization code is not valid for this request.");
  }

  const googleVerifier = fields.code_verifier;
  if (code.externalChallenge) {
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(googleVerifier)) {
      return oauthError("invalid_grant", "The PKCE verifier is missing or invalid.");
    }
    const digest = await webcrypto.subtle.digest("SHA-256", encoder.encode(googleVerifier));
    if (b64url(new Uint8Array(digest)) !== code.externalChallenge) {
      return oauthError("invalid_grant", "The PKCE verifier does not match the authorization request.");
    }
  }

  const upstreamParams = new URLSearchParams({
    grant_type: "authorization_code",
    code: code.upstreamCode,
    redirect_uri: code.callbackUrl,
    client_id: settings.clientId,
    client_secret: settings.clientSecret,
    code_verifier: code.verifier,
  });
  try {
    const { response, payload } = await exchangeWithSupabase(settings, upstreamParams);
    if (!response.ok) {
      console.error("Supabase OAuth authorization-code exchange failed", response.status);
      const status = response.status >= 500 ? 502 : 400;
      return oauthError(status === 502 ? "server_error" : "invalid_grant",
        status === 502 ? "The token service is temporarily unavailable." : "The authorization code is invalid or expired.", status);
    }
    const safePayload = tokenResponse(payload);
    if (!safePayload) return oauthError("server_error", "The token service returned an invalid response.", 502);
    return json(safePayload, 200);
  } catch (error) {
    console.error("Supabase OAuth token exchange could not be reached", error.message);
    return oauthError("server_error", "The token service is temporarily unavailable.", 502);
  }
}
