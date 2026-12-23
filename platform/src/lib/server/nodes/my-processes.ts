import type { AuthUser } from '$lib/server/auth/session';
import type { WorkstationInventory } from '$lib/server/db/schema';
import { loadWorkstationGpus } from './gpu-monitoring';
import { deriveConnectionState } from './heartbeat';

type AssignedWorkstation = {
  workstationId: string;
  workstationDisplayName: string;
  inventoryObservedAt: Date | null;
  inventory: WorkstationInventory | null;
};

/**
 * The user's own GPU processes on their assigned workstations. Workstations without a
 * current GPU reading are named separately so "nothing running" is never a guess.
 */
export async function loadMyGpuProcesses(
  user: Pick<AuthUser, 'id' | 'username' | 'posixUid'>,
  workstations: AssignedWorkstation[],
  now = new Date()
) {
  const known = workstations.filter(
    (workstation) =>
      deriveConnectionState(workstation.inventoryObservedAt, now) === 'online' &&
      workstation.inventory?.gpuStatus === 'available'
  );
  const processes = await Promise.all(
    known.map(async (workstation) => {
      // Viewed as a regular user even for administrators: this list is personal.
      const gpus = await loadWorkstationGpus(workstation.workstationId, {
        viewer: { id: user.id, username: user.username, role: 'user' },
        now
      });
      return gpus
        .filter((gpu) => gpu.telemetryState === 'online')
        .flatMap((gpu) =>
          gpu.processes
            .filter((process) => process.uid === user.posixUid)
            .map((process) => ({
              id: process.id,
              pid: process.pid,
              command: process.command,
              memoryUsedBytes: process.memoryUsedBytes,
              workstationName: workstation.workstationDisplayName,
              gpuIndex: gpu.index,
              booking: !gpu.reservation
                ? ('none' as const)
                : gpu.reservation.isViewer
                  ? ('mine' as const)
                  : ('other' as const),
              bookingEndsAt: gpu.reservation?.endAt ?? null
            }))
        );
    })
  );
  return {
    processes: processes.flat(),
    unknownWorkstations: workstations
      .filter((workstation) => !known.includes(workstation))
      .map((workstation) => workstation.workstationDisplayName)
  };
}
