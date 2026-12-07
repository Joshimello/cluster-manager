<script lang="ts">
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import { resolve } from '$app/paths';
  import CoordinationBadge from '$lib/components/coordination-badge.svelte';
  import StatusBadge from '$lib/components/status-badge.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import * as Empty from '$lib/components/ui/empty/index.js';
  import * as Table from '$lib/components/ui/table/index.js';
  import { formatGigabytes, plural, uptime } from '$lib/format';

  let { data } = $props();
  let ws = $derived(data.workstation);
  let base = $derived(resolve('/admin/workstations/[id]', { id: ws.id }));
  let dateTime = $derived(
    new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'medium',
      timeZone: data.user.timeZone ?? 'UTC'
    })
  );
  let facts = $derived([
    { label: 'Hostname', value: ws.hostname ?? 'Unknown', mono: true },
    { label: 'Node version', value: ws.nodeVersion ?? 'Unknown', mono: true },
    { label: 'Uptime', value: uptime(ws.uptimeSeconds) },
    {
      label: 'SSH',
      value: ws.sshAddress ? `${ws.sshAddress}:${ws.sshPort}` : 'Not available',
      mono: true
    },
    {
      label: 'Last heartbeat',
      value: ws.lastHeartbeatAt ? dateTime.format(ws.lastHeartbeatAt) : 'Never'
    },
    {
      label: 'Operating system',
      value: ws.inventory?.operatingSystem ?? 'Unknown'
    }
  ]);
  const percent = (used: number, total: number) =>
    total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
</script>

<svelte:head><title>{ws.name} · Workstations</title></svelte:head>

<div class="grid min-w-0 content-start gap-6">
  <Card.Root>
    <Card.Content>
      <dl class="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        {#each facts as fact (fact.label)}
          <div class="grid min-w-0 gap-1">
            <dt class="text-muted-foreground text-sm">{fact.label}</dt>
            <dd
              class={['truncate text-sm font-medium', fact.mono && 'font-mono']}
              title={fact.value}
            >
              {fact.value}
            </dd>
          </div>
        {/each}
      </dl>
    </Card.Content>
  </Card.Root>

  <section class="grid gap-3" aria-labelledby="gpus-heading">
    <div class="flex items-end justify-between gap-3">
      <div>
        <h2 id="gpus-heading" class="text-lg font-semibold tracking-tight">GPUs</h2>
        <p class="text-muted-foreground text-sm">Current load and booking state.</p>
      </div>
      <Button variant="ghost" size="sm" href={`${base}/monitoring`}>
        Monitoring <ArrowRightIcon data-icon="inline-end" />
      </Button>
    </div>
    {#if data.gpus.length === 0}
      <Empty.Root class="border">
        <Empty.Header>
          <Empty.Title>No GPUs reported</Empty.Title>
          <Empty.Description>This workstation has not reported any NVIDIA GPUs.</Empty.Description>
        </Empty.Header>
      </Empty.Root>
    {:else}
      <div class="grid gap-3 md:grid-cols-2">
        {#each data.gpus as gpu (gpu.id)}
          {@const memory = percent(gpu.memoryUsedBytes, gpu.memoryTotalBytes)}
          <Card.Root size="sm">
            <Card.Content class="grid gap-3">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-muted-foreground text-xs font-medium">GPU {gpu.index}</div>
                  <div class="truncate text-sm font-semibold" title={gpu.model}>{gpu.model}</div>
                </div>
                <CoordinationBadge state={gpu.coordinationState} />
              </div>
              <div class="grid gap-2 text-xs">
                <div class="grid grid-cols-[4.5rem_1fr_3rem] items-center gap-2">
                  <span class="text-muted-foreground">Utilization</span>
                  <div class="bg-muted h-1.5 overflow-hidden rounded-full">
                    <div
                      class="bg-foreground/70 h-full rounded-full"
                      style={`width: ${Math.min(100, gpu.utilizationPercent)}%`}
                    ></div>
                  </div>
                  <span class="text-right tabular-nums">{Math.round(gpu.utilizationPercent)}%</span>
                </div>
                <div class="grid grid-cols-[4.5rem_1fr_3rem] items-center gap-2">
                  <span class="text-muted-foreground">VRAM</span>
                  <div class="bg-muted h-1.5 overflow-hidden rounded-full">
                    <div
                      class="bg-foreground/70 h-full rounded-full"
                      style={`width: ${memory}%`}
                    ></div>
                  </div>
                  <span class="text-right tabular-nums">{memory}%</span>
                </div>
              </div>
              <div class="text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 text-xs">
                <span class="tabular-nums"
                  >{formatGigabytes(gpu.memoryUsedBytes)} / {formatGigabytes(
                    gpu.memoryTotalBytes
                  )}</span
                >
                <span>{plural(gpu.processCount, 'process', 'processes')}</span>
                {#if gpu.reservation}<span>Booked by {gpu.reservation.ownerLabel}</span>{/if}
                {#if gpu.telemetryState !== 'online'}<StatusBadge
                    status={gpu.telemetryState}
                  />{/if}
              </div>
            </Card.Content>
          </Card.Root>
        {/each}
      </div>
    {/if}
  </section>

  <section class="grid gap-3" aria-labelledby="sessions-heading">
    <div class="flex items-end justify-between gap-3">
      <div>
        <h2 id="sessions-heading" class="text-lg font-semibold tracking-tight">
          Logged-in sessions
        </h2>
        <p class="text-muted-foreground text-sm">Interactive sessions reported by the node.</p>
      </div>
      <Button variant="ghost" size="sm" href={`${base}/users`}>
        Users <ArrowRightIcon data-icon="inline-end" />
      </Button>
    </div>
    <Card.Root class="py-0">
      {#if !ws.inventory || ws.inventory.sessions.length === 0}
        <p class="text-muted-foreground p-6 text-sm">
          {ws.inventory ? 'No sessions reported.' : 'Waiting for the first node report.'}
        </p>
      {:else}
        <Table.Root>
          <Table.Header>
            <Table.Row>
              <Table.Head class="pl-6">User</Table.Head>
              <Table.Head>Terminal</Table.Head>
              <Table.Head class="pr-6">Remote host</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each ws.inventory.sessions as session (session.username + session.terminal)}
              <Table.Row>
                <Table.Cell class="pl-6 font-medium">{session.username}</Table.Cell>
                <Table.Cell><code>{session.terminal}</code></Table.Cell>
                <Table.Cell class="pr-6">{session.remoteHost ?? 'Local'}</Table.Cell>
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      {/if}
    </Card.Root>
  </section>
</div>
