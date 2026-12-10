# Cluster Manager

Cluster Manager is a small, self-hosted platform for operating shared Debian and Ubuntu GPU
workstations in a research lab. It combines a central web application with a
privileged node service on each workstation.

The platform manages users, workstation access, GPU reservations, monitoring, and
auditing. Users keep local Linux accounts and connect directly over SSH; the node
reconciles those accounts and reports host and NVIDIA telemetry.

## Features

- Central user, role, workstation, and access management
- Confirmed user and workstation deletion with access revocation and retained history
- Independent assignment of one user to multiple workstations
- Shared platform and Linux password authentication without plaintext storage
- Consistent platform-assigned UID/GID values for optional shared NFS storage
- Collision-safe Linux account, private-group, home, SSH, and rootless Podman setup
- Live and historical CPU, memory, storage, GPU, and process monitoring
- Admin-triggered, thermal-guarded whole-system or per-GPU `gpu-burn` diagnostics
- Fixed-slot GPU reservations, configurable quotas, and a seven-day booking timeline
- User stop requests and narrowly scoped, administrator-approved process termination
- Audited privileged actions, node enrollment, credential rotation, and revocation
- Release-backed `cluster-node` installation, diagnostics, safe uninstall, and
  rollback-protected updates from the admin UI
- Docker Compose development environment with two simulated GPU workstations

## Architecture

```mermaid
flowchart LR
    U[Users and administrators] -->|HTTPS or private-overlay HTTP| P[SvelteKit platform]
    P --> DB[(PostgreSQL)]

    N1[cluster-node on WS01] -->|Authenticated state and telemetry| P
    N2[cluster-node on WS02] -->|Authenticated state and telemetry| P

    N1 --> L1[Linux accounts, SSH, Podman]
    N1 --> G1[NVIDIA GPUs]
    N2 --> L2[Linux accounts, SSH, Podman]
    N2 --> G2[NVIDIA GPUs]

    P -->|Bounded diagnostic instruction| N1
    N1 -->|Pinned Podman + NVIDIA CDI workload| G1

    L1 -. Optional shared project files .-> NAS[(NAS / NFS)]
    L2 -. Optional shared project files .-> NAS
```

The platform is the source of truth. Nodes pull authenticated desired state and
report observed state; they do not expose a generic remote-command interface.

## Quick start

Requirements: Docker with Docker Compose. HTTPS is the production default; explicitly
allowed HTTP is supported when access stays inside an encrypted private overlay.

```bash
git clone https://github.com/Joshimello/cluster-manager.git
cd cluster-manager
cp .env.production.example .env
chmod 600 .env
${EDITOR:-vi} .env
docker compose pull
docker compose up -d --wait
```

The Compose file pulls the prebuilt multi-architecture platform image from GitHub
Container Registry and starts it with PostgreSQL. Configure the documented HTTPS
reverse proxy, or set `ALLOW_HTTP=true` and bind specifically to a trusted private
overlay address. Sign-in uses IGVI (OpenID Connect); set the `OIDC_*` values in `.env`
first and see [IGVI sign-in](docs/igvi-sign-in.md). Sign in with IGVI, choose your
username and SSH password, then make that account the administrator:

```bash
docker compose exec platform npm run admin:grant -- --username <your username>
```

For source-mounted development with simulated workstations, use the
[development guide](docs/development.md).

To install a real Debian or Ubuntu node from the latest verified release:

```bash
curl -fsSL https://raw.githubusercontent.com/Joshimello/cluster-manager/main/install-node.sh | sudo bash
sudo /usr/local/sbin/cluster-node setup
```

## Updates

For release checks and updates from **Admin → Updates**, see the
[one-time updater setup](docs/platform-updates.md).

On the management host, run these from the repository directory. If `.env` pins
`PLATFORM_VERSION`, set it to the desired release tag first; `latest` follows the
newest stable release.

```bash
scripts/backup-database.sh backups/pre-update.dump
git pull --ff-only
docker compose pull
docker compose up -d --wait
docker compose ps
```

On each workstation, update the installed node and check its health:

```bash
sudo /usr/local/sbin/cluster-node upgrade
sudo systemctl restart cluster-node
sudo /usr/local/sbin/cluster-node doctor
```

Nodes with managed-update support can also be updated from **Administration →
Workstations → Node software update**. See [production operations](docs/operations.md)
and [node installation](docs/node-installation.md) for rollback and troubleshooting.

## Documentation

- [Development guide](docs/development.md)
- [Account management and migration](docs/account-management.md)
- [Node installation and lifecycle](docs/node-installation.md)
- [Manual node installation](docs/node-installation-manual.md)
- [Production operations](docs/operations.md)
- [Security review](docs/security-review.md)
- [Latest release](https://github.com/Joshimello/cluster-manager/releases/latest)
