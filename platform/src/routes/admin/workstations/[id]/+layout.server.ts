import { and, eq, isNull } from 'drizzle-orm';
import { error } from '@sveltejs/kit';

import { requireAdmin } from '$lib/server/auth/guards';
import { getDatabase } from '$lib/server/db';
import { workstations } from '$lib/server/db/schema';
import { isWorkstationId } from '$lib/server/nodes/credentials';
import { deriveConnectionState } from '$lib/server/nodes/heartbeat';
import { loadWorkstationGpus } from '$lib/server/nodes/gpu-monitoring';
import { presentWorkstation } from '$lib/server/nodes/presentation';

import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, params }) => {
  requireAdmin(locals);
  if (!isWorkstationId(params.id)) error(404, 'Workstation not found');
  const [workstation] = await getDatabase()
    .select()
    .from(workstations)
    .where(and(eq(workstations.id, params.id), isNull(workstations.deletedAt)))
    .limit(1);
  if (!workstation) error(404, 'Workstation not found');
  return {
    workstation: {
      ...presentWorkstation(workstation),
      connectionState: deriveConnectionState(workstation.lastHeartbeatAt)
    },
    gpus: await loadWorkstationGpus(workstation.id)
  };
};
