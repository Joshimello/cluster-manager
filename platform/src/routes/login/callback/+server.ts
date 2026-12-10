import { dev } from '$app/environment';
import { redirect } from '@sveltejs/kit';

import {
  createPendingSignIn,
  pendingSignInCookieName,
  resolveSignIn
} from '$lib/server/auth/igvi-accounts';
import {
  completeSignIn,
  oidcFlowCookieName,
  parseFlowState,
  readOidcSettings,
  type OidcIdentity
} from '$lib/server/auth/oidc';
import {
  createSession,
  setSessionCookie,
  shouldUseSecureSessionCookie
} from '$lib/server/auth/session';
import { structuredLog } from '$lib/server/logging';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ cookies, url }) => {
  const settings = readOidcSettings();
  if (!settings) redirect(303, '/login?error=unavailable');
  const flow = parseFlowState(cookies.get(oidcFlowCookieName));
  cookies.delete(oidcFlowCookieName, { path: '/login' });
  if (!flow) redirect(303, '/login?error=expired');
  if (url.searchParams.has('error')) {
    structuredLog('warn', 'auth.oidc_denied', {
      error: url.searchParams.get('error')?.slice(0, 100) ?? null
    });
    redirect(303, '/login?error=failed');
  }

  let identity: OidcIdentity;
  try {
    identity = await completeSignIn(settings, url, flow);
  } catch (error) {
    structuredLog('warn', 'auth.oidc_callback_failed', {
      message: error instanceof Error ? error.message : String(error)
    });
    redirect(303, '/login?error=failed');
  }

  const resolution = await resolveSignIn(identity);
  if (resolution.kind === 'inactive') redirect(303, '/login?error=inactive');
  if (resolution.kind === 'register') {
    const pending = await createPendingSignIn(identity);
    cookies.set(pendingSignInCookieName, pending.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: shouldUseSecureSessionCookie(dev, process.env.ORIGIN),
      path: '/',
      expires: pending.expiresAt
    });
    redirect(303, '/welcome');
  }

  const { session, token } = await createSession(resolution.userId);
  setSessionCookie(cookies, token, session.expiresAt);
  structuredLog('info', 'auth.signed_in', { userId: resolution.userId });
  redirect(303, '/');
};
