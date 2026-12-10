import assert from 'node:assert/strict';

import postgres from 'postgres';

import { actionResult, BrowserSession, signInAdmin } from './lib/smoke-session.mjs';

// End-to-end IGVI sign-in checks against the development stack's mock identity provider.
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');

const sql = postgres(databaseUrl, { max: 1 });
const suffix = Date.now().toString(36);
const createdUsernames = [];

async function register(session, username, password = `Smoke-${username}-ssh!`) {
  const result = await actionResult(
    await session.form('/welcome', { username, password, confirmation: password })
  );
  if (result.redirect === '/dashboard') createdUsernames.push(username);
  return result;
}

try {
  const anonymous = new BrowserSession();
  let response = await anonymous.request('/dashboard');
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/login');
  response = await anonymous.request('/welcome');
  assert.equal(response.headers.get('location'), '/login?error=expired');

  const admin = await signInAdmin();
  response = await admin.request('/admin/users');
  assert.equal(response.status, 200);

  // A new IGVI identity chooses a username and SSH password.
  const first = new BrowserSession();
  const firstSubject = `smoke-subject-${suffix}`;
  assert.equal(
    await first.signIn({ subject: firstSubject, username: `igvi-${suffix}`, name: 'Smoke One' }),
    '/welcome'
  );
  response = await first.request('/welcome');
  assert.match(await response.text(), new RegExp(`igvi-${suffix}`));
  assert.equal((await register(first, 'root')).status, 400);
  let result = await actionResult(
    await first.form('/welcome', {
      username: `one-${suffix}`,
      password: 'long-enough-1',
      confirmation: 'different-2'
    })
  );
  assert.equal(result.status, 400);
  assert.equal((await register(first, `one-${suffix}`)).redirect, '/dashboard');
  const [one] = await sql`select * from users where username = ${`one-${suffix}`}`;
  assert.equal(one.oidc_subject, firstSubject);
  assert.equal(one.display_name, 'Smoke One');
  assert.equal(one.password_hash, null);
  assert.match(one.linux_password_hash, /^\$6\$/);

  // Signing in again goes straight to the account and refreshes the display name.
  const again = new BrowserSession();
  assert.equal(await again.signIn({ subject: firstSubject, name: 'Smoke One Renamed' }), '/');
  assert.equal(
    (await sql`select display_name from users where id = ${one.id}`)[0].display_name,
    'Smoke One Renamed'
  );
  response = await again.request('/admin/users');
  assert.equal(response.headers.get('location'), '/dashboard');

  // Usernames are unique across identities.
  const second = new BrowserSession();
  assert.equal(await second.signIn({ subject: `smoke-second-${suffix}` }), '/welcome');
  assert.equal((await register(second, `one-${suffix}`)).status, 400);
  assert.equal((await register(second, `two-${suffix}`)).redirect, '/dashboard');
  const [two] = await sql`select id from users where username = ${`two-${suffix}`}`;

  // Disabled accounts lose their session and cannot sign in.
  result = await actionResult(
    await admin.form('/admin/users?/setStatus', { userId: one.id, status: 'disabled' })
  );
  assert.equal(result.success, true);
  response = await again.request('/dashboard');
  assert.equal(response.headers.get('location'), '/login');
  assert.equal(
    await new BrowserSession().signIn({ subject: firstSubject }),
    '/login?error=inactive'
  );
  result = await actionResult(
    await admin.form('/admin/users?/setStatus', { userId: one.id, status: 'active' })
  );
  assert.equal(result.success, true);

  // An SSH password reset forces a new SSH password at the next visit, without the old one.
  result = await actionResult(await admin.form('/admin/users?/resetPassword', { userId: two.id }));
  assert.equal(result.success, true);
  assert.equal(typeof result.temporaryPassword, 'string');
  const claimer = new BrowserSession();
  assert.equal(await claimer.signIn({ subject: `smoke-second-${suffix}` }), '/');
  response = await claimer.request('/');
  assert.equal(response.headers.get('location'), '/change-password');
  result = await actionResult(
    await claimer.form('/change-password', {
      newPassword: `Smoke-new-ssh-${suffix}`,
      confirmation: `Smoke-new-ssh-${suffix}`
    })
  );
  assert.equal(result.redirect, '/dashboard');

  // Local accounts: created by an administrator for people without IGVI, password sign-in.
  const localUsername = `local-${suffix}`;
  result = await actionResult(
    await admin.form('/admin/users?/create', {
      username: localUsername,
      displayName: 'Smoke Local',
      role: 'user'
    })
  );
  assert.equal(result.success, true, result.message);
  createdUsernames.push(localUsername);
  const temporaryPassword = result.temporaryPassword;
  const [created] = await sql`select * from users where username = ${localUsername}`;
  assert.equal(created.oidc_subject, null);
  assert.match(created.password_hash, /^\$argon2id\$/);
  assert.match(created.linux_password_hash, /^\$6\$/);

  const local = new BrowserSession();
  result = await actionResult(
    await local.form('/login', { username: localUsername, password: 'wrong-password' })
  );
  assert.equal(result.status, 400);
  result = await actionResult(
    await local.form('/login', { username: localUsername, password: temporaryPassword })
  );
  assert.equal(result.redirect, '/change-password');
  const localPassword = `Smoke-${suffix}-local!`;
  result = await actionResult(
    await local.form('/change-password', {
      newPassword: localPassword,
      confirmation: localPassword
    })
  );
  assert.equal(result.redirect, '/dashboard');
  // After the temporary password is replaced, changing it needs the current one.
  result = await actionResult(
    await local.form('/change-password', {
      newPassword: 'another-password-1',
      confirmation: 'another-password-1'
    })
  );
  assert.equal(result.status, 400);
  result = await actionResult(
    await new BrowserSession().form('/login', { username: localUsername, password: localPassword })
  );
  assert.equal(result.redirect, '/dashboard');

  // IGVI accounts cannot use password sign-in, even with their SSH password.
  result = await actionResult(
    await new BrowserSession().form('/login', {
      username: `one-${suffix}`,
      password: `Smoke-one-${suffix}-ssh!`
    })
  );
  assert.equal(result.status, 400);

  response = await admin.request('/admin/audit');
  const auditPage = await response.text();
  for (const action of [
    'user.registered',
    'user.created',
    'user.credentials_reset',
    'user.disabled',
    'user.enabled'
  ]) {
    assert.match(auditPage, new RegExp(action.replace('.', '\\.')));
  }

  console.log(`IGVI sign-in smoke test passed (${suffix}).`);
} finally {
  if (createdUsernames.length) {
    const ids = (await sql`select id from users where username in ${sql(createdUsernames)}`).map(
      (row) => row.id
    );
    if (ids.length) {
      await sql`delete from audit_events where target_type = 'user' and target_id in ${sql(ids)}`;
      await sql`delete from audit_events where actor_user_id in ${sql(ids)}`;
      await sql`delete from users where id in ${sql(ids)}`;
    }
  }
  await sql`delete from pending_sign_ins where oidc_subject like ${`smoke-%${suffix}`}`;
  await sql.end();
}
