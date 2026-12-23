import { and, asc, eq, gt, inArray, or } from 'drizzle-orm';
import { fail } from '@sveltejs/kit';

import { requireReadyUser } from '$lib/server/auth/guards';
import { getDatabase } from '$lib/server/db';
import {
  gpus,
  reservations,
  workstationAssignments,
  workstationUserUsage,
  workstations,
  users
} from '$lib/server/db/schema';
import { homeStorageOverLimit } from '$lib/home-storage';
import { loadMyGpuProcesses } from '$lib/server/nodes/my-processes';
import { loadHomeStorageWarningGib } from '$lib/server/platform-settings';
import { workstationSshAddress, workstationSshCommand } from '$lib/server/nodes/ssh-address';
import { slotCalendar } from '$lib/server/reservations/calendar';
import { loadIdleBookingIds } from '$lib/server/reservations/idle-bookings';
import { cancelReservation, createReservations } from '$lib/server/reservations/service';
import { maximumReservationSlots } from '$lib/reservation-limits';
import { localDateKey } from '$lib/reservation-week';
import { loadReservationPolicy, loadReservationUsage } from '$lib/server/reservations/policy';

import type { Actions, PageServerLoad } from './$types';

function formString(formData: FormData, name: string): string {
  return String(formData.get(name) ?? '');
}

export const load: PageServerLoad = async ({ locals }) => {
  const user = requireReadyUser(locals);
  const policy = await loadReservationPolicy();
  const timeZone = policy.timeZone;
  const now = new Date();
  const assignments = await getDatabase()
    .select({
      workstationId: workstations.id,
      workstationName: workstations.name,
      workstationDisplayName: workstations.displayName,
      ipAddresses: workstations.ipAddresses,
      sshAddressOverride: workstations.sshAddressOverride,
      sshPortOverride: workstations.sshPortOverride,
      provisioningStatus: workstationAssignments.provisioningStatus,
      provisioningMessage: workstationAssignments.provisioningMessage,
      inventory: workstations.inventory,
      inventoryObservedAt: workstations.inventoryObservedAt,
      storageBytes: workstationUserUsage.storageBytes,
      storageObservedAt: workstationUserUsage.storageObservedAt
    })
    .from(workstationAssignments)
    .innerJoin(workstations, eq(workstationAssignments.workstationId, workstations.id))
    .leftJoin(
      workstationUserUsage,
      and(
        eq(workstationUserUsage.workstationId, workstations.id),
        eq(workstationUserUsage.userId, user.id)
      )
    )
    .where(
      and(eq(workstationAssignments.userId, user.id), eq(workstationAssignments.status, 'active'))
    )
    .orderBy(asc(workstations.name));

  const workstationIds =
    user.role === 'admin'
      ? (
          await getDatabase()
            .select({ id: workstations.id })
            .from(workstations)
            .where(eq(workstations.status, 'active'))
        ).map((row) => row.id)
      : assignments.map((assignment) => assignment.workstationId);
  const availableGpus = workstationIds.length
    ? await getDatabase()
        .select({
          id: gpus.id,
          index: gpus.localIndex,
          model: gpus.model,
          workstationId: workstations.id,
          workstationName: workstations.name,
          workstationDisplayName: workstations.displayName
        })
        .from(gpus)
        .innerJoin(workstations, eq(gpus.workstationId, workstations.id))
        .where(
          and(
            inArray(gpus.workstationId, workstationIds),
            eq(gpus.active, true),
            eq(workstations.status, 'active')
          )
        )
        .orderBy(asc(workstations.name), asc(gpus.localIndex))
    : [];

  const schedule = await getDatabase()
    .select({
      id: reservations.id,
      gpuId: gpus.id,
      gpuIndex: gpus.localIndex,
      gpuModel: gpus.model,
      workstationName: workstations.name,
      userId: reservations.userId,
      username: users.username,
      displayName: users.displayName,
      quotaKind: reservations.quotaKind,
      overnightSlot: reservations.overnightSlot,
      overrideReason: reservations.overrideReason,
      startAt: reservations.startAt,
      endAt: reservations.endAt,
      isAdminOverride: reservations.isAdminOverride
    })
    .from(reservations)
    .innerJoin(users, eq(reservations.userId, users.id))
    .innerJoin(gpus, eq(reservations.gpuId, gpus.id))
    .innerJoin(workstations, eq(gpus.workstationId, workstations.id))
    .where(
      and(
        workstationIds.length
          ? or(inArray(gpus.workstationId, workstationIds), eq(reservations.userId, user.id))
          : eq(reservations.userId, user.id),
        eq(reservations.status, 'active'),
        gt(
          reservations.endAt,
          new Date(Date.parse(slotCalendar(now, timeZone, 1)[0].slots[0].startAt))
        )
      )
    )
    .orderBy(asc(reservations.startAt), asc(gpus.localIndex));

  const [homeStorageWarningGib, running, idleBookingIds] = await Promise.all([
    loadHomeStorageWarningGib(),
    loadMyGpuProcesses(user, assignments, now),
    loadIdleBookingIds(user, now)
  ]);

  return {
    user,
    // Listed field by field: the host inventory names other people's sessions.
    assignments: assignments.map((assignment) => ({
      workstationId: assignment.workstationId,
      workstationName: assignment.workstationName,
      workstationDisplayName: assignment.workstationDisplayName,
      provisioningStatus: assignment.provisioningStatus,
      provisioningMessage: assignment.provisioningMessage,
      sshPortOverride: assignment.sshPortOverride,
      sshAddress: workstationSshAddress(assignment),
      sshCommand: workstationSshCommand(user.username, assignment),
      disk: assignment.inventory && {
        freeBytes: Math.max(
          0,
          assignment.inventory.storage.totalBytes - assignment.inventory.storage.usedBytes
        ),
        totalBytes: assignment.inventory.storage.totalBytes
      },
      storageBytes: assignment.storageBytes,
      storageObservedAt: assignment.storageObservedAt,
      storageOverLimit: homeStorageOverLimit(assignment.storageBytes, homeStorageWarningGib)
    })),
    homeStorageWarningGib,
    running,
    idleBookingIds,
    gpus: availableGpus,
    schedule: schedule.map((reservation) => ({
      ...reservation,
      owner: reservation.userId === user.id ? 'You' : reservation.displayName,
      mine: reservation.userId === user.id,
      state: reservation.startAt <= now ? 'current' : 'upcoming'
    })),
    timeZone,
    todayKey: localDateKey(now, timeZone),
    calendarDays: slotCalendar(now, timeZone),
    policy,
    usage: await loadReservationUsage(user.id, now, policy)
  };
};

export const actions: Actions = {
  create: async ({ locals, request }) => {
    const actor = requireReadyUser(locals);
    const formData = await request.formData();
    const gpuId = formString(formData, 'gpuId');
    const starts = formData
      .getAll('startAt')
      .map((value) => (typeof value === 'string' ? value : ''));
    const ends = formData.getAll('endAt').map((value) => (typeof value === 'string' ? value : ''));
    const values = {
      gpuId,
      startAts: starts.slice(0, maximumReservationSlots),
      endAts: ends.slice(0, maximumReservationSlots),
      dayKey: formString(formData, 'dayKey'),
      adminOverride: formData.get('adminOverride') === 'true',
      overrideReason: formString(formData, 'overrideReason')
    };
    const parseSlot = (value: string) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) ? new Date(value) : null;
    const slots = starts.map((start, index) => ({
      startAt: parseSlot(start),
      endAt: parseSlot(ends[index] ?? '')
    }));
    if (
      starts.length === 0 ||
      starts.length > maximumReservationSlots ||
      starts.length !== ends.length ||
      slots.some((slot) => !slot.startAt || !slot.endAt)
    ) {
      return fail(400, {
        action: 'create',
        message: 'Select fixed booking slots from the seven-day schedule.',
        values
      });
    }
    const result = await createReservations({
      actor,
      userId: actor.id,
      gpuId,
      slots: slots.map((slot) => ({ startAt: slot.startAt!, endAt: slot.endAt! })),
      adminOverride: actor.role === 'admin' && formData.get('adminOverride') === 'true',
      overrideReason: formString(formData, 'overrideReason')
    });
    if (!result.ok) {
      return fail(result.status, {
        action: 'create',
        message: `No slots were reserved. ${result.message}`,
        values
      });
    }
    return {
      action: 'create',
      success: true,
      message:
        result.reservationIds.length === 1
          ? 'GPU reservation created.'
          : `${result.reservationIds.length} GPU slots reserved.`
    };
  },

  cancel: async ({ locals, request }) => {
    const actor = requireReadyUser(locals);
    const reservationId = formString(await request.formData(), 'reservationId');
    const result = await cancelReservation({ actor, reservationId });
    if (!result.ok) return fail(result.status, { action: 'cancel', message: result.message });
    return { action: 'cancel', success: true, message: 'Reservation cancelled.' };
  }
};
