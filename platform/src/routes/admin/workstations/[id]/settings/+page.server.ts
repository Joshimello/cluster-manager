import { and, eq, isNull } from 'drizzle-orm';
import { fail, redirect } from '@sveltejs/kit';

import { recordAudit } from '$lib/server/audit';
import { requireAdmin } from '$lib/server/auth/guards';
import { getDatabase } from '$lib/server/db';
import { deleteWorkstation } from '$lib/server/deletion';
import { workstations, type WorkstationStatus } from '$lib/server/db/schema';
import { isWorkstationId, issueEnrollmentToken } from '$lib/server/nodes/credentials';
import { validSshAddress, validSshPort } from '$lib/server/nodes/ssh-address';

import type { Actions, PageServerLoad } from './$types';

function formString(formData: FormData, name: string): string {
  return String(formData.get(name) ?? '').trim();
}

export const load: PageServerLoad = async ({ locals }) => {
  requireAdmin(locals);
  return {};
};

export const actions: Actions = {
  setSshAddress: async ({ locals, params, request }) => {
    const actor = requireAdmin(locals);
    if (!isWorkstationId(params.id))
      return fail(400, { action: 'setSshAddress', message: 'Invalid workstation.' });
    const formData = await request.formData();
    const address = formString(formData, 'sshAddress');
    const port = formString(formData, 'sshPort');
    if (address && !validSshAddress(address))
      return fail(400, {
        action: 'setSshAddress',
        message: 'Enter an IP address or hostname. Set the port in the separate port field.',
        values: { sshAddress: address, sshPort: port }
      });
    if (port && !validSshPort(port))
      return fail(400, {
        action: 'setSshAddress',
        message: 'Enter a whole-number SSH port from 1 to 65535, or leave it blank to use 22.',
        values: { sshAddress: address, sshPort: port }
      });
    const portOverride = port ? Number(port) : null;
    const saved = await getDatabase().transaction(async (transaction) => {
      const [target] = await transaction
        .select()
        .from(workstations)
        .where(and(eq(workstations.id, params.id), isNull(workstations.deletedAt)))
        .for('update')
        .limit(1);
      if (!target) return false;
      await transaction
        .update(workstations)
        .set({
          sshAddressOverride: address || null,
          sshPortOverride: portOverride,
          updatedAt: new Date()
        })
        .where(eq(workstations.id, target.id));
      await recordAudit((query) => transaction.execute(query), {
        actorUserId: actor.id,
        action: 'workstation.ssh_address_updated',
        targetType: 'workstation',
        targetId: target.id,
        metadata: {
          previousAddress: target.sshAddressOverride,
          address: address || null,
          previousPort: target.sshPortOverride,
          port: portOverride
        }
      });
      return true;
    });
    if (!saved) return fail(404, { action: 'setSshAddress', message: 'Workstation not found.' });
    return {
      action: 'setSshAddress',
      success: true,
      message: 'SSH instructions saved.'
    };
  },

  delete: async ({ locals, params, request }) => {
    const actor = requireAdmin(locals);
    if (!isWorkstationId(params.id))
      return fail(400, { action: 'delete', message: 'Invalid workstation.' });
    const formData = await request.formData();
    const outcome = await deleteWorkstation({
      actorId: actor.id,
      targetId: params.id,
      confirmation: formString(formData, 'confirmation')
    });
    if ('error' in outcome)
      return fail(outcome.status, { action: 'delete', message: outcome.error });
    redirect(303, '/admin/workstations');
  },

  issueEnrollment: async ({ locals, params }) => {
    const actor = requireAdmin(locals);
    const workstationId = params.id;
    if (!isWorkstationId(workstationId))
      return fail(400, { action: 'issueEnrollment', message: 'Invalid workstation.' });
    const enrollment = issueEnrollmentToken();
    const outcome = await getDatabase().transaction(async (transaction) => {
      const [target] = await transaction
        .select()
        .from(workstations)
        .where(and(eq(workstations.id, workstationId), isNull(workstations.deletedAt)))
        .for('update')
        .limit(1);
      if (!target) return null;
      await transaction
        .update(workstations)
        .set({
          enrollmentTokenHash: enrollment.tokenHash,
          enrollmentExpiresAt: enrollment.expiresAt,
          enrollmentUsedAt: null,
          credentialHash: null,
          credentialIssuedAt: null,
          updatedAt: new Date()
        })
        .where(and(eq(workstations.id, target.id), isNull(workstations.deletedAt)));
      await recordAudit((query) => transaction.execute(query), {
        actorUserId: actor.id,
        action: 'workstation.enrollment_issued',
        targetType: 'workstation',
        targetId: target.id,
        metadata: { name: target.name, previousCredentialRevoked: target.credentialHash !== null }
      });
      return target;
    });
    if (!outcome)
      return fail(404, { action: 'issueEnrollment', message: 'Workstation was not found.' });
    return {
      action: 'issueEnrollment',
      success: true,
      message: `Issued a new enrollment token for ${outcome.name}; any previous credential was revoked.`,
      enrollmentName: outcome.name,
      enrollmentToken: enrollment.token,
      enrollmentExpiresAt: enrollment.expiresAt.toISOString()
    };
  },

  revoke: async ({ locals, params }) => {
    const actor = requireAdmin(locals);
    const workstationId = params.id;
    if (!isWorkstationId(workstationId))
      return fail(400, { action: 'revoke', message: 'Invalid workstation.' });
    const target = await getDatabase().transaction(async (transaction) => {
      const [target] = await transaction
        .select()
        .from(workstations)
        .where(and(eq(workstations.id, workstationId), isNull(workstations.deletedAt)))
        .for('update')
        .limit(1);
      if (!target) return null;
      await transaction
        .update(workstations)
        .set({ credentialHash: null, credentialIssuedAt: null, updatedAt: new Date() })
        .where(and(eq(workstations.id, target.id), isNull(workstations.deletedAt)));
      await recordAudit((query) => transaction.execute(query), {
        actorUserId: actor.id,
        action: 'workstation.credential_revoked',
        targetType: 'workstation',
        targetId: target.id,
        metadata: { name: target.name }
      });
      return target;
    });
    if (!target) return fail(404, { action: 'revoke', message: 'Workstation was not found.' });
    return { action: 'revoke', success: true, message: `Revoked ${target.name}'s credential.` };
  },

  setStatus: async ({ locals, params, request }) => {
    const actor = requireAdmin(locals);
    const formData = await request.formData();
    const workstationId = params.id;
    const value = formString(formData, 'status');
    const status: WorkstationStatus | null =
      value === 'active' || value === 'disabled' ? value : null;
    if (!isWorkstationId(workstationId) || !status)
      return fail(400, { action: 'setStatus', message: 'Invalid workstation status update.' });
    const target = await getDatabase().transaction(async (transaction) => {
      const [target] = await transaction
        .select()
        .from(workstations)
        .where(and(eq(workstations.id, workstationId), isNull(workstations.deletedAt)))
        .for('update')
        .limit(1);
      if (!target) return null;
      await transaction
        .update(workstations)
        .set({ status, updatedAt: new Date() })
        .where(and(eq(workstations.id, target.id), isNull(workstations.deletedAt)));
      await recordAudit((query) => transaction.execute(query), {
        actorUserId: actor.id,
        action: status === 'active' ? 'workstation.enabled' : 'workstation.disabled',
        targetType: 'workstation',
        targetId: target.id,
        metadata: { name: target.name, previousStatus: target.status, status }
      });
      return target;
    });
    if (!target) return fail(404, { action: 'setStatus', message: 'Workstation was not found.' });
    return { action: 'setStatus', success: true, message: `${target.name} is now ${status}.` };
  }
};
