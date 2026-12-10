import assert from 'node:assert/strict';

import postgres from 'postgres';

import { actionResult, registerUser, signInAdmin } from './lib/smoke-session.mjs';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');

async function waitUntil(description, check) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timed out waiting for ${description}`);
}

const sql = postgres(databaseUrl, { max: 1 });
let userId;
try {
  const admin = await signInAdmin();
  let result;

  const workstations = await waitUntil('both simulated GPU inventories', async () => {
    const rows = await sql`
      select w.id, w.name, count(g.id)::int as gpu_count
      from workstations w
      left join gpus g on g.workstation_id = w.id and g.active
      where w.name in ('ws01', 'ws02')
      group by w.id, w.name
      order by w.name
    `;
    return rows.length === 2 && rows.every((row) => row.gpu_count === 2) ? rows : null;
  });
  const ws01 = workstations.find((workstation) => workstation.name === 'ws01');
  const ws02 = workstations.find((workstation) => workstation.name === 'ws02');

  await waitUntil('workstation telemetry history', async () => {
    const [row] = await sql`
      select count(*)::int as observations
      from workstation_observations
      where workstation_id in (${ws01.id}, ${ws02.id})
        and observed_at > now() - interval '2 minutes'
    `;
    return row.observations >= 4;
  });

  await waitUntil('changing ws01 telemetry', async () => {
    const [row] = await sql`
      select count(distinct o.utilization_percent)::int as states
      from gpu_observations o
      join gpus g on g.id = o.gpu_id
      where g.workstation_id = ${ws01.id}
        and g.local_index = 0
        and o.observed_at > now() - interval '2 minutes'
    `;
    return row.states >= 2;
  });

  const [processSummary] = await sql`
    select count(*)::int as process_count,
      count(*) filter (where p.username = 'analyst')::int as analyst_count
    from gpu_process_observations p
    join gpu_observations o on o.id = p.observation_id
    join gpus g on g.id = o.gpu_id and g.last_observed_at = o.observed_at
    where g.workstation_id = ${ws02.id}
  `;
  assert.equal(processSummary.process_count, 3);
  assert.equal(processSummary.analyst_count, 2);

  const [existing] = await sql`select id from users where username = 'analyst'`;
  assert.equal(
    existing,
    undefined,
    'The monitoring smoke test requires the development username analyst'
  );
  const registered = await registerUser(sql, 'analyst', 'Monitoring Test Analyst');
  userId = registered.userId;
  const user = registered.user;

  result = await actionResult(
    await admin.form('/admin/users?/assignWorkstation', { userId, workstationId: ws02.id })
  );
  assert.equal(result.success, true, result.message);
  await waitUntil('analyst account reconciliation', async () => {
    const [assignment] = await sql`
      select provisioning_status, desired_generation, applied_generation
      from workstation_assignments where user_id = ${userId} and status = 'active'
    `;
    return (
      assignment?.provisioning_status === 'applied' &&
      assignment.applied_generation === assignment.desired_generation
    );
  });

  const dashboard = await user.request('/dashboard');
  assert.equal(dashboard.status, 200);
  const dashboardHTML = await dashboard.text();
  // The user dashboard no longer shows process monitoring; it must still never expose
  // another user's processes.
  assert.doesNotMatch(dashboardHTML, /4102/);

  const userHistoryResponse = await user.request(
    `/api/monitoring/history?range=15m&workstationId=${ws02.id}`
  );
  assert.equal(userHistoryResponse.status, 200);
  const userHistory = await userHistoryResponse.json();
  assert.equal(userHistory.range, '15m');
  assert.equal(userHistory.workstations.length, 1);
  assert.ok(userHistory.workstations[0].points.length > 0);
  assert.equal(userHistory.workstations[0].gpus.length, 2);

  const adminMonitoring = await admin.request(`/admin/workstations/${ws02.id}/monitoring`);
  assert.equal(adminMonitoring.status, 200);
  const adminHTML = await adminMonitoring.text();
  assert.match(adminHTML, /arguments and environment variables are never collected/i);
  assert.match(adminHTML, /4102/);
  assert.match(adminHTML, /5210/);

  console.log('Host/GPU history, changing telemetry, process attribution, and visibility passed.');
} finally {
  if (userId) {
    await sql`delete from audit_events where target_type = 'user' and target_id = ${userId}`;
    await sql`delete from users where id = ${userId}`;
  }
  await sql.end();
}
