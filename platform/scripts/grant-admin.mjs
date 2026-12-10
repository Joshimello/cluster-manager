import postgres from 'postgres';

// Grants administrator access to an existing platform user and re-enables the account.
// On a new installation, sign in with IGVI first to create your account, then run:
//
//   npm run admin:grant -- --username alice

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');

const argument = process.argv.indexOf('--username');
const username = argument === -1 ? '' : process.argv[argument + 1]?.trim().toLowerCase();
if (!username || !/^[a-z][a-z0-9_-]{2,31}$/.test(username)) {
  throw new Error('--username must identify an existing platform user');
}

const client = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => {} });

try {
  const user = await client.begin(async (transaction) => {
    await transaction`select pg_advisory_xact_lock(48712, 1)`;
    const [updated] = await transaction`
      update users set role = 'admin', status = 'active', updated_at = now()
      where username = ${username} and deleted_at is null
      returning id, username, oidc_subject is not null as igvi_linked
    `;
    if (!updated) throw new Error(`No platform user named ${username}`);
    await transaction`
      insert into audit_events (actor_user_id, action, target_type, target_id, metadata)
      values (null, 'user.admin_granted', 'user', ${updated.id}, ${JSON.stringify({ username })}::jsonb)
    `;
    return updated;
  });
  console.log(`Administrator access granted to ${user.username}.`);
  if (!user.igvi_linked) console.log('This is a local account; it signs in with its password.');
} finally {
  await client.end();
}
