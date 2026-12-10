import { fail, redirect } from '@sveltejs/kit';
import { and, eq, sql } from 'drizzle-orm';

import { recordAudit } from '$lib/server/audit';
import { requireUser } from '$lib/server/auth/guards';
import {
  hashPasswordPair,
  hashSshPassword,
  validatePassword,
  verifyPassword
} from '$lib/server/auth/password';
import { getDatabase } from '$lib/server/db';
import { users, workstationAssignments } from '$lib/server/db/schema';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
  return {
    user: requireUser(locals)
  };
};

export const actions: Actions = {
  // IGVI accounts change only their SSH password; signing in through IGVI already proves who
  // they are, so no current password is needed. Local accounts use one password for sign-in
  // and SSH, so they must confirm the current one (unless replacing a temporary password).
  default: async ({ locals, request }) => {
    const user = requireUser(locals);
    const formData = await request.formData();
    const newPassword = String(formData.get('newPassword') ?? '');
    const confirmation = String(formData.get('confirmation') ?? '');
    const validationError = validatePassword(newPassword);

    if (validationError) {
      return fail(400, { message: validationError });
    }

    if (newPassword !== confirmation) {
      return fail(400, { message: 'New password and confirmation do not match.' });
    }

    const database = getDatabase();
    let hashes: { linuxPasswordHash: string; passwordHash?: string };
    if (user.localAccount) {
      if (!user.mustChangePassword) {
        const [current] = await database
          .select({ passwordHash: users.passwordHash })
          .from(users)
          .where(eq(users.id, user.id))
          .limit(1);
        const currentPassword = String(formData.get('currentPassword') ?? '');
        if (
          !current?.passwordHash ||
          !(await verifyPassword(current.passwordHash, currentPassword))
        ) {
          return fail(400, { message: 'The current password is incorrect.' });
        }
      }
      hashes = await hashPasswordPair(newPassword);
    } else {
      hashes = hashSshPassword(newPassword);
    }

    const updated = await database.transaction(async (transaction) => {
      const [freshUser] = await transaction
        .update(users)
        .set({ ...hashes, mustChangePassword: false, updatedAt: new Date() })
        .where(and(eq(users.id, user.id), eq(users.status, 'active')))
        .returning({ id: users.id });
      if (!freshUser) return false;
      await transaction
        .update(workstationAssignments)
        .set({
          desiredGeneration: sql`${workstationAssignments.desiredGeneration} + 1`,
          provisioningStatus: 'pending',
          provisioningMessage: null,
          provisioningErrorCode: null,
          updatedAt: new Date()
        })
        .where(
          and(
            eq(workstationAssignments.userId, user.id),
            eq(workstationAssignments.status, 'active')
          )
        );
      await recordAudit((query) => transaction.execute(query), {
        actorUserId: user.id,
        action: 'user.password_changed',
        targetType: 'user',
        targetId: user.id,
        metadata: { username: user.username }
      });
      return true;
    });

    if (!updated) return fail(403, { message: 'This account is no longer active.' });
    redirect(303, '/dashboard');
  }
};
