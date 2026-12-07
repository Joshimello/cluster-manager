<script lang="ts">
  import MonitorIcon from '@lucide/svelte/icons/monitor';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import SearchIcon from '@lucide/svelte/icons/search';
  import { onMount } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import { resolve } from '$app/paths';
  import CoordinationBadge from '$lib/components/coordination-badge.svelte';
  import CredentialDisplay from '$lib/components/credential-display.svelte';
  import FeedbackAlert from '$lib/components/feedback-alert.svelte';
  import PageHeader from '$lib/components/page-header.svelte';
  import StatusBadge from '$lib/components/status-badge.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import * as Dialog from '$lib/components/ui/dialog/index.js';
  import * as Empty from '$lib/components/ui/empty/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { formatGigabytes, plural, relativeTime } from '$lib/format';

  let { data, form } = $props();
  let createOpen = $state(false);
  let search = $state('');
  let nowMs = $state(Date.now());
  const stateOrder = [
    'conflict',
    'unbooked-use',
    'booked-active',
    'booked-idle',
    'available',
    'unknown'
  ] as const;
  let allGpus = $derived(data.workstations.flatMap((workstation) => workstation.gpus));
  let visible = $derived(
    data.workstations.filter((workstation) =>
      `${workstation.name} ${workstation.displayName} ${workstation.gpus.map((gpu) => gpu.model).join(' ')}`
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    )
  );
  let onlineCount = $derived(
    data.workstations.filter((workstation) => workstation.connectionState === 'online').length
  );
  let dateTime = $derived(
    new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'medium',
      timeZone: data.user.timeZone ?? 'UTC'
    })
  );
  const percent = (used: number, total: number) =>
    total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;

  $effect(() => {
    if (form?.action === 'create' && !form.success) createOpen = true;
  });

  onMount(() => {
    const timer = window.setInterval(() => {
      nowMs = Date.now();
      if (!form?.enrollmentToken && !createOpen && !document.querySelector('dialog[open]'))
        void invalidateAll();
    }, 10_000);
    return () => window.clearInterval(timer);
  });
</script>

<svelte:head><title>Workstations</title></svelte:head>

<main class="grid w-full min-w-0 content-start gap-6">
  <div class="flex flex-wrap items-end justify-between gap-4">
    <PageHeader
      title="Workstations"
      description="Machines under management, their GPUs, and current booking state."
    />
    <Button onclick={() => (createOpen = true)}>
      <PlusIcon data-icon="inline-start" />Add workstation
    </Button>
  </div>

  {#if form?.message && !(form.action === 'create' && !form.success)}
    <FeedbackAlert message={form.message} success={form.success} />
  {/if}

  {#if form?.enrollmentToken}
    <CredentialDisplay
      title="Copy this enrollment token now"
      description={`It is shown only in this response and expires at ${dateTime.format(new Date(form.enrollmentExpiresAt))}.`}
      entries={[
        { label: 'Workstation', value: form.enrollmentName },
        { label: 'Enrollment token', value: form.enrollmentToken }
      ]}
    />
  {/if}

  <Dialog.Root bind:open={createOpen}>
    <Dialog.Content class="sm:max-w-md">
      <Dialog.Header>
        <Dialog.Title>Add workstation</Dialog.Title>
        <Dialog.Description>
          A one-time enrollment token will be generated and displayed once.
        </Dialog.Description>
      </Dialog.Header>
      {#if form?.action === 'create' && !form.success && form.message}
        <FeedbackAlert message={form.message} />
      {/if}
      <form class="grid gap-4" method="POST" action="?/create">
        <div class="grid gap-2">
          <Label for="workstation-name">Name</Label>
          <Input
            id="workstation-name"
            name="name"
            pattern={'[a-z][a-z0-9-]{1,31}'}
            maxlength={32}
            placeholder="gpu-ws01"
            required
            value={form?.action === 'create' ? (form.values?.name ?? '') : ''}
          />
          <p class="text-muted-foreground text-xs">Lowercase letters, digits, and dashes.</p>
        </div>
        <div class="grid gap-2">
          <Label for="workstation-display-name">Display name</Label>
          <Input
            id="workstation-display-name"
            name="displayName"
            maxlength={120}
            required
            value={form?.action === 'create' ? (form.values?.displayName ?? '') : ''}
          />
        </div>
        <Dialog.Footer>
          <Button type="button" variant="outline" onclick={() => (createOpen = false)}
            >Cancel</Button
          >
          <Button type="submit">Create workstation</Button>
        </Dialog.Footer>
      </form>
    </Dialog.Content>
  </Dialog.Root>

  {#if data.workstations.length === 0}
    <Empty.Root class="border">
      <Empty.Header>
        <Empty.Media variant="icon"><MonitorIcon /></Empty.Media>
        <Empty.Title>No workstations yet</Empty.Title>
        <Empty.Description>
          Add a workstation to generate an enrollment token for its node service.
        </Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <Button onclick={() => (createOpen = true)}>
          <PlusIcon data-icon="inline-start" />Add workstation
        </Button>
      </Empty.Content>
    </Empty.Root>
  {:else}
    <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Card.Root size="sm">
        <Card.Content class="grid gap-1">
          <span class="text-muted-foreground text-xs">Workstations online</span>
          <strong class="text-2xl font-semibold tabular-nums"
            >{onlineCount}<span class="text-muted-foreground text-base font-normal">
              / {data.workstations.length}</span
            ></strong
          >
        </Card.Content>
      </Card.Root>
      <Card.Root size="sm">
        <Card.Content class="grid gap-1">
          <span class="text-muted-foreground text-xs">GPUs</span>
          <strong class="text-2xl font-semibold tabular-nums">{allGpus.length}</strong>
        </Card.Content>
      </Card.Root>
      <Card.Root size="sm" class="sm:col-span-2">
        <Card.Content class="grid min-w-0 gap-2">
          <span class="text-muted-foreground text-xs">GPU state</span>
          <div class="flex flex-wrap gap-2">
            {#each stateOrder as state (state)}
              {@const count = allGpus.filter((gpu) => gpu.coordinationState === state).length}
              {#if count > 0}
                <span class="flex items-center gap-1 text-xs">
                  <CoordinationBadge {state} /><strong class="tabular-nums">{count}</strong>
                </span>
              {/if}
            {/each}
            {#if allGpus.length === 0}<span class="text-muted-foreground text-sm">No GPUs</span
              >{/if}
          </div>
        </Card.Content>
      </Card.Root>
    </div>

    <div class="relative w-full sm:max-w-xs">
      <SearchIcon
        class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
        aria-hidden="true"
      />
      <Input
        type="search"
        class="pl-8"
        aria-label="Search workstations"
        placeholder="Search by name or GPU model"
        bind:value={search}
      />
    </div>

    {#if visible.length === 0}
      <p class="text-muted-foreground py-8 text-center text-sm">
        No workstations match “{search}”.
      </p>
    {/if}

    <div class="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
      {#each visible as workstation (workstation.id)}
        {@const href = resolve('/admin/workstations/[id]', { id: workstation.id })}
        <a
          {href}
          class="group focus-visible:ring-ring/50 min-w-0 rounded-xl outline-none focus-visible:ring-3"
          aria-label={`Open ${workstation.displayName}`}
        >
          <Card.Root
            class="group-hover:border-foreground/20 h-full min-w-0 transition-colors group-hover:shadow-md"
          >
            <Card.Header>
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <Card.Title class="truncate">{workstation.displayName}</Card.Title>
                  <Card.Description class="truncate font-mono text-xs"
                    >{workstation.name}</Card.Description
                  >
                </div>
                <StatusBadge status={workstation.connectionState} />
              </div>
              <div
                class="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
              >
                {#if workstation.status !== 'active'}<StatusBadge
                    status={workstation.status}
                  />{/if}
                {#if !workstation.enrolled}<StatusBadge status="not enrolled" />{/if}
                <span>{plural(workstation.gpuCount, 'GPU')}</span>
                <span aria-hidden="true">·</span>
                <span>node {workstation.nodeVersion ?? 'unknown'}</span>
                <span aria-hidden="true">·</span>
                <span
                  title={workstation.lastHeartbeatAt
                    ? dateTime.format(workstation.lastHeartbeatAt)
                    : undefined}
                  >{workstation.lastHeartbeatAt
                    ? `seen ${relativeTime(workstation.lastHeartbeatAt, nowMs)}`
                    : 'never connected'}</span
                >
              </div>
            </Card.Header>
            <Card.Content class="grid gap-2">
              {#if workstation.gpus.length === 0}
                <p class="text-muted-foreground text-sm">No GPUs reported.</p>
              {:else}
                {#each workstation.gpus as gpu (gpu.id)}
                  {@const memory = percent(gpu.memoryUsedBytes, gpu.memoryTotalBytes)}
                  <div class="grid min-w-0 gap-1.5 rounded-lg border px-3 py-2">
                    <div class="flex min-w-0 items-center justify-between gap-2">
                      <span class="min-w-0 truncate text-sm" title={gpu.model}
                        ><span class="text-muted-foreground">GPU {gpu.index}</span>
                        {gpu.model}</span
                      >
                      <CoordinationBadge state={gpu.coordinationState} />
                    </div>
                    <div
                      class="text-muted-foreground grid grid-cols-2 gap-3 text-[11px] tabular-nums"
                    >
                      <div class="grid gap-1">
                        <span>{Math.round(gpu.utilizationPercent)}% util</span>
                        <div class="bg-muted h-1 overflow-hidden rounded-full">
                          <div
                            class="bg-foreground/60 h-full"
                            style={`width: ${Math.min(100, gpu.utilizationPercent)}%`}
                          ></div>
                        </div>
                      </div>
                      <div class="grid gap-1">
                        <span
                          >{formatGigabytes(gpu.memoryUsedBytes)} / {formatGigabytes(
                            gpu.memoryTotalBytes
                          )}</span
                        >
                        <div class="bg-muted h-1 overflow-hidden rounded-full">
                          <div class="bg-foreground/60 h-full" style={`width: ${memory}%`}></div>
                        </div>
                      </div>
                    </div>
                  </div>
                {/each}
              {/if}
            </Card.Content>
          </Card.Root>
        </a>
      {/each}
    </div>
  {/if}
</main>
