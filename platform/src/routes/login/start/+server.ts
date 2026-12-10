import { dev } from '$app/environment';
import { redirect } from '@sveltejs/kit';

import {
  beginSignIn,
  oidcFlowCookieName,
  oidcFlowMaxAgeSeconds,
  readOidcSettings
} from '$lib/server/auth/oidc';
import { shouldUseSecureSessionCookie } from '$lib/server/auth/session';
import { structuredLog } from '$lib/server/logging';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ cookies, locals, url }) => {
  if (locals.user) redirect(303, '/');
  const settings = readOidcSettings();
  if (!settings) redirect(303, '/login?error=unavailable');

  let authorizationUrl: URL;
  try {
    const { url: target, flow } = await beginSignIn(settings, url.origin);
    cookies.set(oidcFlowCookieName, JSON.stringify(flow), {
      httpOnly: true,
      // The identity provider returns with a top-level GET, which Lax cookies allow.
      sameSite: 'lax',
      secure: shouldUseSecureSessionCookie(dev, process.env.ORIGIN),
      path: '/login',
      maxAge: oidcFlowMaxAgeSeconds
    });
    authorizationUrl = target;
  } catch (error) {
    structuredLog('error', 'auth.oidc_discovery_failed', {
      message: error instanceof Error ? error.message : String(error)
    });
    redirect(303, '/login?error=failed');
  }
  redirect(302, authorizationUrl.href);
};
