import assert from 'node:assert/strict';

import postgres from 'postgres';

import { actionResult, registerUser, signInAdmin } from './lib/smoke-session.mjs';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');

async function waitForApplied(sql, assignmentId, minimumGeneration) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const [assignment] = await sql`
      select status, desired_generation, applied_generation, provisioning_status
      from workstation_assignments where id = ${assignmentId}
    `;
    if (
      assignment?.desired_generation >= minimumGeneration &&
      assignment.applied_generation === assignment.desired_generation &&
      assignment.provisioning_status === 'applied'
    ) {
      return assignment;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`assignment ${assignmentId} was not reconciled`);
}

const sql = postgres(databaseUrl, { max: 1 });
let userId;
try {
  const admin = await signInAdmin();
  let result;

  const suffix = Date.now().toString(36);
  const username = `assignment-${suffix}`;
  const displayName = `Assignment Smoke ${suffix}`;
  const permanentPassword = `Assignment-shared-password-${suffix}!`;
  const registered = await registerUser(sql, username, displayName);
  userId = registered.userId;
  const user = registered.user;

  const workstations = await sql`select id, name from workstations where name in ('ws01', 'ws02')`;
  const ws01 = workstations.find((workstation) => workstation.name === 'ws01');
  const ws02 = workstations.find((workstation) => workstation.name === 'ws02');
  assert.ok(ws01?.id);
  assert.ok(ws02?.id);
  result = await actionResult(
    await admin.form('/admin/users?/assignWorkstation', {
      userId,
      workstationId: ws01.id
    })
  );
  assert.equal(result.success, true);
  const [ws01Assignment] = await sql`
    select id from workstation_assignments
    where user_id = ${userId} and workstation_id = ${ws01.id} and status = 'active'
  `;
  await waitForApplied(sql, ws01Assignment.id, 1);

  result = await actionResult(
    await admin.form('/admin/users?/assignWorkstation', {
      userId,
      workstationId: ws02.id
    })
  );
  assert.equal(result.success, true);
  const [ws02Assignment] = await sql`
    select id from workstation_assignments
    where user_id = ${userId} and workstation_id = ${ws02.id} and status = 'active'
  `;
  await Promise.all([
    waitForApplied(sql, ws01Assignment.id, 1),
    waitForApplied(sql, ws02Assignment.id, 1)
  ]);

  result = await actionResult(
    await admin.form('/admin/users?/assignWorkstation', {
      userId,
      workstationId: ws01.id
    })
  );
  assert.equal(result.status, 400);
  assert.match(result.message, /already assigned/i);

  result = await actionResult(
    await user.form('/change-password', {
      newPassword: permanentPassword,
      confirmation: permanentPassword
    })
  );
  assert.equal(result.redirect, '/dashboard');
  await Promise.all([
    waitForApplied(sql, ws01Assignment.id, 2),
    waitForApplied(sql, ws02Assignment.id, 2)
  ]);

  const dashboard = await user.request('/dashboard');
  assert.equal(dashboard.status, 200);
  const dashboardHTML = await dashboard.text();
  // One SSH command per assigned workstation (addresses come from node inventory).
  const sshCommands = dashboardHTML.match(new RegExp(`ssh (-p \\d+ )?${username}@[\\w.:-]+`, 'g'));
  assert.equal(new Set(sshCommands).size, 2);
  assert.match(dashboardHTML, /Log in with your SSH password/i);

  result = await actionResult(
    await admin.form('/admin/users?/revokeWorkstation', { assignmentId: ws01Assignment.id })
  );
  assert.equal(result.success, true);
  const revoked = await waitForApplied(sql, ws01Assignment.id, 3);
  assert.equal(revoked.status, 'revoked');
  const [stillActive] = await sql`
    select status, desired_generation, applied_generation, provisioning_status
    from workstation_assignments where id = ${ws02Assignment.id}
  `;
  assert.equal(stillActive.status, 'active');
  assert.equal(stillActive.desired_generation, 2);
  assert.equal(stillActive.applied_generation, 2);
  assert.equal(stillActive.provisioning_status, 'applied');

  console.log(
    `Multi-assignment, SSH password synchronization, duplicate rejection, and targeted revocation passed for ${username}.`
  );
} finally {
  if (userId) {
    await sql`delete from audit_events where target_type = 'user' and target_id = ${userId}`;
    await sql`delete from users where id = ${userId}`;
  }
  await sql.end();
}
