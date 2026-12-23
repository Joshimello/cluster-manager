import { and, eq, inArray, isNull } from 'drizzle-orm';
import { fail } from '@sveltejs/kit';
import { recordAudit } from '$lib/server/audit';
import { requireAdmin } from '$lib/server/auth/guards';
import { getDatabase } from '$lib/server/db';
import { gpuDiagnosticRuns, nodeUpdates, workstations } from '$lib/server/db/schema';
import { checkPlatformRelease, type ReleaseCheck } from '$lib/server/platform-updates/releases';
import { isWorkstationId } from './credentials';
import { activeDiagnosticStatuses } from './diagnostics';
import { deriveConnectionState } from './heartbeat';
import {
  activeNodeUpdateStatuses,
  expireNodeUpdates,
  isNewerStableRelease,
  managedUpdateCapability,
  nodeUpdateLifetimeMilliseconds
} from './updates';

function uniqueViolation(cause: unknown): boolean {
  const code = (value: unknown) =>
    typeof value === 'object' && value !== null && 'code' in value ? value.code : null;
  return code(cause) === '23505' || (cause instanceof Error && code(cause.cause) === '23505');
}

/** What an administrator can do about one node's version right now. */
export function nodeUpdateView(
  node: {
    id: string;
    nodeVersion: string | null;
    nodeCapabilities: string[];
    lastHeartbeatAt: Date | null;
  },
  latest: { status: string; targetVersion: string; detail: string | null } | undefined,
  check: ReleaseCheck
) {
  const release = check.error ? null : (check.release?.version ?? null);
  const available =
    release && node.nodeVersion && isNewerStableRelease(node.nodeVersion, release) ? release : null;
  const updating = (activeNodeUpdateStatuses as readonly string[]).includes(latest?.status ?? '');
  const failed =
    !updating &&
    available !== null &&
    latest?.targetVersion === available &&
    ['failed', 'rolled_back', 'expired'].includes(latest.status);
  return {
    workstationId: node.id,
    version: node.nodeVersion,
    available,
    updatingTo: updating ? (latest?.targetVersion ?? null) : null,
    problem: failed ? (latest?.detail ?? 'The last update did not finish.') : null,
    supported: node.nodeCapabilities.includes(managedUpdateCapability),
    online: deriveConnectionState(node.lastHeartbeatAt) === 'online',
    releaseKnown: release !== null
  };
}
export type NodeUpdateView = ReturnType<typeof nodeUpdateView>;

type Outcome = { ok: true; name: string } | { ok: false; status: number; message: string };

async function queueNodeUpdate(
  actorId: string,
  workstationId: string,
  targetVersion: string
): Promise<Outcome> {
  if (!isWorkstationId(workstationId))
    return { ok: false, status: 404, message: 'Workstation not found.' };
  try {
    return await getDatabase().transaction(async (transaction): Promise<Outcome> => {
      const [workstation] = await transaction
        .select()
        .from(workstations)
        .where(and(eq(workstations.id, workstationId), isNull(workstations.deletedAt)))
        .for('update')
        .limit(1);
      if (!workstation) return { ok: false, status: 404, message: 'Workstation not found.' };
      const refuse = (reason: string): Outcome => ({
        ok: false,
        status: 409,
        message: `${workstation.name}: ${reason}`
      });
      if (workstation.status !== 'active' || workstation.credentialHash === null)
        return refuse('not active and enrolled.');
      if (deriveConnectionState(workstation.lastHeartbeatAt) !== 'online')
        return refuse('offline.');
      if (!workstation.nodeCapabilities.includes(managedUpdateCapability))
        return refuse('needs one manual upgrade first.');
      if (!workstation.nodeVersion || !isNewerStableRelease(workstation.nodeVersion, targetVersion))
        return refuse(`already on ${workstation.nodeVersion ?? 'an unknown version'}.`);
      const [diagnostic] = await transaction
        .select({ id: gpuDiagnosticRuns.id })
        .from(gpuDiagnosticRuns)
        .where(
          and(
            eq(gpuDiagnosticRuns.workstationId, workstation.id),
            inArray(gpuDiagnosticRuns.status, [...activeDiagnosticStatuses])
          )
        )
        .limit(1);
      if (diagnostic) return refuse('wait for the GPU diagnostic to finish.');
      const [created] = await transaction
        .insert(nodeUpdates)
        .values({
          workstationId: workstation.id,
          requestedByUserId: actorId,
          sourceVersion: workstation.nodeVersion,
          targetVersion,
          expiresAt: new Date(Date.now() + nodeUpdateLifetimeMilliseconds)
        })
        .returning({ id: nodeUpdates.id });
      await recordAudit((query) => transaction.execute(query), {
        actorUserId: actorId,
        action: 'node_update.queued',
        targetType: 'workstation',
        targetId: workstation.id,
        metadata: {
          updateId: created.id,
          sourceVersion: workstation.nodeVersion,
          targetVersion
        }
      });
      return { ok: true, name: workstation.name };
    });
  } catch (cause) {
    if (uniqueViolation(cause))
      return { ok: false, status: 409, message: 'An update is already in progress.' };
    throw cause;
  }
}

/** Form action: update each posted workstation to the latest release the admin was shown. */
export async function updateNodesAction({
  locals,
  request
}: {
  locals: App.Locals;
  request: Request;
}) {
  const actor = requireAdmin(locals);
  const form = await request.formData();
  const version = String(form.get('version') ?? '');
  const ids = [...new Set(form.getAll('workstationId').map(String))].slice(0, 100);
  if (!ids.length) return fail(400, { message: 'Choose a workstation.' });
  const check = await checkPlatformRelease(true);
  if (check.error || !check.release) return fail(503, { message: 'Could not check GitHub.' });
  if (check.release.version !== version)
    return fail(409, { message: `${check.release.version} is out now. Try again.` });
  await expireNodeUpdates();
  const queued: string[] = [];
  const problems: Extract<Outcome, { ok: false }>[] = [];
  for (const id of ids) {
    const outcome = await queueNodeUpdate(actor.id, id, version);
    if (outcome.ok) queued.push(outcome.name);
    else problems.push(outcome);
  }
  const message = [
    queued.length ? `Updating ${queued.join(', ')} to ${version}.` : '',
    ...problems.map((problem) => problem.message)
  ]
    .filter(Boolean)
    .join(' ');
  return problems.length ? fail(problems[0].status, { message }) : { success: true, message };
}
