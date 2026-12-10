import assert from 'node:assert/strict';

import postgres from 'postgres';

import { actionResult, BrowserSession, registerUser, signInAdmin } from './lib/smoke-session.mjs';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');

async function createAndLoginUser(admin, username, workstationId) {
  const { userId, user } = await registerUser(sql, username, `Correlation ${username}`);
  const assigned = await actionResult(
    await admin.form('/admin/users?/assignWorkstation', { userId, workstationId })
  );
  assert.equal(assigned.success, true);
  return { userId: userId, user };
}

const sql = postgres(databaseUrl, { max: 2 });
const userIds = [];
const reservationIds = [];
try {
  const anonymous = new BrowserSession();
  let response = await anonymous.request('/admin/monitoring');
  assert.equal(response.status, 303);
  assert.match(response.headers.get('location') ?? '', /^\/login/);

  const admin = await signInAdmin();

  const [target] = await sql`
    select w.id as workstation_id, g.id as gpu_id
    from workstations w
    join gpus g on g.workstation_id = w.id and g.active and g.local_index = 0
    where w.name = 'ws02'
      and not exists (
        select 1 from reservations r
        where r.gpu_id = g.id and r.status = 'active'
          and r.start_at <= now() and r.end_at > now()
      )
    limit 1
  `;
  assert.ok(target, 'ws02 GPU 0 must be reporting and currently unreserved');
  const [sample] = await sql`
    select p.username, p.pid
    from gpus g
    join gpu_observations o on o.gpu_id = g.id and o.observed_at = g.last_observed_at
    join gpu_process_observations p on p.observation_id = o.id
    where g.id = ${target.gpu_id} and p.username = 'researcher'
  `;
  assert.equal(sample?.pid, 4102, 'ws02 multi-user simulation must be active');

  for (const username of ['m6alice', 'researcher']) {
    const [existing] = await sql`select id from users where username = ${username}`;
    assert.equal(existing, undefined, `development user ${username} must not already exist`);
  }
  const alice = await createAndLoginUser(admin, 'm6alice', target.workstation_id);
  const researcher = await createAndLoginUser(admin, 'researcher', target.workstation_id);
  userIds.push(alice.userId, researcher.userId);

  response = await alice.user.request('/admin/monitoring');
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/dashboard');

  const startAt = new Date(Math.floor(Date.now() / 1_800_000) * 1_800_000);
  const endAt = new Date(startAt.getTime() + 2 * 1_800_000);
  let [reservation] = await sql`
    insert into reservations (gpu_id, user_id, created_by_user_id, start_at, end_at)
    values (${target.gpu_id}, ${alice.userId}, ${alice.userId}, ${startAt}, ${endAt})
    returning id
  `;
  reservationIds.push(reservation.id);

  response = await alice.user.request('/dashboard');
  let html = await response.text();
  assert.match(html, /Conflict/);
  assert.match(html, /non-owner or unresolved process/);
  assert.doesNotMatch(html, /researcher/);
  assert.doesNotMatch(html, /4102/);

  response = await admin.request('/admin/monitoring?state=conflict');
  html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /Conflict/);
  assert.match(html, /researcher/);
  assert.match(html, /4102/);

  await sql`delete from reservations where id = ${reservation.id}`;
  response = await admin.request('/admin/monitoring?state=unbooked-use');
  html = await response.text();
  assert.match(html, /Unbooked use/);
  assert.match(html, /4102/);

  [reservation] = await sql`
    insert into reservations (gpu_id, user_id, created_by_user_id, start_at, end_at)
    values (${target.gpu_id}, ${researcher.userId}, ${researcher.userId}, ${startAt}, ${endAt})
    returning id
  `;
  reservationIds.push(reservation.id);
  response = await researcher.user.request('/dashboard');
  html = await response.text();
  assert.match(html, /Booked · active/);
  assert.match(html, /4102/);
  assert.doesNotMatch(html, /Conflict/);

  console.log('Process correlation states, privacy, filters, and authorization passed.');
} finally {
  if (reservationIds.length > 0) {
    await sql`delete from reservations where id = any(${reservationIds})`;
  }
  for (const userId of userIds) {
    await sql`delete from audit_events where target_type = 'user' and target_id = ${userId}`;
    await sql`delete from users where id = ${userId}`;
  }
  await sql.end();
}
