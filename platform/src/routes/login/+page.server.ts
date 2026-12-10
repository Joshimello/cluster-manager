import { fail, redirect } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';

import { readOidcSettings } from '$lib/server/auth/oidc';
import { hashPasswordPair, verifyPassword } from '$lib/server/auth/password';
import { createSession, setSessionCookie } from '$lib/server/auth/session';
import { getDatabase } from '$lib/server/db';
import { users } from '$lib/server/db/schema';
import { allowLoginAttempt } from '$lib/server/security/login-rate-limit';
import { normalizeUsername } from '$lib/server/users/validation';

import type { Actions, PageServerLoad } from './$types';

const errorMessages: Record<string, string> = {
  unavailable: 'IGVI sign-in is not configured on this platform. Contact an administrator.',
  failed: 'Sign-in with IGVI did not complete. Try again.',
  expired: 'The sign-in attempt expired. Try again.',
  inactive: 'This account is disabled. Contact an administrator.'
};

// Compared against when the username is unknown, so both cases take the same time.
const dummyPasswordHash = hashPasswordPair('this password is never accepted').then(
  (hashes) => hashes.passwordHash
);

export const load: PageServerLoad = ({ locals, url }) => {
  if (locals.user) {
    redirect(303, locals.user.mustChangePassword ? '/change-password' : '/dashboard');
  }
  const error = url.searchParams.get('error');
  return {
    configured: readOidcSettings() !== null,
    message: error ? (errorMessages[error] ?? errorMessages.failed) : null
  };
};

export const actions: Actions = {
  // Password sign-in for local accounts: people without an IGVI account, created in the
  // platform or imported from a workstation. IGVI-linked accounts must use IGVI.
  default: async ({ cookies, request, getClientAddress }) => {
    const formData = await request.formData();
    const username = normalizeUsername(String(formData.get('username') ?? ''));
    const password = String(formData.get('password') ?? '');

    if (!allowLoginAttempt(getClientAddress(), username))
      return fail(429, { message: 'Too many sign-in attempts. Try again in a minute.', username });

    if (!username || !password || password.length > 128) {
      return fail(400, { message: 'Enter a valid username and password.', username });
    }

    const [user] = await getDatabase()
      .select({
        id: users.id,
        status: users.status,
        passwordHash: users.passwordHash,
        mustChangePassword: users.mustChangePassword
      })
      .from(users)
      .where(and(eq(users.username, username), isNull(users.oidcSubject), isNull(users.deletedAt)))
      .limit(1);

    const passwordMatches = await verifyPassword(
      user?.passwordHash ?? (await dummyPasswordHash),
      password
    );

    if (!user?.passwordHash || user.status !== 'active' || !passwordMatches) {
      return fail(400, { message: 'The username or password is incorrect.', username });
    }

    const { session, token } = await createSession(user.id);
    setSessionCookie(cookies, token, session.expiresAt);
    redirect(303, user.mustChangePassword ? '/change-password' : '/dashboard');
  }
};
