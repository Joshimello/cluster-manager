import { describe, expect, it } from 'vitest';
import { workstationAccountRows } from './workstation-account-rows';

const user = (username: string, overrides: Record<string, unknown> = {}) => ({
  id: `id-${username}`,
  username,
  assignmentId: null as string | null,
  assignmentStatus: 'unassigned',
  accountState: null as string | null,
  currentSessions: 0 as number | null,
  currentGpuCount: 0 as number | null,
  ...overrides
});
const local = (username: string, managed: boolean) => ({
  username,
  uid: 20500,
  gid: 20500,
  home: `/home/${username}`,
  primaryGroup: username,
  fingerprint: 'f',
  eligible: !managed,
  reason: '',
  ownerWorkstationId: managed ? 'ws' : '',
  exists: true,
  userId: null,
  managed,
  conflict: '',
  canImport: !managed
});
const operation = (username: string, status: string, createdAt: number, kind = 'remove') => ({
  id: `op-${username}-${createdAt}`,
  kind,
  status,
  detail: null,
  assignmentId: null,
  createdAt: new Date(createdAt),
  account: { username, home: `/home/${username}` }
});

describe('workstationAccountRows', () => {
  it('lists only accounts that are on, or headed to, this workstation', () => {
    const rows = workstationAccountRows(
      [
        user('assigned', { assignmentId: 'a', assignmentStatus: 'active' }),
        user('removed', { assignmentId: 'b', assignmentStatus: 'active', accountState: 'removed' }),
        user('elsewhere'),
        user('active-now', { currentSessions: 1 }),
        user('imported')
      ],
      [local('imported', true), local('legacy', false)],
      []
    );
    expect(rows.map((row) => row.key)).toEqual([
      'user:id-assigned',
      'user:id-active-now',
      'user:id-imported',
      'local:legacy'
    ]);
    expect(rows.find((row) => row.username === 'imported')?.local?.managed).toBe(true);
  });

  it('shows the newest operation only while it runs or needs a retry', () => {
    const rows = workstationAccountRows(
      [user('a', { assignmentId: 'x', assignmentStatus: 'active' })],
      [local('b', false), local('c', false)],
      [
        operation('a', 'failed', 1),
        operation('a', 'completed', 2),
        operation('b', 'failed', 3, 'adopt'),
        operation('c', 'dispatched', 4, 'adopt')
      ]
    );
    const byName = new Map(rows.map((row) => [row.username, row]));
    expect(byName.get('a')?.operation).toBeNull();
    expect(byName.get('b')).toMatchObject({ operationRetriable: true });
    expect(byName.get('c')).toMatchObject({ operationRetriable: false });
    expect(byName.get('c')?.operation?.status).toBe('dispatched');
  });
});
