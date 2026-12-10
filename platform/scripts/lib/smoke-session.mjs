import assert from 'node:assert/strict';

import { parse } from 'devalue';

// Shared helpers for workflow smoke tests. They run against the development stack and
// sign in through the mock IGVI provider (docker-compose.dev.yml `mock-oidc`).

export const baseUrl = process.env.BASE_URL ?? 'http://localhost:5173';
// IGVI subject of an administrator account (the mock provider uses the sign-in name).
export const adminIgviSubject = process.env.ADMIN_IGVI_SUBJECT ?? 'admin';

export class BrowserSession {
  cookies = new Map();

  #store(response) {
    for (const value of response.headers.getSetCookie()) {
      const [pair, ...attributes] = value.split(';');
      const separator = pair.indexOf('=');
      const name = pair.slice(0, separator).trim();
      const expired = attributes.some((attribute) => /^\s*max-age=0\s*$/i.test(attribute));
      if (expired || !pair.slice(separator + 1)) this.cookies.delete(name);
      else this.cookies.set(name, pair.slice(separator + 1));
    }
  }

  async request(path, init = {}) {
    const headers = new Headers(init.headers);
    if (this.cookies.size)
      headers.set(
        'cookie',
        [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ')
      );
    const response = await fetch(new URL(path, baseUrl), { ...init, headers, redirect: 'manual' });
    this.#store(response);
    return response;
  }

  async form(path, values) {
    return this.request(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
        origin: baseUrl
      },
      body: new URLSearchParams(values)
    });
  }

  /** Signs in through the mock IGVI provider and returns where the platform redirected. */
  async signIn({ subject, username = subject, name = username }) {
    const start = await this.request('/login/start');
    assert.equal(start.status, 302, 'Sign-in should redirect to the identity provider');
    const authorize = await fetch(start.headers.get('location'), {
      method: 'POST',
      redirect: 'manual',
      body: new URLSearchParams({
        username: subject,
        claims: JSON.stringify({ preferred_username: username, name })
      })
    });
    assert.equal(authorize.status, 302, 'The identity provider should return to the platform');
    const callback = new URL(authorize.headers.get('location'));
    const finished = await this.request(callback.pathname + callback.search);
    assert.equal(finished.status, 303, 'The callback should redirect');
    return finished.headers.get('location');
  }
}

export async function actionResult(response) {
  const payload = await response.json();
  if (payload.type === 'redirect') return { redirect: payload.location, status: payload.status };
  return { ...parse(payload.data), status: payload.status };
}

/** Signs in as the administrator linked to ADMIN_IGVI_SUBJECT. */
export async function signInAdmin() {
  const admin = new BrowserSession();
  const location = await admin.signIn({ subject: adminIgviSubject });
  assert.equal(location, '/', `IGVI subject ${adminIgviSubject} must belong to an administrator`);
  return admin;
}

/** Signs in as a new IGVI identity and registers a platform account for it. */
export async function registerUser(sql, username, displayName = username) {
  const user = new BrowserSession();
  const subject = `smoke-${username}`;
  assert.equal(await user.signIn({ subject, name: displayName }), '/welcome');
  const password = `Smoke-${username}-password!`;
  const result = await actionResult(
    await user.form('/welcome', { username, password, confirmation: password })
  );
  assert.equal(result.redirect, '/dashboard');
  const [row] = await sql`select id from users where username = ${username}`;
  assert.ok(row?.id, `${username} should exist after registration`);
  return { userId: row.id, user, password };
}
