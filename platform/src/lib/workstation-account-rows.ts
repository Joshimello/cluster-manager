import type { LocalAccount } from '$lib/account-management';

const activeOperationStatuses = ['pending', 'dispatched', 'adopted'];
const retriableOperationStatuses = ['blocked', 'failed', 'expired'];

type PlatformUser = {
  id: string;
  username: string;
  assignmentId: string | null;
  assignmentStatus: string;
  accountState: string | null;
  currentSessions: number | null;
  currentGpuCount: number | null;
};

type Local = LocalAccount & {
  userId: string | null;
  managed: boolean;
  conflict: string;
  canImport: boolean;
};

type Operation = {
  id: string;
  kind: string;
  status: string;
  detail: string | null;
  assignmentId: string | null;
  createdAt: Date;
  account: { username: string; home: string };
};

export type WorkstationAccountRow<U extends PlatformUser, L extends Local> = {
  key: string;
  username: string;
  user: U | null;
  local: L | null;
  /** The newest operation for this account, when it is running or needs a retry. */
  operation: Operation | null;
  operationRetriable: boolean;
};

/**
 * One row per account that exists on, or is being set up on, this workstation:
 * Linux accounts the node reports, plus platform users with an active
 * assignment or live activity here. Platform users with nothing on this
 * machine are left out.
 */
export function workstationAccountRows<U extends PlatformUser, L extends Local>(
  users: U[],
  locals: L[],
  operations: Operation[]
): WorkstationAccountRow<U, L>[] {
  const localByName = new Map(locals.map((local) => [local.username, local]));
  const latestOperation = new Map<string, Operation>();
  for (const operation of operations) {
    const current = latestOperation.get(operation.account.username);
    if (!current || operation.createdAt > current.createdAt)
      latestOperation.set(operation.account.username, operation);
  }
  const relevantOperation = (username: string) => {
    const operation = latestOperation.get(username) ?? null;
    if (!operation) return { operation: null, operationRetriable: false };
    const running = activeOperationStatuses.includes(operation.status);
    const retriable =
      retriableOperationStatuses.includes(operation.status) &&
      operation.detail !== 'Import cancelled because access was revoked.';
    return running || retriable
      ? { operation, operationRetriable: retriable }
      : { operation: null, operationRetriable: false };
  };

  const rows: WorkstationAccountRow<U, L>[] = [];
  const seen = new Set<string>();
  for (const user of users) {
    const local = localByName.get(user.username) ?? null;
    const assigned = user.assignmentStatus === 'active' && user.accountState !== 'removed';
    const active = (user.currentSessions ?? 0) > 0 || (user.currentGpuCount ?? 0) > 0;
    const pending =
      latestOperation.has(user.username) && relevantOperation(user.username).operation;
    if (!local && !assigned && !active && !pending) continue;
    seen.add(user.username);
    rows.push({
      key: `user:${user.id}`,
      username: user.username,
      user,
      local,
      ...relevantOperation(user.username)
    });
  }
  for (const local of locals) {
    if (seen.has(local.username)) continue;
    rows.push({
      key: `local:${local.username}`,
      username: local.username,
      user: null,
      local,
      ...relevantOperation(local.username)
    });
  }
  return rows;
}
