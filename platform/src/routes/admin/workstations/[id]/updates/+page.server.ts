import { and, desc, eq } from 'drizzle-orm';
import { error, fail } from '@sveltejs/kit';

import { recordAudit } from '$lib/server/audit';
import { requireAdmin } from '$lib/server/auth/guards';
import { getDatabase } from '$lib/server/db';
import { nodeUpdates, workstations } from '$lib/server/db/schema';
import { isWorkstationId } from '$lib/server/nodes/credentials';
import { nodeUpdateView, updateNodesAction } from '$lib/server/nodes/request-update';
import { expireNodeUpdates } from '$lib/server/nodes/updates';
import { checkPlatformRelease } from '$lib/server/platform-updates/releases';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
  requireAdmin(locals);
  if (!isWorkstationId(params.id)) error(404, 'Workstation not found');
  await expireNodeUpdates();
  const [[workstation], updates, check] = await Promise.all([
    getDatabase().select().from(workstations).where(eq(workstations.id, params.id)).limit(1),
    getDatabase()
      .select()
      .from(nodeUpdates)
      .where(eq(nodeUpdates.workstationId, params.id))
      .orderBy(desc(nodeUpdates.createdAt))
      .limit(10),
    checkPlatformRelease()
  ]);
  if (!workstation) error(404, 'Workstation not found');
  return { updates, node: nodeUpdateView(workstation, updates[0], check) };
};

export const actions: Actions = {
  updateNodes: updateNodesAction,

  cancelUpdate: async ({ locals, params, request }) => {
    const actor = requireAdmin(locals);
    if (!isWorkstationId(params.id))
      return fail(404, { action: 'cancelUpdate', message: 'Workstation not found.' });
    const updateId = String((await request.formData()).get('updateId') ?? '');
    const now = new Date();
    const cancelled = await getDatabase().transaction(async (transaction) => {
      const [updated] = await transaction
        .update(nodeUpdates)
        .set({
          status: 'cancelled',
          detail: 'Cancelled by an administrator before node dispatch.',
          completedAt: now,
          updatedAt: now
        })
        .where(
          and(
            eq(nodeUpdates.id, updateId),
            eq(nodeUpdates.workstationId, params.id),
            eq(nodeUpdates.status, 'pending')
          )
        )
        .returning({ id: nodeUpdates.id });
      if (!updated) return false;
      await recordAudit((query) => transaction.execute(query), {
        actorUserId: actor.id,
        action: 'node_update.cancelled',
        targetType: 'workstation',
        targetId: params.id,
        metadata: { updateId }
      });
      return true;
    });
    if (!cancelled)
      return fail(409, {
        action: 'cancelUpdate',
        message: 'Only an update that has not reached the node can be cancelled.'
      });
    return { action: 'cancelUpdate', success: true, message: 'The pending update was cancelled.' };
  }
};
