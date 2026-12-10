import { and, asc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { fail } from '@sveltejs/kit';

import { accountOperations } from '$lib/server/db/schema';
import {
  accountOperationError,
  retryAccount,
  expireAccountOperations
} from '$lib/server/nodes/accounts';
import { recordAudit } from '$lib/server/audit';
import { requireAdmin } from '$lib/server/auth/guards';
import { generateTemporaryPassword, hashPasswordPair } from '$lib/server/auth/password';
import { getDatabase } from '$lib/server/db';
import { deleteUser, lockUserAdministration } from '$lib/server/deletion';
import {
  sessions,
  gpus,
  reservations,
  users,
  workstations,
  workstationAssignments,
  type UserStatus
} from '$lib/server/db/schema';
import { isWorkstationId } from '$lib/server/nodes/credentials';
import { deriveConnectionState } from '$lib/server/nodes/heartbeat';
import { loadWorkstationGpus } from '$lib/server/nodes/gpu-monitoring';
import {
  allocatePosixIdentity,
  PosixIdentityPoolExhaustedError
} from '$lib/server/users/posix-identity';
import {
  isUserId,
  normalizeDisplayName,
  normalizeUsername,
  parseUserRole,
  validateChosenUsername,
  validateDisplayName
} from '$lib/server/users/validation';

import type { Actions, PageServerLoad } from './$types';

function formString(formData: FormData, name: string): string {
  return String(formData.get(name) ?? '');
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; current && depth < 4; depth += 1) {
    if ((current as { code?: unknown }).code === '23505') return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

export const load: PageServerLoad = async ({ locals }) => {
  requireAdmin(locals);

  const database = getDatabase();
  await database.transaction(async (tx) => {
    await lockUserAdministration(tx);
    await expireAccountOperations(tx);
  });
  const [platformUsers, availableWorkstations, activeAssignments] = await Promise.all([
    database
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        role: users.role,
        status: users.status,
        posixUid: users.posixUid,
        posixGid: users.posixGid,
        mustChangePassword: users.mustChangePassword,
        oidcUsername: users.oidcUsername,
        igviLinked: sql<boolean>`${users.oidcSubject} is not null`,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt
      })
      .from(users)
      .where(isNull(users.deletedAt))
      .orderBy(asc(users.username)),
    database
      .select({
        id: workstations.id,
        name: workstations.name,
        displayName: workstations.displayName
      })
      .from(workstations)
      .where(eq(workstations.status, 'active'))
      .orderBy(asc(workstations.name)),
    database
      .select({
        id: workstationAssignments.id,
        userId: workstationAssignments.userId,
        workstationId: workstationAssignments.workstationId,
        workstationName: workstations.name,
        workstationDisplayName: workstations.displayName,
        desiredGeneration: workstationAssignments.desiredGeneration,
        appliedGeneration: workstationAssignments.appliedGeneration,
        provisioningStatus: workstationAssignments.provisioningStatus,
        provisioningMessage: workstationAssignments.provisioningMessage,
        provisioningErrorCode: workstationAssignments.provisioningErrorCode,
        reconciledAt: workstationAssignments.reconciledAt,
        inventory: workstations.inventory,
        lastHeartbeatAt: workstations.lastHeartbeatAt,
        nodeVersion: workstations.nodeVersion
      })
      .from(workstationAssignments)
      .innerJoin(workstations, eq(workstationAssignments.workstationId, workstations.id))
      .where(eq(workstationAssignments.status, 'active'))
  ]);

  const now = new Date();
  const [reservationRows, gpuViews] = await Promise.all([
    database
      .select({
        id: reservations.id,
        userId: reservations.userId,
        workstationName: workstations.name,
        gpuIndex: gpus.localIndex,
        startAt: reservations.startAt,
        endAt: reservations.endAt
      })
      .from(reservations)
      .innerJoin(gpus, eq(reservations.gpuId, gpus.id))
      .innerJoin(workstations, eq(gpus.workstationId, workstations.id))
      .where(and(eq(reservations.status, 'active'), gt(reservations.endAt, now)))
      .orderBy(asc(reservations.startAt)),
    Promise.all(
      [...new Set(activeAssignments.map((assignment) => assignment.workstationId))].map(
        async (workstationId) => ({
          workstationId,
          gpus: await loadWorkstationGpus(workstationId)
        })
      )
    )
  ]);

  const processCounts = new Map<string, number>();
  for (const view of gpuViews) {
    for (const gpu of view.gpus) {
      for (const process of gpu.processes) {
        processCounts.set(process.username, (processCounts.get(process.username) ?? 0) + 1);
      }
    }
  }

  const cleanup = await database
    .select({ operation: accountOperations, workstationName: workstations.name })
    .from(accountOperations)
    .innerJoin(workstations, eq(workstations.id, accountOperations.workstationId))
    .where(eq(accountOperations.kind, 'remove'))
    .orderBy(asc(accountOperations.createdAt));
  return {
    cleanupTargets: await database
      .selectDistinct({ userId: workstationAssignments.userId, workstationName: workstations.name })
      .from(workstationAssignments)
      .innerJoin(workstations, eq(workstations.id, workstationAssignments.workstationId))
      .where(sql`${workstationAssignments.accountState} <> 'removed'`),
    cleanup: cleanup.map((r) => ({ ...r.operation, workstationName: r.workstationName })),
    users: platformUsers.map((user) => ({
      ...user,
      gpuProcessCount: processCounts.get(user.username) ?? 0,
      reservations: reservationRows
        .filter((reservation) => reservation.userId === user.id)
        .map((reservation) => ({
          ...reservation,
          state: reservation.startAt <= now ? 'current' : 'upcoming'
        }))
    })),
    workstations: availableWorkstations,
    assignments: activeAssignments.map((assignment) => ({
      ...assignment,
      connectionState: deriveConnectionState(assignment.lastHeartbeatAt, now)
    }))
  };
};

export const actions: Actions = {
  // Local accounts are for people without an IGVI account. They sign in with a password, which
  // is also their SSH password, and must replace the temporary one at their first sign-in.
  create: async ({ locals, request }) => {
    const actor = requireAdmin(locals);
    const formData = await request.formData();
    const username = normalizeUsername(formString(formData, 'username'));
    const displayName = normalizeDisplayName(formString(formData, 'displayName'));
    const role = parseUserRole(formString(formData, 'role'));
    const validationError = validateChosenUsername(username) ?? validateDisplayName(displayName);

    if (validationError || !role) {
      return fail(400, {
        action: 'create',
        message: validationError ?? 'Choose a valid role.',
        values: { username, displayName, role: role ?? 'user' }
      });
    }

    const temporaryPassword = generateTemporaryPassword();
    const { passwordHash, linuxPasswordHash } = await hashPasswordPair(temporaryPassword);

    try {
      const created = await getDatabase().transaction(async (transaction) => {
        await lockUserAdministration(transaction);
        const posixIdentity = await allocatePosixIdentity((query) => transaction.execute(query));
        const [user] = await transaction
          .insert(users)
          .values({
            username,
            displayName,
            role,
            posixUid: posixIdentity.uid,
            posixGid: posixIdentity.gid,
            passwordHash,
            linuxPasswordHash,
            mustChangePassword: true
          })
          .returning({ id: users.id, username: users.username });

        await recordAudit((query) => transaction.execute(query), {
          actorUserId: actor.id,
          action: 'user.created',
          targetType: 'user',
          targetId: user.id,
          metadata: { username, role }
        });
        return user;
      });

      return {
        action: 'create',
        success: true,
        message: `Created ${created.username}.`,
        createdUserId: created.id,
        credentialUsername: created.username,
        temporaryPassword
      };
    } catch (error) {
      const values = { username, displayName, role };
      if (error instanceof PosixIdentityPoolExhaustedError) {
        return fail(503, { action: 'create', message: error.message, values });
      }
      if (isUniqueViolation(error)) {
        return fail(409, { action: 'create', message: 'That username is already in use.', values });
      }
      throw error;
    }
  },

  retryAccount: async ({ locals, request }) => {
    const actor = requireAdmin(locals);
    const data = await request.formData();
    try {
      await retryAccount({
        actorId: actor.id,
        operationId: formString(data, 'operationId'),
        confirmation: formString(data, 'confirmation')
      });
      return { action: 'retryAccount', success: true, message: 'Cleanup retry requested.' };
    } catch (e) {
      return fail(400, {
        action: 'retryAccount',
        message: accountOperationError(e)
      });
    }
  },
  delete: async ({ locals, request }) => {
    const actor = requireAdmin(locals);
    const formData = await request.formData();
    const userId = formString(formData, 'userId');
    if (!isUserId(userId)) return fail(400, { action: 'delete', message: 'Invalid user.' });
    const outcome = await deleteUser({
      actorId: actor.id,
      targetId: userId,
      confirmation: formString(formData, 'confirmation'),
      deleteHome: formData.get('deleteHome') === 'on'
    });
    if ('error' in outcome)
      return fail(outcome.status, { action: 'delete', message: outcome.error });
    return {
      action: 'delete',
      success: true,
      message: `Deleted ${outcome.name}. Workstation login access will be revoked when nodes next synchronize.`
    };
  },

  edit: async ({ locals, request }) => {
    const actor = requireAdmin(locals);
    const formData = await request.formData();
    const userId = formString(formData, 'userId');
    const displayName = normalizeDisplayName(formString(formData, 'displayName'));
    const role = parseUserRole(formString(formData, 'role'));
    const validationError = validateDisplayName(displayName);

    if (!isUserId(userId) || validationError || !role) {
      return fail(400, {
        action: 'edit',
        message: validationError ?? 'Invalid user update.'
      });
    }

    const outcome = await getDatabase().transaction(async (transaction) => {
      await lockUserAdministration(transaction);
      const [target] = await transaction
        .select()
        .from(users)
        .where(and(eq(users.id, userId), isNull(users.deletedAt)))
        .for('update')
        .limit(1);

      if (!target) {
        return { error: 'User was not found.' } as const;
      }

      if (target.id === actor.id && target.role !== role) {
        return { error: 'Use another administrator to change your own role.' } as const;
      }

      if (target.role === 'admin' && role !== 'admin' && target.status === 'active') {
        const activeAdmins = await transaction
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, 'admin'), eq(users.status, 'active')))
          .for('update');

        if (activeAdmins.length <= 1) {
          return { error: 'The last active administrator cannot be demoted.' } as const;
        }
      }

      await transaction
        .update(users)
        .set({ displayName, role, updatedAt: new Date() })
        .where(eq(users.id, target.id));
      await recordAudit((query) => transaction.execute(query), {
        actorUserId: actor.id,
        action: 'user.updated',
        targetType: 'user',
        targetId: target.id,
        metadata: {
          username: target.username,
          previousDisplayName: target.displayName,
          displayName,
          previousRole: target.role,
          role
        }
      });

      return { username: target.username } as const;
    });

    if ('error' in outcome) {
      return fail(400, { action: 'edit', message: outcome.error });
    }

    return { action: 'edit', success: true, message: `Updated ${outcome.username}.` };
  },

  setStatus: async ({ locals, request }) => {
    const actor = requireAdmin(locals);
    const formData = await request.formData();
    const userId = formString(formData, 'userId');
    const nextStatusValue = formString(formData, 'status');
    const nextStatus: UserStatus | null =
      nextStatusValue === 'active' || nextStatusValue === 'disabled' ? nextStatusValue : null;

    if (!isUserId(userId) || !nextStatus) {
      return fail(400, { action: 'setStatus', message: 'Invalid account status update.' });
    }

    const outcome = await getDatabase().transaction(async (transaction) => {
      await lockUserAdministration(transaction);
      const [target] = await transaction
        .select()
        .from(users)
        .where(and(eq(users.id, userId), isNull(users.deletedAt)))
        .for('update')
        .limit(1);

      if (!target) {
        return { error: 'User was not found.' } as const;
      }

      if (target.id === actor.id && nextStatus === 'disabled') {
        return { error: 'You cannot disable your own account.' } as const;
      }

      if (target.role === 'admin' && target.status === 'active' && nextStatus === 'disabled') {
        const activeAdmins = await transaction
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, 'admin'), eq(users.status, 'active')))
          .for('update');

        if (activeAdmins.length <= 1) {
          return { error: 'The last active administrator cannot be disabled.' } as const;
        }
      }

      await transaction
        .update(users)
        .set({ status: nextStatus, updatedAt: new Date() })
        .where(eq(users.id, target.id));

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
            eq(workstationAssignments.userId, target.id),
            eq(workstationAssignments.status, 'active')
          )
        );

      if (nextStatus === 'disabled') {
        await transaction.delete(sessions).where(eq(sessions.userId, target.id));
      }

      await recordAudit((query) => transaction.execute(query), {
        actorUserId: actor.id,
        action: nextStatus === 'active' ? 'user.enabled' : 'user.disabled',
        targetType: 'user',
        targetId: target.id,
        metadata: { username: target.username, previousStatus: target.status, status: nextStatus }
      });

      return { username: target.username } as const;
    });

    if ('error' in outcome) {
      return fail(400, { action: 'setStatus', message: outcome.error });
    }

    return {
      action: 'setStatus',
      success: true,
      message: `${outcome.username} is now ${nextStatus}.`
    };
  },

  resetPassword: async ({ locals, request }) => {
    const actor = requireAdmin(locals);
    const formData = await request.formData();
    const userId = formString(formData, 'userId');

    if (!isUserId(userId)) {
      return fail(400, { action: 'resetPassword', message: 'Invalid user.' });
    }

    if (userId === actor.id) {
      return fail(400, {
        action: 'resetPassword',
        message: 'Change your own password from your account settings.'
      });
    }

    const temporaryPassword = generateTemporaryPassword();
    // Hashed up front: Argon2 is slow and should not run inside the row lock.
    const localHashes = await hashPasswordPair(temporaryPassword);
    const outcome = await getDatabase().transaction(async (transaction) => {
      const [target] = await transaction
        .select()
        .from(users)
        .where(and(eq(users.id, userId), isNull(users.deletedAt)))
        .for('update')
        .limit(1);

      if (!target) {
        return { error: 'User was not found.' } as const;
      }

      // A local account's password signs in to the platform too, so existing sessions end.
      const local = target.oidcSubject === null;
      await transaction
        .update(users)
        .set({
          ...(local
            ? localHashes
            : { linuxPasswordHash: localHashes.linuxPasswordHash, passwordHash: null }),
          mustChangePassword: true,
          updatedAt: new Date()
        })
        .where(eq(users.id, target.id));
      if (local) await transaction.delete(sessions).where(eq(sessions.userId, target.id));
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
            eq(workstationAssignments.userId, target.id),
            eq(workstationAssignments.status, 'active')
          )
        );
      await recordAudit((query) => transaction.execute(query), {
        actorUserId: actor.id,
        action: 'user.credentials_reset',
        targetType: 'user',
        targetId: target.id,
        metadata: { username: target.username }
      });

      return { username: target.username, local } as const;
    });

    if ('error' in outcome) {
      return fail(404, { action: 'resetPassword', message: outcome.error });
    }

    return {
      action: 'resetPassword',
      success: true,
      message: outcome.local
        ? `Reset the password for ${outcome.username} and signed them out. They sign in with the temporary password and must choose a new one.`
        : `Reset the SSH password for ${outcome.username}. They must choose a new one at their next sign-in.`,
      credentialUsername: outcome.username,
      temporaryPassword
    };
  },

  assignWorkstation: async ({ locals, request }) => {
    const actor = requireAdmin(locals);
    const formData = await request.formData();
    const userId = formString(formData, 'userId');
    const workstationId = formString(formData, 'workstationId');

    if (!isUserId(userId) || !isWorkstationId(workstationId)) {
      return fail(400, { action: 'assignWorkstation', message: 'Choose a valid workstation.' });
    }

    const outcome = await getDatabase().transaction(async (transaction) => {
      await lockUserAdministration(transaction);
      const [targetUser] = await transaction
        .select()
        .from(users)
        .where(and(eq(users.id, userId), isNull(users.deletedAt)))
        .for('update')
        .limit(1);
      const [targetWorkstation] = await transaction
        .select()
        .from(workstations)
        .where(and(eq(workstations.id, workstationId), isNull(workstations.deletedAt)))
        .for('update')
        .limit(1);

      if (!targetUser) return { error: 'User was not found.' } as const;
      if (!targetWorkstation || targetWorkstation.status !== 'active') {
        return { error: 'Workstation is unavailable.' } as const;
      }

      const [current] = await transaction
        .select()
        .from(workstationAssignments)
        .where(
          and(
            eq(workstationAssignments.userId, userId),
            eq(workstationAssignments.workstationId, workstationId),
            eq(workstationAssignments.status, 'active')
          )
        )
        .for('update')
        .limit(1);

      if (current) {
        return {
          error: `${targetUser.username} is already assigned to ${targetWorkstation.name}.`
        } as const;
      }

      const cleanup = await transaction
        .select()
        .from(workstationAssignments)
        .where(
          and(
            eq(workstationAssignments.userId, userId),
            eq(workstationAssignments.workstationId, workstationId),
            inArray(workstationAssignments.accountState, ['adopting', 'removing'])
          )
        );
      if (cleanup.length)
        return {
          error:
            'Complete or resolve the existing account operation before assigning this workstation.'
        } as const;
      const local = targetWorkstation.accountSnapshot?.accounts.find(
        (a) =>
          a.username === targetUser.username ||
          a.uid === targetUser.posixUid ||
          a.gid === targetUser.posixGid
      );
      if (
        local &&
        (local.ownerWorkstationId !== targetWorkstation.id ||
          local.username !== targetUser.username ||
          local.uid !== targetUser.posixUid ||
          local.gid !== targetUser.posixGid)
      )
        return {
          error:
            'Existing local account conflicts with this assignment. Import the matching identity from the workstation Users tab.'
        } as const;
      const changedAt = new Date();
      const [created] = await transaction
        .insert(workstationAssignments)
        .values({ userId, workstationId, assignedAt: changedAt, updatedAt: changedAt })
        .returning({ id: workstationAssignments.id });

      await recordAudit((query) => transaction.execute(query), {
        actorUserId: actor.id,
        action: 'workstation.assignment_created',
        targetType: 'user',
        targetId: targetUser.id,
        metadata: {
          username: targetUser.username,
          assignmentId: created.id,
          workstationId,
          workstationName: targetWorkstation.name
        }
      });

      return { username: targetUser.username, workstationName: targetWorkstation.name } as const;
    });

    if ('error' in outcome) {
      return fail(400, { action: 'assignWorkstation', message: outcome.error });
    }

    return {
      action: 'assignWorkstation',
      success: true,
      message: `Assigned ${outcome.username} to ${outcome.workstationName}.`
    };
  },

  revokeWorkstation: async ({ locals, request }) => {
    const actor = requireAdmin(locals);
    const formData = await request.formData();
    const assignmentId = formString(formData, 'assignmentId');
    if (!isUserId(assignmentId)) {
      return fail(400, { action: 'revokeWorkstation', message: 'Invalid workstation assignment.' });
    }

    const outcome = await getDatabase().transaction(async (transaction) => {
      await lockUserAdministration(transaction);
      const [current] = await transaction
        .select({
          id: workstationAssignments.id,
          userId: workstationAssignments.userId,
          workstationId: workstationAssignments.workstationId,
          username: users.username,
          workstationName: workstations.name
        })
        .from(workstationAssignments)
        .innerJoin(users, eq(workstationAssignments.userId, users.id))
        .innerJoin(workstations, eq(workstationAssignments.workstationId, workstations.id))
        .where(
          and(
            eq(workstationAssignments.id, assignmentId),
            eq(workstationAssignments.status, 'active')
          )
        )
        .for('update', { of: workstationAssignments })
        .limit(1);

      if (!current) return { error: 'Active workstation assignment was not found.' } as const;

      const revokedAt = new Date();
      const futureReservations = await transaction
        .select({ id: reservations.id })
        .from(reservations)
        .innerJoin(gpus, eq(reservations.gpuId, gpus.id))
        .where(
          and(
            eq(reservations.userId, current.userId),
            eq(gpus.workstationId, current.workstationId),
            eq(reservations.status, 'active'),
            gt(reservations.startAt, revokedAt)
          )
        )
        .for('update');

      await transaction
        .update(workstationAssignments)
        .set({
          status: 'revoked',
          desiredGeneration: sql`${workstationAssignments.desiredGeneration} + 1`,
          provisioningStatus: 'pending',
          provisioningMessage: null,
          provisioningErrorCode: null,
          revokedAt,
          updatedAt: revokedAt
        })
        .where(eq(workstationAssignments.id, current.id));

      const futureReservationIds = futureReservations.map((reservation) => reservation.id);
      if (futureReservationIds.length > 0) {
        await transaction
          .update(reservations)
          .set({
            status: 'cancelled',
            cancelledAt: revokedAt,
            cancelledByUserId: actor.id,
            cancellationReason: 'Workstation access revoked.',
            updatedAt: revokedAt
          })
          .where(inArray(reservations.id, futureReservationIds));

        for (const reservationId of futureReservationIds) {
          await recordAudit((query) => transaction.execute(query), {
            actorUserId: actor.id,
            action: 'reservation.cancelled_for_assignment_revocation',
            targetType: 'reservation',
            targetId: reservationId,
            metadata: {
              assignmentId: current.id,
              workstationId: current.workstationId,
              reason: 'Workstation access revoked.'
            }
          });
        }
      }

      await transaction
        .update(accountOperations)
        .set({
          status: 'blocked',
          detail: 'Import cancelled because access was revoked.',
          updatedAt: revokedAt
        })
        .where(
          and(
            eq(accountOperations.assignmentId, current.id),
            eq(accountOperations.kind, 'adopt'),
            inArray(accountOperations.status, ['pending', 'dispatched', 'adopted'])
          )
        );

      await recordAudit((query) => transaction.execute(query), {
        actorUserId: actor.id,
        action: 'workstation.assignment_revoked',
        targetType: 'user',
        targetId: current.userId,
        metadata: {
          username: current.username,
          assignmentId: current.id,
          workstationId: current.workstationId,
          workstationName: current.workstationName,
          cancelledFutureReservations: futureReservationIds.length
        }
      });

      return {
        username: current.username,
        workstationName: current.workstationName,
        cancelledFutureReservations: futureReservationIds.length
      } as const;
    });

    if ('error' in outcome) {
      return fail(400, { action: 'revokeWorkstation', message: outcome.error });
    }

    return {
      action: 'revokeWorkstation',
      success: true,
      message: `Revoked ${outcome.username}'s access to ${outcome.workstationName}.${
        outcome.cancelledFutureReservations > 0
          ? ` Cancelled ${outcome.cancelledFutureReservations} future reservation${outcome.cancelledFutureReservations === 1 ? '' : 's'}.`
          : ''
      }`
    };
  }
};
