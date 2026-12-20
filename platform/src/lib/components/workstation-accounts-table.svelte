<script lang="ts">
  import { resolve } from '$app/paths';
  import { browser } from '$app/environment';
  import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
  import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
  import ArrowUpDownIcon from '@lucide/svelte/icons/arrow-up-down';
  import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
  import AccountConfirmation from './account-confirmation.svelte';
  import { Badge } from '$lib/components/ui/badge/index.js';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import * as Table from '$lib/components/ui/table/index.js';
  import * as ToggleGroup from '$lib/components/ui/toggle-group/index.js';
  import { relativeTime } from '$lib/format';
  import { storageSize, usageDuration } from '$lib/user-usage';
  import type { loadAccountManagement } from '$lib/server/nodes/accounts';
  import type { loadWorkstationUsers } from '$lib/server/nodes/workstation-users';
  import type { WorkstationAccountRow } from '$lib/workstation-account-rows';

  type Row = WorkstationAccountRow<
    Awaited<ReturnType<typeof loadWorkstationUsers>>[number],
    Awaited<ReturnType<typeof loadAccountManagement>>['accounts'][number]
  >;
  type SortKey = 'name' | 'account' | 'storage' | 'booked' | 'gpu' | 'active';
  type Filter = 'all' | 'managed' | 'unmanaged' | 'active';

  let {
    rows,
    workstationName,
    supported,
    fresh,
    disk,
    simulated = false
  }: {
    rows: Row[];
    workstationName: string;
    supported: boolean;
    fresh: boolean;
    disk: { totalBytes: number; usedBytes: number } | null;
    simulated?: boolean;
  } = $props();

  const sortStorageKey = 'workstation-accounts-sort';
  const sortKeys: SortKey[] = ['name', 'account', 'storage', 'booked', 'gpu', 'active'];
  function savedSort(): { key: SortKey; descending: boolean } {
    if (browser) {
      const [key, direction] = (localStorage.getItem(sortStorageKey) ?? '').split(':');
      if (sortKeys.includes(key as SortKey))
        return { key: key as SortKey, descending: direction !== 'asc' };
    }
    return { key: 'storage', descending: true };
  }
  let sort = $state(savedSort());
  let query = $state('');
  let filter = $state<Filter>('all');

  const isManaged = (row: Row) => row.local?.managed || (!row.local && row.user !== null);
  const isActive = (row: Row) =>
    (row.user?.currentSessions ?? 0) > 0 || (row.user?.currentGpuCount ?? 0) > 0;

  // Larger values first when descending; rows without a value always go last.
  function sortValue(row: Row, key: SortKey): number | string | null {
    const user = row.user;
    switch (key) {
      case 'name':
        return (user?.displayName || row.username).toLowerCase();
      case 'account':
        return row.operation ? 0 : isManaged(row) ? 2 : 1;
      case 'storage':
        return user?.storageBytes ?? null;
      case 'booked':
        return user?.bookingUsagePercent ?? null;
      case 'gpu':
        return user?.gpuMilliseconds ?? null;
      case 'active':
        return user?.lastActivityAt ? new Date(user.lastActivityAt).getTime() : null;
    }
  }

  let counts = $derived({
    all: rows.length,
    managed: rows.filter(isManaged).length,
    unmanaged: rows.filter((row) => !isManaged(row)).length,
    active: rows.filter(isActive).length
  });
  let liveUnknown = $derived(rows.every((row) => !row.user || row.user.currentSessions === null));
  let homeTotal = $derived(rows.reduce((total, row) => total + (row.user?.storageBytes ?? 0), 0));
  let largestHome = $derived(Math.max(1, ...rows.map((row) => row.user?.storageBytes ?? 0)));

  let visible = $derived.by(() => {
    const needle = query.toLowerCase().trim();
    const filtered = rows.filter(
      (row) =>
        (filter === 'all' ||
          (filter === 'managed' && isManaged(row)) ||
          (filter === 'unmanaged' && !isManaged(row)) ||
          (filter === 'active' && isActive(row))) &&
        `${row.username} ${row.user?.displayName ?? ''}`.toLowerCase().includes(needle)
    );
    return filtered.sort((a, b) => {
      const left = sortValue(a, sort.key),
        right = sortValue(b, sort.key);
      if (left === null || right === null) {
        if (left === right) return a.username.localeCompare(b.username);
        return left === null ? 1 : -1;
      }
      const order = left < right ? -1 : left > right ? 1 : a.username.localeCompare(b.username);
      return sort.descending && left !== right ? -order : order;
    });
  });

  function sortBy(key: SortKey) {
    sort =
      sort.key === key
        ? { key, descending: !sort.descending }
        : { key, descending: key !== 'name' && key !== 'account' };
    if (browser) localStorage.setItem(sortStorageKey, `${key}:${sort.descending ? 'desc' : 'asc'}`);
  }

  // One confirmation dialog for the whole table, opened from a row's menu.
  type Pending = { kind: 'import' | 'remove' | 'retry'; row: Row };
  let pending = $state<Pending | null>(null);
  let dialogOpen = $state(false);
  function confirm(kind: Pending['kind'], row: Row) {
    pending = { kind, row };
    dialogOpen = true;
  }

  const canRemove = (row: Row) =>
    row.user !== null &&
    (row.local?.managed ||
      (!row.local && row.user.assignmentId !== null && row.user.accountState !== 'removed'));

  function operationLabel(row: Row) {
    const operation = row.operation;
    if (!operation) return null;
    const what = operation.kind === 'adopt' ? 'Import' : 'Removal';
    if (row.operationRetriable) return { text: `${what} ${operation.status}`, tone: 'error' };
    return { text: operation.kind === 'adopt' ? 'Importing…' : 'Removing…', tone: 'busy' };
  }

  function accountState(row: Row): { label: string; detail: string; tone: string } {
    const provisioning = row.user?.provisioningStatus;
    if (row.local && !row.local.managed)
      return {
        label: 'Not managed',
        detail: row.local.conflict || (row.local.canImport ? 'Can be imported' : ''),
        tone: 'unmanaged'
      };
    if (provisioning === 'error')
      return {
        label: 'Sync failed',
        detail: 'The node could not apply this account.',
        tone: 'error'
      };
    if (provisioning === 'pending')
      return {
        label: row.local ? 'Syncing' : 'Setting up',
        detail: 'Waiting for the node to apply changes.',
        tone: 'pending'
      };
    return { label: 'Managed', detail: '', tone: 'managed' };
  }

  function activityTitle(row: Row) {
    const user = row.user;
    if (!user || user.currentSessions === null) return 'Live activity unknown';
    if (!isActive(row)) return 'Not active now';
    return [
      user.currentSessions ? `${user.currentSessions} sessions` : '',
      user.currentGpuCount ? `${user.currentGpuCount} GPUs` : '',
      user.currentVramBytes ? `${storageSize(user.currentVramBytes)} VRAM` : ''
    ]
      .filter(Boolean)
      .join(' · ')
      .replace(/^/, 'Active now: ');
  }

  const columns: { key: SortKey; label: string; title: string; class?: string }[] = [
    { key: 'account', label: 'Account', title: 'Whether the platform manages this Linux account.' },
    {
      key: 'storage',
      label: 'Home storage',
      title: 'Allocated disk usage of the home directory on its own filesystem.'
    },
    {
      key: 'booked',
      label: 'Booked use',
      title:
        'GPU use during bookings divided by booked time within observed intervals. Booked hours below.'
    },
    {
      key: 'gpu',
      label: 'GPU time',
      title: 'Occupied GPU time, summed across GPUs. Outside-booking time shown below.'
    },
    { key: 'active', label: 'Last active', title: 'Last login or GPU activity seen here.' }
  ];
</script>

{#snippet sortHeader(key: SortKey, label: string, title: string)}
  <button
    type="button"
    {title}
    class="hover:text-foreground -mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 whitespace-nowrap"
    onclick={() => sortBy(key)}
    >{label}{#if sort.key !== key}<ArrowUpDownIcon
        class="size-3.5 opacity-40"
      />{:else if sort.descending}<ArrowDownIcon class="size-3.5" />{:else}<ArrowUpIcon
        class="size-3.5"
      />{/if}</button
  >
{/snippet}

<section class="grid min-w-0 gap-4" aria-labelledby="workstation-accounts-heading">
  <div class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h2 id="workstation-accounts-heading" class="text-xl font-semibold tracking-tight">
        Accounts
      </h2>
      <p class="text-muted-foreground mt-1 text-sm">
        Linux accounts on {workstationName} and how they use it.
      </p>
    </div>
  </div>

  {#if simulated}<p class="text-muted-foreground text-sm">
      Simulated workstation: sessions, GPU activity and storage are simulated.
    </p>{/if}
  {#if !supported}<p class="text-muted-foreground text-sm">
      This node needs an update before accounts can be listed, imported or removed.
    </p>{:else if !fresh}<p class="text-muted-foreground text-sm">
      Waiting for a fresh account scan from the node. Import and removal are unavailable until then.
    </p>{/if}

  <dl class="grid gap-3 sm:grid-cols-3">
    <div class="rounded-lg border px-4 py-3">
      <dt class="text-muted-foreground text-xs">Accounts</dt>
      <dd class="mt-1 text-2xl font-semibold tabular-nums">{counts.all}</dd>
      <dd class="text-muted-foreground text-xs">{counts.managed} managed by the platform</dd>
    </div>
    <div class="rounded-lg border px-4 py-3">
      <dt class="text-muted-foreground text-xs">Active now</dt>
      <dd class="mt-1 text-2xl font-semibold tabular-nums">
        {liveUnknown ? '—' : counts.active}
      </dd>
      <dd class="text-muted-foreground text-xs">
        {liveUnknown
          ? 'Live activity unknown'
          : `${rows.reduce((total, row) => total + (row.user?.currentGpuCount ?? 0), 0)} GPUs in use`}
      </dd>
    </div>
    <div class="rounded-lg border px-4 py-3">
      <dt class="text-muted-foreground text-xs">Home storage</dt>
      <dd class="mt-1 text-2xl font-semibold tabular-nums">{storageSize(homeTotal)}</dd>
      <dd class="text-muted-foreground text-xs">
        {disk
          ? `Disk ${storageSize(disk.usedBytes)} of ${storageSize(disk.totalBytes)} used (${Math.round((disk.usedBytes / Math.max(1, disk.totalBytes)) * 100)}%)`
          : 'Disk usage unknown'}
      </dd>
    </div>
  </dl>

  <div class="flex flex-wrap items-center justify-between gap-3">
    <ToggleGroup.Root
      type="single"
      variant="outline"
      size="sm"
      value={filter}
      onValueChange={(value) => {
        if (value) filter = value as Filter;
      }}
      aria-label="Filter accounts"
    >
      {#each [['all', 'All'], ['managed', 'Managed'], ['unmanaged', 'Not managed'], ['active', 'Active now']] as [value, label] (value)}
        <ToggleGroup.Item {value} class="gap-1.5 px-3"
          >{label}<span class="text-muted-foreground tabular-nums">{counts[value as Filter]}</span
          ></ToggleGroup.Item
        >
      {/each}
    </ToggleGroup.Root>
    <Input
      type="search"
      aria-label="Search accounts"
      placeholder="Search accounts…"
      bind:value={query}
      class="w-full sm:max-w-xs"
    />
  </div>

  <div class="overflow-hidden rounded-lg border">
    <Table.Root>
      <Table.Caption class="sr-only">Accounts on {workstationName} and their usage</Table.Caption>
      <Table.Header>
        <Table.Row class="hover:bg-transparent">
          <Table.Head
            class="bg-background sticky left-0 z-10 pl-4"
            aria-sort={sort.key === 'name'
              ? sort.descending
                ? 'descending'
                : 'ascending'
              : 'none'}
            >{@render sortHeader('name', 'User', 'Platform name and Linux username.')}</Table.Head
          >
          {#each columns as column (column.key)}
            <Table.Head
              aria-sort={sort.key === column.key
                ? sort.descending
                  ? 'descending'
                  : 'ascending'
                : 'none'}>{@render sortHeader(column.key, column.label, column.title)}</Table.Head
            >
          {/each}
          <Table.Head class="w-12 pr-4"><span class="sr-only">Actions</span></Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each visible as row (row.key)}
          {@const user = row.user}
          {@const state = accountState(row)}
          {@const operation = operationLabel(row)}
          <Table.Row>
            <Table.Cell class="bg-background sticky left-0 z-10 min-w-40 py-3 pl-4">
              <div class="flex items-start gap-2.5">
                <span
                  class={[
                    'mt-1.5 size-2 shrink-0 rounded-full',
                    isActive(row) ? 'bg-emerald-500' : 'bg-muted-foreground/25'
                  ]}
                  title={activityTitle(row)}
                  aria-label={activityTitle(row)}
                ></span>
                <div class="grid min-w-0 gap-0.5">
                  <div class="flex items-center gap-2">
                    {#if user && !user.deletedAt}<!-- eslint-disable svelte/no-navigation-without-resolve --><a
                        class="truncate font-medium underline-offset-4 hover:underline"
                        href={`${resolve('/admin/users')}?user=${user.id}`}>{user.displayName}</a
                      ><!-- eslint-enable svelte/no-navigation-without-resolve -->{:else}<span
                        class="truncate font-medium">{user?.displayName ?? row.username}</span
                      >{/if}
                    {#if user?.deletedAt}<Badge variant="outline">Deleted</Badge
                      >{:else if user?.status === 'disabled'}<Badge variant="outline"
                        >Disabled</Badge
                      >{/if}
                  </div>
                  <span class="text-muted-foreground font-mono text-xs"
                    >{user ? row.username : `UID ${row.local?.uid}`}</span
                  >
                </div>
              </div>
            </Table.Cell>
            <Table.Cell class="whitespace-nowrap">
              <div class="grid justify-items-start gap-1">
                <span class="inline-flex items-center gap-1.5" title={state.detail || undefined}
                  ><span
                    aria-hidden="true"
                    class={[
                      'size-1.5 rounded-full',
                      state.tone === 'managed' && 'bg-emerald-500',
                      state.tone === 'pending' && 'bg-amber-500',
                      state.tone === 'error' && 'bg-destructive',
                      state.tone === 'unmanaged' && 'bg-muted-foreground/40'
                    ]}
                  ></span>{state.label}</span
                >
                {#if operation}<Badge
                    variant={operation.tone === 'error' ? 'destructive' : 'secondary'}
                    >{operation.text}</Badge
                  >{:else if state.tone === 'unmanaged' && state.detail}<span
                    class="text-muted-foreground max-w-44 truncate text-xs"
                    title={state.detail}>{state.detail}</span
                  >{/if}
              </div>
            </Table.Cell>
            <Table.Cell class="min-w-28">
              {#if user?.storageBytes !== null && user?.storageBytes !== undefined}
                <div class="grid gap-1">
                  <span class="tabular-nums">{storageSize(user.storageBytes)}</span>
                  <div class="bg-muted h-1 w-24 overflow-hidden rounded-full" aria-hidden="true">
                    <div
                      class="bg-foreground/60 h-full rounded-full"
                      style:width={`${Math.max(2, (user.storageBytes / largestHome) * 100)}%`}
                    ></div>
                  </div>
                  {#if user.storageStatus && user.storageStatus !== 'measured'}<span
                      class="text-xs text-amber-700 dark:text-amber-400"
                      title={user.storageObservedAt
                        ? `Measured ${new Date(user.storageObservedAt).toLocaleString()}`
                        : undefined}
                      >Last scan {user.storageStatus
                        .replace('scan_', '')
                        .replaceAll('_', ' ')}</span
                    >{:else if user.storageStale && user.storageObservedAt}<span
                      class="text-muted-foreground text-xs"
                      >Measured {relativeTime(user.storageObservedAt)}</span
                    >{/if}
                </div>
              {:else if user?.storageStatus && user.storageStatus !== 'measured'}<span
                  class="text-xs text-amber-700 dark:text-amber-400"
                  >{user.storageStatus === 'identity_mismatch'
                    ? 'Home not owned by user'
                    : 'Scan failed'}</span
                >{:else if user}<span class="text-muted-foreground text-xs">Measuring…</span
                >{:else}<span class="text-muted-foreground">—</span>{/if}
            </Table.Cell>
            <Table.Cell>
              {#if user?.bookingUsagePercent !== null && user?.bookingUsagePercent !== undefined}
                <div class="grid gap-1">
                  <span class="tabular-nums">{user.bookingUsagePercent.toFixed(0)}%</span>
                  <div class="bg-muted h-1 w-20 overflow-hidden rounded-full" aria-hidden="true">
                    <div
                      class={[
                        'h-full rounded-full',
                        user.bookingUsagePercent < 25
                          ? 'bg-amber-500'
                          : user.bookingUsagePercent < 60
                            ? 'bg-foreground/60'
                            : 'bg-emerald-500'
                      ]}
                      style:width={`${Math.max(2, user.bookingUsagePercent)}%`}
                    ></div>
                  </div>
                  <span
                    class="text-muted-foreground text-xs whitespace-nowrap"
                    title={`${user.bookingCount} bookings, ${usageDuration(user.scheduledMilliseconds)} scheduled so far`}
                    >{usageDuration(user.bookedGpuMilliseconds ?? 0)} of {usageDuration(
                      user.observedScheduledMilliseconds ?? 0
                    )} booked{user.upcomingMilliseconds
                      ? ` · ${usageDuration(user.upcomingMilliseconds)} upcoming`
                      : ''}</span
                  >
                </div>
              {:else}<span class="text-muted-foreground">—</span>{/if}
            </Table.Cell>
            <Table.Cell class="whitespace-nowrap">
              {#if user?.gpuMilliseconds !== null && user?.gpuMilliseconds !== undefined}
                <span class="tabular-nums">{usageDuration(user.gpuMilliseconds)}</span>
                {#if user.outsideBookingMilliseconds}<span
                    class="text-muted-foreground block text-xs"
                    >{usageDuration(user.outsideBookingMilliseconds)} outside bookings</span
                  >{/if}
              {:else}<span class="text-muted-foreground">—</span>{/if}
            </Table.Cell>
            <Table.Cell class="whitespace-nowrap">
              {#if user?.lastActivityAt}<span title={new Date(user.lastActivityAt).toLocaleString()}
                  >{relativeTime(user.lastActivityAt)}</span
                >{:else}<span class="text-muted-foreground">—</span>{/if}
              {#if user?.loginMilliseconds}<span class="text-muted-foreground block text-xs"
                  >{usageDuration(user.loginMilliseconds)} logged in</span
                >{/if}
            </Table.Cell>
            <Table.Cell class="pr-4 text-right">
              <DropdownMenu.Root>
                <DropdownMenu.Trigger>
                  {#snippet child({ props })}
                    <Button
                      {...props}
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Actions for ${row.username}`}><EllipsisIcon /></Button
                    >
                  {/snippet}
                </DropdownMenu.Trigger>
                <DropdownMenu.Content align="end" class="w-52">
                  {#if user && !user.deletedAt}
                    <DropdownMenu.Item>
                      {#snippet child({ props })}
                        <!-- eslint-disable svelte/no-navigation-without-resolve -->
                        <a {...props} href={`${resolve('/admin/users')}?user=${user.id}`}
                          >View user</a
                        >
                        <!-- eslint-enable svelte/no-navigation-without-resolve -->
                      {/snippet}
                    </DropdownMenu.Item>
                  {/if}
                  {#if row.local && !row.local.managed}
                    <DropdownMenu.Item
                      disabled={!row.local.canImport}
                      onSelect={() => confirm('import', row)}>Import account…</DropdownMenu.Item
                    >
                  {/if}
                  {#if row.operationRetriable}
                    <DropdownMenu.Item onSelect={() => confirm('retry', row)}
                      >Retry {row.operation?.kind === 'adopt'
                        ? 'import'
                        : 'removal'}…</DropdownMenu.Item
                    >
                  {/if}
                  {#if canRemove(row)}
                    <DropdownMenu.Separator />
                    <DropdownMenu.Item
                      variant="destructive"
                      disabled={!supported || (row.local !== null && !fresh)}
                      onSelect={() => confirm('remove', row)}
                      >Remove from workstation…</DropdownMenu.Item
                    >
                  {/if}
                  {#if !(user && !user.deletedAt) && !(row.local && !row.local.managed) && !row.operationRetriable && !canRemove(row)}
                    <DropdownMenu.Item disabled>No actions available</DropdownMenu.Item>
                  {/if}
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            </Table.Cell>
          </Table.Row>
        {:else}
          <Table.Row class="hover:bg-transparent">
            <Table.Cell colspan={columns.length + 2} class="text-muted-foreground py-10 text-center"
              >{query || filter !== 'all'
                ? 'No matching accounts.'
                : 'No accounts reported yet.'}</Table.Cell
            >
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </div>
</section>

{#if pending}
  {@const row = pending.row}
  {#if pending.kind === 'remove' && row.user}
    <AccountConfirmation
      bind:open={dialogOpen}
      showTrigger={false}
      action="?/removeAccount"
      username={row.username}
      label="Remove from workstation"
      description="Revoke access and remove this Linux account from this workstation. The platform user and other workstation assignments remain. Home files are kept unless selected below. Offline or busy cleanup requires an explicit retry."
      fields={{ userId: row.user.id }}
      targets={[`${workstationName} · ${row.local?.home ?? `/home/${row.username}`}`]}
      allowHomeDeletion
    />
  {:else if pending.kind === 'import' && row.local}
    <AccountConfirmation
      bind:open={dialogOpen}
      showTrigger={false}
      action="?/importAccount"
      username={row.username}
      label="Import account"
      description="Transfer full management of this existing Linux account, including deletion rights. Its numeric identity and home files are preserved. A new platform user becomes a local account with a temporary password for platform sign-in and SSH. An existing matching user keeps their password."
      fields={{ username: row.username, fingerprint: row.local.fingerprint }}
      targets={[
        `${row.username} · UID/GID ${row.local.uid}:${row.local.gid}`,
        `${workstationName} · ${row.local.home}`
      ]}
    />
  {:else if pending.kind === 'retry' && row.operation}
    <AccountConfirmation
      bind:open={dialogOpen}
      showTrigger={false}
      action="?/retryAccount"
      username={row.username}
      label="Retry"
      description="Retry this account operation using a fresh node scan. Existing home-deletion choices remain unchanged."
      fields={{ operationId: row.operation.id }}
      targets={[`${workstationName} · ${row.operation.account.home}`]}
    />
  {/if}
{/if}
