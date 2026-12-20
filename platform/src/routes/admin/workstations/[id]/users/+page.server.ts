import { and, eq, isNull } from 'drizzle-orm';
import { error, fail } from '@sveltejs/kit';

import {
  accountOperationError,
  loadAccountManagement,
  importAccount,
  removeAccount,
  retryAccount
} from '$lib/server/nodes/accounts';
import { loadWorkstationGpus } from '$lib/server/nodes/gpu-monitoring';
import { requireAdmin } from '$lib/server/auth/guards';
import { getDatabase } from '$lib/server/db';
import { workstations } from '$lib/server/db/schema';
import { isWorkstationId } from '$lib/server/nodes/credentials';
import { loadWorkstationUsers } from '$lib/server/nodes/workstation-users';
import { workstationAccountRows } from '$lib/workstation-account-rows';

import type { Actions, PageServerLoad } from './$types';

function formString(formData: FormData, name: string): string {
  return String(formData.get(name) ?? '').trim();
}

export const load: PageServerLoad = async ({ locals, params }) => {
  requireAdmin(locals);
  if (!isWorkstationId(params.id)) error(404, 'Workstation not found');
  const [workstation] = await getDatabase()
    .select()
    .from(workstations)
    .where(and(eq(workstations.id, params.id), isNull(workstations.deletedAt)))
    .limit(1);
  if (!workstation) error(404, 'Workstation not found');
  const gpuState = await loadWorkstationGpus(workstation.id);
  const management = await loadAccountManagement(workstation);
  const users = await loadWorkstationUsers(workstation, gpuState);
  return {
    rows: workstationAccountRows(users, management.accounts, management.operations),
    operations: management.operations,
    accountManagement: { supported: management.supported, fresh: management.fresh },
    userUsageStartedAt: workstation.userUsageStartedAt
  };
};

export const actions: Actions = {
  importAccount: async ({ locals, params, request }) => {
    const actor = requireAdmin(locals);
    const data = await request.formData();
    try {
      const result = await importAccount({
        actorId: actor.id,
        workstationId: params.id,
        username: formString(data, 'username'),
        fingerprint: formString(data, 'fingerprint'),
        confirmation: formString(data, 'confirmation')
      });
      return {
        action: 'importAccount',
        success: true,
        message: `Import requested for ${result.username}.`,
        credentialUsername: result.username,
        temporaryPassword: result.temporaryPassword
      };
    } catch (e) {
      return fail(400, {
        action: 'importAccount',
        message: accountOperationError(e)
      });
    }
  },

  removeAccount: async ({ locals, params, request }) => {
    const actor = requireAdmin(locals);
    const data = await request.formData();
    try {
      await removeAccount({
        actorId: actor.id,
        workstationId: params.id,
        userId: formString(data, 'userId'),
        confirmation: formString(data, 'confirmation'),
        deleteHome: data.get('deleteHome') === 'on'
      });
      return {
        action: 'removeAccount',
        success: true,
        message: 'Account removal requested. See operation progress below.'
      };
    } catch (e) {
      return fail(400, {
        action: 'removeAccount',
        message: accountOperationError(e)
      });
    }
  },

  retryAccount: async ({ locals, params, request }) => {
    const actor = requireAdmin(locals);
    const data = await request.formData();
    try {
      await retryAccount({
        actorId: actor.id,
        operationId: formString(data, 'operationId'),
        confirmation: formString(data, 'confirmation'),
        workstationId: params.id
      });
      return {
        action: 'retryAccount',
        success: true,
        message: 'Account operation retry requested.'
      };
    } catch (e) {
      return fail(400, {
        action: 'retryAccount',
        message: accountOperationError(e)
      });
    }
  }
};
