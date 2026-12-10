import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { describe, expect, it } from 'vitest';

import * as schema from '$lib/server/db/schema';

import {
  completeRegistration,
  createPendingSignIn,
  loadPendingSignIn,
  resolveSignIn
} from './igvi-accounts';

describe.skipIf(process.env.RUN_DATABASE_TESTS !== 'true')('IGVI sign-in accounts', () => {
  it('registers new identities, reuses linked accounts, and matches only by subject', async () => {
    const client = postgres(process.env.DATABASE_URL!, { prepare: false, onnotice: () => {} });
    const database = drizzle(client, { schema }) as unknown as Parameters<typeof resolveSignIn>[1];
    const tag = randomUUID().slice(0, 8);
    const identity = (name: string, username = `igvi-${name}-${tag}`) => ({
      subject: `sub-${name}-${tag}`,
      username,
      displayName: `Person ${name}`
    });
    const created: string[] = [];
    try {
      // Unknown identity: registration with validation and username uniqueness.
      const alice = identity('alice');
      expect(await resolveSignIn(alice, database)).toEqual({ kind: 'register' });
      const pending = await createPendingSignIn(alice, database);
      expect(await loadPendingSignIn(pending.token, database)).toEqual({
        oidcUsername: alice.username,
        displayName: 'Person alice'
      });
      const register = (username: string, password = 'ssh-password-1', confirmation = password) =>
        completeRegistration({ token: pending.token, username, password, confirmation }, database);
      expect(await register('root')).toMatchObject({ field: 'username' });
      expect(await register('9starts-with-digit')).toMatchObject({ field: 'username' });
      expect(await register(`a-${tag}`, 'short')).toMatchObject({ field: 'password' });
      expect(await register(`a-${tag}`, 'ssh-password-1', 'other-password')).toMatchObject({
        field: 'password'
      });
      const registered = await register(`  A-${tag} `);
      expect(registered).toHaveProperty('userId');
      const aliceId = (registered as { userId: string }).userId;
      created.push(aliceId);
      const [row] = await client`select * from users where id = ${aliceId}`;
      expect(row).toMatchObject({
        username: `a-${tag}`,
        role: 'user',
        oidc_subject: alice.subject,
        oidc_username: alice.username,
        must_change_password: false,
        password_hash: null
      });
      expect(row.linux_password_hash).toMatch(/^\$6\$/);
      expect(await loadPendingSignIn(pending.token, database)).toBeNull();
      expect(await register(`b-${tag}`)).toMatchObject({ expired: true });

      // Linked identity signs straight in and picks up IGVI profile changes.
      expect(
        await resolveSignIn(
          { ...alice, displayName: 'Alice Renamed', username: `igvi-alice2-${tag}` },
          database
        )
      ).toEqual({ kind: 'user', userId: aliceId });
      expect(
        (await client`select display_name, oidc_username from users where id=${aliceId}`)[0]
      ).toEqual({ display_name: 'Alice Renamed', oidc_username: `igvi-alice2-${tag}` });

      // An account without an IGVI subject is never matched, even by IGVI username.
      const [legacy] = await client`
        insert into users (username, display_name, posix_uid, posix_gid, oidc_username)
        select ${`legacy-${tag}`}, 'Legacy', id, id, ${`igvi-legacy-${tag}`}
        from (select nextval('user_posix_identity_sequence')::integer as id) seq
        returning id`;
      created.push(legacy.id);
      expect(await resolveSignIn(identity('claimer', `igvi-legacy-${tag}`), database)).toEqual({
        kind: 'register'
      });

      // Another identity cannot take the same username.
      const bob = identity('bob');
      const bobPending = await createPendingSignIn(bob, database);
      expect(
        await completeRegistration(
          {
            token: bobPending.token,
            username: `a-${tag}`,
            password: 'ssh-password-1',
            confirmation: 'ssh-password-1'
          },
          database
        )
      ).toMatchObject({ field: 'username' });

      // Disabled accounts cannot sign in.
      await client`update users set status = 'disabled' where id = ${aliceId}`;
      expect(await resolveSignIn(alice, database)).toEqual({ kind: 'inactive' });

      const audit = await client`
        select action from audit_events where target_id in ${client(created)} order by created_at`;
      expect(audit.map((event) => event.action)).toEqual(['user.registered']);
    } finally {
      await client`delete from pending_sign_ins where oidc_subject like ${`%-${tag}`}`;
      if (created.length) {
        await client`delete from audit_events where target_id in ${client(created)}`;
        await client`delete from users where id in ${client(created)}`;
      }
      await client.end();
    }
  });
});
