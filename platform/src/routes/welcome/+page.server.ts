import { fail, redirect } from '@sveltejs/kit';

import {
  completeRegistration,
  loadPendingSignIn,
  pendingSignInCookieName
} from '$lib/server/auth/igvi-accounts';
import { createSession, setSessionCookie } from '$lib/server/auth/session';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, locals }) => {
  if (locals.user) redirect(303, '/');
  const token = cookies.get(pendingSignInCookieName);
  const pending = token ? await loadPendingSignIn(token) : null;
  if (!pending) redirect(303, '/login?error=expired');
  return { igviUsername: pending.oidcUsername, displayName: pending.displayName };
};

export const actions: Actions = {
  default: async ({ cookies, request }) => {
    const token = cookies.get(pendingSignInCookieName);
    if (!token) redirect(303, '/login?error=expired');
    const formData = await request.formData();
    const username = String(formData.get('username') ?? '');
    const result = await completeRegistration({
      token,
      username,
      password: String(formData.get('password') ?? ''),
      confirmation: String(formData.get('confirmation') ?? '')
    });
    if ('error' in result) {
      if (result.expired) {
        cookies.delete(pendingSignInCookieName, { path: '/' });
        redirect(303, '/login?error=expired');
      }
      return fail(400, { message: result.error, field: result.field, username });
    }

    cookies.delete(pendingSignInCookieName, { path: '/' });
    const { session, token: sessionToken } = await createSession(result.userId);
    setSessionCookie(cookies, sessionToken, session.expiresAt);
    redirect(303, '/dashboard');
  }
};
