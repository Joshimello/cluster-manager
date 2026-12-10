<script lang="ts">
  import ArrowUpDownIcon from '@lucide/svelte/icons/arrow-up-down';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import UsersIcon from '@lucide/svelte/icons/users';
  import {
    createColumnHelper,
    createPaginatedRowModel,
    createSortedRowModel,
    createTable,
    rowPaginationFeature,
    rowSortingFeature,
    sortFn_alphanumeric,
    sortFn_text,
    tableFeatures
  } from '@tanstack/svelte-table';
  import { enhance } from '$app/forms';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import * as Dialog from '$lib/components/ui/dialog/index.js';
  import * as Sheet from '$lib/components/ui/sheet/index.js';
  import AccountConfirmation from '$lib/components/account-confirmation.svelte';
  import AccountOperations from '$lib/components/account-operations.svelte';
  import CredentialDisplay from '$lib/components/credential-display.svelte';
  import FeedbackAlert from '$lib/components/feedback-alert.svelte';
  import PageHeader from '$lib/components/page-header.svelte';
  import StatusBadge from '$lib/components/status-badge.svelte';
  import { Badge } from '$lib/components/ui/badge/index.js';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import * as Select from '$lib/components/ui/select/index.js';
  import * as Table from '$lib/components/ui/table/index.js';
  import type { PageData } from './$types';

  let { data, form } = $props();
  let createOpen = $state(false);
  // HTML patterns use the regex v flag, where '-' must be escaped inside a class.
  const usernamePattern = '[a-z][a-z0-9_\\-]{2,31}';
  let search = $state('');
  let selectedUserId = $derived(page.url.searchParams.get('user'));
  let selectedUser = $derived(data.users.find((user) => user.id === selectedUserId) ?? null);
  const sheetActions = [
    'edit',
    'setStatus',
    'resetPassword',
    'assignWorkstation',
    'revokeWorkstation'
  ];
  function selectUser(id: string | null) {
    const url = new URL(page.url.pathname, page.url.origin);
    if (id) url.searchParams.set('user', id);
    // Same typed route; only the selected-user query parameter changes.
    // eslint-disable-next-line svelte/no-navigation-without-resolve
    void goto(url, { noScroll: true, keepFocus: true });
  }
  let filteredUsers = $derived(
    data.users.filter((user) =>
      `${user.username} ${user.displayName} ${user.role} ${user.status} ${user.oidcUsername ?? ''}`
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    )
  );
  const features = tableFeatures({
    rowPaginationFeature,
    rowSortingFeature,
    paginatedRowModel: createPaginatedRowModel(),
    sortedRowModel: createSortedRowModel(),
    sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text }
  });
  const columnHelper = createColumnHelper<typeof features, PageData['users'][number]>();
  const columns = columnHelper.columns([
    columnHelper.accessor('displayName', { id: 'user', header: 'User', sortFn: 'text' }),
    columnHelper.accessor(
      (user) => data.assignments.filter((assignment) => assignment.userId === user.id).length,
      { id: 'workstations', header: 'Workstations' }
    ),
    columnHelper.accessor((user) => user.createdAt.getTime(), {
      id: 'created',
      header: 'Created'
    })
  ]);
  const table = createTable({
    features,
    columns,
    get data() {
      return filteredUsers;
    },
    getRowId: (user) => user.id
  });
  let dateFormatter = $derived(
    new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: data.user.timeZone ?? 'UTC'
    })
  );
  const bytes = new Intl.NumberFormat(undefined, {
    style: 'unit',
    unit: 'gigabyte',
    maximumFractionDigits: 1
  });
  const gigabytes = (value: number) => bytes.format(value / 1_000_000_000);

  $effect(() => {
    if (form?.action === 'create' && !form.success) createOpen = true;
  });
</script>

<svelte:head><title>Users</title></svelte:head>

<main class="grid w-full min-w-0 content-start gap-6">
  <div class="flex flex-wrap items-start justify-between gap-4">
    <PageHeader
      title="Users"
      description="People create their own account by signing in with IGVI. Create local accounts for people without one."
    />
    <Button variant="outline" onclick={() => (createOpen = true)}>
      <PlusIcon data-icon="inline-start" />Create local account
    </Button>
  </div>

  {#if form?.message && !(form.action === 'create' && !form.success)}
    <FeedbackAlert message={form.message} success={form.success} />
  {/if}

  {#if form?.action === 'create' && form.temporaryPassword}
    <CredentialDisplay
      title="Copy this temporary password now"
      description="It is shown only in this response. The user signs in with it under “Sign in with a local account” and must choose a new password, which is also their SSH password."
      entries={[
        { label: 'Username', value: form.credentialUsername },
        { label: 'Temporary password', value: form.temporaryPassword }
      ]}
    />
  {/if}

  <Dialog.Root bind:open={createOpen}>
    <Dialog.Content class="sm:max-w-md">
      <Dialog.Header>
        <Dialog.Title>Create local account</Dialog.Title>
        <Dialog.Description>
          For people without an IGVI account. They sign in with a password instead of IGVI. A
          temporary password is generated and shown once.
        </Dialog.Description>
      </Dialog.Header>
      {#if form?.action === 'create' && !form.success && form.message}
        <FeedbackAlert message={form.message} />
      {/if}
      <form class="grid gap-4" method="POST" action="?/create">
        <div class="grid gap-2">
          <Label for="create-username">Username / Linux login</Label>
          <Input
            id="create-username"
            name="username"
            pattern={usernamePattern}
            maxlength={32}
            autocapitalize="none"
            required
            value={form?.action === 'create' ? (form.values?.username ?? '') : ''}
          />
        </div>
        <div class="grid gap-2">
          <Label for="create-display-name">Display name</Label>
          <Input
            id="create-display-name"
            name="displayName"
            maxlength={120}
            required
            value={form?.action === 'create' ? (form.values?.displayName ?? '') : ''}
          />
        </div>
        <div class="grid gap-2">
          <Label for="create-role">Role</Label>
          <Select.Root
            type="single"
            name="role"
            value={form?.action === 'create' ? (form.values?.role ?? 'user') : 'user'}
          >
            <Select.Trigger id="create-role" class="w-full"><Select.Value /></Select.Trigger>
            <Select.Content>
              <Select.Item value="user">User</Select.Item>
              <Select.Item value="admin">Admin</Select.Item>
            </Select.Content>
          </Select.Root>
        </div>
        <Dialog.Footer>
          <Button variant="outline" type="button" onclick={() => (createOpen = false)}
            >Cancel</Button
          >
          <Button type="submit">Create account</Button>
        </Dialog.Footer>
      </form>
    </Dialog.Content>
  </Dialog.Root>

  <Card.Root>
    <Card.Header class="gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div class="space-y-1.5">
        <Card.Title>Platform users</Card.Title>
        <Card.Description>Manage identities and workstation access.</Card.Description>
      </div>
      <div class="flex w-full flex-wrap items-center gap-3 sm:w-auto">
        <Badge variant="secondary">
          {search.trim()
            ? `${filteredUsers.length} of ${data.users.length}`
            : `${data.users.length} total`}
        </Badge>
        <Input
          class="min-w-40 flex-1 sm:w-64"
          type="search"
          aria-label="Search users"
          placeholder="Search users"
          value={search}
          oninput={(event) => {
            search = event.currentTarget.value;
            table.setPageIndex(0);
          }}
        />
      </div>
    </Card.Header>
    {#if data.users.length === 0}
      <div
        class="text-muted-foreground flex flex-col items-center gap-3 px-6 py-12 text-center text-sm"
      >
        <UsersIcon class="size-9" aria-hidden="true" />
        <p>No platform users have been created.</p>
      </div>
    {:else if filteredUsers.length === 0}
      <p class="text-muted-foreground px-6 py-10 text-center text-sm">
        No users match your search.
      </p>
    {:else}
      <Table.Root>
        <Table.Caption class="sr-only">Platform users and account management</Table.Caption>
        <Table.Header>
          <Table.Row>
            <Table.Head
              class="pl-6"
              aria-sort={table.getColumn('user')?.getIsSorted() === 'asc'
                ? 'ascending'
                : table.getColumn('user')?.getIsSorted() === 'desc'
                  ? 'descending'
                  : 'none'}
            >
              <Button
                variant="ghost"
                size="sm"
                class="-ml-3"
                onclick={() => table.getColumn('user')?.toggleSorting()}
              >
                User <ArrowUpDownIcon class="ml-1 size-4" aria-hidden="true" />
              </Button>
            </Table.Head>
            <Table.Head
              class="hidden md:table-cell"
              aria-sort={table.getColumn('workstations')?.getIsSorted() === 'asc'
                ? 'ascending'
                : table.getColumn('workstations')?.getIsSorted() === 'desc'
                  ? 'descending'
                  : 'none'}
            >
              <Button
                variant="ghost"
                size="sm"
                class="-ml-3"
                onclick={() => table.getColumn('workstations')?.toggleSorting()}
              >
                Workstations <ArrowUpDownIcon class="ml-1 size-4" aria-hidden="true" />
              </Button>
            </Table.Head>
            <Table.Head class="hidden lg:table-cell">Activity</Table.Head>
            <Table.Head
              class="hidden xl:table-cell"
              aria-sort={table.getColumn('created')?.getIsSorted() === 'asc'
                ? 'ascending'
                : table.getColumn('created')?.getIsSorted() === 'desc'
                  ? 'descending'
                  : 'none'}
            >
              <Button
                variant="ghost"
                size="sm"
                class="-ml-3"
                onclick={() => table.getColumn('created')?.toggleSorting()}
              >
                Created <ArrowUpDownIcon class="ml-1 size-4" aria-hidden="true" />
              </Button>
            </Table.Head>
            <Table.Head class="pr-6 text-right">Actions</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each table.getRowModel().rows as row (row.id)}
            {@const user = row.original}
            {@const userAssignments = data.assignments.filter(
              (candidate) => candidate.userId === user.id
            )}
            <Table.Row
              class="cursor-pointer"
              data-state={selectedUserId === user.id ? 'selected' : undefined}
              onclick={() => selectUser(user.id)}
            >
              <Table.Cell class="pl-6 whitespace-normal">
                <div class="font-medium">{user.displayName}</div>
                <div class="text-muted-foreground text-xs">{user.username}</div>
                <div class="mt-2 flex flex-wrap gap-1">
                  <Badge variant="outline" class="capitalize">{user.role}</Badge>
                  <StatusBadge status={user.status} />
                  {#if user.mustChangePassword}
                    <Badge variant="secondary">Password reset pending</Badge>
                  {/if}
                  {#if !user.igviLinked}
                    <Badge variant="outline" class="border-dashed">Local account</Badge>
                  {/if}
                </div>
              </Table.Cell>
              <Table.Cell class="hidden whitespace-normal md:table-cell">
                <span class="font-medium">{userAssignments.length} assigned</span>
                {#if userAssignments.length > 0}
                  <span class="text-muted-foreground block text-xs">
                    {userAssignments.map((assignment) => assignment.workstationName).join(', ')}
                  </span>
                {/if}
              </Table.Cell>
              <Table.Cell class="hidden lg:table-cell">
                {user.gpuProcessCount} GPU processes · {user.reservations.length} reservations
              </Table.Cell>
              <Table.Cell class="hidden xl:table-cell"
                >{dateFormatter.format(user.createdAt)}</Table.Cell
              >
              <Table.Cell class="pr-6 text-right">
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Manage ${user.username}`}
                  onclick={(event) => {
                    event.stopPropagation();
                    selectUser(user.id);
                  }}
                >
                  Manage
                </Button>
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
      {#if filteredUsers.length > 10}
        <div class="flex flex-wrap items-center justify-between gap-3 border-t px-6 py-3 text-sm">
          <span class="text-muted-foreground">
            Page {table.atoms.pagination.get().pageIndex + 1} of {table.getPageCount()}
          </span>
          <div class="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!table.getCanPreviousPage()}
              onclick={() => {
                table.previousPage();
              }}>Previous</Button
            >
            <Button
              variant="outline"
              size="sm"
              disabled={!table.getCanNextPage()}
              onclick={() => {
                table.nextPage();
              }}>Next</Button
            >
          </div>
        </div>
      {/if}
    {/if}
  </Card.Root>

  <Sheet.Root
    open={selectedUser !== null}
    onOpenChange={(open) => {
      if (!open) selectUser(null);
    }}
  >
    <Sheet.Content class="w-full gap-0 overflow-y-auto data-[side=right]:sm:max-w-xl">
      {#if selectedUser}
        {@const user = selectedUser}
        {@const userAssignments = data.assignments.filter(
          (candidate) => candidate.userId === user.id
        )}
        {@const assignableWorkstations = data.workstations.filter(
          (workstation) =>
            !userAssignments.some((assignment) => assignment.workstationId === workstation.id)
        )}
        <Sheet.Header class="border-b">
          <Sheet.Title class="text-lg">{user.displayName}</Sheet.Title>
          <Sheet.Description class="grid gap-2">
            <span class="font-mono">{user.username}</span>
            <span class="flex flex-wrap gap-1">
              <Badge variant="outline" class="capitalize">{user.role}</Badge>
              <StatusBadge status={user.status} />
              {#if user.mustChangePassword}
                <Badge variant="secondary">Password reset pending</Badge>
              {/if}
            </span>
            <span class="text-xs"
              >Created {dateFormatter.format(user.createdAt)} ·
              <span class="font-mono">UID {user.posixUid} · GID {user.posixGid}</span></span
            >
          </Sheet.Description>
        </Sheet.Header>
        <div class="grid min-w-0 gap-6 p-4">
          {#if form?.message && sheetActions.includes(form.action)}
            <FeedbackAlert message={form.message} success={form.success} />
          {/if}
          {#if form?.temporaryPassword && form.action === 'resetPassword'}
            <CredentialDisplay
              title={user.igviLinked
                ? 'Copy this temporary SSH password now'
                : 'Copy this temporary password now'}
              description={user.igviLinked
                ? 'It is shown only in this response. It works for SSH right away; the user must choose a new one at their next sign-in.'
                : 'It is shown only in this response. It works for platform sign-in and SSH right away; the user must choose a new one at their next sign-in.'}
              entries={[
                { label: 'Username', value: form.credentialUsername },
                {
                  label: user.igviLinked ? 'Temporary SSH password' : 'Temporary password',
                  value: form.temporaryPassword
                }
              ]}
            />
          {/if}
          <form
            class="grid items-end gap-3 sm:grid-cols-[1.4fr_0.7fr_auto]"
            method="POST"
            use:enhance
            action="?/edit"
          >
            <input type="hidden" name="userId" value={user.id} />
            <div class="grid gap-2">
              <Label for={`display-${user.id}`}>Display name</Label>
              <Input
                id={`display-${user.id}`}
                name="displayName"
                maxlength={120}
                required
                value={user.displayName}
              />
            </div>
            <div class="grid gap-2">
              <Label for={`role-${user.id}`}>Role</Label>
              <Select.Root type="single" name="role" value={user.role}>
                <Select.Trigger id={`role-${user.id}`} class="w-full"
                  ><Select.Value /></Select.Trigger
                >
                <Select.Content>
                  <Select.Item value="user">User</Select.Item>
                  <Select.Item value="admin">Admin</Select.Item>
                </Select.Content>
              </Select.Root>
            </div>
            <Button variant="secondary" type="submit">Save</Button>
          </form>

          <div class="flex flex-wrap gap-2">
            <form method="POST" use:enhance action="?/setStatus">
              <input type="hidden" name="userId" value={user.id} />
              <input
                type="hidden"
                name="status"
                value={user.status === 'active' ? 'disabled' : 'active'}
              />
              <Button variant={user.status === 'active' ? 'destructive' : 'outline'} type="submit">
                {user.status === 'active' ? 'Disable' : 'Enable'}
              </Button>
            </form>
            <AccountConfirmation
              action="?/delete"
              username={user.username}
              label="Delete user"
              description="Disable platform access immediately, cancel reservations, and remove managed Linux accounts on the listed workstations. Busy or offline cleanup requires explicit retry. Home files are preserved unless selected below."
              fields={{ userId: user.id }}
              targets={data.cleanupTargets
                .filter((t) => t.userId === user.id)
                .map((t) => `${t.workstationName} · /home/${user.username}`)}
              allowHomeDeletion
              disabled={user.id === data.user.id}
            />
            <form method="POST" use:enhance action="?/resetPassword">
              <input type="hidden" name="userId" value={user.id} />
              <Button variant="outline" type="submit"
                >{user.igviLinked ? 'Reset SSH password' : 'Reset password'}</Button
              >
            </form>
          </div>

          <p class="text-muted-foreground text-sm">
            {#if user.igviLinked}
              Signs in as IGVI user <span class="text-foreground font-medium"
                >{user.oidcUsername ?? 'unknown'}</span
              >.
            {:else}
              Local account: signs in with a password, which is also their SSH password.
            {/if}
          </p>

          <div class="bg-muted/40 grid gap-4 rounded-lg border p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-sm font-medium">Workstation access</span>
              <Badge variant="secondary">{userAssignments.length} assigned</Badge>
            </div>

            {#if userAssignments.length === 0}
              <span class="text-muted-foreground text-sm">Not assigned</span>
            {:else}
              <div class="grid gap-3">
                {#each userAssignments as assignment (assignment.id)}
                  <div class="grid gap-2 rounded-md border bg-background p-3">
                    <div class="flex flex-wrap items-center gap-2">
                      <a
                        class="font-semibold underline-offset-4 hover:underline"
                        href={resolve('/admin/workstations/[id]', { id: assignment.workstationId })}
                        >{assignment.workstationName}</a
                      >
                      <StatusBadge status={assignment.provisioningStatus} />
                      <StatusBadge status={assignment.connectionState} />
                    </div>
                    <small class="text-muted-foreground">
                      Desired generation {assignment.desiredGeneration}; applied {assignment.appliedGeneration}
                    </small>
                    {#if assignment.provisioningMessage}
                      <small
                        class={assignment.provisioningStatus === 'error'
                          ? 'text-destructive'
                          : 'text-muted-foreground'}
                      >
                        {assignment.provisioningMessage}
                      </small>
                    {/if}
                    {#if assignment.provisioningErrorCode === 'username_collision'}
                      <small class="text-destructive font-medium">
                        Username collision: choose another platform username or deliberately
                        rename/remove the local account. No local ownership or credential data was
                        changed.
                      </small>
                    {:else if assignment.provisioningErrorCode === 'uid_collision'}
                      <small class="text-destructive font-medium">
                        UID collision: UID {user.posixUid} is already in use locally. Remove or renumber
                        the unrelated local identity before retrying. No ownership, credentials, groups,
                        or files were changed.
                      </small>
                    {:else if assignment.provisioningErrorCode === 'gid_collision'}
                      <small class="text-destructive font-medium">
                        GID collision: GID {user.posixGid} or the private group name is already in use.
                        Resolve the unrelated local group before retrying. No ownership, credentials,
                        groups, or files were changed.
                      </small>
                    {:else if assignment.provisioningErrorCode === 'managed_identity_mismatch'}
                      <small class="text-destructive font-medium">
                        Managed identity mismatch: purge and recreate this node-managed account so
                        it can use platform UID/GID {user.posixUid}. The node will not renumber it
                        in place.
                      </small>
                    {/if}
                    <small class="text-muted-foreground">
                      Node {assignment.nodeVersion ?? 'version unknown'}
                      {#if assignment.inventory}
                        · Disk {gigabytes(assignment.inventory.storage.usedBytes)} used of {gigabytes(
                          assignment.inventory.storage.totalBytes
                        )}
                      {/if}
                    </small>
                    <form class="mt-1" method="POST" use:enhance action="?/revokeWorkstation">
                      <input type="hidden" name="assignmentId" value={assignment.id} />
                      <Button variant="destructive" size="sm" type="submit">Revoke access</Button>
                    </form>
                  </div>
                {/each}
              </div>
            {/if}

            {#if assignableWorkstations.length > 0}
              <form
                class="grid items-end gap-3 sm:max-w-2xl sm:grid-cols-[1fr_auto]"
                method="POST"
                use:enhance
                action="?/assignWorkstation"
              >
                <input type="hidden" name="userId" value={user.id} />
                <div class="grid gap-2">
                  <Label for={`workstation-${user.id}`}>Add workstation</Label>
                  <Select.Root
                    type="single"
                    name="workstationId"
                    value={assignableWorkstations[0].id}
                    items={assignableWorkstations.map((workstation) => ({
                      value: workstation.id,
                      label: `${workstation.name} — ${workstation.displayName}`
                    }))}
                  >
                    <Select.Trigger id={`workstation-${user.id}`} class="w-full"
                      ><Select.Value /></Select.Trigger
                    >
                    <Select.Content>
                      {#each assignableWorkstations as workstation (workstation.id)}
                        <Select.Item value={workstation.id}
                          >{workstation.name} — {workstation.displayName}</Select.Item
                        >
                      {/each}
                    </Select.Content>
                  </Select.Root>
                </div>
                <Button variant="secondary" type="submit">Add access</Button>
              </form>
            {:else if data.workstations.length === 0}
              <p class="text-muted-foreground text-sm">
                Create an active workstation before assigning users.
              </p>
            {:else}
              <p class="text-muted-foreground text-sm">Assigned to every active workstation.</p>
            {/if}

            <div class="grid gap-2">
              <div class="rounded-md border bg-background p-3">
                <span class="text-muted-foreground text-xs font-medium uppercase"
                  >Active GPU processes</span
                >
                <p class="mt-1 text-lg font-semibold">{user.gpuProcessCount}</p>
              </div>
              <div class="rounded-md border bg-background p-3">
                <span class="text-muted-foreground text-xs font-medium uppercase"
                  >Current / upcoming reservations</span
                >
                {#if user.reservations.length === 0}
                  <p class="text-muted-foreground mt-1 text-sm">None</p>
                {:else}
                  <div class="mt-1 flex flex-wrap gap-2">
                    {#each user.reservations as reservation (reservation.id)}
                      <Badge variant="outline" class="h-auto whitespace-normal">
                        {reservation.workstationName} GPU {reservation.gpuIndex} · {reservation.state}
                        · {dateFormatter.format(reservation.startAt)}
                      </Badge>
                    {/each}
                  </div>
                {/if}
              </div>
            </div>
          </div>
        </div>
      {/if}
    </Sheet.Content>
  </Sheet.Root>

  <AccountOperations operations={data.cleanup} />
</main>
