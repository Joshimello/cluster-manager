import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { describe, expect, it, vi } from 'vitest';
import * as schema from '$lib/server/db/schema';

describe.skipIf(process.env.RUN_DATABASE_TESTS !== 'true')('profile settings authorization', () => {
  it('changes only the session user time zone, requires a ready account, and leaves the IGVI display name alone', async () => {
    const client = postgres(process.env.DATABASE_URL!, { prepare: false });
    const database = drizzle(client, { schema });
    const prefix = `profile-${randomUUID().slice(0, 8)}`;
    const made =
      await client`insert into users(username,display_name,posix_uid,posix_gid,must_change_password,time_zone)
      select name,'Original',nextval('user_posix_identity_sequence')::integer,currval('user_posix_identity_sequence')::integer,false,'Asia/Taipei'
      from unnest(array[${prefix},${prefix + '-other'}]) name returning *`;
    vi.resetModules();
    vi.doMock('$lib/server/db', () => ({ getDatabase: () => database }));
    try {
      const { actions, load } = await import('./+page.server');
      const own = made[0],
        other = made[1];
      const sessionUser = {
        id: own.id,
        username: own.username,
        displayName: own.display_name,
        role: 'user' as const,
        posixUid: own.posix_uid,
        posixGid: own.posix_gid,
        mustChangePassword: false,
        timeZone: 'Asia/Taipei'
      };
      const event = (values: Record<string, string>, user: unknown = sessionUser) => ({
        locals: { user },
        request: new Request('http://localhost/settings', {
          method: 'POST',
          body: new URLSearchParams(values)
        })
      });
      expect(Object.keys(actions)).toEqual(['timeZone']);
      const zone = actions.timeZone!;
      await expect(
        zone(event({ timeZone: 'UTC' }, null) as Parameters<typeof zone>[0])
      ).rejects.toMatchObject({ location: '/login' });
      await expect(
        zone(
          event({ timeZone: 'UTC' }, { ...sessionUser, mustChangePassword: true }) as Parameters<
            typeof zone
          >[0]
        )
      ).rejects.toMatchObject({ location: '/change-password' });
      expect(
        await zone(
          event({ timeZone: 'UTC', userId: other.id, displayName: 'Changed' }) as Parameters<
            typeof zone
          >[0]
        )
      ).toMatchObject({ success: true, action: 'timeZone' });
      expect(
        await zone(event({ timeZone: 'invalid' }) as Parameters<typeof zone>[0])
      ).toMatchObject({ status: 400, data: { action: 'timeZone' } });
      expect(
        (await load({ locals: { user: sessionUser } } as Parameters<typeof load>[0]))!.user.username
      ).toBe(own.username);
      expect(
        (await client`select display_name,time_zone from users where id=${own.id}`)[0]
      ).toEqual({ display_name: 'Original', time_zone: 'UTC' });
      expect((await client`select time_zone from users where id=${other.id}`)[0].time_zone).toBe(
        'Asia/Taipei'
      );
      expect(
        (
          await client`select actor_user_id,target_id from audit_events where action='user.time_zone_changed' and actor_user_id=${own.id}`
        )[0]
      ).toEqual({ actor_user_id: own.id, target_id: own.id });
    } finally {
      await client`delete from audit_events where actor_user_id in (${made[0].id},${made[1].id})`;
      await client`delete from users where id in (${made[0].id},${made[1].id})`;
      vi.doUnmock('$lib/server/db');
      await client.end();
    }
  });
});
