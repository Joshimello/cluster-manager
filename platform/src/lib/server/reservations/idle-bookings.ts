import { and, asc, eq, gt, inArray, lte } from 'drizzle-orm';
import type { AuthUser } from '$lib/server/auth/session';
import { getDatabase } from '$lib/server/db';
import {
  gpuObservations,
  gpuProcessObservations,
  gpus,
  reservations,
  workstations
} from '$lib/server/db/schema';
import { deriveConnectionState } from '$lib/server/nodes/heartbeat';

/** Time to get started, and the longest pause between runs, before a booking counts as idle. */
export const idleBookingMilliseconds = 15 * 60_000;

/** The user's current bookings whose GPU has had none of their processes for a while. */
export async function loadIdleBookingIds(
  user: Pick<AuthUser, 'id' | 'posixUid'>,
  now = new Date()
): Promise<string[]> {
  const since = new Date(now.getTime() - idleBookingMilliseconds);
  const current = await getDatabase()
    .select({
      id: reservations.id,
      gpuId: gpus.id,
      gpuObservedAt: gpus.lastObservedAt,
      inventory: workstations.inventory,
      inventoryObservedAt: workstations.inventoryObservedAt
    })
    .from(reservations)
    .innerJoin(gpus, eq(gpus.id, reservations.gpuId))
    .innerJoin(workstations, eq(workstations.id, gpus.workstationId))
    .where(
      and(
        eq(reservations.userId, user.id),
        eq(reservations.status, 'active'),
        lte(reservations.startAt, since),
        gt(reservations.endAt, now),
        eq(gpus.active, true)
      )
    )
    .orderBy(asc(reservations.startAt));
  // Without a current reading there is no telling whether the GPU is in use.
  const known = current.filter(
    (booking) =>
      booking.inventory?.gpuStatus === 'available' &&
      deriveConnectionState(booking.inventoryObservedAt, now) === 'online' &&
      deriveConnectionState(booking.gpuObservedAt, now) === 'online'
  );
  if (!known.length) return [];
  const used = await getDatabase()
    .selectDistinct({ gpuId: gpuObservations.gpuId })
    .from(gpuObservations)
    .innerJoin(gpuProcessObservations, eq(gpuProcessObservations.observationId, gpuObservations.id))
    .where(
      and(
        inArray(
          gpuObservations.gpuId,
          known.map((booking) => booking.gpuId)
        ),
        gt(gpuObservations.observedAt, since),
        eq(gpuProcessObservations.uid, user.posixUid)
      )
    );
  const usedIds = new Set(used.map((row) => row.gpuId));
  return known.filter((booking) => !usedIds.has(booking.gpuId)).map((booking) => booking.id);
}
