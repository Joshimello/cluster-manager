# IGVI sign-in

People sign in to Cluster Manager with their IGVI account through the lab's authentik
server, using the OpenID Connect authorization code flow with PKCE. People without an
IGVI account, such as external collaborators, use a **local account** with a password
instead.

There are two kinds of account:

| Account | Platform sign-in                                             | SSH password                     |
| ------- | ------------------------------------------------------------ | -------------------------------- |
| IGVI    | **Sign in with IGVI** only                                   | Separate, chosen in the platform |
| Local   | Username and password under **Sign in with a local account** | The same password                |

Both kinds of password are synchronized to the person's assigned workstations.

## How accounts work

- **First sign-in.** An IGVI user without an account is asked to choose a
  workstation username and an SSH password. The username must be a valid Linux login
  (3–32 lowercase letters, numbers, `_` or `-`, starting with a letter), cannot be a
  reserved system name, and cannot be changed later. The new account is a regular user
  with no workstation access until an administrator assigns one.
- **Later sign-ins.** The account is found by the stable IGVI subject. The display name
  is refreshed from the IGVI profile each time.
- **SSH password.** Users change it under **Account → Change SSH password**. Signing in
  with IGVI is enough to change it, so a forgotten SSH password needs no administrator.
  **Reset SSH password** in **Administration → Users** issues a temporary one that the
  user must replace at their next visit.
- **Local accounts** are created by an administrator with **Create local account** in
  **Administration → Users**, or by importing an existing Linux account from a
  workstation. The temporary password is shown once; the person signs in with it and
  must choose a new one. Changing it later requires the current password. A forgotten
  password is reset by an administrator, which also signs the person out. IGVI accounts
  cannot use password sign-in.
- **Disabled accounts** cannot sign in. Disabling someone in authentik does not touch
  their Cluster Manager account or workstation access; disable or delete them in
  **Administration → Users**.

## The first administrator

Every account starts as a regular user. After signing in with IGVI and choosing a
username, grant administrator access from the deployment host:

```bash
docker compose exec platform npm run admin:grant -- --username <username>
```

The same command recovers access if no administrator can sign in.

## Accounts without IGVI sign-in

An account is tied to IGVI by its `oidc_subject`, which is the authentik user's `uid`
(the provider uses hashed user IDs). Without one it is a local account. To move a local
account to IGVI sign-in, for example when an external collaborator later receives an
IGVI account, link it from the deployment host with the person's authentik `uid` (shown
in the authentik admin interface under **Directory → Users**, or by the API). Their SSH
password is kept; their platform password stops working:

```bash
docker compose exec -T postgres psql -U cluster_manager -d cluster_manager -c \
  "update users set oidc_subject = '<authentik uid>', password_hash = null where username = '<username>' and deleted_at is null"
```

If the person already created a second account on the welcome page, delete that one
first in **Administration → Users**.

## authentik configuration

The production setup uses an OAuth2/OpenID provider named **Cluster Manager** and an
application with the slug `cluster-manager`:

| Setting               | Value                                             |
| --------------------- | ------------------------------------------------- |
| Client type           | Confidential                                      |
| Redirect URI (strict) | `https://gpu.igvi.cs.nthu.edu.tw/login/callback`  |
| Scopes                | `openid`, `profile`, `email`                      |
| Subject mode          | Hashed user ID                                    |
| Signing key           | The same RS256 key as other IGVI applications     |
| Authorization flow    | `default-provider-authorization-implicit-consent` |
| Access                | Policy binding to the `Members` group             |

Set these in the platform's `.env`, copying the client ID and secret from the provider
in the authentik admin interface (**Applications → Providers → Cluster Manager**):

```bash
OIDC_ISSUER=https://auth.igvi.cs.nthu.edu.tw/application/o/cluster-manager/
OIDC_CLIENT_ID=<client ID>
OIDC_CLIENT_SECRET=<client secret>
```

The platform refuses to start in production without all three. The issuer must use
HTTPS unless `ALLOW_HTTP=true`.

## Upgrading from password sign-in

Migration `0023` adds IGVI identities without changing existing passwords, so right
after the upgrade every existing account is a local account and keeps working. To
upgrade:

1. Add the three `OIDC_*` settings and update the platform.
2. Before announcing the change, link every existing account that has an IGVI account
   as shown above (clearing its platform password), in a single SQL file prepared from
   the authentik user list. Accounts left unlinked stay local accounts.
3. Sign in with IGVI and confirm your account still has administrator access.

## Development

The development stack runs a mock identity provider (`mock-oidc`) at
`http://oidc.localhost:8080/default`. Its sign-in page accepts any subject and optional
claims such as `{"preferred_username": "alice", "name": "Alice"}`. Browsers resolve
`*.localhost` to this machine; the platform container reaches the same address through
`host-gateway`, so the issuer matches on both sides. The smoke tests drive this
provider directly, signing in as the administrator with IGVI subject `ADMIN_IGVI_SUBJECT` (default
`admin`).
