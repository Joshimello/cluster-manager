import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';

import { recordAudit } from '$lib/server/audit';
import { getDatabase } from '$lib/server/db';
import { pendingSignIns, users } from '$lib/server/db/schema';
import { lockUserAdministration } from '$lib/server/deletion';
import {
  allocatePosixIdentity,
  PosixIdentityPoolExhaustedError
} from '$lib/server/users/posix-identity';
import { normalizeUsername, validateChosenUsername } from '$lib/server/users/validation';

import type { OidcIdentity } from './oidc';
import { hashSshPassword, validatePassword } from './password';

export const pendingSignInCookieName = 'cluster_manager_pending_sign_in';
export const pendingSignInDurationMilliseconds = 30 * 60 * 1000;

type Database = ReturnType<typeof getDatabase>;

export type SignInResolution =
  { kind: 'user'; userId: string } | { kind: 'register' } | { kind: 'inactive' };

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Finds the platform account linked to a verified IGVI identity. */
export async function resolveSignIn(
  identity: OidcIdentity,
  database: Database = getDatabase()
): Promise<SignInResolution> {
  const [linked] = await database
    .select({
      id: users.id,
      status: users.status,
      displayName: users.displayName,
      oidcUsername: users.oidcUsername
    })
    .from(users)
    .where(and(eq(users.oidcSubject, identity.subject), isNull(users.deletedAt)))
    .limit(1);
  if (!linked) return { kind: 'register' };
  if (linked.status !== 'active') return { kind: 'inactive' };
  if (linked.displayName !== identity.displayName || linked.oidcUsername !== identity.username)
    await database
      .update(users)
      .set({
        displayName: identity.displayName,
        oidcUsername: identity.username,
        updatedAt: new Date()
      })
      .where(eq(users.id, linked.id));
  return { kind: 'user', userId: linked.id };
}

/** Remembers a verified identity while its owner chooses a username and SSH password. */
export async function createPendingSignIn(
  identity: OidcIdentity,
  database: Database = getDatabase(),
  now = new Date()
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + pendingSignInDurationMilliseconds);
  await database.insert(pendingSignIns).values({
    tokenHash: hashToken(token),
    oidcSubject: identity.subject,
    oidcUsername: identity.username,
    displayName: identity.displayName,
    expiresAt
  });
  return { token, expiresAt };
}

export async function loadPendingSignIn(
  token: string,
  database: Database = getDatabase(),
  now = new Date()
) {
  const [pending] = await database
    .select({
      oidcUsername: pendingSignIns.oidcUsername,
      displayName: pendingSignIns.displayName
    })
    .from(pendingSignIns)
    .where(and(eq(pendingSignIns.tokenHash, hashToken(token)), gt(pendingSignIns.expiresAt, now)))
    .limit(1);
  return pending ?? null;
}

export type RegistrationResult =
  { userId: string } | { error: string; field?: 'username' | 'password'; expired?: boolean };

function isUniqueViolation(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 3; depth += 1) {
    if (typeof current !== 'object' || current === null) return false;
    if ('code' in current && current.code === '23505') return true;
    current = 'cause' in current ? current.cause : null;
  }
  return false;
}

/** Creates the account for a pending sign-in with the chosen username and SSH password. */
export async function completeRegistration(
  input: { token: string; username: string; password: string; confirmation: string },
  database: Database = getDatabase(),
  now = new Date()
): Promise<RegistrationResult> {
  const username = normalizeUsername(input.username);
  const usernameError = validateChosenUsername(username);
  if (usernameError) return { error: usernameError, field: 'username' };
  const passwordError = validatePassword(input.password);
  if (passwordError) return { error: passwordError, field: 'password' };
  if (input.password !== input.confirmation)
    return { error: 'Password and confirmation do not match.', field: 'password' };
  const { linuxPasswordHash } = hashSshPassword(input.password);

  try {
    return await database.transaction(async (transaction) => {
      await lockUserAdministration(transaction);
      const [pending] = await transaction
        .select()
        .from(pendingSignIns)
        .where(eq(pendingSignIns.tokenHash, hashToken(input.token)))
        .for('update')
        .limit(1);
      if (!pending || pending.expiresAt <= now)
        return { error: 'Your sign-in expired. Sign in again.', expired: true };

      const [existing] = await transaction
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.oidcSubject, pending.oidcSubject), isNull(users.deletedAt)))
        .limit(1);
      if (existing) {
        await transaction
          .delete(pendingSignIns)
          .where(eq(pendingSignIns.oidcSubject, pending.oidcSubject));
        return { userId: existing.id };
      }

      const [taken] = await transaction
        .select({ id: users.id })
        .from(users)
        .where(eq(users.username, username))
        .limit(1);
      if (taken) return { error: 'That username is already taken.', field: 'username' };

      const posixIdentity = await allocatePosixIdentity((query) => transaction.execute(query));
      const [created] = await transaction
        .insert(users)
        .values({
          username,
          displayName: pending.displayName,
          role: 'user',
          posixUid: posixIdentity.uid,
          posixGid: posixIdentity.gid,
          linuxPasswordHash,
          mustChangePassword: false,
          oidcSubject: pending.oidcSubject,
          oidcUsername: pending.oidcUsername
        })
        .returning({ id: users.id });
      await transaction
        .delete(pendingSignIns)
        .where(eq(pendingSignIns.oidcSubject, pending.oidcSubject));
      await recordAudit((query) => transaction.execute(query), {
        actorUserId: created.id,
        action: 'user.registered',
        targetType: 'user',
        targetId: created.id,
        metadata: {
          username,
          igviUsername: pending.oidcUsername,
          posixUid: posixIdentity.uid
        }
      });
      return { userId: created.id };
    });
  } catch (error) {
    if (error instanceof PosixIdentityPoolExhaustedError) return { error: error.message };
    if (isUniqueViolation(error))
      return { error: 'That username is already taken.', field: 'username' };
    throw error;
  }
}
