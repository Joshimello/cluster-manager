import * as client from 'openid-client';

// Sign-in through the IGVI identity provider (authentik) using the OpenID Connect
// authorization code flow with PKCE.

export type OidcSettings = Readonly<{
  issuer: URL;
  clientId: string;
  clientSecret: string;
}>;

export type OidcIdentity = Readonly<{
  subject: string;
  username: string;
  displayName: string;
}>;

/** Short-lived values stored in a cookie between the redirect and the callback. */
export type OidcFlowState = Readonly<{
  state: string;
  nonce: string;
  codeVerifier: string;
}>;

export const oidcFlowCookieName = 'cluster_manager_oidc';
export const oidcFlowMaxAgeSeconds = 10 * 60;

export function readOidcSettings(environment = process.env): OidcSettings | null {
  const issuer = environment.OIDC_ISSUER?.trim();
  const clientId = environment.OIDC_CLIENT_ID?.trim();
  const clientSecret = environment.OIDC_CLIENT_SECRET?.trim();
  if (!issuer || !clientId || !clientSecret) return null;
  return { issuer: new URL(issuer), clientId, clientSecret };
}

let cached: { key: string; configuration: Promise<client.Configuration> } | null = null;

async function getConfiguration(settings: OidcSettings): Promise<client.Configuration> {
  const key = `${settings.issuer.href}|${settings.clientId}|${settings.clientSecret}`;
  if (cached?.key !== key) {
    const configuration = client.discovery(
      settings.issuer,
      settings.clientId,
      settings.clientSecret,
      undefined,
      // Plain HTTP is only used by the local development identity provider.
      settings.issuer.protocol === 'http:' ? { execute: [client.allowInsecureRequests] } : undefined
    );
    cached = { key, configuration };
    // Retry discovery on the next sign-in if the identity provider was unreachable.
    configuration.catch(() => {
      if (cached?.configuration === configuration) cached = null;
    });
  }
  return cached.configuration;
}

export function callbackUrl(origin: string): string {
  return new URL('/login/callback', origin).href;
}

export async function beginSignIn(
  settings: OidcSettings,
  origin: string
): Promise<{ url: URL; flow: OidcFlowState }> {
  const configuration = await getConfiguration(settings);
  const flow = {
    state: client.randomState(),
    nonce: client.randomNonce(),
    codeVerifier: client.randomPKCECodeVerifier()
  };
  const url = client.buildAuthorizationUrl(configuration, {
    redirect_uri: callbackUrl(origin),
    scope: 'openid profile email',
    code_challenge: await client.calculatePKCECodeChallenge(flow.codeVerifier),
    code_challenge_method: 'S256',
    state: flow.state,
    nonce: flow.nonce
  });
  return { url, flow };
}

export function parseFlowState(value: string | undefined): OidcFlowState | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { state, nonce, codeVerifier } = parsed as Record<string, unknown>;
    if (typeof state !== 'string' || typeof nonce !== 'string' || typeof codeVerifier !== 'string')
      return null;
    return { state, nonce, codeVerifier };
  } catch {
    return null;
  }
}

function claimString(claims: Record<string, unknown>, name: string): string | null {
  const value = claims[name];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function identityFromClaims(claims: Record<string, unknown>): OidcIdentity {
  const subject = claimString(claims, 'sub');
  if (!subject) throw new Error('The identity provider did not return a subject.');
  const username = claimString(claims, 'preferred_username') ?? subject;
  const displayName = (claimString(claims, 'name') ?? username).replace(/\s+/g, ' ').slice(0, 120);
  return { subject: subject.slice(0, 255), username: username.slice(0, 150), displayName };
}

/** Exchanges the authorization code on the callback URL and returns the verified identity. */
export async function completeSignIn(
  settings: OidcSettings,
  currentUrl: URL,
  flow: OidcFlowState
): Promise<OidcIdentity> {
  const configuration = await getConfiguration(settings);
  const tokens = await client.authorizationCodeGrant(configuration, currentUrl, {
    pkceCodeVerifier: flow.codeVerifier,
    expectedState: flow.state,
    expectedNonce: flow.nonce,
    idTokenExpected: true
  });
  const claims = tokens.claims();
  if (!claims) throw new Error('The identity provider did not return an ID token.');
  return identityFromClaims(claims as Record<string, unknown>);
}
